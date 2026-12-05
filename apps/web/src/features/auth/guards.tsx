import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Alert, Spinner } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { returnPath, useMe } from './session';

function FullPage({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center px-4">{children}</div>;
}

/**
 * Wraps pages that need a signed-in user. This only decides what to RENDER — the API
 * independently rejects unauthenticated requests, so skipping this guard reveals nothing.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) {
    return (
      <FullPage>
        <Spinner />
      </FullPage>
    );
  }
  if (me.isError) {
    return (
      <FullPage>
        <Alert>{errorMessage(me.error)}</Alert>
      </FullPage>
    );
  }
  if (!me.data) {
    const from = location.pathname + location.search;
    return <Navigate to="/login" replace state={{ from }} />;
  }
  return <>{children}</>;
}

/**
 * Sign-in and registration pages: send already-signed-in users onward, back to the page they
 * were on if their session had expired there.
 */
export function RedirectIfAuthed({ children }: { children: ReactNode }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) {
    return (
      <FullPage>
        <Spinner />
      </FullPage>
    );
  }
  if (me.data) return <Navigate to={returnPath(location.state)} replace />;
  return <>{children}</>;
}

/**
 * "/": signed-out visitors see `signedOut` (the landing page); signed-in users go to their
 * first workspace, or onboarding if they have none yet.
 */
export function HomeRedirect({ signedOut }: { signedOut: ReactNode }) {
  const me = useMe();
  if (me.isPending) {
    return (
      <FullPage>
        <Spinner />
      </FullPage>
    );
  }
  if (!me.data) return <>{signedOut}</>;
  const first = me.data.workspaces[0];
  return <Navigate to={first ? `/w/${first.slug}` : '/onboarding'} replace />;
}
