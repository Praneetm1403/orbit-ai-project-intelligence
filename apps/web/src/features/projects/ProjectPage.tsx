import { lazy, Suspense, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { can, taskResponseSchema, TASK_STATUSES, type Task } from '@orbit/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Alert, Badge, Button, Spinner } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useWorkspace, useWorkspaceSlug } from '../workspaces/useWorkspace';
import { ActivityFeed } from './ActivityFeed';
import {
  formatDate,
  priorityLabel,
  priorityTone,
  projectStatusLabel,
  projectStatusTone,
  taskStatusLabel,
  taskStatusTone,
} from './labels';
import { ProjectFormModal } from './ProjectFormModal';
import { projectKeys, projectPath, useProject, useTasks } from './queries';
import { TaskEditor } from './TaskEditor';

/** Loaded only when the Graph tab is opened: React Flow is most of the bundle's weight. */
const GraphView = lazy(() => import('./GraphView').then((m) => ({ default: m.GraphView })));

type View = 'board' | 'table' | 'graph' | 'activity';
const VIEWS: { id: View; label: string }[] = [
  { id: 'board', label: 'Board' },
  { id: 'table', label: 'Table' },
  { id: 'graph', label: 'Graph' },
  { id: 'activity', label: 'Activity' },
];

function QuickAddTask({ slug, projectId }: { slug: string; projectId: string }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const add = useMutation({
    mutationFn: (t: string) =>
      api.post(`${projectPath(slug, projectId)}/tasks`, { title: t }, taskResponseSchema),
    onSuccess: async () => {
      setTitle('');
      // Prefix match: refreshes the project, its tasks, its activity and the project list.
      await queryClient.invalidateQueries({ queryKey: projectKeys.all(slug) });
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (title.trim()) add.mutate(title);
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2">
      <label htmlFor="quick-add" className="sr-only">
        New task title
      </label>
      <input
        id="quick-add"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Add a task…"
        maxLength={200}
        className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/40"
      />
      <Button type="submit" disabled={add.isPending || !title.trim()}>
        Add task
      </Button>
      {add.isError ? <p className="w-full text-sm text-danger">{errorMessage(add.error)}</p> : null}
    </form>
  );
}

function TaskCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-lg border border-border bg-surface p-3 text-left text-sm shadow-sm hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-accent"
    >
      <div className="font-medium">
        {task.isMilestone ? <span aria-label="Milestone">◆ </span> : null}
        {task.title}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <Badge tone={priorityTone[task.priority]}>{priorityLabel[task.priority]}</Badge>
        {task.dueDate ? <span>Due {formatDate(task.dueDate)}</span> : null}
        {task.assignee ? <span>· {task.assignee.name}</span> : null}
      </div>
      {task.status === 'BLOCKED' && task.blockedReason ? (
        <p className="mt-1.5 text-xs text-danger">Blocked: {task.blockedReason}</p>
      ) : null}
    </button>
  );
}

function Board({ tasks, onOpen }: { tasks: Task[]; onOpen: (t: Task) => void }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {TASK_STATUSES.map((status) => {
        const column = tasks.filter((t) => t.status === status);
        return (
          <section
            key={status}
            aria-label={taskStatusLabel[status]}
            className="rounded-xl bg-canvas p-3"
          >
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              {taskStatusLabel[status]}
              <span className="text-muted">{column.length}</span>
            </h2>
            <div className="space-y-2">
              {column.map((t) => (
                <TaskCard key={t.id} task={t} onOpen={() => onOpen(t)} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Table({ tasks, onOpen }: { tasks: Task[]; onOpen: (t: Task) => void }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">Task</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2 font-medium">Priority</th>
            <th className="px-4 py-2 font-medium">Assignee</th>
            <th className="px-4 py-2 font-medium">Due</th>
            <th className="px-4 py-2 text-right font-medium">Estimate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {tasks.map((t) => (
            <tr key={t.id}>
              <td className="px-4 py-2">
                <button
                  type="button"
                  onClick={() => onOpen(t)}
                  className="text-left font-medium hover:text-accent hover:underline"
                >
                  {t.isMilestone ? '◆ ' : ''}
                  {t.title}
                </button>
              </td>
              <td className="px-4 py-2">
                <Badge tone={taskStatusTone[t.status]}>{taskStatusLabel[t.status]}</Badge>
              </td>
              <td className="px-4 py-2">{priorityLabel[t.priority]}</td>
              <td className="px-4 py-2">
                {t.assignee?.name ?? <span className="text-muted">—</span>}
              </td>
              <td className="px-4 py-2">{formatDate(t.dueDate)}</td>
              <td className="px-4 py-2 text-right">
                {t.estimatedDays === null ? (
                  <span className="text-muted">?</span>
                ) : (
                  `${t.estimatedDays}d`
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProjectPage() {
  const slug = useWorkspaceSlug();
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view: View = VIEWS.some((v) => v.id === params.get('view'))
    ? (params.get('view') as View)
    : 'board';

  const { data: workspace } = useWorkspace();
  const project = useProject(slug, projectId);
  const tasks = useTasks(slug, projectId);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const remove = useMutation({
    mutationFn: () => api.send('DELETE', projectPath(slug, projectId)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectKeys.all(slug) });
      void navigate(`/w/${slug}`, { replace: true });
    },
  });

  if (!workspace || project.isPending) return <Spinner label="Loading project" />;
  if (project.isError) {
    const missing = project.error instanceof ApiError && project.error.status === 404;
    return (
      <div className="max-w-md">
        <h1 className="text-xl font-semibold">
          {missing ? 'Project not found' : 'Could not load project'}
        </h1>
        <p className="mt-2 text-muted">
          {missing ? 'It may have been deleted.' : errorMessage(project.error)}
        </p>
        <Link to={`/w/${slug}`} className="mt-4 inline-block text-accent hover:underline">
          Back to projects
        </Link>
      </div>
    );
  }

  const p = project.data;
  const canWrite = can(workspace.role, 'project.write');
  const canDelete = can(workspace.role, 'project.delete');
  const openTask = tasks.data?.find((t) => t.id === openTaskId);

  return (
    <div className="space-y-6">
      <div>
        <Link to={`/w/${slug}`} className="text-sm text-muted hover:text-ink">
          ← Projects
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
              <Badge tone={projectStatusTone[p.status]}>{projectStatusLabel[p.status]}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">
              {formatDate(p.startDate)} → {formatDate(p.targetDate)} · {p.taskCounts.done} of{' '}
              {p.taskCounts.total} tasks done
            </p>
            {p.description ? <p className="mt-2 max-w-prose text-sm">{p.description}</p> : null}
          </div>
          <div className="flex gap-2">
            {canWrite ? (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit
              </Button>
            ) : null}
            {canDelete ? (
              <Button variant="danger" onClick={() => setDeleting(true)}>
                Delete
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Project view"
          className="flex gap-1 rounded-lg bg-canvas p-1"
        >
          {VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              type="button"
              aria-selected={view === v.id}
              onClick={() => setParams(v.id === 'board' ? {} : { view: v.id }, { replace: true })}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === v.id ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {canWrite && view !== 'activity' ? <QuickAddTask slug={slug} projectId={projectId} /> : null}

      {view === 'activity' ? (
        <ActivityFeed slug={slug} projectId={projectId} />
      ) : view === 'graph' ? (
        <Suspense fallback={<Spinner label="Loading graph" />}>
          <GraphView
            slug={slug}
            projectId={projectId}
            canWrite={canWrite}
            onOpenTask={setOpenTaskId}
          />
        </Suspense>
      ) : tasks.isPending ? (
        <Spinner label="Loading tasks" />
      ) : tasks.isError ? (
        <Alert>{errorMessage(tasks.error)}</Alert>
      ) : tasks.data.length === 0 ? (
        <p className="text-sm text-muted">
          No tasks yet.{canWrite ? ' Add the first one above.' : ''}
        </p>
      ) : view === 'board' ? (
        <Board tasks={tasks.data} onOpen={(t) => setOpenTaskId(t.id)} />
      ) : (
        <Table tasks={tasks.data} onOpen={(t) => setOpenTaskId(t.id)} />
      )}

      {openTask ? (
        <TaskEditor
          key={openTask.id}
          slug={slug}
          projectId={projectId}
          task={openTask}
          canWrite={canWrite}
          onClose={() => setOpenTaskId(null)}
        />
      ) : null}

      {editing ? (
        <ProjectFormModal
          slug={slug}
          project={p}
          open
          onClose={() => {
            setEditing(false);
            void queryClient.invalidateQueries({ queryKey: projectKeys.one(slug, projectId) });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting}
        title={`Delete “${p.name}”?`}
        confirmLabel="Delete project"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setDeleting(false)}
      >
        <p>
          This permanently deletes the project and its {p.taskCounts.total} task
          {p.taskCounts.total === 1 ? '' : 's'}. This can’t be undone.
        </p>
        {remove.isError ? <p className="mt-2 text-danger">{errorMessage(remove.error)}</p> : null}
      </ConfirmDialog>
    </div>
  );
}
