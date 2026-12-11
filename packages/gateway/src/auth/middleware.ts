import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { config } from '../config';
import { readSession, type SessionUser } from './session';

const PUBLIC_PREFIXES = ['/health', '/api/auth/login', '/api/auth/callback', '/api/auth/logout'];
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

type Env = { Variables: { user?: SessionUser } };

export const currentUser = (c: Context): SessionUser | undefined => (c as Context<Env>).get('user');

/**
 * Requires a session on every /api route except the login flow. Mutating requests must also
 * come from our own origin (CSRF defence on top of SameSite=Lax).
 */
export const requireAuth: MiddlewareHandler<Env> = async (c, next) => {
  if (!config.authEnabled) return next();
  const path = c.req.path;
  if (!path.startsWith('/api/') || PUBLIC_PREFIXES.some((p) => path.startsWith(p))) return next();

  const user = await readSession(c);
  if (!user) throw new HTTPException(401, { message: 'Not authenticated' });

  if (MUTATING.has(c.req.method)) {
    const origin = c.req.header('origin');
    const allowed = new Set([config.corsOrigin, new URL(config.oidcRedirectUri as string).origin]);
    if (origin && !allowed.has(origin)) {
      throw new HTTPException(403, { message: 'Cross-origin request refused' });
    }
  }
  c.set('user', user);
  return next();
};
