import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { config } from '../config';
import { logger } from '../utils/logger';
import { envBase, openfgaFetch } from './connection';

export const storeRoutes = new Hono();

/** GET /api/stores: stores of the configured OpenFGA, fetched with the server-side token. */
storeRoutes.get('/', async (c) => {
  const env = envBase();
  if (!env) throw new HTTPException(404, { message: 'Not in env mode' });
  try {
    const res = await openfgaFetch(`${env.url}/stores?page_size=100`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new HTTPException(502, { message: `OpenFGA returned ${res.status}` });
    const data = (await res.json()) as { stores?: { id: string }[] };
    const allowed = config.allowedStoreIds;
    const stores =
      allowed && allowed.length > 0
        ? (data.stores ?? []).filter((s) => allowed.includes(s.id))
        : (data.stores ?? []);
    return c.json({ stores });
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    logger.error({ message: (error as Error).message }, 'Failed to list stores');
    throw new HTTPException(502, { message: 'Cannot reach OpenFGA' });
  }
});
