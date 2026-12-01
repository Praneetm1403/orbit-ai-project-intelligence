import { useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  planSchema,
  TASK_PRIORITIES,
  validatePlan,
  type Plan,
  type PlanDraft,
  type PlanIssue,
  type PlanTask,
  type TaskPriority,
} from '@orbit/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  Alert,
  Badge,
  Button,
  buttonClass,
  Card,
  inputClass,
  PageHeader,
  Spinner,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDate, priorityLabel } from '../projects/labels';
import { localToday } from '../projects/queries';
import { useWorkspaceSlug } from '../workspaces/useWorkspace';
import { forecastPlan } from './forecast';
import { useAcceptPlan, useDiscardPlan, useDraft } from './queries';

/** Step 2 of the planner: review and edit the draft, then accept it into a real project. */
export function PlanReviewPage() {
  const slug = useWorkspaceSlug();
  const { draftId = '' } = useParams();
  const draft = useDraft(slug, draftId);

  if (draft.isPending) return <Spinner label="Loading the plan" />;
  if (draft.isError) return <Alert>{errorMessage(draft.error)}</Alert>;

  const d = draft.data;
  if (d.status !== 'DRAFT') {
    return (
      <div className="mx-auto max-w-xl">
        <Card className="text-center">
          <h1 className="text-xl font-semibold">
            {d.status === 'ACCEPTED' ? 'This plan is already a project' : 'This plan was discarded'}
          </h1>
          <div className="mt-5 flex justify-center gap-3">
            {d.status === 'ACCEPTED' && d.projectId ? (
              <Link to={`/w/${slug}/projects/${d.projectId}`} className={buttonClass()}>
                Open the project
              </Link>
            ) : null}
            <Link to={`/w/${slug}/plan`} className={buttonClass('secondary')}>
              Plan something new
            </Link>
          </div>
        </Card>
      </div>
    );
  }
  return <PlanEditor slug={slug} draft={d} />;
}

/** "tasks.2.title" → "Task 3 (“Design”): …"; anything else is shown as it is. */
function describeIssue(issue: PlanIssue, plan: Plan): string {
  const m = /^tasks\.(\d+)/.exec(issue.path);
  if (!m) return issue.message;
  const i = Number(m[1]);
  const title = plan.tasks[i]?.title.trim();
  return `Task ${i + 1}${title ? ` (“${title}”)` : ''}: ${issue.message}`;
}

function nextKey(plan: Plan): string {
  const used = new Set(plan.tasks.map((t) => t.key));
  let n = plan.tasks.length + 1;
  while (used.has(`t${n}`)) n++;
  return `t${n}`;
}

function PlanEditor({ slug, draft }: { slug: string; draft: PlanDraft }) {
  const navigate = useNavigate();
  const accept = useAcceptPlan(slug, draft.id);
  const discard = useDiscardPlan(slug, draft.id);
  const [plan, setPlan] = useState<Plan>(draft.plan);
  const [startDate, setStartDate] = useState(localToday());
  const [targetDate, setTargetDate] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const ids = { name: useId(), description: useId(), start: useId(), target: useId() };

  // Shape first (empty titles, bad numbers), then meaning (loops, duplicates), like the server.
  const planIssues = useMemo<PlanIssue[]>(() => {
    const parsed = planSchema.safeParse(plan);
    if (!parsed.success) {
      return parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    }
    return validatePlan(parsed.data);
  }, [plan]);
  const issues =
    targetDate && startDate && targetDate < startDate
      ? [
          ...planIssues,
          { path: 'targetDate', message: 'The target date is before the start date.' },
        ]
      : planIssues;

  const forecast = useMemo(
    () =>
      issues.length === 0 && startDate ? forecastPlan(plan, startDate, targetDate || null) : null,
    [issues.length, plan, startDate, targetDate],
  );
  const critical = new Set(forecast?.criticalPath ?? []);
  const titleOf = new Map(plan.tasks.map((t) => [t.key, t.title || 'Untitled']));

  const updateTask = (key: string, change: Partial<PlanTask>) =>
    setPlan((p) => ({
      ...p,
      tasks: p.tasks.map((t) => (t.key === key ? { ...t, ...change } : t)),
    }));
  const removeTask = (key: string) =>
    setPlan((p) => ({
      ...p,
      tasks: p.tasks.filter((t) => t.key !== key),
      dependencies: p.dependencies.filter((d) => d.before !== key && d.after !== key),
    }));
  const addTask = () =>
    setPlan((p) => ({
      ...p,
      tasks: [
        ...p.tasks,
        {
          key: nextKey(p),
          title: '',
          description: null,
          estimatedDays: null,
          isMilestone: false,
          priority: 'MEDIUM',
        },
      ],
    }));
  const addDependency = (before: string, after: string) =>
    setPlan((p) => ({ ...p, dependencies: [...p.dependencies, { before, after }] }));
  const removeDependency = (before: string, after: string) =>
    setPlan((p) => ({
      ...p,
      dependencies: p.dependencies.filter((d) => !(d.before === before && d.after === after)),
    }));

  function submit() {
    const parsed = planSchema.safeParse(plan);
    if (!parsed.success || issues.length > 0) return;
    accept.mutate(
      {
        plan: parsed.data,
        status: 'ACTIVE',
        startDate: startDate || null,
        targetDate: targetDate || null,
      },
      { onSuccess: (project) => void navigate(`/w/${slug}/projects/${project.id}`) },
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link to={`/w/${slug}/plan`} className="hover:text-ink">
            ← New brief
          </Link>
        }
        title="Review your plan"
        subtitle="Edit anything: names, estimates, what waits for what. The forecast updates as you go. Nothing is saved until you accept."
        actions={
          draft.provider === 'mock' ? <Badge tone="warn">Made by the demo planner</Badge> : null
        }
      />

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <label htmlFor={ids.name} className="block text-sm font-medium text-ink/90">
              Project name
            </label>
            <input
              id={ids.name}
              value={plan.projectName}
              maxLength={120}
              onChange={(e) => setPlan((p) => ({ ...p, projectName: e.target.value }))}
              className={`mt-1.5 text-base font-medium ${inputClass}`}
            />
            <label htmlFor={ids.description} className="mt-4 block text-sm font-medium text-ink/90">
              Description
            </label>
            <textarea
              id={ids.description}
              rows={3}
              maxLength={2000}
              value={plan.description ?? ''}
              onChange={(e) =>
                setPlan((p) => ({
                  ...p,
                  description: e.target.value === '' ? null : e.target.value,
                }))
              }
              className={`mt-1.5 resize-y ${inputClass}`}
            />
            {plan.assumptions.length > 0 ? (
              <div className="mt-5 rounded-xl border border-accent/20 bg-accent/5 p-4">
                <p className="text-xs font-semibold tracking-wide text-accent uppercase">
                  What the planner assumed
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
                  {plan.assumptions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>

          <section aria-labelledby="plan-tasks">
            <div className="mb-3 flex items-end justify-between gap-3">
              <h2 id="plan-tasks" className="text-lg font-semibold">
                Tasks <span className="text-sm font-normal text-muted">({plan.tasks.length})</span>
              </h2>
              <p className="text-xs text-muted">Estimates are calendar days.</p>
            </div>
            <ol className="space-y-3">
              {plan.tasks.map((task, i) => (
                <TaskRow
                  key={task.key}
                  index={i}
                  task={task}
                  critical={critical.has(task.key)}
                  others={plan.tasks.filter((t) => t.key !== task.key)}
                  waitsFor={plan.dependencies
                    .filter((d) => d.after === task.key)
                    .map((d) => d.before)}
                  titleOf={titleOf}
                  onChange={(change) => updateTask(task.key, change)}
                  onRemove={() => removeTask(task.key)}
                  onAddDependency={(before) => addDependency(before, task.key)}
                  onRemoveDependency={(before) => removeDependency(before, task.key)}
                  canRemove={plan.tasks.length > 1}
                />
              ))}
            </ol>
            <Button variant="secondary" className="mt-3 w-full border-dashed" onClick={addTask}>
              + Add a task
            </Button>
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24">
          <Card>
            <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">Forecast</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={ids.start} className="block text-xs font-medium text-muted">
                  Start
                </label>
                <input
                  id={ids.start}
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={`mt-1 ${inputClass}`}
                />
              </div>
              <div>
                <label htmlFor={ids.target} className="block text-xs font-medium text-muted">
                  Target (optional)
                </label>
                <input
                  id={ids.target}
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className={`mt-1 ${inputClass}`}
                />
              </div>
            </div>

            <div className="mt-5" aria-live="polite">
              {forecast === null ? (
                <p className="text-sm text-muted">
                  {issues.length > 0
                    ? 'Fix the problems below to see a forecast.'
                    : 'Pick a start date.'}
                </p>
              ) : forecast.finish === null ? (
                <p className="text-sm text-muted">
                  <span className="font-medium text-warn">Can’t forecast the finish yet:</span>{' '}
                  {forecast.unknown} {forecast.unknown === 1 ? 'task has' : 'tasks have'} no
                  estimate, or wait on one without. Orbit doesn’t guess.
                </p>
              ) : (
                <>
                  <p className="text-sm text-muted">Finishes</p>
                  <p className="font-display text-2xl font-semibold tracking-tight">
                    {formatDate(forecast.finish)}
                  </p>
                  <p className="mt-0.5 text-sm text-muted">
                    {forecast.days} calendar {forecast.days === 1 ? 'day' : 'days'}
                    {forecast.slackDays !== null ? (
                      <>
                        {' · '}
                        <span className={forecast.slackDays < 0 ? 'text-danger' : 'text-ok'}>
                          {forecast.slackDays < 0
                            ? `${-forecast.slackDays} ${forecast.slackDays === -1 ? 'day' : 'days'} after the target`
                            : forecast.slackDays === 0
                              ? 'on the target date'
                              : `${forecast.slackDays} ${forecast.slackDays === 1 ? 'day' : 'days'} to spare`}
                        </span>
                      </>
                    ) : null}
                  </p>
                </>
              )}
              {forecast && forecast.criticalPath.length > 0 ? (
                <div className="mt-4">
                  <p className="text-xs font-medium text-muted">
                    Critical path: a day lost on any of these is a day lost overall
                  </p>
                  <ol className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                    {forecast.criticalPath.map((key, i) => (
                      <li key={key} className="flex items-center gap-1.5">
                        {i > 0 ? (
                          <span aria-hidden className="text-muted">
                            →
                          </span>
                        ) : null}
                        <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-accent">
                          {titleOf.get(key)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>
          </Card>

          {issues.length > 0 ? (
            <div
              role="alert"
              className="animate-rise rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger"
            >
              <p className="font-medium">
                {issues.length === 1 ? '1 thing to fix' : `${issues.length} things to fix`}
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {issues.slice(0, 8).map((issue, i) => (
                  <li key={`${issue.path}-${i}`}>{describeIssue(issue, plan)}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {accept.isError ? <Alert>{errorMessage(accept.error)}</Alert> : null}

          <div className="flex flex-col gap-2">
            <Button onClick={submit} disabled={issues.length > 0 || accept.isPending}>
              {accept.isPending ? 'Creating the project…' : 'Accept and create project'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmDiscard(true)}>
              Discard draft
            </Button>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard this plan?"
        confirmLabel="Discard"
        pending={discard.isPending}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() =>
          discard.mutate(undefined, { onSuccess: () => void navigate(`/w/${slug}`) })
        }
      >
        The draft and your edits will be thrown away. No project was created from it.
      </ConfirmDialog>
    </div>
  );
}

function TaskRow({
  index,
  task,
  critical,
  others,
  waitsFor,
  titleOf,
  onChange,
  onRemove,
  onAddDependency,
  onRemoveDependency,
  canRemove,
}: {
  index: number;
  task: PlanTask;
  critical: boolean;
  others: PlanTask[];
  waitsFor: string[];
  titleOf: Map<string, string>;
  onChange: (change: Partial<PlanTask>) => void;
  onRemove: () => void;
  onAddDependency: (before: string) => void;
  onRemoveDependency: (before: string) => void;
  canRemove: boolean;
}) {
  const id = useId();
  const candidates = others.filter((t) => !waitsFor.includes(t.key));
  return (
    <li
      className={`glass rounded-2xl p-4 transition-[border-color,box-shadow] duration-300 ${
        critical
          ? 'border-accent/40 shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-accent)_25%,transparent)]'
          : ''
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={`mt-2 inline-flex size-6 shrink-0 items-center justify-center text-xs font-semibold ${
            task.isMilestone
              ? 'rotate-45 rounded-sm bg-accent-2/20 text-accent-2'
              : 'rounded-full bg-surface-2 text-muted'
          }`}
        >
          <span className={task.isMilestone ? '-rotate-45' : ''}>{index + 1}</span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <label htmlFor={`${id}-title`} className="sr-only">
              Task {index + 1} title
            </label>
            <input
              id={`${id}-title`}
              value={task.title}
              maxLength={200}
              placeholder="What needs doing?"
              onChange={(e) => onChange({ title: e.target.value })}
              className={`font-medium ${inputClass}`}
            />
            <button
              type="button"
              onClick={onRemove}
              disabled={!canRemove}
              aria-label={`Remove task ${index + 1}`}
              className="rounded-lg p-2 text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-30"
            >
              <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <label className="flex items-center gap-2 text-muted">
              Days
              <input
                type="number"
                min={0}
                max={365}
                inputMode="numeric"
                value={task.isMilestone ? 0 : (task.estimatedDays ?? '')}
                disabled={task.isMilestone}
                placeholder="?"
                onChange={(e) =>
                  onChange({
                    estimatedDays: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className={`w-20 ${inputClass} ${
                  !task.isMilestone && task.estimatedDays === null ? 'border-warn/60' : ''
                }`}
              />
            </label>
            <label className="flex items-center gap-2 text-muted">
              Priority
              <select
                value={task.priority}
                onChange={(e) => onChange({ priority: e.target.value as TaskPriority })}
                className={`w-auto ${inputClass}`}
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {priorityLabel[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-muted">
              <input
                type="checkbox"
                checked={task.isMilestone}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? { isMilestone: true, estimatedDays: 0 }
                      : { isMilestone: false, estimatedDays: null },
                  )
                }
                className="size-4 accent-[var(--color-accent)]"
              />
              Milestone
            </label>
            {critical ? <Badge tone="accent">Critical path</Badge> : null}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted">Waits for</span>
            {waitsFor.length === 0 ? <span className="text-muted/70">nothing</span> : null}
            {waitsFor.map((key) => (
              <span
                key={key}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2/70 py-0.5 pr-1 pl-2.5 text-ink"
              >
                {titleOf.get(key) ?? key}
                <button
                  type="button"
                  onClick={() => onRemoveDependency(key)}
                  aria-label={`Stop waiting for ${titleOf.get(key) ?? key}`}
                  className="rounded-full px-1 text-muted hover:bg-danger/10 hover:text-danger"
                >
                  ×
                </button>
              </span>
            ))}
            {candidates.length > 0 ? (
              <select
                value=""
                aria-label={`Make task ${index + 1} wait for another task`}
                onChange={(e) => {
                  if (e.target.value) onAddDependency(e.target.value);
                }}
                className="max-w-44 rounded-full border border-dashed border-border bg-transparent px-2 py-0.5 text-xs text-muted hover:border-accent/50 hover:text-ink focus:border-accent focus:outline-none"
              >
                <option value="">+ add</option>
                {candidates.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.title || 'Untitled'}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}
