import { MutationCache, QueryCache, QueryClient, type QueryKey } from '@tanstack/react-query';
import { ApiError } from './api';

/** Same as `meQueryKey` in features/auth/session.ts (kept here to avoid an import cycle). */
const ME: QueryKey = ['auth', 'me'];

/**
 * The app's single QueryClient.
 *
 * Session expiry: when any request answers 401 UNAUTHENTICATED (the session expired, or was
 * signed out in another tab), the cached "me" becomes null. Every signed-in page sits inside
 * `RequireAuth`, which then sends the user to the sign-in page and remembers where they were.
 * Without this, each page would show its own "not signed in" error.
 */
export function createQueryClient(): QueryClient {
  const onError = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') {
      client.setQueryData(ME, null);
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (err, query) => {
        if (query.queryHash !== JSON.stringify(ME)) onError(err);
      },
    }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        // Retrying can't fix a 4xx (not signed in, forbidden, not found); it only delays the
        // message. Network errors and 5xx get one more try.
        retry: (failures, err) =>
          failures < 1 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
      },
    },
  });
  return client;
}
