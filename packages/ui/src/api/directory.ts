import { useQuery } from '@tanstack/react-query';
import { createBatcher } from '@utils/batcher';
import { toApiError } from './session';

const GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL || '';

/** User of the csops-portal database as the gateway exposes it (read-only). */
export interface DirectoryUser {
  user_id: string;
  full_name: string;
  email: string;
  user_status: string;
  /** Role code stored in the app database, only used to flag drift against OpenFGA. */
  role_code: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `user:<uuid>` or `<uuid>` -> uuid, anything else (wildcard, userset, other type) -> undefined. */
export function uuidOfSubject(subject: string): string | undefined {
  const id = subject.startsWith('user:') ? subject.slice('user:'.length) : subject;
  return UUID.test(id) ? id.toLowerCase() : undefined;
}

const batcher = createBatcher<DirectoryUser>(async (ids) => {
  const response = await fetch(`${GATEWAY_URL}/api/directory/users?ids=${ids.join(',')}`);
  if (!response.ok) throw await toApiError(response);
  const data = (await response.json()) as { users: DirectoryUser[] };
  return new Map(data.users.map((u) => [u.user_id.toLowerCase(), u]));
});

/**
 * Resolves one user. Every cell on a page calls this; the batcher turns them into a single
 * request. `data === null` means the UUID is not in the app database; `isError` means the
 * directory could not be reached.
 */
export function useDirectoryUser(subject: string) {
  const id = uuidOfSubject(subject);
  return useQuery({
    queryKey: ['directory', id],
    enabled: !!id,
    queryFn: () => batcher.load(id as string),
    staleTime: 60_000,
    retry: false,
  });
}

export function useUserSearch(text: string) {
  const q = text.trim();
  return useQuery({
    queryKey: ['directory-search', q],
    enabled: q.length >= 2,
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const response = await fetch(
        `${GATEWAY_URL}/api/directory/users?q=${encodeURIComponent(q)}&limit=20`
      );
      if (!response.ok) throw await toApiError(response);
      return ((await response.json()) as { users: DirectoryUser[] }).users;
    },
  });
}
