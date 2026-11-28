import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { can } from '@orbit/shared';
import { Alert, Badge, Button, Card, Spinner } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useWorkspace, useWorkspaceSlug } from '../workspaces/useWorkspace';
import { formatDate, projectStatusLabel, projectStatusTone } from './labels';
import { ProjectFormModal } from './ProjectFormModal';
import { useProjects } from './queries';

/** Workspace home: every project, with progress. */
export function ProjectsPage() {
  const slug = useWorkspaceSlug();
  const navigate = useNavigate();
  const { data: workspace } = useWorkspace();
  const projects = useProjects(slug);
  const [creating, setCreating] = useState(false);

  if (!workspace) return null;
  const canWrite = can(workspace.role, 'project.write');

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
          <p className="text-sm text-muted">{workspace.name}</p>
        </div>
        {canWrite ? <Button onClick={() => setCreating(true)}>New project</Button> : null}
      </div>

      <div className="mt-6">
        {projects.isPending ? (
          <Spinner label="Loading projects" />
        ) : projects.isError ? (
          <Alert>{errorMessage(projects.error)}</Alert>
        ) : projects.data.length === 0 ? (
          <Card className="border-dashed">
            <h2 className="font-semibold">No projects yet</h2>
            <p className="mt-1 max-w-prose text-sm text-muted">
              {canWrite
                ? 'Create a project, then add its tasks.'
                : 'Nothing here yet. You have read-only access to this workspace.'}
            </p>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.data.map((p) => {
              const pct = p.taskCounts.total
                ? Math.round((p.taskCounts.done / p.taskCounts.total) * 100)
                : 0;
              return (
                <li key={p.id}>
                  <Link
                    to={`projects/${p.id}`}
                    className="block h-full rounded-xl border border-border bg-surface p-5 shadow-sm transition-colors hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-semibold">{p.name}</h2>
                      <Badge tone={projectStatusTone[p.status]}>
                        {projectStatusLabel[p.status]}
                      </Badge>
                    </div>
                    {p.description ? (
                      <p className="mt-1 line-clamp-2 text-sm text-muted">{p.description}</p>
                    ) : null}
                    <div className="mt-4 text-xs text-muted">
                      {p.taskCounts.done} of {p.taskCounts.total} tasks done
                      {p.targetDate ? ` · target ${formatDate(p.targetDate)}` : ''}
                    </div>
                    <div
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"
                      role="progressbar"
                      aria-label="Tasks done"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className="h-full bg-ok" style={{ width: `${pct}%` }} />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {creating ? (
        <ProjectFormModal
          slug={slug}
          open
          onClose={() => setCreating(false)}
          onSaved={(p) => void navigate(`projects/${p.id}`)}
        />
      ) : null}
    </div>
  );
}
