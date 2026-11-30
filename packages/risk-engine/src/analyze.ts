import { topologicalSort, type RiskSeverity, type RisksResponse } from '@orbit/shared';
import { fromDay, toDay } from './days';
import { buildFindings } from './findings';
import { criticalPath, durationOf, forwardPass, predecessorsOf } from './schedule';
import type { EngineInput, EngineTask, Scheduled } from './types';

/**
 * Bump when a rule changes, so a stored analysis (from M7) can say which rules produced it.
 * Same version + same input = same output.
 */
export const ENGINE_VERSION = '1.0.0';

export const MODEL_ASSUMPTIONS = [
  'Calendar days: weekends and holidays aren’t skipped.',
  'A task can start the day after everything it waits on is finished.',
  'Tasks only wait for each other through dependencies (no limit on people).',
];

/**
 * Analyses one project: forecasts every task, finds the critical path, and lists risks.
 * Pure: the same input always gives the same output, and nothing is read from the clock,
 * network or database. O(V + E).
 */
export function analyzeProject(input: EngineInput): RisksResponse {
  const today = toDay(input.today);
  const tasks = new Map<string, EngineTask>(input.tasks.map((t) => [t.id, t]));
  const ids = input.tasks.map((t) => t.id);
  const edges = input.dependencies.filter(
    (e) => tasks.has(e.predecessorId) && tasks.has(e.successorId),
  );

  // Order the tasks. The API never stores a cycle, but if one existed the tasks on it (and
  // after it) couldn't be ordered: schedule the rest, and leave those unknown.
  let order: string[];
  const sorted = topologicalSort(ids, edges);
  if (sorted.ok) {
    order = sorted.order;
  } else {
    const stuck = new Set(sorted.stuck);
    const rest = ids.filter((id) => !stuck.has(id));
    const restEdges = edges.filter((e) => !stuck.has(e.predecessorId) && !stuck.has(e.successorId));
    const restSorted = topologicalSort(rest, restEdges);
    order = restSorted.ok ? restSorted.order : [];
  }

  const schedule = forwardPass(order, tasks, predecessorsOf(edges), today);
  const path = criticalPath(order, schedule, tasks);
  const critical = new Set(path);
  const findings = buildFindings({ tasks, schedule, edges, today, critical });

  const counts: Record<RiskSeverity, number> = { LOW: 0, MEDIUM: 0, HIGH: 0, CRITICAL: 0 };
  for (const f of findings) counts[f.severity] += 1;

  const last = path.length ? schedule.get(path[path.length - 1] ?? '') : undefined;
  const projectedFinish = last?.finish ?? null;
  const target = input.targetDate ? toDay(input.targetDate) : null;

  let unknownForecasts = 0;
  const scheduleOut = input.tasks.map((task) => {
    const s: Scheduled | undefined = schedule.get(task.id);
    if (task.status !== 'DONE' && !s?.known) unknownForecasts += 1;
    const duration = s?.duration ?? (task.status === 'DONE' ? null : durationOf(task));
    const due = task.dueDate ? toDay(task.dueDate) : null;
    return {
      taskId: task.id,
      projectedStart: typeof s?.start === 'number' ? fromDay(s.start) : null,
      projectedFinish: typeof s?.finish === 'number' ? fromDay(s.finish) : null,
      durationDays: duration?.days ?? null,
      durationSource:
        task.status === 'DONE' ? ('done' as const) : (duration?.source ?? ('unknown' as const)),
      slackDays:
        task.status !== 'DONE' && due !== null && s?.known && s.finish !== null
          ? due - s.finish
          : null,
      onCriticalPath: critical.has(task.id),
    };
  });

  return {
    summary: {
      engineVersion: ENGINE_VERSION,
      asOf: input.today,
      counts,
      projectedFinish: projectedFinish === null ? null : fromDay(projectedFinish),
      targetDate: input.targetDate,
      targetSlackDays:
        target !== null && projectedFinish !== null ? target - projectedFinish : null,
      criticalPath: path,
      unknownForecasts,
      assumptions: MODEL_ASSUMPTIONS,
    },
    findings,
    schedule: scheduleOut,
  };
}
