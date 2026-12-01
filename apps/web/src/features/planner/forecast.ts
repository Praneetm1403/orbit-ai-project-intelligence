import { analyzeProject, toDay } from '@orbit/risk-engine';
import type { Plan } from '@orbit/shared';

export type PlanForecast = {
  /** Last day of the plan, or null if a missing estimate hides it. */
  finish: string | null;
  /** Calendar days from the start to the finish, both counted. */
  days: number | null;
  /** Task keys on the critical path, earliest first. */
  criticalPath: string[];
  /** Tasks whose dates can't be worked out (no estimate, or after one without). */
  unknown: number;
  /** Days of slack against the target date (negative = late), if there is a target. */
  slackDays: number | null;
};

/**
 * Runs the same risk engine the server uses on the plan as it is being edited, so the user
 * sees the forecast move as they change estimates and links, before anything is saved.
 * Plan keys stand in for task ids. Only valid (loop-free) plans should be passed in.
 */
export function forecastPlan(plan: Plan, start: string, targetDate: string | null): PlanForecast {
  const result = analyzeProject({
    today: start,
    targetDate,
    tasks: plan.tasks.map((t) => ({
      id: t.key,
      title: t.title,
      status: 'TODO',
      isMilestone: t.isMilestone,
      startDate: null,
      dueDate: null,
      estimatedDays: t.isMilestone ? 0 : t.estimatedDays,
      completedOn: null,
      blockedReason: null,
    })),
    dependencies: plan.dependencies.map((d) => ({ predecessorId: d.before, successorId: d.after })),
  });
  // With any task unknown, the finish shown could belong to a task that isn't last: say
  // "unknown" rather than give a date that looks firm and isn't.
  const unknown = result.summary.unknownForecasts;
  const finish = unknown === 0 ? result.summary.projectedFinish : null;
  return {
    finish,
    days: finish ? toDay(finish) - toDay(start) + 1 : null,
    criticalPath: result.summary.criticalPath,
    unknown,
    slackDays: finish ? result.summary.targetSlackDays : null,
  };
}
