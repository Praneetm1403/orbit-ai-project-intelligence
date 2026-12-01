import { randomUUID } from 'node:crypto';
import type { PlanDraft as PlanDraftRow } from '@prisma/client';
import {
  planSchema,
  validatePlan,
  type AcceptPlanRequest,
  type GeneratePlanRequest,
  type Plan,
  type PlanDraft,
  type Project,
} from '@orbit/shared';
import type { WorkspaceContext } from '../../lib/context';
import type { Db } from '../../lib/db';
import { fromIsoDate } from '../../lib/dates';
import { AppError, conflict, notFound } from '../../lib/errors';
import { recordActivity } from '../activity/activity';
import { jsonParser, type AiService } from '../ai/ai.service';
import type { ProjectsService } from '../projects/projects.service';
import { PLAN_JSON_SCHEMA, PLAN_SYSTEM_PROMPT, planUserPrompt } from './plan.prompt';

function toDto(row: PlanDraftRow): PlanDraft {
  return {
    id: row.id,
    brief: row.brief,
    plan: planSchema.parse(row.plan),
    status: row.status,
    projectId: row.projectId,
    provider: row.provider,
    createdAt: row.createdAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
  };
}

/** A milestone is a point in time. If the model gave one a null estimate, 0 is the only answer. */
function normalize(plan: Plan): Plan {
  return {
    ...plan,
    tasks: plan.tasks.map((t) =>
      t.isMilestone && t.estimatedDays === null ? { ...t, estimatedDays: 0 } : t,
    ),
  };
}

/** Validation failures in the plan the user accepts, as a normal 400 with field paths. */
function planInvalid(issues: { path: string; message: string }[]) {
  return new AppError(
    400,
    'VALIDATION_ERROR',
    issues[0]?.message ?? 'The plan is not valid',
    issues.map((i) => ({ path: `plan.${i.path}`, message: i.message })),
  );
}

/**
 * The AI planner (PRD capability 6): brief → structured draft → user edits → accept creates
 * the project atomically. The AI only ever produces a *draft*; nothing becomes project data
 * until a person accepts it.
 *
 * Drafts belong to the person who generated them: another member gets 404, the same as a
 * draft that doesn't exist.
 */
export function createPlannerService(db: Db, ai: AiService, projects: ProjectsService) {
  async function requireDraft(ctx: WorkspaceContext, draftId: string): Promise<PlanDraftRow> {
    const row = await db.planDraft.findFirst({
      where: { id: draftId, organizationId: ctx.organizationId, createdById: ctx.userId },
    });
    if (!row) throw notFound('Plan not found');
    return row;
  }

  return {
    async generate(ctx: WorkspaceContext, input: GeneratePlanRequest): Promise<PlanDraft> {
      const { value, aiRequestId, provider } = await ai.run(ctx, {
        kind: 'PLAN',
        system: PLAN_SYSTEM_PROMPT,
        user: planUserPrompt(input.brief),
        schemaName: 'plan',
        jsonSchema: PLAN_JSON_SCHEMA,
        // Validated twice: the schema checks the shape, validatePlan checks the meaning.
        parse: jsonParser(planSchema.transform(normalize), (plan) =>
          validatePlan(plan).map((i) => `${i.path}: ${i.message}`),
        ),
      });
      const row = await db.planDraft.create({
        data: {
          organizationId: ctx.organizationId,
          createdById: ctx.userId,
          brief: input.brief,
          plan: value,
          provider,
          aiRequestId,
        },
      });
      return toDto(row);
    },

    async get(ctx: WorkspaceContext, draftId: string): Promise<PlanDraft> {
      return toDto(await requireDraft(ctx, draftId));
    },

    async discard(ctx: WorkspaceContext, draftId: string): Promise<PlanDraft> {
      await requireDraft(ctx, draftId);
      await db.planDraft.updateMany({
        where: { id: draftId, status: 'DRAFT' },
        data: { status: 'DISCARDED' },
      });
      const row = await requireDraft(ctx, draftId);
      if (row.status === 'ACCEPTED') throw conflict('This plan was already accepted.');
      return toDto(row);
    },

    /**
     * Creates the project, its tasks and their dependencies in ONE transaction, and marks the
     * draft accepted in the same transaction. Either all of it happens or none of it does.
     *
     * Exactly once: the conditional update (`WHERE status = 'DRAFT'`) takes a row lock. If the
     * user double-clicks, the second request waits for the first to commit, then matches
     * nothing and gets the project the first one created (`created: false`) instead of a
     * duplicate.
     */
    async accept(
      ctx: WorkspaceContext,
      draftId: string,
      input: AcceptPlanRequest,
    ): Promise<{ project: Project; created: boolean }> {
      // The user may have edited the plan: validate it again, server-side.
      const issues = validatePlan(input.plan);
      if (issues.length > 0) throw planInvalid(issues);
      await requireDraft(ctx, draftId);

      const plan = normalize(input.plan);
      const projectId = await db.$transaction(async (tx) => {
        const claimed = await tx.planDraft.updateMany({
          where: { id: draftId, organizationId: ctx.organizationId, status: 'DRAFT' },
          data: { status: 'ACCEPTED', acceptedAt: new Date() },
        });
        if (claimed.count === 0) {
          const current = await tx.planDraft.findUniqueOrThrow({ where: { id: draftId } });
          if (current.status === 'ACCEPTED' && current.projectId) return null; // already done
          throw conflict(
            current.status === 'DISCARDED'
              ? 'This plan was discarded.'
              : 'This plan was accepted, but its project has since been deleted.',
          );
        }

        const project = await tx.project.create({
          data: {
            organizationId: ctx.organizationId,
            createdById: ctx.userId,
            name: plan.projectName,
            description: plan.description,
            status: input.status,
            startDate: fromIsoDate(input.startDate ?? null),
            targetDate: fromIsoDate(input.targetDate ?? null),
          },
        });

        // Ids are made here so dependencies can refer to them. Timestamps 1 ms apart keep
        // the plan's order (task lists are sorted by creation time).
        const ids = new Map(plan.tasks.map((t) => [t.key, randomUUID()]));
        const base = Date.now();
        await tx.task.createMany({
          data: plan.tasks.map((t, i) => ({
            id: ids.get(t.key) ?? randomUUID(),
            organizationId: ctx.organizationId,
            projectId: project.id,
            title: t.title,
            description: t.description,
            priority: t.priority,
            isMilestone: t.isMilestone,
            estimatedDays: t.estimatedDays,
            createdById: ctx.userId,
            createdAt: new Date(base + i),
          })),
        });
        if (plan.dependencies.length > 0) {
          await tx.taskDependency.createMany({
            data: plan.dependencies.map((d, i) => ({
              projectId: project.id,
              predecessorId: ids.get(d.before) ?? '',
              successorId: ids.get(d.after) ?? '',
              createdById: ctx.userId,
              createdAt: new Date(base + i),
            })),
          });
        }

        await tx.planDraft.update({ where: { id: draftId }, data: { projectId: project.id } });
        await recordActivity(tx, {
          organizationId: ctx.organizationId,
          projectId: project.id,
          actorId: ctx.userId,
          eventType: 'project.created',
          entityType: 'project',
          entityId: project.id,
          metadata: {
            name: project.name,
            source: 'plan',
            planDraftId: draftId,
            tasks: plan.tasks.length,
            dependencies: plan.dependencies.length,
          },
        });
        return project.id;
      });

      if (projectId === null) {
        const current = await requireDraft(ctx, draftId);
        return { project: await projects.get(ctx, current.projectId ?? ''), created: false };
      }
      return { project: await projects.get(ctx, projectId), created: true };
    },
  };
}

export type PlannerService = ReturnType<typeof createPlannerService>;
