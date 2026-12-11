import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { config } from '../config';
import { logger } from '../utils/logger';
import { buildAuthorizeUrl, endSessionUrl, exchangeCode, randomToken } from './oidc';
import { endSession, readSession, saveFlow, startSession, takeFlow } from './session';

export const authRoutes = new Hono();

authRoutes.use('*', async (c, next) => {
  if (!config.authEnabled && c.req.path !== '/api/auth/me') {
    throw new HTTPException(404, { message: 'Login is not configured' });
  }
  await next();
});

/** Only same-site relative paths: stops open redirects through `returnTo`. */
export function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/';
  }
  return value;
}

export function emailAllowed(email: string): boolean {
  const domains = config.loginAllowedEmailDomains;
  if (!domains || domains.length === 0) return true;
  const domain = email.split('@')[1]?.toLowerCase();
  return !!domain && domains.includes(domain);
}

authRoutes.get('/login', async (c) => {
  const flow = {
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(),
    returnTo: safeReturnTo(c.req.query('returnTo') ?? '/stores'),
  };
  await saveFlow(c, flow);
  try {
    return c.redirect(await buildAuthorizeUrl(flow.state, flow.nonce, flow.verifier));
  } catch (error) {
    logger.error({ err: error }, 'OIDC discovery failed');
    throw new HTTPException(502, { message: 'Identity provider is not reachable' });
  }
});

authRoutes.get('/callback', async (c) => {
  const flow = await takeFlow(c);
  const code = c.req.query('code');
  if (c.req.query('error')) {
    throw new HTTPException(401, { message: `Login refused: ${c.req.query('error')}` });
  }
  if (!flow || !code || c.req.query('state') !== flow.state) {
    throw new HTTPException(400, { message: 'Invalid login state, please try again' });
  }
  try {
    const claims = await exchangeCode(code, flow.verifier, flow.nonce);
    const email = (claims.email ?? '').toLowerCase();
    if (!email) throw new HTTPException(403, { message: 'Identity provider returned no email' });
    if (!emailAllowed(email)) {
      logger.warn({ email }, 'Login rejected: email domain not allowed');
      throw new HTTPException(403, { message: 'This account is not allowed to use the Admin UI' });
    }
    await startSession(c, {
      sub: claims.sub,
      email,
      name: claims.name || claims.preferred_username || email,
    });
    logger.info({ email }, 'Login');
    return c.redirect(flow.returnTo);
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    logger.error({ err: error }, 'OIDC callback failed');
    throw new HTTPException(401, { message: 'Login failed' });
  }
});

authRoutes.get('/me', async (c) => {
  // Legacy local mode (no OIDC configured): nobody to identify, UI uses the manual connection flow.
  if (!config.authEnabled) {
    return c.json({ user: null, authEnabled: false, openfga: { mode: 'manual' as const } });
  }
  const user = await readSession(c);
  if (!user) throw new HTTPException(401, { message: 'Not authenticated' });
  return c.json({
    user,
    authEnabled: true,
    openfga: config.envMode ? { mode: 'env' as const } : { mode: 'manual' as const },
  });
});

authRoutes.post('/logout', async (c) => {
  endSession(c);
  const origin = new URL(config.oidcRedirectUri as string).origin;
  return c.json({ endSessionUrl: await endSessionUrl(`${origin}/`) });
});
