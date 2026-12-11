import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config';

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

export interface IdClaims {
  sub: string;
  email?: string;
  name?: string;
  preferred_username?: string;
  nonce?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
}

const b64url = (buf: Buffer) => buf.toString('base64url');

export const randomToken = () => b64url(randomBytes(32));
const challengeOf = (verifier: string) => b64url(createHash('sha256').update(verifier).digest());

let discovery: Promise<Discovery> | undefined;

function discover(): Promise<Discovery> {
  if (!discovery) {
    const base = (config.oidcIssuer as string).replace(/\/?$/, '/');
    discovery = fetch(`${base}.well-known/openid-configuration`, {
      signal: AbortSignal.timeout(10_000),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`OIDC discovery failed: HTTP ${r.status}`);
        return r.json() as Promise<Discovery>;
      })
      .catch((e) => {
        discovery = undefined; // retry next time
        throw e;
      });
  }
  return discovery;
}

export async function buildAuthorizeUrl(state: string, nonce: string, verifier: string) {
  const d = await discover();
  const url = new URL(d.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.oidcClientId as string,
    redirect_uri: config.oidcRedirectUri as string,
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: challengeOf(verifier),
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

/** Decode the payload of a JWT without checking its signature (see exchangeCode). */
function decodeJwtPayload(jwt: string): IdClaims {
  const part = jwt.split('.')[1];
  if (!part) throw new Error('Malformed id_token');
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf-8'));
}

/**
 * Claims checks required by OIDC Core 3.1.3.7. The id_token comes straight from the token
 * endpoint over TLS, so its signature check may be skipped (3.1.3.7 step 6); issuer, audience,
 * expiry and nonce are still verified.
 */
export function validateClaims(claims: IdClaims, nonce: string, now = Date.now() / 1000) {
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const issuer = (config.oidcIssuer as string).replace(/\/$/, '');
  if (!claims.iss || claims.iss.replace(/\/$/, '') !== issuer) throw new Error('Bad issuer');
  if (!aud.includes(config.oidcClientId)) throw new Error('Bad audience');
  if (!claims.exp || claims.exp < now) throw new Error('id_token expired');
  if (claims.nonce !== nonce) throw new Error('Bad nonce');
  if (!claims.sub) throw new Error('Missing sub');
}

export async function exchangeCode(code: string, verifier: string, nonce: string) {
  const d = await discover();
  const res = await fetch(d.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: config.oidcRedirectUri as string,
      client_id: config.oidcClientId as string,
      client_secret: config.oidcClientSecret as string,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Token exchange failed: HTTP ${res.status}`);
  const tokens = (await res.json()) as { id_token?: string };
  if (!tokens.id_token) throw new Error('No id_token in token response');
  const claims = decodeJwtPayload(tokens.id_token);
  validateClaims(claims, nonce);
  return claims;
}

export async function endSessionUrl(postLogoutRedirect: string): Promise<string | null> {
  const d = await discover().catch(() => undefined);
  if (!d?.end_session_endpoint) return null;
  const url = new URL(d.end_session_endpoint);
  url.searchParams.set('post_logout_redirect_uri', postLogoutRedirect);
  return url.toString();
}
