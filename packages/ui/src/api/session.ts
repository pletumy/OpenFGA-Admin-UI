import { useQuery } from '@tanstack/react-query';

const GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL || '';

interface SessionInfo {
  user: { sub: string; email: string; name: string } | null;
  authEnabled: boolean;
  openfga: { mode: 'env' | 'manual' };
}

/** Error from the gateway; `code` / `details` carry the structured part (e.g. ONE_ROLE_VIOLATION). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let redirecting = false;

/** Session expired or missing: send the browser through the Authentik login once. */
function redirectToLogin() {
  if (redirecting) return;
  redirecting = true;
  const here = window.location.pathname + window.location.search;
  const returnTo =
    here === '/' || here.startsWith('/connect') ? '' : `?returnTo=${encodeURIComponent(here)}`;
  window.location.assign(`${GATEWAY_URL}/api/auth/login${returnTo}`);
}

/** Turns a failed gateway response into an ApiError (and handles 401). */
export async function toApiError(response: Response): Promise<ApiError> {
  if (response.status === 401) redirectToLogin();
  const body = await response.json().catch(() => ({}));
  const err = body?.error ?? {};
  return new ApiError(
    body?.message || err.message || `HTTP ${response.status}`,
    response.status,
    err.code,
    err.details
  );
}

async function fetchSession(): Promise<SessionInfo> {
  const response = await fetch(`${GATEWAY_URL}/api/auth/me`);
  if (response.status === 401) {
    redirectToLogin();
    return new Promise<never>(() => {}); // page is navigating away
  }
  if (!response.ok) throw await toApiError(response);
  return response.json();
}

export function useSession() {
  return useQuery({
    queryKey: ['session'],
    queryFn: fetchSession,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export async function signOut() {
  const response = await fetch(`${GATEWAY_URL}/api/auth/logout`, { method: 'POST' });
  const { endSessionUrl } = (await response.json().catch(() => ({}))) as {
    endSessionUrl?: string | null;
  };
  window.location.assign(endSessionUrl || '/');
}

export interface OpenfgaStore {
  id: string;
  name: string;
  created_at?: string;
}

export function useEnvStores(enabled: boolean) {
  return useQuery({
    queryKey: ['env-stores'],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const response = await fetch(`${GATEWAY_URL}/api/stores`);
      if (!response.ok) throw await toApiError(response);
      return ((await response.json()) as { stores: OpenfgaStore[] }).stores;
    },
  });
}
