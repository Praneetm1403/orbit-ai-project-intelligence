import { useState } from 'react';
import type { RiskFinding, RisksResponse, Task } from '@orbit/shared';
import { Alert, Badge, EmptyState, Spinner, StatusDot } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import {
  describeSlack,
  formatDate,
  riskCertaintyHint,
  riskCertaintyLabel,
  riskSeverityLabel,
  riskSeverityTone,
  riskTypeLabel,
} from './labels';
import { ExplanationCard } from '../insights/ExplanationCard';
import { useRisks } from './queries';

type OpenTask = (taskId: string) => void;

/** A clickable task name, used in paths and evidence. */
function TaskChip({
  id,
  tasks,
  onOpen,
}: {
  id: string;
  tasks: Map<string, Task>;
  onOpen: OpenTask;
}) {
  const task = tasks.get(id);
  return (
    <button
      type="button"
      onClick={() => onOpen(id)}
      className="inline-flex max-w-[14rem] items-center gap-1.5 truncate rounded-lg border border-border bg-surface-2/70 px-2 py-1 text-xs font-medium text-ink transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      {task?.isMilestone ? <span className="text-accent">◆</span> : null}
      <span className="truncate">{task?.title ?? 'Deleted task'}</span>
    </button>
  );
}

function Chain({
  ids,
  tasks,
  onOpen,
}: {
  ids: string[];
  tasks: Map<string, Task>;
  onOpen: OpenTask;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {ids.map((id, i) => (
        <span key={id} className="inline-flex items-center gap-1.5">
          {i > 0 ? (
            <span aria-hidden className="text-muted">
              →
            </span>
          ) : null}
          <TaskChip id={id} tasks={tasks} onOpen={onOpen} />
        </span>
      ))}
    </div>
  );
}

function Summary({
  data,
  tasks,
  onOpen,
}: {
  data: RisksResponse;
  tasks: Map<string, Task>;
  onOpen: OpenTask;
}) {
  const s = data.summary;
  const slack = s.targetSlackDays;
  const tone =
    slack === null ? 'text-ink' : slack < 0 ? 'text-danger' : slack <= 2 ? 'text-warn' : 'text-ok';
  return (
    <section aria-label="Forecast" className="glass animate-rise rounded-2xl p-6">
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
        <div>
          <p className="text-xs tracking-wide text-muted uppercase">Projected finish</p>
          <p className={`mt-1 font-display text-3xl font-semibold ${tone}`}>
            {s.projectedFinish ? formatDate(s.projectedFinish) : 'Unknown'}
          </p>
          <p className="mt-1 text-sm text-muted">
            {s.projectedFinish === null
              ? 'Add estimates so Orbit can forecast the finish.'
              : s.targetDate && slack !== null
                ? `Target ${formatDate(s.targetDate)}: ${describeSlack(slack)}`
                : 'No target date set for this project.'}
          </p>
          {s.unknownForecasts > 0 && s.projectedFinish !== null ? (
            <p className="mt-1 text-sm text-warn">
              At least: {s.unknownForecasts} task{s.unknownForecasts === 1 ? '' : 's'} can’t be
              forecast yet.
            </p>
          ) : null}
        </div>
        <div>
          <p className="text-xs tracking-wide text-muted uppercase">Risks</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((sev) => (
              <Badge key={sev} tone={s.counts[sev] ? riskSeverityTone[sev] : 'neutral'}>
                {s.counts[sev] ?? 0} {riskSeverityLabel[sev].toLowerCase()}
              </Badge>
            ))}
          </div>
        </div>
      </div>
      {s.criticalPath.length > 0 ? (
        <div className="mt-6 border-t border-border pt-5">
          <p className="text-xs tracking-wide text-muted uppercase">Critical path</p>
          <p className="mt-1 mb-3 text-sm text-muted">
            The chain that sets the finish date: a day lost on any of these is a day lost overall.
          </p>
          <Chain ids={s.criticalPath} tasks={tasks} onOpen={onOpen} />
        </div>
      ) : null}
    </section>
  );
}

function FindingCard({
  finding,
  tasks,
  onOpen,
}: {
  finding: RiskFinding;
  tasks: Map<string, Task>;
  onOpen: OpenTask;
}) {
  const [showWhy, setShowWhy] = useState(false);
  const f = finding;
  const tone = riskSeverityTone[f.severity];
  const others = f.evidence.taskIds.filter((id) => id !== f.taskId);
  const hiddenCount = (f.evidence.affectedCount ?? others.length) - others.length;
  return (
    <li className="glass animate-rise rounded-2xl p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>{riskSeverityLabel[f.severity]}</Badge>
        <span className="text-xs font-medium text-muted">{riskTypeLabel[f.type]}</span>
        <span
          className="ml-auto rounded-full border border-border px-2 py-0.5 text-xs text-muted"
          title={riskCertaintyHint[f.certainty]}
        >
          {riskCertaintyLabel[f.certainty]}
        </span>
      </div>
      <h3 className="mt-3 text-base font-semibold">{f.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted">{f.detail}</p>

      {f.evidence.path && f.evidence.path.length > 1 ? (
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-muted">What causes it</p>
          <Chain ids={f.evidence.path} tasks={tasks} onOpen={onOpen} />
        </div>
      ) : others.length > 0 ? (
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-muted">
            {f.type === 'BLOCKED' ? 'Waiting on' : 'Affects'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {others.map((id) => (
              <TaskChip key={id} id={id} tasks={tasks} onOpen={onOpen} />
            ))}
            {hiddenCount > 0 ? (
              <span className="self-center text-xs text-muted">and {hiddenCount} more</span>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => onOpen(f.taskId)}
          className="text-sm font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent"
        >
          Open task
        </button>
        {f.assumptions.length > 0 ? (
          <button
            type="button"
            aria-expanded={showWhy}
            onClick={() => setShowWhy((v) => !v)}
            className="text-sm text-muted hover:text-ink"
          >
            {showWhy ? 'Hide assumptions' : `Assumptions (${f.assumptions.length})`}
          </button>
        ) : null}
      </div>
      {showWhy ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted">
          {f.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * The risk panel: the forecast, the critical path, and every finding with its evidence.
 * The findings come from the deterministic engine. The explanation above them is the only
 * AI-written part, and it's labelled as such.
 */
export function RisksPanel({
  slug,
  projectId,
  tasks,
  onOpenTask,
  canExplain = false,
  canPropose = false,
  onProposalCreated = () => undefined,
}: {
  slug: string;
  projectId: string;
  tasks: Task[];
  onOpenTask: OpenTask;
  canExplain?: boolean;
  canPropose?: boolean;
  onProposalCreated?: () => void;
}) {
  const risks = useRisks(slug, projectId);
  const byId = new Map(tasks.map((t) => [t.id, t]));

  if (risks.isPending) return <Spinner label="Analysing the project" />;
  if (risks.isError) return <Alert>{errorMessage(risks.error)}</Alert>;
  const data = risks.data;
  const urgent = data.findings.filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');
  const watch = data.findings.filter((f) => f.severity === 'MEDIUM' || f.severity === 'LOW');

  return (
    <div className="space-y-8">
      <Summary data={data} tasks={byId} onOpen={onOpenTask} />

      {data.findings.length > 0 ? (
        <ExplanationCard
          slug={slug}
          projectId={projectId}
          findings={data.findings}
          canExplain={canExplain}
          canPropose={canPropose}
          onProposalCreated={onProposalCreated}
        />
      ) : null}

      {data.findings.length === 0 ? (
        <EmptyState title="No risks found">
          Nothing is overdue, blocked or projected late. Orbit re-checks every time the plan
          changes.
        </EmptyState>
      ) : null}

      {[
        { title: 'Needs attention', items: urgent, tone: 'danger' as const },
        { title: 'Worth watching', items: watch, tone: 'warn' as const },
      ].map((group) =>
        group.items.length ? (
          <section key={group.title} aria-label={group.title}>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <StatusDot tone={group.tone} className="size-2" />
              {group.title}
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted">
                {group.items.length}
              </span>
            </h2>
            <ul className="grid gap-4 lg:grid-cols-2">
              {group.items.map((f) => (
                <FindingCard key={f.id} finding={f} tasks={byId} onOpen={onOpenTask} />
              ))}
            </ul>
          </section>
        ) : null,
      )}

      <footer className="text-xs leading-relaxed text-muted">
        <p>
          How Orbit forecasts: {data.summary.assumptions.join(' ')} Today is{' '}
          {formatDate(data.summary.asOf)}.
        </p>
        <p className="mt-1">
          Findings: risk engine {data.summary.engineVersion}, no AI. Explanations and suggestions
          are labelled with who wrote them.
        </p>
      </footer>
    </div>
  );
}
