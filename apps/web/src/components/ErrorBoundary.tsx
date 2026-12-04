import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { OrbitSystem } from './Logo';
import { Button, buttonClass } from './ui';

/**
 * After a release, a browser that still has the old page open asks for code files that no
 * longer exist. That is not a bug in the page, and reloading fixes it.
 */
export function isStaleBuildError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
      error.message,
    )
  );
}

type Props = { children: ReactNode; resetKey: string };
type State = { error: Error | null };

/**
 * Catches errors thrown while rendering, so one broken screen shows a way out instead of a
 * blank page. It resets when the user navigates elsewhere. (Errors from API calls don't
 * reach it: screens show those themselves.)
 */
class Boundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // The browser console is the only log a browser has; the server never sees this.
    // eslint-disable-next-line no-console -- deliberate: the one place the web app logs
    console.error('Orbit crashed while rendering', error, info.componentStack);
  }

  override componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleBuildError(error);
    return (
      <main
        role="alert"
        className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-4 text-center"
      >
        <OrbitSystem className="w-48 opacity-70" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">
          {stale ? 'Orbit has been updated' : 'Something went wrong'}
        </h1>
        <p className="mt-2 text-muted">
          {stale
            ? 'A new version is available. Reload to continue where you were.'
            : 'This screen hit an unexpected error. Anything you already saved is safe.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
          {stale ? null : (
            <a href="/" className={buttonClass('secondary')}>
              Go to home
            </a>
          )}
        </div>
      </main>
    );
  }
}

export function ErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}
