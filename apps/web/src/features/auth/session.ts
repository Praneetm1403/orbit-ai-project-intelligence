import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { meResponseSchema, type MeResponse } from '@orbit/shared';
import { ApiError, api } from '../../lib/api';

export const meQueryKey = ['auth', 'me'] as const;

/**
 * Where to go after signing in: the page the user was sent away from (RequireAuth stores it
 * in the location state), or home. Only paths inside Orbit are accepted: "//evil.example"
 * or "https://…" would be an open redirect.
 */
export function returnPath(state: unknown): string {
  const from =
    typeof state === 'object' && state !== null && 'from' in state ? state.from : undefined;
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) return from;
  return '/';
}

/**
 * The signed-in user and their workspaces, or `null` when signed out.
 * A 401 is an expected answer ("not signed in"), not an error.
 */
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async (): Promise<MeResponse | null> => {
      try {
        return await api.get('/auth/me', meResponseSchema);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => api.send('POST', '/auth/logout'),
    onSettled: () => {
      // Drop every cached response: the next user on this browser must not see this one's data.
      queryClient.clear();
      void navigate('/login', { replace: true });
    },
  });
}
