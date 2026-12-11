import { afterEach, describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { serializeSigned } from 'hono/utils/cookie';
import { storeRoutes } from '../openfga/routes';
import { configRoutes } from '../routes/config';
import { consoleRoutes } from '../routes/console';
import { proxyRoutes } from '../routes/proxy';
import { requireAuth } from './middleware';
import { validateClaims } from './oidc';
import { emailAllowed, safeReturnTo } from './routes';

const app = new Hono();
app.use('*', requireAuth);
app.get('/health', (c) => c.text('ok'));
app.route('/api/openfga', proxyRoutes);
app.route('/api/config', configRoutes);
app.route('/api/console', consoleRoutes);
app.route('/api/stores', storeRoutes);

const signCookie = async () => {
  const value = JSON.stringify({
    user: { sub: 's', email: 'a@b.io', name: 'A' },
    seen: Date.now(),
  });
  const header = await serializeSigned('ofga_session', value, Bun.env.SESSION_SECRET as string);
  return header.split(';')[0] as string;
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('requireAuth', () => {
  test('API without session is 401, /health stays public', async () => {
    expect((await app.request('/api/openfga/stores')).status).toBe(401);
    expect((await app.request('/api/stores')).status).toBe(401);
    expect((await app.request('/health')).status).toBe(200);
  });
  test('cross-origin writes are refused even with a session', async () => {
    const cookie = await signCookie();
    const res = await app.request('/api/openfga/stores/s1/write', {
      method: 'POST',
      headers: { cookie, origin: 'https://evil.example', 'x-openfga-store-id': 's1' },
      body: '{}',
    });
    expect(res.status).toBe(403);
  });
});

describe('env mode', () => {
  test('proxy ignores x-openfga-url and uses the configured URL + token', async () => {
    let seen: { url: string; auth: string | null } | undefined;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      seen = { url: String(url), auth: new Headers(init?.headers).get('authorization') };
      return Response.json({ stores: [] });
    }) as typeof fetch;
    const res = await app.request('/api/openfga/stores', {
      headers: {
        cookie: await signCookie(),
        'x-openfga-url': 'http://attacker.example',
        'x-openfga-store-id': 's1',
        authorization: 'Bearer from-browser',
      },
    });
    expect(res.status).toBe(200);
    expect(seen?.url.startsWith('http://openfga.test:8080/')).toBe(true);
    expect(seen?.auth).toBe('Bearer env-token');
  });
  test('URL-taking console helpers and /api/config are closed', async () => {
    const cookie = await signCookie();
    expect(
      (await app.request('/api/console/discover-stores?url=http://x', { headers: { cookie } }))
        .status
    ).toBe(403);
    expect((await app.request('/api/config', { headers: { cookie } })).status).toBe(404);
  });
  test('GET /api/stores returns only stores and never the token', async () => {
    globalThis.fetch = (async () =>
      Response.json({ stores: [{ id: 's1', name: 'csops' }] })) as unknown as typeof fetch;
    const res = await app.request('/api/stores', { headers: { cookie: await signCookie() } });
    const text = await res.text();
    expect(text).toContain('csops');
    expect(text).not.toContain('env-token');
  });
});

describe('one role per user through the proxy', () => {
  const write = async (writes: unknown[], deletes: unknown[] = [], roles: string[] = []) => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push(String(url).split('/').pop() as string);
      if (String(url).endsWith('/read')) {
        return Response.json({
          tuples: roles.map((r) => ({
            key: { user: 'user:u1', relation: 'assignee', object: `role:${r}` },
          })),
        });
      }
      return Response.json({ echo: init?.body ? 'ok' : '' });
    }) as typeof fetch;
    const res = await app.request('/api/openfga/stores/s1/write', {
      method: 'POST',
      headers: { cookie: await signCookie(), 'x-openfga-store-id': 's1' },
      body: JSON.stringify({
        writes: { tuple_keys: writes },
        ...(deletes.length ? { deletes: { tuple_keys: deletes } } : {}),
      }),
    });
    return { res, calls };
  };
  const m = (role: string) => ({ user: 'user:u1', relation: 'assignee', object: `role:${role}` });

  test('409 ONE_ROLE_VIOLATION and nothing is written', async () => {
    const { res, calls } = await write([m('B')], [], ['A']);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ONE_ROLE_VIOLATION');
    expect(calls).toEqual(['read']);
  });
  test('moving a role in one request passes', async () => {
    const { res, calls } = await write([m('B')], [m('A')], ['A']);
    expect(res.status).toBe(200);
    expect(calls).toEqual(['read', 'write']);
  });
  test('bulk request with one violating row is rejected as a whole', async () => {
    const { res } = await write(
      [{ user: 'user:u2', relation: 'can_view', object: 'module:m' }, m('B')],
      [],
      ['A']
    );
    expect(res.status).toBe(409);
  });
});

describe('oidc helpers', () => {
  const ok = {
    iss: 'https://idp.test/application/o/app',
    aud: 'client-1',
    exp: 9_999_999_999,
    nonce: 'n',
    sub: 's',
  };
  test('validateClaims accepts good claims and rejects each bad field', () => {
    expect(() => validateClaims(ok, 'n')).not.toThrow();
    expect(() => validateClaims({ ...ok, iss: 'https://other' }, 'n')).toThrow('issuer');
    expect(() => validateClaims({ ...ok, aud: 'x' }, 'n')).toThrow('audience');
    expect(() => validateClaims({ ...ok, exp: 1 }, 'n')).toThrow('expired');
    expect(() => validateClaims(ok, 'other')).toThrow('nonce');
  });
  test('safeReturnTo blocks open redirects', () => {
    expect(safeReturnTo('/stores')).toBe('/stores');
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil', undefined]) {
      expect(safeReturnTo(bad)).toBe('/');
    }
  });
  test('emailAllowed with no allowlist accepts everyone', () => {
    expect(emailAllowed('a@b.c')).toBe(true);
  });
});
