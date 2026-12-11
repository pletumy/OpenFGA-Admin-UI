import type { Context } from 'hono';
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import { config } from '../config';

export interface SessionUser {
  sub: string;
  email: string;
  name: string;
}

const SESSION_COOKIE = 'ofga_session';
const FLOW_COOKIE = 'ofga_oidc';
const isProd = config.nodeEnv === 'production';
const secret = () => config.sessionSecret as string;

const base = { httpOnly: true, sameSite: 'Lax' as const, secure: isProd, path: '/' };

interface Stored {
  user: SessionUser;
  /** Last activity, ms. Session is dropped after SESSION_TTL_SECONDS of inactivity. */
  seen: number;
}

export async function startSession(c: Context, user: SessionUser) {
  const value = JSON.stringify({ user, seen: Date.now() } satisfies Stored);
  await setSignedCookie(c, SESSION_COOKIE, value, secret(), {
    ...base,
    maxAge: config.sessionTtlSeconds,
  });
}

export async function readSession(c: Context): Promise<SessionUser | null> {
  const raw = await getSignedCookie(c, secret(), SESSION_COOKIE);
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as Stored;
    if (Date.now() - stored.seen > config.sessionTtlSeconds * 1000) return null;
    // Sliding expiry: refresh once the half-life has passed (avoids a Set-Cookie on every call).
    if (Date.now() - stored.seen > (config.sessionTtlSeconds * 1000) / 2) {
      await startSession(c, stored.user);
    }
    return stored.user;
  } catch {
    return null;
  }
}

export function endSession(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export interface Flow {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
}

export async function saveFlow(c: Context, flow: Flow) {
  await setSignedCookie(c, FLOW_COOKIE, JSON.stringify(flow), secret(), {
    ...base,
    maxAge: 600,
  });
}

export async function takeFlow(c: Context): Promise<Flow | null> {
  const raw = await getSignedCookie(c, secret(), FLOW_COOKIE);
  deleteCookie(c, FLOW_COOKIE, { path: '/' });
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Flow;
  } catch {
    return null;
  }
}
