import type { TupleKey } from '@openfga-admin/shared';
import { useConnectionStore } from '@store/connectionStore';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ASSIGNEE,
  chunk,
  MODULE_TYPE,
  matrixFromTuples,
  objectIdsFromChanges,
  ROLE_TYPE,
  roleOfSubject,
  scanTupleKeys,
  WRITE_LIMIT,
} from '@utils/roles';
import { buildWriteBody } from '@utils/tuples';
import { apiFetch, useApiHeaders, useAuthorizationModel, useReadPage } from './openfga';

const MAX_CHANGE_PAGES = 100;
const CONCURRENCY = 8;

export interface RoleData {
  /** Role codes that hold at least one tuple. */
  roles: string[];
  /** Module ids seen in the store (`portal`, `revenue_plans`, ...). */
  modules: string[];
  /** role code (or `*`) -> `module:x#relation` */
  matrix: Map<string, Set<string>>;
  /** role code -> user ids (`user:<uuid>`) */
  members: Map<string, string[]>;
}

async function mapLimit<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (const group of chunk(items, CONCURRENCY)) out.push(...(await Promise.all(group.map(fn))));
  return out;
}

/**
 * Roles and modules are found through the changes feed of their type (a server side type
 * filter, the Read API has none), then every object is read for its current tuples.
 */
export function useRoleData() {
  const headers = useApiHeaders();
  const readPage = useReadPage();
  const { getActiveProfile } = useConnectionStore();
  const profile = getActiveProfile();
  const { data: model } = useAuthorizationModel();

  const hasTypes =
    !!model?.type_definitions?.some((t) => t.type === ROLE_TYPE) &&
    !!model.type_definitions.some((t) => t.type === MODULE_TYPE);

  const query = useQuery({
    queryKey: ['roles', profile?.storeId, model?.id],
    enabled: !!profile?.storeId && hasTypes,
    queryFn: async (): Promise<RoleData> => {
      const discover = async (type: string) => {
        const ids = new Set<string>();
        let token: string | undefined;
        for (let page = 0; page < MAX_CHANGE_PAGES; page++) {
          const qs = new URLSearchParams({ type, page_size: '100' });
          if (token) qs.set('continuation_token', token);
          const res = await apiFetch<{
            changes?: { tuple_key: { object: string } }[];
            continuation_token?: string;
          }>(`/api/openfga/stores/${profile?.storeId}/changes?${qs}`, { method: 'GET', headers });
          const changes = res.changes ?? [];
          for (const id of objectIdsFromChanges(changes, type)) ids.add(id);
          if (changes.length === 0 || !res.continuation_token || res.continuation_token === token) {
            break;
          }
          token = res.continuation_token;
        }
        return [...ids];
      };

      const [roleIds, moduleIds] = await Promise.all([discover(ROLE_TYPE), discover(MODULE_TYPE)]);

      const readObject = (type: string, id: string) => scanTupleKeys(readPage, type, id);
      const moduleTuples = (await mapLimit(moduleIds, (id) => readObject(MODULE_TYPE, id))).flat();
      const matrix = matrixFromTuples(moduleTuples);

      const codes = new Set(roleIds);
      for (const code of matrix.keys())
        if (roleOfSubject(`role:${code}#assignee`) && code !== '*') codes.add(code);
      const memberTuples = (await mapLimit([...codes], (id) => readObject(ROLE_TYPE, id))).flat();

      const members = new Map<string, string[]>();
      for (const t of memberTuples) {
        if (t.relation !== ASSIGNEE) continue;
        const code = t.object.slice(`${ROLE_TYPE}:`.length);
        members.set(code, [...(members.get(code) ?? []), t.user]);
      }

      const roles = [...codes].filter((c) => (matrix.get(c)?.size ?? 0) > 0 || members.has(c));
      return {
        roles: roles.sort((a, b) => a.localeCompare(b)),
        modules: moduleIds.sort((a, b) => a.localeCompare(b)),
        matrix,
        members,
      };
    },
  });

  return { ...query, hasTypes, modelLoaded: !!model };
}

/** Writes and deletes in as few requests as the API limit allows (one when it fits). */
export function useApplyTuples() {
  const queryClient = useQueryClient();
  const headers = useApiHeaders();
  const { getActiveProfile } = useConnectionStore();
  const profile = getActiveProfile();
  const { data: model } = useAuthorizationModel();

  return useMutation({
    mutationFn: async ({
      writes = [],
      deletes = [],
    }: {
      writes?: TupleKey[];
      deletes?: TupleKey[];
    }) => {
      const send = (step: { writes?: TupleKey[]; deletes?: TupleKey[] }) =>
        apiFetch<Record<string, never>>(`/api/openfga/stores/${profile?.storeId}/write`, {
          method: 'POST',
          headers,
          body: JSON.stringify(buildWriteBody(step, model?.id)),
        });
      if (writes.length + deletes.length <= WRITE_LIMIT) {
        if (writes.length + deletes.length > 0) await send({ writes, deletes });
        return;
      }
      for (const group of chunk(deletes, WRITE_LIMIT)) await send({ deletes: group });
      for (const group of chunk(writes, WRITE_LIMIT)) await send({ writes: group });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['roles', profile?.storeId] });
      queryClient.invalidateQueries({ queryKey: ['tuples', profile?.storeId] });
      queryClient.invalidateQueries({ queryKey: ['changes', profile?.storeId] });
    },
  });
}

/** Role codes a user already holds. */
export function useFindUserRoles() {
  const readPage = useReadPage();
  return async (user: string): Promise<string[]> => {
    const tuples = await scanTupleKeys(readPage, ROLE_TYPE, undefined, user);
    return tuples
      .filter((t) => t.relation === ASSIGNEE)
      .map((t) => t.object.slice(`${ROLE_TYPE}:`.length));
  };
}
