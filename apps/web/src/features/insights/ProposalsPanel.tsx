import { useState } from 'react';
import type { Project, Proposal, ProposalChange, ProposalStatus, Task } from '@orbit/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Alert, Badge, Button, EmptyState, Spinner, type Tone } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDate, priorityLabel } from '../projects/labels';
import { providerLabel } from './ExplanationCard';
import { useDecideProposal, useProposals, useSuggestProposal } from './queries';

const statusLabel: Record<ProposalStatus, string> = {
  PENDING: 'Waiting for an owner',
  APPLIED: 'Applied',
  REJECTED: 'Rejected',
  STALE: 'Out of date',
};
const statusTone: Record<ProposalStatus, Tone> = {
  PENDING: 'accent',
  APPLIED: 'ok',
  REJECTED: 'neutral',
  STALE: 'warn',
};
const fieldLabel: Record<string, string> = {
  dueDate: 'Due date',
  startDate: 'Start date',
  estimatedDays: 'Estimate',
  priority: 'Priority',
  assigneeId: 'Assignee',
  targetDate: 'Target date',
};

function show(field: string, value: unknown, names: Map<string, string>): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') {
    return field === 'estimatedDays' ? `${value} ${value === 1 ? 'day' : 'days'}` : `${value}`;
  }
  if (typeof value !== 'string') return '—';
  if (field.endsWith('Date')) return formatDate(value);
  if (field === 'priority') return priorityLabel[value as Task['priority']] ?? value;
  if (field === 'assigneeId') return names.get(value) ?? 'Someone';
  return value;
}

/** One row per changed field: the record, the field, its value now, and the proposed value. */
function ChangeRows({
  change,
  tasks,
  project,
  pending,
}: {
  change: ProposalChange;
  tasks: Map<string, Task>;
  project: Project;
  pending: boolean;
}) {
  const task = change.op === 'UPDATE_TASK' ? tasks.get(change.taskId) : undefined;
  const names = new Map(task?.assignee ? [[task.assignee.id, task.assignee.name]] : []);
  const current: Record<string, unknown> =
    change.op === 'UPDATE_TASK'
      ? task
        ? {
            dueDate: task.dueDate,
            startDate: task.startDate,
            estimatedDays: task.estimatedDays,
            priority: task.priority,
            assigneeId: task.assignee?.id ?? null,
          }
        : {}
      : { targetDate: project.targetDate };
  const subject = change.op === 'UPDATE_PROJECT' ? 'Project' : (task?.title ?? 'A deleted task');
  const version = change.op === 'UPDATE_TASK' ? task?.version : project.version;
  const moved = pending && version !== change.expectedVersion;

  return (
    <>
      {Object.entries(change.set).map(([field, proposed], i) => (
        <tr key={field} className="border-t border-border/60 align-top">
          <td className="py-2 pr-3 font-medium">
            {i === 0 ? subject : null}
            {i === 0 && moved ? (
              <span className="mt-0.5 block text-xs font-normal text-warn">changed since</span>
            ) : null}
          </td>
          <td className="py-2 pr-3 text-muted">{fieldLabel[field] ?? field}</td>
          {pending ? (
            <td className="py-2 pr-3 text-muted">{show(field, current[field], names)}</td>
          ) : null}
          <td className="py-2 font-medium text-accent">{show(field, proposed, names)}</td>
        </tr>
      ))}
    </>
  );
}

function ProposalCard({
  proposal,
  tasks,
  project,
  canDecide,
  onDecide,
  deciding,
}: {
  proposal: Proposal;
  tasks: Map<string, Task>;
  project: Project;
  canDecide: boolean;
  onDecide: (decision: 'approve' | 'reject') => void;
  deciding: boolean;
}) {
  const p = proposal;
  const pending = p.status === 'PENDING';
  const fieldCount = p.changes.reduce((n, c) => n + Object.keys(c.set).length, 0);
  return (
    <li className="glass animate-rise rounded-2xl p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={statusTone[p.status]}>{statusLabel[p.status]}</Badge>
        <span className="text-xs text-muted">
          {p.source === 'AI'
            ? `Suggested by ${providerLabel[p.provider ?? ''] ?? 'AI'}`
            : 'Written by hand'}
          {p.createdBy ? `, asked for by ${p.createdBy.name}` : ''} ·{' '}
          {formatDate(p.createdAt.slice(0, 10))}
        </span>
      </div>
      <h3 className="mt-3 text-base font-semibold">{p.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-muted">{p.rationale}</p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[28rem] text-left text-sm">
          <caption className="sr-only">Proposed changes</caption>
          <thead>
            <tr className="text-xs text-muted">
              <th scope="col" className="pb-2 font-medium">
                What
              </th>
              <th scope="col" className="pb-2 font-medium">
                Field
              </th>
              {pending ? (
                <th scope="col" className="pb-2 font-medium">
                  Now
                </th>
              ) : null}
              <th scope="col" className="pb-2 font-medium">
                Proposed
              </th>
            </tr>
          </thead>
          <tbody>
            {p.changes.map((c, i) => (
              <ChangeRows key={i} change={c} tasks={tasks} project={project} pending={pending} />
            ))}
          </tbody>
        </table>
      </div>

      {p.assumptions.length > 0 ? (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-muted">
          {p.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}

      {p.status === 'STALE' && p.failureReason ? (
        <p className="mt-4 text-sm text-warn">
          {p.failureReason} Nothing was changed. Ask for a new suggestion.
        </p>
      ) : null}
      {p.decidedBy && p.decidedAt ? (
        <p className="mt-4 text-xs text-muted">
          {p.status === 'APPLIED' ? 'Approved and applied' : 'Rejected'} by {p.decidedBy.name} on{' '}
          {formatDate(p.decidedAt.slice(0, 10))}.
        </p>
      ) : null}

      {pending ? (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {canDecide ? (
            <>
              <Button onClick={() => onDecide('approve')} disabled={deciding}>
                Approve and apply {fieldCount === 1 ? 'the change' : `${fieldCount} changes`}
              </Button>
              <Button variant="ghost" onClick={() => onDecide('reject')} disabled={deciding}>
                Reject
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted">Only a workspace owner can approve or reject this.</p>
          )}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Proposals for this project: exact field changes, each pinned to the version it was written
 * against. Approving applies all of them in one transaction, or none if anything moved since.
 */
export function ProposalsPanel({
  slug,
  project,
  tasks,
  canPropose,
  canDecide,
}: {
  slug: string;
  project: Project;
  tasks: Task[];
  canPropose: boolean;
  canDecide: boolean;
}) {
  const proposals = useProposals(slug, project.id);
  const decide = useDecideProposal(slug, project.id);
  const suggest = useSuggestProposal(slug, project.id);
  const [confirming, setConfirming] = useState<Proposal | null>(null);
  const byId = new Map(tasks.map((t) => [t.id, t]));

  if (proposals.isPending) return <Spinner label="Loading proposals" />;
  if (proposals.isError) return <Alert>{errorMessage(proposals.error)}</Alert>;
  const list = proposals.data;
  const pending = list.filter((p) => p.status === 'PENDING');
  const decided = list.filter((p) => p.status !== 'PENDING');

  const suggestButton = canPropose ? (
    <Button onClick={() => suggest.mutate()} disabled={suggest.isPending}>
      {suggest.isPending ? 'Working out a fix…' : 'Suggest a fix'}
    </Button>
  ) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          A proposal lists exact changes and why. Nothing changes until an owner approves it, and if
          any of its tasks changed in the meantime it can’t be applied.
        </p>
        {list.length > 0 ? suggestButton : null}
      </div>

      {suggest.isError ? <Alert>{errorMessage(suggest.error)}</Alert> : null}
      {decide.isError ? <Alert>{errorMessage(decide.error)}</Alert> : null}

      {list.length === 0 ? (
        <EmptyState title="No proposals yet" action={suggestButton}>
          Ask Orbit to suggest a fix for late or overdue work. You’ll see every change before
          anything is applied.
        </EmptyState>
      ) : null}

      {[
        { title: 'Waiting for a decision', items: pending },
        { title: 'Decided', items: decided },
      ].map((group) =>
        group.items.length > 0 ? (
          <section key={group.title} aria-label={group.title}>
            <h2 className="mb-3 text-sm font-semibold">
              {group.title}{' '}
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-medium text-muted">
                {group.items.length}
              </span>
            </h2>
            <ul className="space-y-4">
              {group.items.map((p) => (
                <ProposalCard
                  key={p.id}
                  proposal={p}
                  tasks={byId}
                  project={project}
                  canDecide={canDecide}
                  deciding={decide.isPending}
                  onDecide={(decision) =>
                    decision === 'approve'
                      ? setConfirming(p)
                      : decide.mutate({ id: p.id, decision })
                  }
                />
              ))}
            </ul>
          </section>
        ) : null,
      )}

      <ConfirmDialog
        open={confirming !== null}
        title="Apply this proposal?"
        confirmLabel="Approve and apply"
        pending={decide.isPending}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (!confirming) return;
          decide.mutate(
            { id: confirming.id, decision: 'approve' },
            { onSettled: () => setConfirming(null) },
          );
        }}
      >
        Every change in “{confirming?.title}” is applied together, and recorded in the activity log.
        If any task changed since the proposal was made, nothing is applied.
      </ConfirmDialog>
    </div>
  );
}
