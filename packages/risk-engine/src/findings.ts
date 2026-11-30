import type { Edge, RiskCertainty, RiskFinding, RiskSeverity } from '@orbit/shared';
import { successorsOf } from '@orbit/shared';
import { formatDay, fromDay, toDay } from './days';
import { durationOf, predecessorsOf } from './schedule';
import type { EngineTask, Scheduled } from './types';

/** A task counts as "due soon" this many days ahead. */
export const DUE_SOON_DAYS = 3;

const SEVERITY_ORDER: RiskSeverity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** One level more serious (capped at CRITICAL). */
function bump(s: RiskSeverity, when: boolean): RiskSeverity {
  if (!when) return s;
  return SEVERITY_ORDER[Math.min(SEVERITY_ORDER.indexOf(s) + 1, 3)] ?? 'CRITICAL';
}

/** 1–2 days late: MEDIUM, 3–6: HIGH, a week or more: CRITICAL. */
function byDaysLate(days: number): RiskSeverity {
  return days >= 7 ? 'CRITICAL' : days >= 3 ? 'HIGH' : 'MEDIUM';
}

/**
 * Evidence lists at most this many task ids (the total is in `affectedCount`). Without a cap,
 * overlapping "everything after X" lists grow with the square of the project size.
 */
export const MAX_EVIDENCE_IDS = 50;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const q = (t: EngineTask | undefined) => `“${t?.title ?? 'a task'}”`;

interface Context {
  tasks: ReadonlyMap<string, EngineTask>;
  schedule: ReadonlyMap<string, Scheduled>;
  edges: readonly Edge[];
  today: number;
  critical: ReadonlySet<string>;
}

/**
 * Turns the forward pass into findings. Each rule is independent and documented in
 * docs/risk-engine.md; every number in a finding can be traced to task fields.
 */
export function buildFindings(ctx: Context): RiskFinding[] {
  const { tasks, schedule, today, critical } = ctx;
  const successors = successorsOf(ctx.edges);
  const predecessors = predecessorsOf(ctx.edges);

  /** The finding's own task first, then up to MAX_EVIDENCE_IDS − 1 of the others. */
  const evidenceIds = (id: string, others: readonly string[]) => ({
    taskIds: [id, ...others.slice(0, MAX_EVIDENCE_IDS - 1)],
    ...(others.length > MAX_EVIDENCE_IDS - 1 ? { affectedCount: others.length } : {}),
  });

  /** Unfinished tasks reachable after `id` (everything that waits on it, directly or not). */
  function downstream(id: string): string[] {
    const seen = new Set<string>([id]);
    const queue = [id];
    const out: string[] = [];
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head];
      if (current === undefined) break;
      for (const next of successors.get(current) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
        if (tasks.get(next)?.status !== 'DONE') out.push(next);
      }
    }
    return out;
  }

  /** The chain of drivers that set this task's start, earliest first, ending with the task. */
  function drivingPath(id: string): string[] {
    const path: string[] = [];
    const seen = new Set<string>();
    let current: string | null = id;
    while (current && !seen.has(current)) {
      seen.add(current);
      path.push(current);
      current = schedule.get(current)?.driverId ?? null;
    }
    return path.reverse();
  }

  /** Assumptions that the tasks on a path rely on. */
  function pathAssumptions(path: readonly string[]): string[] {
    const out: string[] = [];
    for (const id of path) {
      const task = tasks.get(id);
      if (!task) continue;
      if (durationOf(task)?.source === 'dates') {
        out.push(`${q(task)} has no estimate; its length is taken from its start and due dates.`);
      }
      if (task.status === 'IN_PROGRESS' && task.startDate && toDay(task.startDate) < today) {
        out.push(`${q(task)} is in progress; its whole estimate is counted from its start date.`);
      }
    }
    return out;
  }

  const findings: RiskFinding[] = [];
  /** Tasks that are a problem themselves, for deciding who is a root cause. */
  const problem = new Set<string>();
  /** Tasks with a BLOCKED finding: how long they stay blocked is unknowable. */
  const blockedIds = new Set<string>();

  for (const task of tasks.values()) {
    if (task.status === 'DONE') continue;
    const s = schedule.get(task.id);
    const onCritical = critical.has(task.id);
    const important = onCritical || task.isMilestone;
    const due = task.dueDate ? toDay(task.dueDate) : null;

    // OVERDUE: the due date has passed and it isn't done. A fact.
    let overdue = false;
    if (due !== null && due < today) {
      overdue = true;
      problem.add(task.id);
      const days = today - due;
      findings.push({
        id: `OVERDUE:${task.id}`,
        type: 'OVERDUE',
        severity: bump(days >= 7 ? 'CRITICAL' : 'HIGH', task.isMilestone),
        certainty: 'CONFIRMED',
        taskId: task.id,
        title: `${q(task)} is ${plural(days, 'day')} overdue`,
        detail: `It was due on ${formatDay(due)} and isn’t done yet.`,
        evidence: {
          taskIds: [task.id],
          dates: { dueDate: fromDay(due), today: fromDay(today) },
          slackDays: -days,
        },
        assumptions: [],
      });
    }

    // BLOCKED: marked blocked, or due to start but still waiting on unfinished tasks.
    const waitingOn = (predecessors.get(task.id) ?? []).filter(
      (p) => tasks.has(p) && tasks.get(p)?.status !== 'DONE',
    );
    const shouldHaveStarted = task.startDate !== null && toDay(task.startDate) <= today;
    if (task.status === 'BLOCKED') {
      problem.add(task.id);
      blockedIds.add(task.id);
      findings.push({
        id: `BLOCKED:${task.id}`,
        type: 'BLOCKED',
        severity: bump('HIGH', onCritical),
        certainty: 'CONFIRMED',
        taskId: task.id,
        title: `${q(task)} is blocked`,
        detail: task.blockedReason
          ? `Reason given: ${task.blockedReason}`
          : 'It’s marked blocked, with no reason given.',
        evidence: evidenceIds(task.id, waitingOn),
        assumptions: [],
      });
    } else if (shouldHaveStarted && waitingOn.length > 0 && task.startDate) {
      problem.add(task.id);
      blockedIds.add(task.id);
      findings.push({
        id: `BLOCKED:${task.id}`,
        type: 'BLOCKED',
        severity: bump('MEDIUM', onCritical),
        certainty: 'CONFIRMED',
        taskId: task.id,
        title: `${q(task)} can’t start yet`,
        detail: `It was planned to start on ${formatDay(toDay(task.startDate))} but still waits on ${waitingOn
          .map((p) => q(tasks.get(p)))
          .join(', ')}.`,
        evidence: { ...evidenceIds(task.id, waitingOn), dates: { startDate: task.startDate } },
        assumptions: [],
      });
    }

    // PROJECTED_LATE: the forecast finish is after the due date (and it isn't overdue yet).
    let late = false;
    if (!overdue && due !== null && s?.known && s.finish !== null && s.finish > due) {
      late = true;
      problem.add(task.id);
      const days = s.finish - due;
      const path = drivingPath(task.id);
      const driver = s.driverId ? tasks.get(s.driverId) : undefined;
      const duration = durationOf(task);
      const start = s.start ?? today; // always set when the forecast is known
      findings.push({
        id: `PROJECTED_LATE:${task.id}`,
        type: 'PROJECTED_LATE',
        severity: bump(byDaysLate(days), important),
        certainty: 'PROJECTED',
        taskId: task.id,
        title: `${q(task)} is projected ${plural(days, 'day')} late`,
        detail:
          duration?.days === 0
            ? `It can happen on ${formatDay(s.finish)} at the earliest` +
              (driver ? `, once ${q(driver)} is finished` : '') +
              `. It’s due on ${formatDay(due)}.`
            : (task.status === 'IN_PROGRESS' && start < today
                ? `It started on ${formatDay(start)}`
                : `It can start on ${formatDay(start)} at the earliest`) +
              (driver ? `, after ${q(driver)} finishes` : '') +
              `, and takes ${plural(duration?.days ?? 0, 'day')}, so it finishes on ${formatDay(s.finish)}. ` +
              `It’s due on ${formatDay(due)}.`,
        evidence: {
          taskIds: [task.id, ...path.filter((p) => p !== task.id)],
          path,
          dates: {
            projectedStart: fromDay(start),
            projectedFinish: fromDay(s.finish),
            dueDate: fromDay(due),
          },
          slackDays: -days,
        },
        assumptions: pathAssumptions(path),
      });
    }

    // DUE_SOON: due within the next few days, and not already flagged as late.
    if (!overdue && !late && due !== null && due - today <= DUE_SOON_DAYS) {
      const days = due - today;
      findings.push({
        id: `DUE_SOON:${task.id}`,
        type: 'DUE_SOON',
        severity: important ? 'MEDIUM' : 'LOW',
        certainty: 'CONFIRMED',
        taskId: task.id,
        title:
          days === 0
            ? `${q(task)} is due today`
            : days === 1
              ? `${q(task)} is due tomorrow`
              : `${q(task)} is due in ${days} days`,
        detail: `Due on ${formatDay(due)}.`,
        evidence: { taskIds: [task.id], dates: { dueDate: fromDay(due) }, slackDays: days },
        assumptions: [],
      });
    }

    // MISSING_SCHEDULE_DATA: no estimate and no dates, so the forecast stops here. Only the
    // first gap on a path (its own start is still known) lists what it hides; a gap behind
    // another gap would repeat the same list.
    if (!durationOf(task)) {
      const isFirstGap = s?.start !== null && s?.start !== undefined;
      const after = isFirstGap ? downstream(task.id) : [];
      const milestone = after.map((id) => tasks.get(id)).find((t) => t?.isMilestone);
      findings.push({
        id: `MISSING_SCHEDULE_DATA:${task.id}`,
        type: 'MISSING_SCHEDULE_DATA',
        severity: milestone || task.isMilestone ? 'MEDIUM' : 'LOW',
        certainty: 'CONFIRMED',
        taskId: task.id,
        title: `${q(task)} has no estimate`,
        detail:
          (!isFirstGap
            ? 'Orbit can’t forecast when it will finish (something before it has no estimate either).'
            : after.length > 0
              ? `Orbit can’t forecast it, or the ${plural(after.length, 'task')} after it` +
                (milestone ? `, including the milestone ${q(milestone)}.` : '.')
              : 'Orbit can’t forecast when it will finish.') +
          ' Add an estimate, or start and due dates.',
        evidence: evidenceIds(task.id, after),
        assumptions: [],
      });
    }
  }

  // DOWNSTREAM_IMPACT: one finding per root cause, so a chain of late tasks reads as one
  // story ("Auth API holds up 3 tasks") instead of three overlapping warnings.
  for (const id of problem) {
    const s = schedule.get(id);
    const driverIsProblem = s?.driverId ? problem.has(s.driverId) : false;
    if (driverIsProblem) continue;
    const after = downstream(id);
    if (after.length === 0) continue;
    const task = tasks.get(id);
    const blocked = blockedIds.has(id);
    const allKnown = after.every((a) => schedule.get(a)?.known);
    const certainty: RiskCertainty = blocked || !allKnown ? 'POSSIBLE' : 'PROJECTED';
    const reachesImportant = after.some((a) => critical.has(a) || tasks.get(a)?.isMilestone);
    const names = after.slice(0, 3).map((a) => q(tasks.get(a)));
    findings.push({
      id: `DOWNSTREAM_IMPACT:${id}`,
      type: 'DOWNSTREAM_IMPACT',
      severity: reachesImportant ? 'HIGH' : 'MEDIUM',
      certainty,
      taskId: id,
      title: `${q(task)} holds up ${plural(after.length, 'task')}`,
      detail:
        `Everything that waits on it may slip: ${names.join(', ')}` +
        (after.length > 3 ? ` and ${after.length - 3} more.` : '.') +
        (certainty === 'POSSIBLE' ? ' How much depends on things Orbit can’t know yet.' : ''),
      evidence: evidenceIds(id, after),
      assumptions: [],
    });
  }

  return findings.sort(compareFindings(tasks));
}

const CERTAINTY_ORDER: RiskCertainty[] = ['CONFIRMED', 'PROJECTED', 'POSSIBLE'];
const TYPE_ORDER = [
  'OVERDUE',
  'BLOCKED',
  'PROJECTED_LATE',
  'DOWNSTREAM_IMPACT',
  'DUE_SOON',
  'MISSING_SCHEDULE_DATA',
];

/** Plain code-point comparison: unlike localeCompare, the same on every machine. */
const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);

/** Most serious first; then the surest; then by type and task title, so order is stable. */
function compareFindings(tasks: ReadonlyMap<string, EngineTask>) {
  return (a: RiskFinding, b: RiskFinding) =>
    SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity) ||
    CERTAINTY_ORDER.indexOf(a.certainty) - CERTAINTY_ORDER.indexOf(b.certainty) ||
    TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
    cmp(tasks.get(a.taskId)?.title ?? '', tasks.get(b.taskId)?.title ?? '') ||
    cmp(a.id, b.id);
}
