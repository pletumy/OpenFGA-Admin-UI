import { describe, expect, test } from 'bun:test';
import { createDirectoryRoutes } from './routes';
import { type DirectoryDb, type DirectoryUser, escapeLike, normalizeDatabaseUrl } from './service';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const user = (id: string, name: string): DirectoryUser => ({
  user_id: id,
  full_name: name,
  email: `${name.toLowerCase()}@x.io`,
  user_status: 'active',
  role_code: null,
});

function fakeDb() {
  const calls: string[] = [];
  const db: DirectoryDb = {
    async byIds(ids) {
      calls.push(`ids:${ids.length}`);
      return ids.includes(U1) ? [user(U1, 'Ann')] : [];
    },
    async search(q, limit) {
      calls.push(`q:${q}:${limit}`);
      return [user(U1, 'Ann')];
    },
  };
  return { db, calls };
}

describe('directory routes', () => {
  test('byIds returns users and the unknown ids as missing', async () => {
    const app = createDirectoryRoutes(fakeDb().db);
    const res = await app.request(`/users?ids=${U1},${U2}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { users: DirectoryUser[]; missing: string[] };
    expect(Object.keys(body.users[0]).sort()).toEqual([
      'email',
      'full_name',
      'role_code',
      'user_id',
      'user_status',
    ]);
    expect(body.missing).toEqual([U2]);
  });
  test('second lookup is served from cache', async () => {
    const { db, calls } = fakeDb();
    const app = createDirectoryRoutes(db);
    await app.request(`/users?ids=${U1}`);
    await app.request(`/users?ids=${U1}`);
    expect(calls).toEqual(['ids:1']);
  });
  test('rejects non-uuid ids and too short queries', async () => {
    const app = createDirectoryRoutes(fakeDb().db);
    expect((await app.request('/users?ids=abc')).status).toBe(400);
    expect((await app.request('/users?q=n')).status).toBe(400);
    expect((await app.request('/users')).status).toBe(400);
  });
  test('search caps the limit at 20', async () => {
    const { db, calls } = fakeDb();
    await createDirectoryRoutes(db).request('/users?q=ann&limit=500');
    expect(calls).toEqual(['q:ann:20']);
  });
  test('503 when the database is not configured, 502 and no leak when it fails', async () => {
    expect((await createDirectoryRoutes(null).request(`/users?ids=${U1}`)).status).toBe(503);
    const broken: DirectoryDb = {
      byIds: async () => {
        throw new Error('postgresql://u:secret@host/db refused');
      },
      search: async () => [],
    };
    const res = await createDirectoryRoutes(broken).request(`/users?ids=${U1}`);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('secret');
  });
});

test('helpers', () => {
  expect(normalizeDatabaseUrl('postgresql+asyncpg://a:b@h:1/d')).toBe('postgresql://a:b@h:1/d');
  expect(escapeLike('50%_a\\')).toBe('50\\%\\_a\\\\');
});
