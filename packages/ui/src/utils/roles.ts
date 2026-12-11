import type { AuthorizationModel, TupleKey } from '@openfga-admin/shared';
import { type ReadPage, scanTuples } from './tuples';

export const ROLE_TYPE = 'role';
export const MODULE_TYPE = 'module';
export const ASSIGNEE = 'assignee';
/** Pseudo role of the `user:*` row: the default for every user. */
export const EVERYONE = '*';

const ROLE_CODE = /^[A-Za-z0-9_-]+$/;
export const WRITE_LIMIT = 100;

/** `module:portal` + `can_view` -> `module:portal#can_view` */
export const permKey = (object: string, relation: string) => `${object}#${relation}`;

export function splitPermKey(key: string): { object: string; relation: string } {
  const idx = key.lastIndexOf('#');
  return { object: key.slice(0, idx), relation: key.slice(idx + 1) };
}

const subjectOfRole = (code: string) =>
  code === EVERYONE ? 'user:*' : `${ROLE_TYPE}:${code}#${ASSIGNEE}`;

/** `role:CS#assignee` -> `CS`, `user:*` -> EVERYONE, anything else -> undefined. */
export function roleOfSubject(subject: string): string | undefined {
  if (subject === 'user:*') return EVERYONE;
  const prefix = `${ROLE_TYPE}:`;
  const suffix = `#${ASSIGNEE}`;
  if (subject.startsWith(prefix) && subject.endsWith(suffix)) {
    return subject.slice(prefix.length, subject.length - suffix.length);
  }
  return undefined;
}

export const moduleId = (object: string) => object.slice(`${MODULE_TYPE}:`.length);

/** role code -> set of `module:x#relation` held by `role:code#assignee` (or `user:*`). */
export function matrixFromTuples(tuples: TupleKey[]): Map<string, Set<string>> {
  const matrix = new Map<string, Set<string>>();
  for (const { user, relation, object } of tuples) {
    if (!object.startsWith(`${MODULE_TYPE}:`)) continue;
    const role = roleOfSubject(user);
    if (role === undefined) continue;
    const set = matrix.get(role) ?? new Set<string>();
    set.add(permKey(object, relation));
    matrix.set(role, set);
  }
  return matrix;
}

/** Relations of the module type a role can hold, and the ones `user:*` can hold. */
export function supportedRelations(model: AuthorizationModel | undefined): {
  role: string[];
  wildcard: string[];
} {
  const def = model?.type_definitions?.find((d) => d.type === MODULE_TYPE);
  const role: string[] = [];
  const wildcard: string[] = [];
  for (const [relation, meta] of Object.entries(def?.metadata?.relations ?? {})) {
    const refs = meta.directly_related_user_types ?? [];
    if (refs.some((r) => r.type === ROLE_TYPE && r.relation === ASSIGNEE)) role.push(relation);
    if (refs.some((r) => r.type === 'user' && r.wildcard)) wildcard.push(relation);
  }
  return { role, wildcard };
}

export function diffPerms(before: Set<string>, after: Set<string>) {
  return {
    added: [...after].filter((p) => !before.has(p)).sort(),
    removed: [...before].filter((p) => !after.has(p)).sort(),
  };
}

export function permsToTuples(roleCode: string, keys: string[]): TupleKey[] {
  const user = subjectOfRole(roleCode);
  return keys.map((key) => ({ user, ...splitPermKey(key) }));
}

export function memberTuple(roleCode: string, user: string): TupleKey {
  return { user, relation: ASSIGNEE, object: `${ROLE_TYPE}:${roleCode}` };
}

export function validateRoleCode(code: string, existing: string[]): string | undefined {
  if (!code) return 'Role code is required';
  if (!ROLE_CODE.test(code)) return 'Use letters, digits, "_" or "-"';
  if (existing.some((c) => c.toLowerCase() === code.toLowerCase())) return 'Role already exists';
  return undefined;
}

/** Distinct ids of one object type seen in a changes feed (deleted ones included). */
export function objectIdsFromChanges(
  changes: { tuple_key: { object: string } }[],
  type: string
): string[] {
  const prefix = `${type}:`;
  const ids = new Set<string>();
  for (const { tuple_key } of changes) {
    if (tuple_key.object.startsWith(prefix)) ids.add(tuple_key.object.slice(prefix.length));
  }
  return [...ids];
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** `can_view_all` -> `View all`, `revenue_plans` -> `Revenue plans`. */
export function humanize(name: string): string {
  const text = name.replace(/^can_/, '').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Every stored tuple of one object (`role:CS`), or of a type for one user (`role:` + user). */
export async function scanTupleKeys(
  readPage: (body: Record<string, unknown>) => Promise<ReadPage>,
  type: string,
  objectId?: string,
  user?: string
): Promise<TupleKey[]> {
  const res = await scanTuples(
    readPage,
    { type, objectId, user },
    { target: Number.POSITIVE_INFINITY, maxScan: 10000 }
  );
  return res.tuples.map((t) => t.key);
}

/** Users that hold more than one role (data written before the one-role rule existed). */
export function usersWithManyRoles(members: Map<string, string[]>): Map<string, string[]> {
  const roles = new Map<string, string[]>();
  for (const [role, users] of members) {
    for (const user of new Set(users)) roles.set(user, [...(roles.get(user) ?? []), role]);
  }
  return new Map([...roles].filter(([, r]) => r.length > 1));
}
