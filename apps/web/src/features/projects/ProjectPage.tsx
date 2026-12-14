import { lazy, Suspense, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  can,
  taskResponseSchema,
  TASK_STATUSES,
  type RisksResponse,
  type ScheduledTask,
  type Task,
} from '@orbit/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  EmptyState,
  inputClass,
  ProgressRing,
  Spinner,
  StatusDot,
  TabPanel,
  Tabs,
} from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useWorkspace, useWorkspaceSlug } from '../workspaces/useWorkspace';
import { ActivityFeed } from './ActivityFeed';
import {
  describeSlack,
  formatDate,
  priorityLabel,
  priorityTone,
  projectStatusLabel,
  projectStatusTone,
  taskStatusLabel,
  taskStatusTone,
} from './labels';
import { ProjectFormModal } from './ProjectFormModal';
import { projectKeys, projectPath, useProject, useRisks, useTasks } from './queries';
import { ProposalsPanel } from '../insights/ProposalsPanel';
import { RisksPanel } from './RisksPanel';
import { TaskEditor } from './TaskEditor';

/** Loaded only when the Graph tab is opened: React Flow is most of the bundle's weight. */
const GraphView = lazy(() => import('./GraphView').then((m) => ({ default: m.GraphView })));

type View = 'board' | 'table' | 'graph' | 'risks' | 'proposals' | 'activity';
const VIEWS: { id: View; label: string }[] = [
  { id: 'board', label: 'Board' },
  { id: 'table', label: 'Table' },
  { id: 'graph', label: 'Graph' },
  { id: 'risks', label: 'Risks' },
  { id: 'proposals', label: 'Proposals' },
  { id: 'activity', label: 'Activity' },
];

/** Header item: the forecast finish and how many serious risks there are. */
function ForecastSummary({ risks, onShow }: { risks: RisksResponse; onShow: () => void }) {
  const s = risks.summary;
  const serious = (s.counts.CRITICAL ?? 0) + (s.counts.HIGH ?? 0);
  const slack = s.targetSlackDays;
  const tone =
    slack === null ? '' : slack < 0 ? 'text-danger' : slack <= 2 ? 'text-warn' : 'text-ok';
  return (
    <div>
      <dt className="text-xs text-muted">Forecast finish</dt>
      <dd className="flex flex-wrap items-center gap-x-2 font-medium">
        <span className={tone}>
          {s.projectedFinish ? formatDate(s.projectedFinish) : 'Unknown'}
        </span>
        {slack !== null ? (
          <span className={`text-xs ${tone}`}>({describeSlack(slack)})</span>
        ) : null}
        <button
          type="button"
          onClick={onShow}
          className="text-xs font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {serious > 0 ? `${serious} serious risk${serious === 1 ? '' : 's'}` : 'View risks'}
        </button>
      </dd>
    </div>
  );
}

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
    <form onSubmit={submit} className="glass flex flex-wrap gap-2 rounded-xl p-2">
      <label htmlFor="quick-add" className="sr-only">
        New task title
      </label>
      <input
        id="quick-add"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Add a task…"
        maxLength={200}
        className={`min-w-0 flex-1 basis-48 ${inputClass} border-transparent bg-transparent hover:border-transparent`}
      />
      <Button type="submit" disabled={add.isPending || !title.trim()}>
        Add task
      </Button>
      {add.isError ? (
        <p className="w-full px-1 pb-1 text-sm text-danger">{errorMessage(add.error)}</p>
      ) : null}
    </form>
  );
}

function TaskCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full animate-rise rounded-xl border border-border bg-surface/80 p-3.5 text-left text-sm shadow-sm transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-[0_10px_30px_-14px_var(--color-accent)] focus-visible:outline-2 focus-visible:outline-accent"
    >
      <div className="leading-snug font-medium">
        {task.isMilestone ? (
          <span aria-label="Milestone" className="mr-1 text-accent">
            ◆
          </span>
        ) : null}
        {task.title}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge tone={priorityTone[task.priority]}>{priorityLabel[task.priority]}</Badge>
        {task.dueDate ? <span>Due {formatDate(task.dueDate)}</span> : null}
        {task.assignee ? (
          <span className="ml-auto inline-flex items-center gap-1.5" title={task.assignee.name}>
            <Avatar name={task.assignee.name} className="size-5 text-[9px]" />
            <span className="sr-only">Assigned to {task.assignee.name}</span>
          </span>
        ) : null}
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
            className="glass rounded-2xl p-3"
          >
            <h2 className="mb-3 flex items-center gap-2 px-1 text-sm font-semibold">
              <StatusDot tone={taskStatusTone[status]} className="size-2" />
              {taskStatusLabel[status]}
              <span className="ml-auto rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted">
                {column.length}
              </span>
            </h2>
            <div className="min-h-12 space-y-2">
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

function Table({
  tasks,
  onOpen,
  forecast,
}: {
  tasks: Task[];
  onOpen: (t: Task) => void;
  forecast: Map<string, ScheduledTask>;
}) {
  return (
    <div className="glass animate-rise overflow-x-auto rounded-2xl">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-border text-xs tracking-wide text-muted uppercase">
          <tr>
            <th className="px-4 py-2 font-medium">Task</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2 font-medium">Priority</th>
            <th className="px-4 py-2 font-medium">Assignee</th>
            <th className="px-4 py-2 font-medium">Due</th>
            <th className="px-4 py-2 text-right font-medium">Estimate</th>
            <th className="px-4 py-2 font-medium">Forecast finish</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {tasks.map((t) => (
            <tr key={t.id} className="transition-colors hover:bg-surface-2/60">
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
              <td className="px-4 py-2">
                <ForecastCell task={t} forecast={forecast.get(t.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The engine's projected finish, coloured by how much time is left before the due date. */
function ForecastCell({ task, forecast }: { task: Task; forecast: ScheduledTask | undefined }) {
  if (task.status === 'DONE') return <span className="text-muted">Done</span>;
  if (!forecast?.projectedFinish) return <span className="text-muted">Unknown</span>;
  const slack = forecast.slackDays;
  const tone =
    slack === null ? '' : slack < 0 ? 'text-danger' : slack <= 2 ? 'text-warn' : 'text-ok';
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      {formatDate(forecast.projectedFinish)}
      {slack !== null ? (
        <span className={`text-xs ${tone}`}>
          {slack < 0 ? `${-slack}d late` : `${slack}d spare`}
        </span>
      ) : null}
      {forecast.onCriticalPath ? (
        <span title="On the critical path" className="text-xs text-accent">
          ● critical
        </span>
      ) : null}
    </span>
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
  const risks = useRisks(slug, projectId);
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
      <EmptyState
        title={missing ? 'Project not found' : 'Could not load project'}
        action={
          <Link to={`/w/${slug}`} className="font-medium text-accent hover:underline">
            Back to projects
          </Link>
        }
      >
        {missing ? 'It may have been deleted.' : errorMessage(project.error)}
      </EmptyState>
    );
  }

  const p = project.data;
  const canWrite = can(workspace.role, 'project.write');
  const canDelete = can(workspace.role, 'project.delete');
  const openTask = tasks.data?.find((t) => t.id === openTaskId);

  return (
    <div className="space-y-6">
      <div className="glass animate-rise rounded-2xl p-6">
        <Link
          to={`/w/${slug}`}
          className="inline-flex items-center gap-1 text-sm text-muted transition-colors hover:text-ink"
        >
          <span aria-hidden>←</span> Projects
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-[1_1_18rem]">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">
                {p.name}
              </h1>
              <Badge tone={projectStatusTone[p.status]}>{projectStatusLabel[p.status]}</Badge>
            </div>
            {p.description ? (
              <p className="mt-2 max-w-prose text-sm text-muted">{p.description}</p>
            ) : null}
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
        <dl className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-border pt-5 text-sm">
          {/* A <dl> group may only hold <dt>/<dd>, so the ring is a second <dd>, placed by grid. */}
          <div className="grid grid-cols-[auto_1fr] items-center gap-x-3">
            <dt className="col-start-2 text-xs text-muted">Progress</dt>
            <dd className="col-start-2 font-medium">
              {p.taskCounts.done} of {p.taskCounts.total} tasks done
            </dd>
            <dd className="col-start-1 row-span-2 row-start-1">
              <ProgressRing
                value={p.taskCounts.total ? (p.taskCounts.done / p.taskCounts.total) * 100 : 0}
                label="Tasks done"
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Start</dt>
            <dd className="font-medium">{formatDate(p.startDate)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Target</dt>
            <dd className="font-medium">{formatDate(p.targetDate)}</dd>
          </div>
          {risks.data ? (
            <ForecastSummary
              risks={risks.data}
              onShow={() => setParams({ view: 'risks' }, { replace: true })}
            />
          ) : null}
        </dl>
      </div>

      <Tabs
        label="Project view"
        idPrefix="project-view"
        items={VIEWS}
        value={view}
        onChange={(id) => setParams(id === 'board' ? {} : { view: id }, { replace: true })}
      />

      <TabPanel idPrefix="project-view" value={view}>
        {canWrite && (view === 'board' || view === 'table' || view === 'graph') ? (
          <QuickAddTask slug={slug} projectId={projectId} />
        ) : null}

        {view === 'activity' ? (
          <ActivityFeed slug={slug} projectId={projectId} />
        ) : view === 'risks' ? (
          <RisksPanel
            slug={slug}
            projectId={projectId}
            tasks={tasks.data ?? []}
            onOpenTask={setOpenTaskId}
            canExplain={can(workspace.role, 'risk.explain')}
            canPropose={can(workspace.role, 'proposal.create')}
            onProposalCreated={() => setParams({ view: 'proposals' }, { replace: true })}
          />
        ) : view === 'proposals' ? (
          <ProposalsPanel
            slug={slug}
            project={project.data}
            tasks={tasks.data ?? []}
            canPropose={can(workspace.role, 'proposal.create')}
            canDecide={can(workspace.role, 'proposal.decide')}
          />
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
          <EmptyState title="No tasks yet">
            {canWrite
              ? 'Add the first one above. Tasks appear here, grouped by status.'
              : 'Nothing has been planned in this project yet.'}
          </EmptyState>
        ) : view === 'board' ? (
          <Board tasks={tasks.data} onOpen={(t) => setOpenTaskId(t.id)} />
        ) : (
          <Table
            tasks={tasks.data}
            onOpen={(t) => setOpenTaskId(t.id)}
            forecast={new Map((risks.data?.schedule ?? []).map((f) => [f.taskId, f]))}
          />
        )}
      </TabPanel>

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
