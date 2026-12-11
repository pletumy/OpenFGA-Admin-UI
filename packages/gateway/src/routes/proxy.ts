import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { currentUser } from '../auth/middleware';
import { withRetry } from '../middleware';
import { openfgaFetch, resolveConnection } from '../openfga/connection';
import {
  findViolations,
  lockUsers,
  type ReadResult,
  readUserRoles,
  type TupleKeyLike,
  usersAddingRoles,
} from '../openfga/roleGuard';
import { logger } from '../utils/logger';

export const proxyRoutes = new Hono();

// Allowed OpenFGA API paths (whitelist approach)
const allowedPaths = [
  // Stores
  '/stores',
  /^\/stores\/[^/]+$/,
  // Authorization Models
  /^\/stores\/[^/]+\/authorization-models$/,
  /^\/stores\/[^/]+\/authorization-models\/[^/]+$/,
  // Tuples
  /^\/stores\/[^/]+\/read$/,
  /^\/stores\/[^/]+\/write$/,
  /^\/stores\/[^/]+\/changes$/,
  // Queries
  /^\/stores\/[^/]+\/check$/,
  /^\/stores\/[^/]+\/batch-check$/,
  /^\/stores\/[^/]+\/expand$/,
  /^\/stores\/[^/]+\/list-objects$/,
  /^\/stores\/[^/]+\/streamed-list-objects$/,
  /^\/stores\/[^/]+\/list-users$/,
  // Assertions
  /^\/stores\/[^/]+\/assertions\/[^/]+$/,
];

function isPathAllowed(path: string): boolean {
  return allowedPaths.some((allowed) => {
    if (typeof allowed === 'string') {
      return path === allowed;
    }
    return allowed.test(path);
  });
}

// Proxy middleware for all methods
proxyRoutes.all('/*', async (c) => {
  const { url: openfgaUrl, storeId, authorization } = resolveConnection(c);

  const path = c.req.path.replace('/api/openfga', '');

  // Validate path is allowed
  if (!isPathAllowed(path)) {
    throw new HTTPException(403, {
      message: `Path not allowed: ${path}`,
    });
  }

  const targetUrl = `${openfgaUrl}${path}`;
  const method = c.req.method;

  logger.info({ method, targetUrl, storeId }, 'Proxying request to OpenFGA');

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (authorization) {
      headers.Authorization = authorization;
    }

    const requestInit: RequestInit = {
      method,
      headers,
    };

    // Add body for non-GET requests
    let body = '';
    if (method !== 'GET' && method !== 'HEAD') {
      body = await c.req.text();
      if (body) {
        requestInit.body = body;
      }
    }

    // One role per user: checked and written under a per-user lock.
    if (method === 'POST' && /^\/stores\/[^/]+\/write$/.test(path) && body) {
      let parsed: {
        writes?: { tuple_keys?: TupleKeyLike[] };
        deletes?: { tuple_keys?: TupleKeyLike[] };
      } = {};
      try {
        parsed = JSON.parse(body);
      } catch {
        // let OpenFGA report the malformed body
      }
      const writes = parsed.writes?.tuple_keys ?? [];
      const deletes = parsed.deletes?.tuple_keys ?? [];
      const users = usersAddingRoles(writes, deletes);
      const actor = currentUser(c)?.email ?? 'anonymous';
      const audit = { actor, writes: writes.length, deletes: deletes.length, storeId };

      const release = users.length > 0 ? await lockUsers(users) : () => {};
      try {
        if (users.length > 0) {
          const read = async (payload: unknown): Promise<ReadResult> => {
            const res = await openfgaFetch(`${openfgaUrl}/stores/${storeId}/read`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(authorization ? { Authorization: authorization } : {}),
              },
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(10_000),
            });
            if (!res.ok) throw new Error(`OpenFGA read failed: HTTP ${res.status}`);
            return (await res.json()) as ReadResult;
          };
          const existing = new Map<string, string[]>();
          for (const user of users) existing.set(user, await readUserRoles(read, user));
          const violations = findViolations(writes, deletes, existing);
          if (violations.length > 0) {
            logger.warn(
              { ...audit, violations: violations.length },
              'Write rejected: one role per user'
            );
            return c.json(
              {
                message: `ONE_ROLE_VIOLATION: ${violations.map((v) => v.user).join(', ')} already hold a role`,
                error: {
                  message: 'A user can hold only one role',
                  code: 'ONE_ROLE_VIOLATION',
                  details: violations,
                },
              },
              409
            );
          }
        }
        const upstream = await withRetry(
          () => openfgaFetch(`${openfgaUrl}${path}`, requestInit),
          { maxRetries: 3, retryableStatuses: [429, 503, 502, 504] },
          c.req.header('X-Request-ID') || 'unknown'
        );
        logger.info({ ...audit, status: upstream.status }, 'Tuple write');
        return c.json(await upstream.json(), upstream.status as 200);
      } finally {
        release();
      }
    }

    // Add query params
    const url = new URL(targetUrl);
    const queryParams = c.req.query();
    for (const [key, value] of Object.entries(queryParams)) {
      if (value) url.searchParams.set(key, value);
    }

    const requestId = c.req.header('X-Request-ID') || 'unknown';

    // Use retry middleware for resilient requests
    const response = await withRetry(
      () => openfgaFetch(url.toString(), requestInit),
      {
        maxRetries: 3,
        retryableStatuses: [429, 409, 503, 502, 504],
      },
      requestId
    );

    const data = await response.json();

    // Forward request ID to client
    return c.json(data, response.status as 200);
  } catch (error) {
    logger.error({ error, targetUrl }, 'OpenFGA request failed');

    if (error instanceof Error) {
      throw new HTTPException(502, {
        message: `Failed to connect to OpenFGA: ${error.message}`,
      });
    }

    throw new HTTPException(502, {
      message: 'Failed to connect to OpenFGA',
    });
  }
});
