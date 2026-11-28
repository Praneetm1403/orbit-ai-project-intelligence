import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { RoleBadge, Spinner, Button } from '../../components/ui';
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
        `rounded-md px-3 py-1.5 text-sm font-medium ${isActive || alsoActive ? 'bg-canvas text-ink' : 'text-muted hover:text-ink'}`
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
        className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm font-medium focus:outline-2 focus:outline-accent"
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
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link to="/" className="text-sm font-semibold tracking-wide text-accent">
            Orbit
          </Link>
          <WorkspaceSwitcher />
          <nav aria-label="Workspace" className="flex gap-1">
            <NavItem to={`/w/${slug}`} activeAlso="/projects/">
              Projects
            </NavItem>
            <NavItem to={`/w/${slug}/members`}>Members</NavItem>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {workspace.data ? <RoleBadge role={workspace.data.role} /> : null}
            <span className="hidden text-sm text-muted sm:inline">{me.data?.user.name}</span>
            <Button variant="ghost" onClick={() => logout.mutate()} disabled={logout.isPending}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8">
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
      </div>
    </div>
  );
}
