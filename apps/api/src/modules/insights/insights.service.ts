import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  explanationContentSchema,
  proposalChangeSchema,
  proposalContentSchema,
  validateExplanation,
  validateRequestedChanges,
  type CreateProposalRequest,
  type Explanation,
  type ExplanationContent,
  type Proposal,
  type ProposalChange,
  type ProposalContent,
} from '@orbit/shared';
import type { WorkspaceContext } from '../../lib/context';
import type { Db, Tx } from '../../lib/db';
import { fromIsoDate, toIsoDate } from '../../lib/dates';
import { AppError, conflict, invalidField, notFound } from '../../lib/errors';
import { recordActivity } from '../activity/activity';
import { jsonParser, type AiService } from '../ai/ai.service';
import type { ProjectEvidence, RisksService } from '../risks/risks.service';
import { updateTaskInTx } from '../tasks/tasks.service';
import { planApply, type CurrentTask } from './apply-plan';
import { demoExplanation } from './demo-advisor';
import { toPromptEvidence, type PromptEvidence } from './evidence';
import {
  EXPLAIN_SYSTEM_PROMPT,
  EXPLANATION_JSON_SCHEMA,
  evidencePrompt,
  PROPOSAL_JSON_SCHEMA,
  PROPOSE_SYSTEM_PROMPT,
} from './prompts';

/** AI failures that get the built-in explanation instead of an error. */
const FALLBACK_CODES = new Set(['AI_UNAVAILABLE', 'AI_INVALID_OUTPUT', 'RATE_LIMITED']);

/** Events that change what the risk engine sees. */
const DATA_EVENTS = [
  'project.updated',
  'task.created',
  'task.updated',
  'task.deleted',
  'dependency.created',
  'dependency.deleted',
] as const;

const userRef = { select: { id: true, name: true } } as const;
const proposalInclude = { createdBy: userRef, decidedBy: userRef } as const;
type ProposalRow = Prisma.ChangeProposalGetPayload<{ include: typeof proposalInclude }>;

function toProposalDto(row: ProposalRow): Proposal {
  return {
    id: row.id,
    projectId: row.projectId,
    source: row.source,
    status: row.status,
    title: row.title,
    rationale: row.rationale,
    changes: z.array(proposalChangeSchema).parse(row.changes),
    assumptions: z.array(z.string()).parse(row.assumptions),
    analysisId: row.riskAnalysisId,
    provider: row.provider,
    createdBy: row.createdBy,
    decidedBy: row.decidedBy,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    failureReason: row.failureReason,
  };
}

/**
 * Checks a proposal against the project as it is: tasks exist, each target appears once, and
 * (via `planApply`, with versions pinned to now) dates stay in order and milestones stay at 0
 * days. AI proposals are held to stricter rules: no assignee changes, no estimates for tasks
 * that have none (Orbit never invents an estimate), and no dates in the past.
 */
function checkProposal(
  content: ProposalContent,
  ev: ProjectEvidence,
  source: 'AI' | 'USER',
): { issues: string[]; pinned: ProposalChange[] } {
  const byId = new Map(ev.tasks.map((t) => [t.id, t]));
  const issues = validateRequestedChanges(content.changes, new Set(byId.keys()));
  if (issues.length > 0) return { issues, pinned: [] };

  content.changes.forEach((c, i) => {
    const dates = c.op === 'UPDATE_TASK' ? [c.set.dueDate, c.set.startDate] : [c.set.targetDate];
    if (source === 'AI' && dates.some((d) => d && d < ev.today)) {
      issues.push(`changes.${i}: dates must be on or after ${ev.today}`);
    }
    if (c.op !== 'UPDATE_TASK') return;
    const task = byId.get(c.taskId);
    if (source === 'AI' && c.set.assigneeId !== undefined) {
      issues.push(`changes.${i}.set.assigneeId: proposals may not reassign tasks`);
    }
    if (
      source === 'AI' &&
      typeof c.set.estimatedDays === 'number' &&
      task?.estimatedDays === null
    ) {
      issues.push(
        `changes.${i}.set.estimatedDays: "${task.title}" has no estimate, and Orbit never invents one`,
      );
    }
  });

  const pinned: ProposalChange[] = content.changes.map((c) =>
    c.op === 'UPDATE_TASK'
      ? { ...c, expectedVersion: byId.get(c.taskId)?.version ?? 1 }
      : { ...c, expectedVersion: ev.project.version },
  );
  const current = new Map<string, CurrentTask>(
    ev.tasks.map((t) => [
      t.id,
      {
        id: t.id,
        title: t.title,
        version: t.version,
        isMilestone: t.isMilestone,
        startDate: t.startDate,
        dueDate: t.dueDate,
      },
    ]),
  );
  const plan = planApply(pinned, current, ev.project);
  if (!plan.ok) issues.push(plan.message);
  return { issues, pinned };
}

export function createInsightsService(db: Db, ai: AiService, risks: RisksService) {
  async function requireProposal(ctx: WorkspaceContext, projectId: string, id: string) {
    const row = await db.changeProposal.findFirst({
      where: { id, projectId, organizationId: ctx.organizationId },
      include: proposalInclude,
    });
    if (!row) throw notFound('Proposal not found');
    return row;
  }

  /** The most recent explanation, and whether the project changed since (`stale`). */
  async function latestExplanation(
    ctx: WorkspaceContext,
    projectId: string,
    today?: string,
  ): Promise<Explanation | null> {
    const ev = { today: today ?? new Date().toISOString().slice(0, 10) };
    const row = await db.riskAnalysis.findFirst({
      where: { projectId, organizationId: ctx.organizationId, trigger: 'EXPLANATION' },
      orderBy: { createdAt: 'desc' },
      include: { createdBy: userRef },
    });
    if (!row) {
      // Distinguish "no explanation yet" from "no such project".
      const exists = await db.project.count({
        where: { id: projectId, organizationId: ctx.organizationId },
      });
      if (exists === 0) throw notFound('Project not found');
      return null;
    }
    const changes = await db.activityEvent.count({
      where: { projectId, createdAt: { gt: row.createdAt }, eventType: { in: [...DATA_EVENTS] } },
    });
    const asOf = toIsoDate(row.asOfDate);
    return {
      analysisId: row.id,
      content: explanationContentSchema.parse(row.explanation),
      provider: row.provider ?? 'fallback',
      asOf,
      createdAt: row.createdAt.toISOString(),
      createdBy: row.createdBy,
      // Dates matter to every finding ("overdue", "due soon"), so a new day also counts.
      stale: changes > 0 || asOf !== ev.today,
    };
  }

  async function saveProposal(
    ctx: WorkspaceContext,
    ev: ProjectEvidence,
    content: ProposalContent,
    pinned: ProposalChange[],
    source: 'AI' | 'USER',
    provider: string | null,
  ): Promise<Proposal> {
    const row = await db.$transaction(async (tx) => {
      const analysisId = source === 'AI' ? await risks.saveSnapshot(tx, ctx, ev, 'PROPOSAL') : null;
      const created = await tx.changeProposal.create({
        data: {
          organizationId: ctx.organizationId,
          projectId: ev.project.id,
          source,
          title: content.title,
          rationale: content.rationale,
          changes: pinned,
          assumptions: content.assumptions,
          riskAnalysisId: analysisId,
          provider,
          createdById: ctx.userId,
        },
        include: proposalInclude,
      });
      await recordActivity(tx, {
        organizationId: ctx.organizationId,
        projectId: ev.project.id,
        actorId: ctx.userId,
        eventType: 'proposal.created',
        entityType: 'proposal',
        entityId: created.id,
        metadata: { title: created.title, source, changes: pinned.length },
      });
      return created;
    });
    return toProposalDto(row);
  }

  return {
    /**
     * Explains the current findings. The AI only rephrases the engine's evidence and may cite
     * only its findings. If the AI fails, is off, or the workspace is over its limit, Orbit's
     * built-in summary is used instead (provider "fallback"), so the user always gets one.
     */
    async explain(ctx: WorkspaceContext, projectId: string, today?: string): Promise<Explanation> {
      const ev = await risks.evidence(ctx, projectId, today);
      const pe = toPromptEvidence(ev);
      let content: ExplanationContent;
      let provider: string;
      try {
        const out = await ai.run(ctx, {
          kind: 'EXPLAIN_RISK',
          system: EXPLAIN_SYSTEM_PROMPT,
          user: evidencePrompt('Explain the risks in this project.', pe),
          schemaName: 'explanation',
          jsonSchema: EXPLANATION_JSON_SCHEMA,
          parse: jsonParser(explanationContentSchema, (c) => validateExplanation(c, pe.findings)),
        });
        content = out.value;
        provider = out.provider;
      } catch (err) {
        if (!(err instanceof AppError) || !FALLBACK_CODES.has(err.code)) throw err;
        content = demoExplanation(pe);
        provider = 'fallback';
      }
      await db.$transaction((tx) =>
        risks.saveSnapshot(tx, ctx, ev, 'EXPLANATION', { content, provider }),
      );
      const latest = await latestExplanation(ctx, projectId, ev.today);
      if (!latest) throw new AppError(500, 'INTERNAL_ERROR', 'Explanation was not saved');
      return latest;
    },

    latestExplanation,

    async listProposals(ctx: WorkspaceContext, projectId: string): Promise<Proposal[]> {
      const rows = await db.changeProposal.findMany({
        where: { projectId, organizationId: ctx.organizationId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
        include: proposalInclude,
      });
      if (rows.length === 0) {
        const exists = await db.project.count({
          where: { id: projectId, organizationId: ctx.organizationId },
        });
        if (exists === 0) throw notFound('Project not found');
      }
      return rows.map(toProposalDto);
    },

    /** "Suggest a fix": the AI proposes exact changes, validated against the project now. */
    async suggest(ctx: WorkspaceContext, projectId: string, today?: string): Promise<Proposal> {
      const ev = await risks.evidence(ctx, projectId, today);
      const actionable = ev.result.findings.some(
        (f) => f.type === 'PROJECTED_LATE' || f.type === 'OVERDUE',
      );
      if (!actionable) {
        throw conflict('Nothing to correct: no work is late or overdue right now.');
      }
      const pe: PromptEvidence = toPromptEvidence(ev);
      let pinned: ProposalChange[] = [];
      const out = await ai.run(ctx, {
        kind: 'SUGGEST_PROPOSAL',
        system: PROPOSE_SYSTEM_PROMPT,
        user: evidencePrompt('Propose a corrective change for this project.', pe),
        schemaName: 'proposal',
        jsonSchema: PROPOSAL_JSON_SCHEMA,
        parse: jsonParser(proposalContentSchema, (content) => {
          const checked = checkProposal(content, ev, 'AI');
          pinned = checked.pinned;
          return checked.issues;
        }),
      });
      return saveProposal(ctx, ev, out.value, pinned, 'AI', out.provider);
    },

    /** A proposal written by a person: same validation, no AI. */
    async createProposal(
      ctx: WorkspaceContext,
      projectId: string,
      input: CreateProposalRequest,
    ): Promise<Proposal> {
      const ev = await risks.evidence(ctx, projectId);
      const { issues, pinned } = checkProposal(input, ev, 'USER');
      if (issues.length > 0) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          issues[0] ?? 'Invalid proposal',
          issues.map((message) => ({ path: 'changes', message })),
        );
      }
      return saveProposal(ctx, ev, input, pinned, 'USER', null);
    },

    /**
     * Approve = validate + apply in ONE transaction (ADR-0007), exactly once:
     *   1. Lock the proposal row (FOR UPDATE). A second approval of the same proposal waits
     *      here until the first commits, then sees it's no longer PENDING and returns it as is.
     *   2. Lock the tasks it changes (in id order, so two approvals can't deadlock) and the
     *      project, then read them.
     *   3. planApply decides: STALE (something changed since) → mark STALE, commit, 409.
     *      INVALID → roll back, proposal stays PENDING, 400.
     *   4. Apply each change through the normal task rules, with activity events, then mark
     *      the proposal APPLIED. Any error rolls everything back.
     */
    async approve(ctx: WorkspaceContext, projectId: string, id: string): Promise<Proposal> {
      await requireProposal(ctx, projectId, id);
      const outcome = await db.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ status: string; changes: unknown; title: string }[]>`
          SELECT status, changes, title FROM change_proposals
          WHERE id = ${id}::uuid AND project_id = ${projectId}::uuid
          FOR UPDATE`;
        const proposal = locked[0];
        if (!proposal) throw notFound('Proposal not found');
        if (proposal.status !== 'PENDING') return { kind: 'unchanged' as const };

        // Validated again on approve: the stored JSON is never trusted blindly.
        const changes = z.array(proposalChangeSchema).parse(proposal.changes);
        const taskIds = [
          ...new Set(changes.flatMap((c) => (c.op === 'UPDATE_TASK' ? [c.taskId] : []))),
        ].sort();
        if (taskIds.length > 0) {
          await tx.$queryRaw`
            SELECT id FROM tasks
            WHERE id = ANY(${taskIds}::uuid[]) AND project_id = ${projectId}::uuid
            ORDER BY id FOR NO KEY UPDATE`;
        }
        // NO KEY UPDATE: blocks other writers of these rows, but not foreign-key checks from
        // rows that merely reference them (activity events, links), which could deadlock.
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR NO KEY UPDATE`;

        const [taskRows, project] = await Promise.all([
          tx.task.findMany({ where: { id: { in: taskIds }, projectId } }),
          tx.project.findUniqueOrThrow({ where: { id: projectId } }),
        ]);
        const current = new Map<string, CurrentTask>(
          taskRows.map((t) => [
            t.id,
            {
              id: t.id,
              title: t.title,
              version: t.version,
              isMilestone: t.isMilestone,
              startDate: toIsoDate(t.startDate),
              dueDate: toIsoDate(t.dueDate),
            },
          ]),
        );
        const plan = planApply(changes, current, {
          version: project.version,
          startDate: toIsoDate(project.startDate),
          targetDate: toIsoDate(project.targetDate),
        });

        if (!plan.ok && plan.reason === 'STALE') {
          await tx.changeProposal.update({
            where: { id },
            data: { status: 'STALE', failureReason: plan.message },
          });
          await recordProposalEvent(tx, ctx, projectId, id, 'proposal.stale', {
            title: proposal.title,
            reason: plan.message,
          });
          return { kind: 'stale' as const, message: plan.message };
        }
        if (!plan.ok) throw invalidField('changes', plan.message);

        const rows = new Map(taskRows.map((t) => [t.id, t]));
        for (const write of plan.tasks) {
          const row = rows.get(write.taskId);
          if (!row) throw notFound('Task not found');
          await updateTaskInTx(tx, ctx, row, write.set, id);
        }
        if (plan.project) await applyProjectChange(tx, ctx, project, plan.project, id);

        await tx.changeProposal.update({
          where: { id },
          data: {
            status: 'APPLIED',
            decidedById: ctx.userId,
            decidedAt: new Date(),
            appliedAt: new Date(),
          },
        });
        await recordProposalEvent(tx, ctx, projectId, id, 'proposal.applied', {
          title: proposal.title,
          changes: changes.length,
        });
        return { kind: 'applied' as const };
      });

      if (outcome.kind === 'stale') {
        throw new AppError(
          409,
          'PROPOSAL_STALE',
          `${outcome.message} Nothing was changed. Ask for a new suggestion based on the current plan.`,
        );
      }
      return toProposalDto(await requireProposal(ctx, projectId, id));
    },

    async reject(ctx: WorkspaceContext, projectId: string, id: string): Promise<Proposal> {
      const proposal = await requireProposal(ctx, projectId, id);
      await db.$transaction(async (tx) => {
        const result = await tx.changeProposal.updateMany({
          where: { id, projectId, status: 'PENDING' },
          data: { status: 'REJECTED', decidedById: ctx.userId, decidedAt: new Date() },
        });
        if (result.count === 1) {
          await recordProposalEvent(tx, ctx, projectId, id, 'proposal.rejected', {
            title: proposal.title,
          });
        }
      });
      return toProposalDto(await requireProposal(ctx, projectId, id));
    },
  };
}

function recordProposalEvent(
  tx: Tx,
  ctx: WorkspaceContext,
  projectId: string,
  proposalId: string,
  eventType: 'proposal.applied' | 'proposal.rejected' | 'proposal.stale',
  metadata: Prisma.InputJsonObject,
) {
  return recordActivity(tx, {
    organizationId: ctx.organizationId,
    projectId,
    actorId: ctx.userId,
    eventType,
    entityType: 'proposal',
    entityId: proposalId,
    metadata,
  });
}

async function applyProjectChange(
  tx: Tx,
  ctx: WorkspaceContext,
  project: { id: string; name: string; version: number; targetDate: Date | null },
  set: { targetDate?: string | null | undefined },
  proposalId: string,
) {
  if (set.targetDate === undefined) return;
  const before = toIsoDate(project.targetDate);
  if (before === set.targetDate) return;
  const result = await tx.project.updateMany({
    where: { id: project.id, version: project.version },
    data: { targetDate: fromIsoDate(set.targetDate), version: { increment: 1 } },
  });
  if (result.count === 0) throw conflict('The project changed while applying the proposal.');
  await recordActivity(tx, {
    organizationId: ctx.organizationId,
    projectId: project.id,
    actorId: ctx.userId,
    eventType: 'project.updated',
    entityType: 'project',
    entityId: project.id,
    metadata: { name: project.name, changes: { targetDate: [before, set.targetDate] }, proposalId },
  });
}

export type InsightsService = ReturnType<typeof createInsightsService>;
