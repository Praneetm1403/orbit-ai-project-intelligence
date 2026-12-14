import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Logo } from '../../components/Logo';
import { Avatar, Button, RoleBadge, Spinner } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api';
import { useLogout, useMe } from '../auth/session';
import { useWorkspace, useWorkspaceSlug } from './useWorkspace';

/**
 * `activeAlso`: extra path segment that also counts as this item, so "Projects" stays
 * highlighted on /w/acme/projects/<id> but not on /w/acme/members.
 */
function NavItem({
  to,
  children,
  activeAlso,
}: {
  to: string;
  children: string;
  activeAlso?: string;
}) {
  const { pathname } = useLocation();
  const alsoActive = activeAlso ? pathname.startsWith(`${to}${activeAlso}`) : false;
  return (
    <NavLink
      to={to}
      end={Boolean(activeAlso)}
      className={({ isActive }) =>
        `relative rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-200 ${isActive || alsoActive ? 'bg-accent/12 text-ink' : 'text-muted hover:bg-surface-2 hover:text-ink'}`
      }
    >
      {children}
    </NavLink>
  );
}

function WorkspaceSwitcher() {
  const me = useMe();
  const slug = useWorkspaceSlug();
  const navigate = useNavigate();
  const workspaces = me.data?.workspaces ?? [];
  return (
    <label className="flex items-center gap-2">
      <span className="sr-only">Workspace</span>
      <select
        value={slug}
        onChange={(e) => {
          const next = e.target.value;
          void navigate(next === '__new' ? '/onboarding' : `/w/${next}`);
        }}
        className="max-w-[8.5rem] truncate rounded-lg sm:max-w-[11rem] border border-border bg-surface-2/70 px-2.5 py-1.5 text-sm font-medium transition-colors hover:border-accent/50 focus:outline-2 focus:outline-accent"
      >
        {workspaces.some((w) => w.slug === slug) ? null : (
          <option value={slug} disabled>
            Select a workspace
          </option>
        )}
        {workspaces.map((w) => (
          <option key={w.id} value={w.slug}>
            {w.name}
          </option>
        ))}
        <option value="__new">+ Create or join…</option>
      </select>
    </label>
  );
}

export function WorkspaceLayout() {
  const slug = useWorkspaceSlug();
  const workspace = useWorkspace();
  const me = useMe();
  const logout = useLogout();

  return (
    <div className="min-h-screen">
      {/* First stop for keyboard users: jump past the header to the page itself. */}
      <a
        href="#main"
        className="sr-only rounded-lg bg-surface px-4 py-2 text-sm font-medium text-ink shadow-lg focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus-visible:outline-2 focus-visible:outline-accent"
      >
        Skip to content
      </a>
      <header className="glass top-0 z-20 border-x-0 border-t-0 sm:sticky">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-4 sm:px-6">
          <Link
            to="/"
            aria-label="Orbit home"
            className="rounded-lg focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Logo />
          </Link>
          <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
          <WorkspaceSwitcher />
          <nav
            aria-label="Workspace"
            className="order-last flex w-full gap-1 sm:order-none sm:w-auto"
          >
            <NavItem to={`/w/${slug}`} activeAlso="/projects/">
              Projects
            </NavItem>
            <NavItem to={`/w/${slug}/members`}>Members</NavItem>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {workspace.data ? (
              <span className="hidden sm:inline-flex">
                <RoleBadge role={workspace.data.role} />
              </span>
            ) : null}
            {me.data ? (
              <span className="hidden items-center gap-2 sm:inline-flex">
                <Avatar name={me.data.user.name} />
                <span className="text-sm text-muted">{me.data.user.name}</span>
              </span>
            ) : null}
            <Button variant="ghost" onClick={() => logout.mutate()} disabled={logout.isPending}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto max-w-6xl px-4 py-8 outline-none sm:px-6 sm:py-10"
      >
        {workspace.isPending ? (
          <Spinner label="Loading workspace" />
        ) : workspace.isError ? (
          <div className="max-w-md">
            <h1 className="text-xl font-semibold">
              {workspace.error instanceof ApiError && workspace.error.status === 404
                ? 'Workspace not found'
                : 'Could not load this workspace'}
            </h1>
            <p className="mt-2 text-muted">
              {workspace.error instanceof ApiError && workspace.error.status === 404
                ? 'It doesn’t exist, or you’re not a member of it.'
                : errorMessage(workspace.error)}
            </p>
            <Link to="/" className="mt-4 inline-block text-accent hover:underline">
              Go to your workspaces
            </Link>
          </div>
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  );
}
