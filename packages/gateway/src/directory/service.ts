/** Read-only view of the csops-portal user directory. Only these columns ever leave the gateway. */
export interface DirectoryUser {
  user_id: string;
  full_name: string;
  email: string;
  user_status: string;
  /** `user_role.role_code` of `users.user_role_id`, used only to flag drift against OpenFGA. */
  role_code: string | null;
}

export interface DirectoryDb {
  byIds(ids: string[]): Promise<DirectoryUser[]>;
  search(q: string, limit: number): Promise<DirectoryUser[]>;
}

export const MAX_IDS = 200;
const MAX_LIMIT = 20;
export const MIN_QUERY = 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: string) => UUID.test(v);

/** `postgresql+asyncpg://` (SQLAlchemy) -> `postgresql://` (Bun.SQL). */
export function normalizeDatabaseUrl(url: string): string {
  return url.replace(/^postgres(ql)?\+\w+:\/\//, 'postgresql://');
}

/** Escape LIKE wildcards so user input matches literally. */
export const escapeLike = (q: string) => q.replace(/[\\%_]/g, (m) => `\\${m}`);

interface Entry {
  user: DirectoryUser | null;
  at: number;
}

export class Directory {
  private cache = new Map<string, Entry>();

  constructor(
    private db: DirectoryDb,
    private ttlMs = 60_000,
    private now: () => number = Date.now
  ) {}

  async byIds(ids: string[]): Promise<{ users: DirectoryUser[]; missing: string[] }> {
    const unique = [...new Set(ids.map((i) => i.toLowerCase()))];
    const stale = unique.filter((id) => {
      const hit = this.cache.get(id);
      return !hit || this.now() - hit.at > this.ttlMs;
    });
    if (stale.length > 0) {
      const rows = await this.db.byIds(stale);
      const found = new Map(rows.map((r) => [r.user_id.toLowerCase(), r]));
      for (const id of stale) this.cache.set(id, { user: found.get(id) ?? null, at: this.now() });
    }
    const users: DirectoryUser[] = [];
    const missing: string[] = [];
    for (const id of unique) {
      const user = this.cache.get(id)?.user;
      if (user) users.push(user);
      else missing.push(id);
    }
    return { users, missing };
  }

  search(q: string, limit: number) {
    return this.db.search(q, Math.min(limit, MAX_LIMIT));
  }
}
