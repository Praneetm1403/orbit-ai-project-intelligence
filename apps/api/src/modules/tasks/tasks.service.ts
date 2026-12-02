import type { Task as TaskRow } from '@prisma/client';
import {
  isDateOrderValid,
  type CreateTaskRequest,
  type Task,
  type TaskStatus,
  type UpdateTaskRequest,
} from '@orbit/shared';
import type { Db, Tx } from '../../lib/db';
import type { WorkspaceContext } from '../../lib/context';
import { fromIsoDate, toIsoDate } from '../../lib/dates';
import { invalidField, notFound, versionConflict } from '../../lib/errors';
import { diffChanges, recordActivity } from '../activity/activity';
import { requireProject } from '../projects/projects.service';

export type TaskWithAssignee = TaskRow & { assignee: { id: string; name: string } | null };
export const withAssignee = { assignee: { select: { id: true, name: true } } } as const;

export function toTaskDto(row: TaskWithAssignee): Task {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    isMilestone: row.isMilestone,
    assignee: row.assignee,
    startDate: toIsoDate(row.startDate),
    dueDate: toIsoDate(row.dueDate),
    estimatedDays: row.estimatedDays,
    blockedReason: row.blockedReason,
    completedAt: row.completedAt?.toISOString() ?? null,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Editable fields as plain values: what the activity log compares. */
type Snapshot = {
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskRow['priority'];
  isMilestone: boolean;
  assigneeId: string | null;
  startDate: string | null;
  dueDate: string | null;
  estimatedDays: number | null;
  blockedReason: string | null;
};

function snapshot(t: TaskRow): Snapshot {
  return {
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    isMilestone: t.isMilestone,
    assigneeId: t.assigneeId,
    startDate: toIsoDate(t.startDate),
    dueDate: toIsoDate(t.dueDate),
    estimatedDays: t.estimatedDays,
    blockedReason: t.blockedReason,
  };
}

/**
 * Rules that depend on several fields at once, applied to the *complete* task after merging
 * the request onto the current values. Returns the normalized task, or throws a 400.
 */
function applyRules(t: Snapshot): Snapshot {
  if (!isDateOrderValid(t.startDate, t.dueDate)) {
    throw invalidField('dueDate', 'Due date cannot be before the start date');
  }
  if (t.isMilestone && t.estimatedDays !== null && t.estimatedDays > 0) {
    throw invalidField('estimatedDays', 'A milestone is a point in time and has no duration');
  }
  return {
    ...t,
    estimatedDays: t.isMilestone ? 0 : t.estimatedDays,
    // A blocked reason only makes sense while the task is blocked.
    blockedReason: t.status === 'BLOCKED' ? t.blockedReason : null,
  };
}

/**
 * Proves the assignee is a member of this workspace, and holds a SHARE lock on their membership
 * row until the transaction ends. Removing a member deletes that row, which needs an exclusive
 * lock, so a removal running at the same moment waits for us, then unassigns the task we just
 * assigned. Without the lock a task could end up assigned to someone who already left.
 */
async function assertAssignable(tx: Tx, organizationId: string, userId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM memberships
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
    FOR SHARE`;
  if (rows.length === 0) {
    throw invalidField('assigneeId', 'The assignee must be a member of this workspace');
  }
}

function toColumns(s: Snapshot) {
  return {
    ...s,
    startDate: fromIsoDate(s.startDate),
    dueDate: fromIsoDate(s.dueDate),
  };
}

const taskNotFound = () => notFound('Task not found');

export type TaskSnapshot = Snapshot;

/**
 * Merges `provided` onto the task, applies the task rules, and saves it with an activity event,
 * inside the caller's transaction. The single path for changing a task: used by the task
 * editor and by approved proposals (which pass `proposalId`, recorded in the event).
 *
 * The caller must already have checked `current.version`. The update is still conditional on
 * that version, so a concurrent writer is detected instead of overwritten. Returns false when
 * nothing changed.
 */
export async function updateTaskInTx(
  tx: Tx,
  ctx: WorkspaceContext,
  current: TaskRow,
  provided: Partial<Snapshot>,
  proposalId?: string,
): Promise<boolean> {
  const before = snapshot(current);
  const after = applyRules({ ...before, ...provided });

  const changes = diffChanges(before, after);
  if (Object.keys(changes).length === 0) return false;
  if (changes.assigneeId && after.assigneeId) {
    await assertAssignable(tx, ctx.organizationId, after.assigneeId);
  }

  // completedAt is server-managed: stamped on entering DONE, cleared on leaving it.
  const completedAt = after.status !== 'DONE' ? null : (current.completedAt ?? new Date());

  const result = await tx.task.updateMany({
    where: { id: current.id, projectId: current.projectId, version: current.version },
    data: { ...toColumns(after), completedAt, version: { increment: 1 } },
  });
  if (result.count === 0) throw versionConflict('task');

  await recordActivity(tx, {
    organizationId: ctx.organizationId,
    projectId: current.projectId,
    actorId: ctx.userId,
    eventType: 'task.updated',
    entityType: 'task',
    entityId: current.id,
    metadata: { title: after.title, changes, ...(proposalId ? { proposalId } : {}) },
  });
  return true;
}

export function createTasksService(db: Db) {
  return {
    async list(ctx: WorkspaceContext, projectId: string): Promise<Task[]> {
      await requireProject(db, ctx, projectId);
      const rows = await db.task.findMany({
        where: { projectId },
        include: withAssignee,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 1000, // small-team projects; see docs/plan.md known limitations
      });
      return rows.map(toTaskDto);
    },

    async get(ctx: WorkspaceContext, projectId: string, taskId: string): Promise<Task> {
      await requireProject(db, ctx, projectId);
      const row = await db.task.findFirst({
        where: { id: taskId, projectId },
        include: withAssignee,
      });
      if (!row) throw taskNotFound();
      return toTaskDto(row);
    },

    async create(
      ctx: WorkspaceContext,
      projectId: string,
      input: CreateTaskRequest,
    ): Promise<Task> {
      return db.$transaction(async (tx) => {
        await requireProject(tx, ctx, projectId);
        const fields = applyRules({
          title: input.title,
          description: input.description ?? null,
          status: input.status,
          priority: input.priority,
          isMilestone: input.isMilestone,
          assigneeId: input.assigneeId ?? null,
          startDate: input.startDate ?? null,
          dueDate: input.dueDate ?? null,
          estimatedDays: input.estimatedDays ?? null,
          blockedReason: input.blockedReason ?? null,
        });
        if (fields.assigneeId) await assertAssignable(tx, ctx.organizationId, fields.assigneeId);

        const row = await tx.task.create({
          data: {
            ...toColumns(fields),
            organizationId: ctx.organizationId,
            projectId,
            createdById: ctx.userId,
            completedAt: fields.status === 'DONE' ? new Date() : null,
          },
          include: withAssignee,
        });
        await recordActivity(tx, {
          organizationId: ctx.organizationId,
          projectId,
          actorId: ctx.userId,
          eventType: 'task.created',
          entityType: 'task',
          entityId: row.id,
          metadata: { title: row.title },
        });
        return toTaskDto(row);
      });
    },

    /**
     * Optimistic concurrency, in two layers:
     *  1. Fast check: if the version the client sent isn't the current one, fail at once.
     *  2. Safety net: the UPDATE itself says `WHERE version = <sent>`. Two requests can both
     *     pass step 1; PostgreSQL makes the second UPDATE wait for the first, then re-checks
     *     the WHERE against the new row, matches nothing, and we return 409 instead of
     *     silently overwriting the first person's change ("lost update").
     */
    async update(
      ctx: WorkspaceContext,
      projectId: string,
      taskId: string,
      input: UpdateTaskRequest,
    ): Promise<Task> {
      return db.$transaction(async (tx) => {
        await requireProject(tx, ctx, projectId);
        const current = await tx.task.findFirst({
          where: { id: taskId, projectId },
          include: withAssignee,
        });
        if (!current) throw taskNotFound();
        if (current.version !== input.version) throw versionConflict('task');

        const { version: _checked, ...requested } = input;
        void _checked; // checked above
        const provided = Object.fromEntries(
          Object.entries(requested).filter(([, v]) => v !== undefined),
        ) as Partial<TaskSnapshot>;
        const saved = await updateTaskInTx(tx, ctx, current, provided);
        if (!saved) return toTaskDto(current); // nothing to save
        return toTaskDto(
          await tx.task.findUniqueOrThrow({ where: { id: taskId }, include: withAssignee }),
        );
      });
    },

    async remove(ctx: WorkspaceContext, projectId: string, taskId: string): Promise<void> {
      await db.$transaction(async (tx) => {
        await requireProject(tx, ctx, projectId);
        const task = await tx.task.findFirst({ where: { id: taskId, projectId } });
        if (!task) throw taskNotFound();
        // Its dependency edges are removed by ON DELETE CASCADE; count them for the history.
        const dependenciesRemoved = await tx.taskDependency.count({
          where: { OR: [{ predecessorId: taskId }, { successorId: taskId }] },
        });
        await tx.task.delete({ where: { id: taskId } });
        await recordActivity(tx, {
          organizationId: ctx.organizationId,
          projectId,
          actorId: ctx.userId,
          eventType: 'task.deleted',
          entityType: 'task',
          entityId: taskId,
          metadata: { title: task.title, dependenciesRemoved },
        });
      });
    },
  };
}

export type TasksService = ReturnType<typeof createTasksService>;
