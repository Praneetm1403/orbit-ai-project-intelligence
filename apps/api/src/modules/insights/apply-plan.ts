import type { ProjectChangeSet, ProposalChange, TaskChangeSet } from '@orbit/shared';

/** A task as it is now (read under a row lock), with the fields a proposal can affect. */
export type CurrentTask = {
  id: string;
  title: string;
  version: number;
  isMilestone: boolean;
  startDate: string | null;
  dueDate: string | null;
};

/** The project as it is now (read under a row lock). */
export type CurrentProject = {
  version: number;
  startDate: string | null;
  targetDate: string | null;
};

export type ApplyPlan =
  | {
      ok: true;
      tasks: { taskId: string; set: TaskChangeSet }[];
      project: ProjectChangeSet | null;
    }
  /** Something changed since the proposal was written: it must not be applied. */
  | { ok: false; reason: 'STALE'; message: string }
  /** The data hasn't changed, but a change would break a rule (for example dates out of order). */
  | { ok: false; reason: 'INVALID'; message: string };

/**
 * YOUR M7 ASSIGNMENT. Decides whether a proposal can be applied to the data as it is NOW, and if
 * so, exactly what to write. Pure: the approve transaction reads the current rows under a lock,
 * calls this, and then writes (or marks the proposal STALE). The same function checks proposals
 * when they're created. Keeping the decision pure makes every rule testable without a database.
 *
 * Go through `changes` in order. Return the FIRST problem found:
 *
 *   For an UPDATE_PROJECT change:
 *     1. `project.version !== change.expectedVersion` → STALE,
 *        message 'The project was changed after this proposal was made.'
 *     2. The merged target date (`change.set.targetDate` if it's not undefined, else
 *        `project.targetDate`) is before `project.startDate` (both non-null) → INVALID,
 *        message 'The new target date is before the project’s start date.'
 *     3. Otherwise remember `change.set` as the project write.
 *
 *   For an UPDATE_TASK change, with `task = tasks.get(change.taskId)`:
 *     1. No such task → STALE, message 'A task in this proposal was deleted after it was made.'
 *     2. `task.version !== change.expectedVersion` → STALE,
 *        message `“${task.title}” was changed after this proposal was made.`
 *     3. Merge the dates: start = `change.set.startDate` if it's not undefined, else
 *        `task.startDate`; same for due. If both are non-null and due < start → INVALID,
 *        message `“${task.title}” would be due before it starts.`
 *     4. `task.isMilestone` and `(change.set.estimatedDays ?? 0) > 0` → INVALID,
 *        message `“${task.title}” is a milestone, so it can’t take days.`
 *     5. Otherwise add `{ taskId: task.id, set: change.set }` to the task writes.
 *
 * If nothing failed: `{ ok: true, tasks: <task writes in order>, project: <project write or null> }`.
 *
 * Careful: `undefined` means "this change doesn't touch the field", but `null` means "clear it".
 * Use `!== undefined`, not `??`, when merging. YYYY-MM-DD strings compare correctly as strings.
 *
 * Tests: `npx vitest run src/modules/insights/apply-plan.test.ts` in apps/api.
 */

export function planApply(
  changes: readonly ProposalChange[],
  tasks: ReadonlyMap<string, CurrentTask>,
  project: CurrentProject,
): ApplyPlan {
  const taskWrites: { taskId: string; set: TaskChangeSet }[] = [];
  let projectWrite: ProjectChangeSet | null = null;

  for (const change of changes) {
    // 1. Handle project updates
    if (change.op === 'UPDATE_PROJECT') {
      // Check project version
      if (project.version !== change.expectedVersion) {
        return {
          ok: false,
          reason: 'STALE',
          message: 'The project was changed after this proposal was made.',
        };
      }

      // Merge proposed target date with existing target date
      const newTargetDate =
        change.set.targetDate !== undefined ? change.set.targetDate : project.targetDate;

      // Validate project dates
      if (
        project.startDate !== null &&
        newTargetDate !== null &&
        newTargetDate < project.startDate
      ) {
        return {
          ok: false,
          reason: 'INVALID',
          message: 'The new target date is before the project’s start date.',
        };
      }

      projectWrite = change.set;
    }

    // 2. Handle task updates
    else if (change.op === 'UPDATE_TASK') {
      // Find the task
      const task = tasks.get(change.taskId);

      // Check whether task exists
      if (!task) {
        return {
          ok: false,
          reason: 'STALE',
          message: 'A task in this proposal was deleted after it was made.',
        };
      }

      // Check task version
      if (task.version !== change.expectedVersion) {
        return {
          ok: false,
          reason: 'STALE',
          message: `“${task.title}” was changed after this proposal was made.`,
        };
      }

      // Merge proposed dates with existing dates
      const newStartDate =
        change.set.startDate !== undefined ? change.set.startDate : task.startDate;

      const newDueDate = change.set.dueDate !== undefined ? change.set.dueDate : task.dueDate;

      // Validate date order
      if (newStartDate !== null && newDueDate !== null && newDueDate < newStartDate) {
        return {
          ok: false,
          reason: 'INVALID',
          message: `“${task.title}” would be due before it starts.`,
        };
      }

      // Milestones cannot have positive estimated duration
      if (task.isMilestone && (change.set.estimatedDays ?? 0) > 0) {
        return {
          ok: false,
          reason: 'INVALID',
          message: `“${task.title}” is a milestone, so it can’t take days.`,
        };
      }

      // Store valid task change
      taskWrites.push({
        taskId: task.id,
        set: change.set,
      });
    }
  }

  // All changes are valid
  return {
    ok: true,
    tasks: taskWrites,
    project: projectWrite,
  };
}
