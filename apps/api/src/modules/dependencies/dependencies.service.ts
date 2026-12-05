import type { TaskDependency } from '@prisma/client';
import {
  findPath,
  topologicalSort,
  type CreateDependencyRequest,
  type Dependency,
  type GraphResponse,
} from '@orbit/shared';
import type { Db, Tx } from '../../lib/db';
import { isUniqueViolation } from '../../lib/db';
import type { WorkspaceContext } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { recordActivity } from '../activity/activity';
import { requireProject } from '../projects/projects.service';
import { toTaskDto, withAssignee } from '../tasks/tasks.service';

function toDto(row: TaskDependency): Dependency {
  return {
    id: row.id,
    predecessorId: row.predecessorId,
    successorId: row.successorId,
    createdAt: row.createdAt.toISOString(),
  };
}

const edgeSelect = { predecessorId: true, successorId: true } as const;

const dependencyExists = () =>
  new AppError(409, 'DEPENDENCY_EXISTS', 'These tasks are already linked');

/**
 * Serializes dependency changes within one project.
 *
 * Why: the cycle check reads the current edges, then inserts. Two requests adding A→B and B→A
 * at the same moment would each see a graph without the other's edge, both pass, and together
 * form a cycle. With this lock the second request waits, then re-reads the edges including
 * the first one's, and is rejected. Other projects aren't affected.
 *
 * NO KEY UPDATE, not UPDATE: it still serializes dependency changes, but doesn't block the
 * foreign-key checks of rows that reference the project (activity events, new tasks). With
 * FOR UPDATE, linking could deadlock with a task being deleted at the same moment (see
 * lockOrganization in orgs.service.ts for the same problem, found by CI).
 */
async function lockProject(tx: Tx, projectId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR NO KEY UPDATE`;
}

export function createDependenciesService(db: Db) {
  return {
    async list(ctx: WorkspaceContext, projectId: string): Promise<Dependency[]> {
      await requireProject(db, ctx, projectId);
      const rows = await db.taskDependency.findMany({
        where: { projectId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toDto);
    },

    async create(
      ctx: WorkspaceContext,
      projectId: string,
      input: CreateDependencyRequest,
    ): Promise<Dependency> {
      try {
        return await db.$transaction(async (tx) => {
          await requireProject(tx, ctx, projectId);
          await lockProject(tx, projectId);

          // Both tasks must belong to this project (the composite FKs would refuse otherwise,
          // but a clear 404 is friendlier than a constraint error).
          const tasks = await tx.task.findMany({
            where: { projectId, id: { in: [input.predecessorId, input.successorId] } },
            select: { id: true, title: true },
          });
          if (tasks.length !== 2) throw notFound('Task not found in this project');

          // One query loads the whole graph; the search then runs in memory.
          const edges = await tx.taskDependency.findMany({
            where: { projectId },
            select: edgeSelect,
          });
          if (
            edges.some(
              (e) => e.predecessorId === input.predecessorId && e.successorId === input.successorId,
            )
          ) {
            throw dependencyExists();
          }

          // Adding P → S closes a loop exactly when S can already reach P.
          const loop = findPath(edges, input.successorId, input.predecessorId);
          if (loop) {
            const titles = await tx.task.findMany({
              where: { id: { in: loop } },
              select: { id: true, title: true },
            });
            const name = new Map(titles.map((t) => [t.id, t.title]));
            // The loop as the user would read it: P → S → … → P.
            const shown = [input.predecessorId, ...loop].map((id) => `“${name.get(id) ?? id}”`);
            throw new AppError(
              409,
              'DEPENDENCY_CYCLE',
              `That would create a loop: ${shown.join(' → ')}. A task can't (even indirectly) wait for itself.`,
            );
          }

          const row = await tx.taskDependency.create({
            data: { projectId, createdById: ctx.userId, ...input },
          });
          const title = new Map(tasks.map((t) => [t.id, t.title]));
          await recordActivity(tx, {
            organizationId: ctx.organizationId,
            projectId,
            actorId: ctx.userId,
            eventType: 'dependency.created',
            entityType: 'dependency',
            entityId: row.id,
            metadata: {
              predecessor: { id: input.predecessorId, title: title.get(input.predecessorId) ?? '' },
              successor: { id: input.successorId, title: title.get(input.successorId) ?? '' },
            },
          });
          return toDto(row);
        });
      } catch (err) {
        // Belt and braces: the unique index on (predecessor_id, successor_id) is the final word.
        if (isUniqueViolation(err)) throw dependencyExists();
        throw err;
      }
    },

    async remove(ctx: WorkspaceContext, projectId: string, dependencyId: string): Promise<void> {
      await db.$transaction(async (tx) => {
        await requireProject(tx, ctx, projectId);
        const row = await tx.taskDependency.findFirst({
          where: { id: dependencyId, projectId },
          include: {
            predecessor: { select: { title: true } },
            successor: { select: { title: true } },
          },
        });
        if (!row) throw notFound('Dependency not found');
        await tx.taskDependency.delete({ where: { id: row.id } });
        await recordActivity(tx, {
          organizationId: ctx.organizationId,
          projectId,
          actorId: ctx.userId,
          eventType: 'dependency.deleted',
          entityType: 'dependency',
          entityId: row.id,
          metadata: {
            predecessor: { id: row.predecessorId, title: row.predecessor.title },
            successor: { id: row.successorId, title: row.successor.title },
          },
        });
      });
    },

    /** Tasks, edges, and a dependency order, for the graph view (and the M5 risk engine). */
    async graph(ctx: WorkspaceContext, projectId: string): Promise<GraphResponse> {
      await requireProject(db, ctx, projectId);
      const [tasks, deps] = await Promise.all([
        db.task.findMany({
          where: { projectId },
          include: withAssignee,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: 1000,
        }),
        db.taskDependency.findMany({
          where: { projectId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
      ]);
      const sorted = topologicalSort(
        tasks.map((t) => t.id),
        deps,
      );
      // The API never stores a cycle, so `ok` is expected; fall back gracefully if it isn't.
      const order = sorted.ok ? sorted.order : tasks.map((t) => t.id);
      return { tasks: tasks.map(toTaskDto), dependencies: deps.map(toDto), order };
    },
  };
}

export type DependenciesService = ReturnType<typeof createDependenciesService>;
