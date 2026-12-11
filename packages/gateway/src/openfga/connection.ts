import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { config } from '../config';

export interface Connection {
  /** Base URL of OpenFGA, without trailing slash. */
  url: string;
  storeId: string;
  /** `Bearer ...` header value to send to OpenFGA, if any. */
  authorization?: string;
}

const trim = (url: string) => url.replace(/\/+$/, '');

function assertStoreAllowed(storeId: string) {
  const allowed = config.allowedStoreIds;
  if (allowed && allowed.length > 0 && !allowed.includes(storeId)) {
    throw new HTTPException(403, { message: 'Store is not allowed' });
  }
}

/** Fixed connection of env mode (no store). Undefined when the gateway is not in env mode. */
export function envBase(): { url: string; authorization?: string } | undefined {
  if (!config.envMode) return undefined;
  return {
    url: trim(config.openfgaApiUrl as string),
    authorization: config.openfgaApiToken ? `Bearer ${config.openfgaApiToken}` : undefined,
  };
}

/**
 * Where a request must go. In env mode the URL and token come from the environment and the
 * `x-openfga-url` / `authorization` headers are ignored, so a client can never point the
 * gateway (and its token) at another host. Otherwise the legacy headers are used.
 */
export function resolveConnection(c: Context): Connection {
  const storeId = c.req.header('x-openfga-store-id');
  const env = envBase();
  const url = env?.url ?? c.req.header('x-openfga-url');
  if (!url || !storeId) {
    throw new HTTPException(400, {
      message: env
        ? 'Missing required header: x-openfga-store-id'
        : 'Missing required headers: x-openfga-url and x-openfga-store-id',
    });
  }
  if (env) assertStoreAllowed(storeId);
  return {
    url: trim(url),
    storeId,
    authorization: env ? env.authorization : c.req.header('authorization'),
  };
}

/** fetch() towards OpenFGA that adds the env token when the gateway is in env mode. */
export function openfgaFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const env = envBase();
  if (!env?.authorization) return fetch(url, init);
  const headers = new Headers(init.headers);
  headers.set('Authorization', env.authorization);
  return fetch(url, { ...init, headers });
}
