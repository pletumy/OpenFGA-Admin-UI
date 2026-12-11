import { config } from '../config';

export interface TupleKeyLike {
  user: string;
  relation: string;
  object: string;
}

export interface Violation {
  user: string;
  existingRoles: string[];
  requestedRole: string;
}

const tupleId = (t: TupleKeyLike) => `${t.user}|${t.relation}|${t.object}`;

/** `user:<id> assignee role:<CODE>` with a plain user subject (no wildcard, no userset). */
function isMembership(
  t: TupleKeyLike,
  roleType = config.roleType,
  relation = config.roleRelation
): boolean {
  return (
    t.relation === relation &&
    t.object.startsWith(`${roleType}:`) &&
    t.user.startsWith('user:') &&
    !t.user.includes('*') &&
    !t.user.includes('#')
  );
}

/** Distinct users that receive a role in this request. */
export function usersAddingRoles(writes: TupleKeyLike[], deletes: TupleKeyLike[]): string[] {
  const removed = new Set(deletes.map(tupleId));
  return [
    ...new Set(
      writes.filter((t) => isMembership(t) && !removed.has(tupleId(t))).map((t) => t.user)
    ),
  ];
}

/**
 * Pure rule: after the request a user may hold at most one role.
 * `existing` = role objects the user holds now (`role:CS`), per user.
 */
export function findViolations(
  writes: TupleKeyLike[],
  deletes: TupleKeyLike[],
  existing: Map<string, string[]>
): Violation[] {
  const removed = new Set(deletes.map(tupleId));
  const out: Violation[] = [];
  const byUser = new Map<string, string[]>();
  for (const t of writes) {
    if (isMembership(t)) byUser.set(t.user, [...(byUser.get(t.user) ?? []), t.object]);
  }
  for (const [user, requested] of byUser) {
    const final = new Set<string>();
    for (const object of existing.get(user) ?? []) {
      if (!removed.has(tupleId({ user, relation: config.roleRelation, object }))) final.add(object);
    }
    for (const object of requested) final.add(object);
    if (final.size > 1) {
      const wanted = requested.filter((o) => !(existing.get(user) ?? []).includes(o));
      out.push({
        user,
        existingRoles: [...final].filter((o) => !wanted.includes(o)).map(stripType),
        requestedRole: stripType(wanted[0] ?? requested[0] ?? ''),
      });
    }
  }
  return out;
}

const stripType = (object: string) => object.slice(object.indexOf(':') + 1);

// ---- per-user lock (single gateway instance) ----
const tails = new Map<string, Promise<void>>();

/** Serialises check-then-write per user. Keys are locked in sorted order to avoid deadlock. */
export async function lockUsers(users: string[]): Promise<() => void> {
  const releases: (() => void)[] = [];
  for (const user of [...users].sort()) {
    const prev = tails.get(user) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((r) => {
      release = r;
    });
    const tail = prev.then(() => next);
    tails.set(user, tail);
    await prev;
    releases.push(() => {
      release();
      if (tails.get(user) === tail) tails.delete(user);
    });
  }
  return () => {
    for (const r of releases) r();
  };
}

export interface ReadResult {
  tuples?: { key: TupleKeyLike }[];
  continuation_token?: string;
}

/** Roles a user holds in OpenFGA (`role:CS` objects), read with `{user, object: "role:"}`. */
export async function readUserRoles(
  read: (body: unknown) => Promise<ReadResult>,
  user: string
): Promise<string[]> {
  const roles: string[] = [];
  let token: string | undefined;
  for (let i = 0; i < 20; i++) {
    const res = await read({
      tuple_key: { user, object: `${config.roleType}:` },
      page_size: 100,
      ...(token ? { continuation_token: token } : {}),
    });
    for (const { key } of res.tuples ?? []) {
      if (key.relation === config.roleRelation) roles.push(key.object);
    }
    if (!res.continuation_token || res.continuation_token === token) break;
    token = res.continuation_token;
  }
  return roles;
}
