import type { Edge, TaskStatus } from '@orbit/shared';

/** The task fields the engine reads. Plain data: the API maps database rows into this. */
export interface EngineTask {
  id: string;
  title: string;
  status: TaskStatus;
  isMilestone: boolean;
  /** `YYYY-MM-DD` or null. */
  startDate: string | null;
  dueDate: string | null;
  estimatedDays: number | null;
  /** The calendar date the task was marked done (`YYYY-MM-DD`), or null. */
  completedOn: string | null;
  blockedReason: string | null;
}

export interface EngineInput {
  tasks: readonly EngineTask[];
  dependencies: readonly Edge[];
  /** The project's target date, if it has one. */
  targetDate: string | null;
  /** "Today", as `YYYY-MM-DD`. Passed in, never read from the clock, so results are reproducible. */
  today: string;
}

/** How long a task takes, and where that number came from. */
export interface Duration {
  days: number;
  source: 'estimate' | 'milestone' | 'dates';
}

/**
 * The forward pass's result for one task. Days are day numbers (see days.ts).
 *
 * - `start`: first day of work. null if it can't be known (something before it is unknown).
 * - `finish`: last day of work, inclusive. For a 0-day task (a milestone), the day itself.
 * - `nextStart`: the earliest day a task waiting on this one may start: the day after
 *   `finish`, or `finish` itself for a 0-day task.
 * - `known`: start and finish are both known.
 * - `driverId`: the predecessor whose `nextStart` set this task's start, or null if the
 *   task's own floor (today, or its planned start) did. Following drivers backwards gives
 *   the chain that causes a delay, and the critical path.
 * - `done`: the task is DONE. Done tasks constrain nothing: their successors ignore them.
 */
export interface Scheduled {
  taskId: string;
  known: boolean;
  start: number | null;
  finish: number | null;
  nextStart: number | null;
  driverId: string | null;
  duration: Duration | null;
  done: boolean;
}
