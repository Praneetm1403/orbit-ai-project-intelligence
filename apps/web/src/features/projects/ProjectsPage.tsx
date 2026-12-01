import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { can } from '@orbit/shared';
import {
  Alert,
  Badge,
  Button,
  buttonClass,
  EmptyState,
  PageHeader,
  ProgressRing,
  Spinner,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useWorkspace, useWorkspaceSlug } from '../workspaces/useWorkspace';
import { formatDate, projectStatusLabel, projectStatusTone } from './labels';
import { ProjectFormModal } from './ProjectFormModal';
import { useProjects } from './queries';
import { useAiStatus } from '../planner/queries';

/** Workspace home: every project, with progress. */
export function ProjectsPage() {
  const slug = useWorkspaceSlug();
  const navigate = useNavigate();
  const { data: workspace } = useWorkspace();
  const projects = useProjects(slug);
  const [creating, setCreating] = useState(false);
  const ai = useAiStatus(slug);

  if (!workspace) return null;
  const canWrite = can(workspace.role, 'project.write');
  const canPlan = can(workspace.role, 'plan.generate') && ai.data?.enabled === true;
  const planButton = canPlan ? (
    <Link to="plan" className={buttonClass('secondary')}>
      <svg viewBox="0 0 16 16" className="size-4 text-accent-2" aria-hidden="true">
        <path
          d="M8 1.5l1.6 4.2 4.4.3-3.4 2.8 1.1 4.3L8 10.7l-3.7 2.4 1.1-4.3L2 6l4.4-.3z"
          fill="currentColor"
        />
      </svg>
      Plan with AI
    </Link>
  ) : null;

  return (
    <div>
      <PageHeader
        eyebrow={workspace.name}
        title="Projects"
        subtitle="Everything in motion in this workspace."
        actions={
          canWrite ? (
            <>
              {planButton}
              <Button onClick={() => setCreating(true)}>
                <span aria-hidden className="text-base leading-none">
                  +
                </span>
                New project
              </Button>
            </>
          ) : null
        }
      />

      <div className="mt-8">
        {projects.isPending ? (
          <Spinner label="Loading projects" />
        ) : projects.isError ? (
          <Alert>{errorMessage(projects.error)}</Alert>
        ) : projects.data.length === 0 ? (
          <EmptyState
            title="No projects yet"
            action={
              canWrite ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {planButton}
                  <Button onClick={() => setCreating(true)}>Create a project</Button>
                </div>
              ) : null
            }
          >
            {canWrite
              ? canPlan
                ? 'Describe a project and let AI draft the tasks, or create one and add tasks yourself.'
                : 'Create a project, then add its tasks and how they depend on each other.'
              : 'Nothing here yet. You have read-only access to this workspace.'}
          </EmptyState>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {projects.data.map((p, i) => {
              const pct = p.taskCounts.total
                ? Math.round((p.taskCounts.done / p.taskCounts.total) * 100)
                : 0;
              return (
                <li
                  key={p.id}
                  className="animate-rise"
                  style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                >
                  <Link
                    to={`projects/${p.id}`}
                    className="glass group flex h-full flex-col rounded-2xl p-5 transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-1 hover:border-accent/50 hover:shadow-[0_18px_40px_-20px_var(--color-accent)] focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-lg leading-snug font-semibold transition-colors group-hover:text-accent">
                        {p.name}
                      </h2>
                      <Badge tone={projectStatusTone[p.status]}>
                        {projectStatusLabel[p.status]}
                      </Badge>
                    </div>
                    {p.description ? (
                      <p className="mt-1.5 line-clamp-2 text-sm text-muted">{p.description}</p>
                    ) : null}
                    <div className="mt-auto flex items-center gap-3 pt-6">
                      <ProgressRing value={pct} label="Tasks done" />
                      <div className="min-w-0 text-xs text-muted">
                        <p className="text-sm font-medium text-ink">
                          {p.taskCounts.done} of {p.taskCounts.total} tasks done
                        </p>
                        <p className="mt-0.5">
                          {p.targetDate ? `Target ${formatDate(p.targetDate)}` : 'No target date'}
                        </p>
                      </div>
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
