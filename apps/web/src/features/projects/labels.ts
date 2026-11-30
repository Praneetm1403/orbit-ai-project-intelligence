import type {
  ProjectStatus,
  RiskCertainty,
  RiskSeverity,
  RiskType,
  TaskPriority,
  TaskStatus,
} from '@orbit/shared';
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

export const riskSeverityLabel: Record<RiskSeverity, string> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
};

export const riskSeverityTone: Record<RiskSeverity, Tone> = {
  CRITICAL: 'danger',
  HIGH: 'danger',
  MEDIUM: 'warn',
  LOW: 'neutral',
};

/** Plain-language certainty: is this a fact, a forecast, or a possibility? */
export const riskCertaintyLabel: Record<RiskCertainty, string> = {
  CONFIRMED: 'Fact',
  PROJECTED: 'Forecast',
  POSSIBLE: 'Possible',
};

export const riskCertaintyHint: Record<RiskCertainty, string> = {
  CONFIRMED: 'Something that is already true, like a due date that has passed.',
  PROJECTED: 'Worked out from complete estimates and dates.',
  POSSIBLE: 'Depends on something Orbit can’t know yet.',
};

export const riskTypeLabel: Record<RiskType, string> = {
  OVERDUE: 'Overdue',
  BLOCKED: 'Blocked',
  DUE_SOON: 'Due soon',
  PROJECTED_LATE: 'Projected late',
  DOWNSTREAM_IMPACT: 'Knock-on effect',
  MISSING_SCHEDULE_DATA: 'Missing estimate',
};

/** "+3 days early", "on the day", "2 days late". */
export function describeSlack(days: number): string {
  if (days === 0) return 'with no time to spare';
  const n = Math.abs(days);
  return `${n} day${n === 1 ? '' : 's'} ${days > 0 ? 'to spare' : 'late'}`;
}
