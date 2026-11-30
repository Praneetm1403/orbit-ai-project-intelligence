import type { Edge } from '@orbit/shared';
import { toDay } from './days';
import type { Duration, EngineTask, Scheduled } from './types';

/** For each task, the tasks it waits on, in the order their edges are listed. */
export function predecessorsOf(edges: readonly Edge[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const e of edges) {
    const list = map.get(e.successorId);
    if (list) list.push(e.predecessorId);
    else map.set(e.successorId, [e.predecessorId]);
  }
  return map;
}

/**
 * How long a task takes (ADR-0005):
 * - a milestone is a point in time: 0 days;
 * - else its estimate;
 * - else inferred from its own start and due dates (both days count: 1–3 Dec is 3 days);
 * - else unknown (null). Never guessed.
 */
export function durationOf(task: EngineTask): Duration | null {
  if (task.isMilestone) return { days: 0, source: 'milestone' };
  if (task.estimatedDays !== null) return { days: task.estimatedDays, source: 'estimate' };
  if (task.startDate && task.dueDate) {
    return { days: toDay(task.dueDate) - toDay(task.startDate) + 1, source: 'dates' };
  }
  return null;
}

/**
 * The earliest a task could start, from its own data alone (ignoring what it waits on):
 * - in progress with a start date: it already started then (possibly in the past);
 * - otherwise: today, or its planned start date if that's later. Work can't start in the past.
 */
export function ownFloor(task: EngineTask, today: number): number {
  if (task.status === 'IN_PROGRESS' && task.startDate) return toDay(task.startDate);
  return task.startDate ? Math.max(today, toDay(task.startDate)) : today;
}

/** A DONE task: finished on its completion date, and it constrains nothing after it. */
export function doneSchedule(task: EngineTask): Scheduled {
  return {
    taskId: task.id,
    known: true,
    start: null,
    finish: task.completedOn ? toDay(task.completedOn) : null,
    nextStart: null,
    driverId: null,
    duration: null,
    done: true,
  };
}

/**
 * THE FORWARD PASS. Works out when every task can start and finish, visiting tasks in
 * topological order (`order`, from your `topologicalSort`) so that everything a task waits on
 * has already been scheduled when we reach it.
 *
 * For each task id in `order` (look it up in `tasks`; skip ids that aren't there):
 *
 *   1. If it's DONE, record `doneSchedule(task)` and move on.
 *   2. Let `duration = durationOf(task)`. Start with `start = ownFloor(task, today)`,
 *      `driverId = null`, and `blocked = false` ("something before it is unknown").
 *   3. For each predecessor id `p` in `predecessors.get(task.id)` (may be undefined: none):
 *        - let `s = result.get(p)`. If there is no `s` (not scheduled), treat it as unknown.
 *        - if `s.done`: ignore it (a finished task holds nothing up).
 *        - else if `!s.known`: `blocked = true` (we can't know when this task starts).
 *        - else if `s.nextStart > start`: `start = s.nextStart`, `driverId = p`.
 *          (Strictly greater, so on a tie the first predecessor listed stays the driver.)
 *   4. If `blocked`: record `{ known: false, start: null, finish: null, nextStart: null,
 *      driverId: null, duration, done: false }`.
 *   5. Else if `duration` is null: the start is known but the finish isn't. Record
 *      `{ known: false, start, finish: null, nextStart: null, driverId, duration: null, done: false }`.
 *   6. Else:
 *        - `finish = duration.days === 0 ? start : start + duration.days - 1`
 *        - an unfinished task can't finish in the past: `finish = Math.max(finish, today)`
 *          (matters for in-progress tasks that started a while ago)
 *        - `nextStart = duration.days === 0 ? finish : finish + 1`
 *        - record `{ known: true, start, finish, nextStart, driverId, duration, done: false }`.
 *
 * Return the Map from task id to its `Scheduled`. Tasks not in `order` (on a cycle) are simply
 * absent; the caller handles them.
 *
 * Target complexity: O(V + E). Each task is visited once and each edge read once.
 */
export function forwardPass(
  order: readonly string[],
  tasks: ReadonlyMap<string, EngineTask>,
  predecessors: ReadonlyMap<string, readonly string[]>,
  today: number,
): Map<string, Scheduled> {
  const result = new Map<string, Scheduled>();

  // Step 1: Visit tasks in topological order
  for (const id of order) {
    const task = tasks.get(id);

    // Skip IDs that don't exist in the tasks Map
    if (!task) continue;

    // Step 2: Completed tasks don't constrain successors
    if (task.status === 'DONE') {
      result.set(id, doneSchedule(task));
      continue;
    }

    // Step 3: Initialize scheduling information
    const duration = durationOf(task);
    let start = ownFloor(task, today);
    let driverId: string | null = null;
    let blocked = false;

    // Step 4: Check all predecessors
    for (const p of predecessors.get(id) ?? []) {
      const s = result.get(p);

      // Predecessor hasn't been scheduled
      if (!s) {
        blocked = true;
        continue;
      }

      // Completed predecessors don't hold this task up
      if (s.done) continue;

      // Unknown predecessor schedule blocks this task
      if (!s.known) {
        blocked = true;
        continue;
      }

      // Find the predecessor that forces this task to start latest
      if (s.nextStart !== null && s.nextStart > start) {
        start = s.nextStart;
        driverId = p;
      }
    }

    // Step 5: If any predecessor is unknown, this task is blocked
    if (blocked) {
      result.set(id, {
        taskId: id,
        known: false,
        start: null,
        finish: null,
        nextStart: null,
        driverId: null,
        duration,
        done: false,
      });

      continue;
    }

    // Step 6: Duration is unknown, but start date is known
    if (duration === null) {
      result.set(id, {
        taskId: id,
        known: false,
        start,
        finish: null,
        nextStart: null,
        driverId,
        duration: null,
        done: false,
      });

      continue;
    }

    // Step 7: Calculate finish date
    let finish = duration.days === 0 ? start : start + duration.days - 1;

    // An unfinished task cannot finish in the past
    finish = Math.max(finish, today);

    // Step 8: Calculate when successors can start
    const nextStart = duration.days === 0 ? finish : finish + 1;

    // Step 9: Save the completed schedule calculation
    result.set(id, {
      taskId: id,
      known: true,
      start,
      finish,
      nextStart,
      driverId,
      duration,
      done: false,
    });
  }

  return result;
}

/**
 * The critical path: the chain of tasks that sets the project's finish date. Any delay on it
 * delays the end.
 *
 * Pick the end: among unfinished tasks with a known finish, the milestone that finishes last
 * (if there are milestones), else whichever task finishes last. Then follow `driverId` back
 * to the task whose start was set by its own floor. Returned earliest first.
 *
 * This is the forward pass's "driving path". In classic critical path method terms, it's the
 * chain of zero-float tasks leading to the end task.
 */
export function criticalPath(
  order: readonly string[],
  schedule: ReadonlyMap<string, Scheduled>,
  tasks: ReadonlyMap<string, EngineTask>,
): string[] {
  let end: Scheduled | null = null;
  let endIsMilestone = false;
  for (const id of order) {
    const s = schedule.get(id);
    const task = tasks.get(id);
    if (!s || !task || s.done || !s.known || s.finish === null) continue;
    const better =
      end === null ||
      (task.isMilestone && !endIsMilestone) ||
      (task.isMilestone === endIsMilestone && s.finish > (end.finish ?? -Infinity));
    if (better) {
      end = s;
      endIsMilestone = task.isMilestone;
    }
  }
  const path: string[] = [];
  const seen = new Set<string>();
  let current: Scheduled | undefined = end ?? undefined;
  while (current && !seen.has(current.taskId)) {
    seen.add(current.taskId);
    path.push(current.taskId);
    current = current.driverId ? schedule.get(current.driverId) : undefined;
  }
  return path.reverse();
}
