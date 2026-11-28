import type { ProjectStatus, TaskPriority, TaskStatus } from '@orbit/shared';
import type { Tone } from '../../components/ui';

export const projectStatusLabel: Record<ProjectStatus, string> = {
  PLANNING: 'Planning',
  ACTIVE: 'Active',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
};

export const projectStatusTone: Record<ProjectStatus, Tone> = {
  PLANNING: 'neutral',
  ACTIVE: 'accent',
  ON_HOLD: 'warn',
  COMPLETED: 'ok',
  ARCHIVED: 'neutral',
};

export const taskStatusLabel: Record<TaskStatus, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  BLOCKED: 'Blocked',
  DONE: 'Done',
};

export const taskStatusTone: Record<TaskStatus, Tone> = {
  TODO: 'neutral',
  IN_PROGRESS: 'accent',
  BLOCKED: 'danger',
  DONE: 'ok',
};

export const priorityLabel: Record<TaskPriority, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export const priorityTone: Record<TaskPriority, Tone> = {
  LOW: 'neutral',
  MEDIUM: 'neutral',
  HIGH: 'warn',
  URGENT: 'danger',
};

/** "2026-12-04" → "4 Dec 2026", read as a calendar date (no time-zone shift). */
export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
