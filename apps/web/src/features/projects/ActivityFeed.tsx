import type { ActivityEvent } from '@orbit/shared';
import { Alert, Button, Spinner } from '../../components/ui';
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
  const m = e.metadata as { title?: string; name?: string; changes?: Changes; reason?: string };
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
    case 'task.unassigned':
      return `unassigned ${subject} because its assignee left the workspace`;
    case 'project.updated':
    case 'task.updated': {
      const parts = Object.entries(m.changes ?? {}).map(([field, [from, to]]) =>
        field === 'description'
          ? 'edited the description'
          : `${FIELD_LABELS[field] ?? field}: ${show(from, field, names)} → ${show(to, field, names)}`,
      );
      return `updated ${subject}: ${parts.join('; ')}`;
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
  if (events.length === 0) return <p className="text-sm text-muted">No activity yet.</p>;

  return (
    <div>
      <ol className="divide-y divide-border rounded-xl border border-border bg-surface">
        {events.map((e) => (
          <li key={e.id} className="px-4 py-3 text-sm">
            <span className="font-medium">{e.actor?.name ?? 'Orbit'}</span>{' '}
            <span>{describe(e, names)}</span>
            <time dateTime={e.createdAt} className="mt-0.5 block text-xs text-muted">
              {new Date(e.createdAt).toLocaleString()}
            </time>
          </li>
        ))}
      </ol>
      {activity.hasNextPage ? (
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => void activity.fetchNextPage()}
          disabled={activity.isFetchingNextPage}
        >
          {activity.isFetchingNextPage ? 'Loading…' : 'Load older'}
        </Button>
      ) : null}
    </div>
  );
}
