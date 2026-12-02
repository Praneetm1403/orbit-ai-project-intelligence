import type { ActivityEvent } from '@orbit/shared';
import { Alert, Avatar, Button, EmptyState, Spinner } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useMembers } from '../workspaces/useWorkspace';
import { formatDate, priorityLabel, projectStatusLabel, taskStatusLabel } from './labels';
import { useActivity } from './queries';

const FIELD_LABELS: Record<string, string> = {
  title: 'title',
  name: 'name',
  description: 'description',
  status: 'status',
  priority: 'priority',
  isMilestone: 'milestone',
  assigneeId: 'assignee',
  startDate: 'start date',
  dueDate: 'due date',
  targetDate: 'target date',
  estimatedDays: 'estimate',
  blockedReason: 'blocked reason',
};

/** Task status, project status and priority labels share one lookup (their codes don't clash). */
const ENUM_LABELS: Partial<Record<string, string>> = {
  ...taskStatusLabel,
  ...projectStatusLabel,
  ...priorityLabel,
};

type Changes = Record<string, [unknown, unknown]>;

function show(value: unknown, field: string, names: Map<string, string>): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (field === 'assigneeId' && typeof value === 'string')
    return names.get(value) ?? 'a former member';
  if (field === 'description') return '…';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'string') {
    if (field.endsWith('Date')) return formatDate(value);
    const label = ENUM_LABELS[value];
    if ((field === 'status' || field === 'priority') && label) return label;
  }
  if (field === 'estimatedDays' && typeof value === 'number') return `${value}d`;
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : JSON.stringify(value);
}

function describe(e: ActivityEvent, names: Map<string, string>): string {
  const m = e.metadata as {
    title?: string;
    name?: string;
    changes?: Changes;
    reason?: string;
    proposalId?: string;
  };
  const subject = `“${m.title ?? m.name ?? 'item'}”`;
  switch (e.eventType) {
    case 'project.created':
      return `created the project ${subject}`;
    case 'task.created':
      return `added ${subject}`;
    case 'task.deleted':
      return `deleted ${subject}`;
    case 'dependency.created':
    case 'dependency.deleted': {
      const d = e.metadata as { predecessor?: { title?: string }; successor?: { title?: string } };
      const pair = `“${d.successor?.title ?? '?'}” waits on “${d.predecessor?.title ?? '?'}”`;
      return e.eventType === 'dependency.created'
        ? `linked tasks: ${pair}`
        : `removed the link ${pair}`;
    }
    case 'proposal.created':
      return `proposed ${subject}`;
    case 'proposal.applied':
      return `approved and applied the proposal ${subject}`;
    case 'proposal.rejected':
      return `rejected the proposal ${subject}`;
    case 'proposal.stale':
      return `tried to approve ${subject}, but it was out of date: ${m.reason ?? 'the plan had changed'}`;
    case 'task.unassigned':
      return `unassigned ${subject} because its assignee left the workspace`;
    case 'project.updated':
    case 'task.updated': {
      const parts = Object.entries(m.changes ?? {}).map(([field, [from, to]]) =>
        field === 'description'
          ? 'edited the description'
          : `${FIELD_LABELS[field] ?? field}: ${show(from, field, names)} → ${show(to, field, names)}`,
      );
      return `updated ${subject}${m.proposalId ? ' (from an approved proposal)' : ''}: ${parts.join('; ')}`;
    }
    default:
      return `${e.eventType} ${subject}`;
  }
}

/** The project's history, newest first, loaded page by page. */
export function ActivityFeed({ slug, projectId }: { slug: string; projectId: string }) {
  const activity = useActivity(slug, projectId);
  const members = useMembers();
  const names = new Map((members.data ?? []).map((m) => [m.userId, m.name]));

  if (activity.isPending) return <Spinner label="Loading activity" />;
  if (activity.isError) return <Alert>{errorMessage(activity.error)}</Alert>;
  const events = activity.data.pages.flatMap((p) => p.events);
  if (events.length === 0)
    return (
      <EmptyState title="No activity yet">Changes to this project will appear here.</EmptyState>
    );

  return (
    <div>
      <ol className="glass animate-rise rounded-2xl px-4 py-2 sm:px-6">
        {events.map((e, i) => (
          <li key={e.id} className="relative flex gap-3.5 py-3.5 text-sm">
            {i < events.length - 1 ? (
              <span
                aria-hidden
                className="absolute top-12 bottom-0 left-4 w-px bg-linear-to-b from-border to-transparent"
              />
            ) : null}
            <Avatar name={e.actor?.name ?? 'Orbit'} className="size-8 text-[11px]" />
            <div className="min-w-0 pt-1">
              <p>
                <span className="font-medium">{e.actor?.name ?? 'Orbit'}</span>{' '}
                <span className="text-ink/85">{describe(e, names)}</span>
              </p>
              <time dateTime={e.createdAt} className="mt-0.5 block text-xs text-muted">
                {new Date(e.createdAt).toLocaleString()}
              </time>
            </div>
          </li>
        ))}
      </ol>
      {activity.hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-4"
          onClick={() => void activity.fetchNextPage()}
          disabled={activity.isFetchingNextPage}
        >
          {activity.isFetchingNextPage ? 'Loading…' : 'Load older'}
        </Button>
      ) : null}
    </div>
  );
}
