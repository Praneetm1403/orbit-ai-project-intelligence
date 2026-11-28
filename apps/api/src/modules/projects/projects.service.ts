import type { Project as ProjectRow } from '@prisma/client';
import {
  isDateOrderValid,
  type CreateProjectRequest,
  type Project,
  type UpdateProjectRequest,
} from '@orbit/shared';
import type { Db, Tx } from '../../lib/db';
import type { WorkspaceContext } from '../../lib/context';
import { fromIsoDate, toIsoDate } from '../../lib/dates';
import { invalidField, notFound, versionConflict } from '../../lib/errors';
import { diffChanges, recordActivity } from '../activity/activity';

type Counts = { total: number; done: number };

function toDto(row: ProjectRow, taskCounts: Counts): Project {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    startDate: toIsoDate(row.startDate),
    targetDate: toIsoDate(row.targetDate),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    taskCounts,
  };
}

/** The fields compared for the activity log, as plain values. */
function snapshot(
  p: Pick<ProjectRow, 'name' | 'description' | 'status' | 'startDate' | 'targetDate'>,
) {
  return {
    name: p.name,
    description: p.description,
    status: p.status,
    startDate: toIsoDate(p.startDate),
    targetDate: toIsoDate(p.targetDate),
  };
}

/**
 * Finds a project **within the caller's workspace**. A project id from another workspace gives
 * the same 404 as a made-up one. Every project and task operation starts here.
 */
export async function requireProject(
  db: Db | Tx,
  ctx: WorkspaceContext,
  projectId: string,
): Promise<ProjectRow> {
  const project = await db.project.findFirst({
    where: { id: projectId, organizationId: ctx.organizationId },
  });
  if (!project) throw notFound('Project not found');
  return project;
}

async function countTasks(db: Db | Tx, projectIds: string[]): Promise<Map<string, Counts>> {
  const groups = await db.task.groupBy({
    by: ['projectId', 'status'],
    where: { projectId: { in: projectIds } },
    _count: { _all: true },
  });
  const counts = new Map<string, Counts>(projectIds.map((id) => [id, { total: 0, done: 0 }]));
  for (const g of groups) {
    const c = counts.get(g.projectId);
    if (!c) continue;
    c.total += g._count._all;
    if (g.status === 'DONE') c.done += g._count._all;
  }
  return counts;
}

export function createProjectsService(db: Db) {
  async function withCounts(row: ProjectRow, tx: Db | Tx = db): Promise<Project> {
    const counts = await countTasks(tx, [row.id]);
    return toDto(row, counts.get(row.id) ?? { total: 0, done: 0 });
  }

  return {
    async list(ctx: WorkspaceContext): Promise<Project[]> {
      const rows = await db.project.findMany({
        where: { organizationId: ctx.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      // Two queries in total (projects, then grouped counts), not one count query per project.
      const counts = await countTasks(
        db,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toDto(r, counts.get(r.id) ?? { total: 0, done: 0 }));
    },

    async get(ctx: WorkspaceContext, projectId: string): Promise<Project> {
      return withCounts(await requireProject(db, ctx, projectId));
    },

    async create(ctx: WorkspaceContext, input: CreateProjectRequest): Promise<Project> {
      return db.$transaction(async (tx) => {
        const row = await tx.project.create({
          data: {
            organizationId: ctx.organizationId,
            createdById: ctx.userId,
            name: input.name,
            description: input.description ?? null,
            status: input.status,
            startDate: fromIsoDate(input.startDate ?? null),
            targetDate: fromIsoDate(input.targetDate ?? null),
          },
        });
        await recordActivity(tx, {
          organizationId: ctx.organizationId,
          projectId: row.id,
          actorId: ctx.userId,
          eventType: 'project.created',
          entityType: 'project',
          entityId: row.id,
          metadata: { name: row.name },
        });
        return toDto(row, { total: 0, done: 0 });
      });
    },

    async update(
      ctx: WorkspaceContext,
      projectId: string,
      input: UpdateProjectRequest,
    ): Promise<Project> {
      return db.$transaction(async (tx) => {
        const before = await requireProject(tx, ctx, projectId);
        if (before.version !== input.version) throw versionConflict('project');

        const { version, ...fields } = input;
        const start =
          fields.startDate !== undefined ? fields.startDate : toIsoDate(before.startDate);
        const target =
          fields.targetDate !== undefined ? fields.targetDate : toIsoDate(before.targetDate);
        // Checked on the merged record: the request may change only one of the two dates.
        if (!isDateOrderValid(start, target)) {
          throw invalidField('targetDate', 'Target date cannot be before the start date');
        }

        const provided = Object.fromEntries(
          Object.entries(fields).filter(([, v]) => v !== undefined),
        ) as Partial<ReturnType<typeof snapshot>>;
        const after = { ...snapshot(before), ...provided };
        const changes = diffChanges(snapshot(before), after);
        if (Object.keys(changes).length === 0) return withCounts(before, tx);

        // `version` in the WHERE clause: if another transaction saved in between, nothing
        // matches, count is 0, and we report a conflict instead of overwriting their change.
        const result = await tx.project.updateMany({
          where: { id: projectId, organizationId: ctx.organizationId, version },
          data: {
            name: after.name,
            description: after.description,
            status: after.status,
            startDate: fromIsoDate(after.startDate),
            targetDate: fromIsoDate(after.targetDate),
            version: { increment: 1 },
          },
        });
        if (result.count === 0) throw versionConflict('project');

        await recordActivity(tx, {
          organizationId: ctx.organizationId,
          projectId,
          actorId: ctx.userId,
          eventType: 'project.updated',
          entityType: 'project',
          entityId: projectId,
          metadata: { name: after.name, changes },
        });
        return withCounts(await tx.project.findUniqueOrThrow({ where: { id: projectId } }), tx);
      });
    },

    /** Deletes the project and (by cascade) its tasks. Its history rows stay, detached. */
    async remove(ctx: WorkspaceContext, projectId: string): Promise<void> {
      await db.$transaction(async (tx) => {
        const project = await requireProject(tx, ctx, projectId);
        const counts = await countTasks(tx, [projectId]);
        await tx.project.delete({ where: { id: projectId } });
        await recordActivity(tx, {
          organizationId: ctx.organizationId,
          projectId: null, // the project row is gone; the event belongs to the workspace now
          actorId: ctx.userId,
          eventType: 'project.deleted',
          entityType: 'project',
          entityId: projectId,
          metadata: { name: project.name, tasksDeleted: counts.get(projectId)?.total ?? 0 },
        });
      });
    },
  };
}

export type ProjectsService = ReturnType<typeof createProjectsService>;
