import { analyzeProject, fromDay, toDay, utcToday, type EngineTask } from '@orbit/risk-engine';
import type { RiskAnalysisTrigger } from '@prisma/client';
import type { ExplanationContent, RisksResponse } from '@orbit/shared';
import type { Db, Tx } from '../../lib/db';
import type { WorkspaceContext } from '../../lib/context';
import { fromIsoDate, toIsoDate } from '../../lib/dates';
import { invalidField } from '../../lib/errors';
import { requireProject } from '../projects/projects.service';

/**
 * Risks are computed on read (ADR-0004): two indexed queries load the project's tasks and
 * links, and the pure engine runs in memory. Nothing is stored, so results are never stale.
 * (Snapshots are stored from M7, when an AI explanation or proposal cites them.)
 */
/** Everything the engine looked at, plus its result: the evidence an explanation or proposal cites. */
export type ProjectEvidence = {
  project: {
    id: string;
    name: string;
    version: number;
    startDate: string | null;
    targetDate: string | null;
  };
  tasks: (EngineTask & {
    version: number;
    priority: string;
    assigneeName: string | null;
  })[];
  dependencies: { predecessorId: string; successorId: string }[];
  result: RisksResponse;
  today: string;
};

/**
 * Risks are computed on read (ADR-0004): two indexed queries load the project's tasks and
 * links, and the pure engine runs in memory. A snapshot is stored only when an explanation or
 * a proposal cites it (`saveSnapshot`), so those always point at the exact facts they used.
 */
export function createRisksService(db: Db, now: () => Date = () => new Date()) {
  /**
   * `today` is the caller's local date, so "overdue" matches the user's calendar. It may
   * differ from the server's UTC date by at most one day (time zones span UTC−12 to UTC+14);
   * anything further is refused, so a client can't ask for a made-up "today".
   */
  function resolveToday(today?: string): string {
    const serverToday = utcToday(now());
    if (today !== undefined && Math.abs(toDay(today) - serverToday) > 1) {
      throw invalidField('today', 'Must be within a day of the current date');
    }
    return today ?? fromDay(serverToday);
  }

  async function evidence(
    ctx: WorkspaceContext,
    projectId: string,
    today?: string,
  ): Promise<ProjectEvidence> {
    const day = resolveToday(today);
    const project = await requireProject(db, ctx, projectId);
    const [rows, dependencies] = await Promise.all([
      db.task.findMany({
        where: { projectId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          title: true,
          status: true,
          isMilestone: true,
          startDate: true,
          dueDate: true,
          estimatedDays: true,
          completedAt: true,
          blockedReason: true,
          version: true,
          priority: true,
          assignee: { select: { name: true } },
        },
      }),
      db.taskDependency.findMany({
        where: { projectId },
        select: { predecessorId: true, successorId: true },
      }),
    ]);

    const tasks = rows.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      isMilestone: t.isMilestone,
      startDate: toIsoDate(t.startDate),
      dueDate: toIsoDate(t.dueDate),
      estimatedDays: t.estimatedDays,
      // completedAt is an instant; its UTC calendar day is close enough for scheduling.
      completedOn: t.completedAt ? t.completedAt.toISOString().slice(0, 10) : null,
      blockedReason: t.blockedReason,
      version: t.version,
      priority: t.priority,
      assigneeName: t.assignee?.name ?? null,
    }));

    // The two reads aren't one snapshot: a task deleted in between leaves a link to an
    // unknown task, which the engine ignores. Nothing inconsistent can reach the user.
    const result = analyzeProject({
      tasks,
      dependencies,
      targetDate: toIsoDate(project.targetDate),
      today: day,
    });
    return {
      project: {
        id: project.id,
        name: project.name,
        version: project.version,
        startDate: toIsoDate(project.startDate),
        targetDate: toIsoDate(project.targetDate),
      },
      tasks,
      dependencies,
      result,
      today: day,
    };
  }

  return {
    evidence,

    async analyze(
      ctx: WorkspaceContext,
      projectId: string,
      today?: string,
    ): Promise<RisksResponse> {
      return (await evidence(ctx, projectId, today)).result;
    },

    /** Stores the engine's output as an analysis with its findings; returns its id. */
    async saveSnapshot(
      tx: Tx,
      ctx: WorkspaceContext,
      ev: ProjectEvidence,
      trigger: RiskAnalysisTrigger,
      explanation?: { content: ExplanationContent; provider: string },
    ): Promise<string> {
      const analysis = await tx.riskAnalysis.create({
        data: {
          organizationId: ctx.organizationId,
          projectId: ev.project.id,
          trigger,
          engineVersion: ev.result.summary.engineVersion,
          asOfDate: fromIsoDate(ev.today),
          summary: ev.result.summary,
          ...(explanation
            ? { explanation: explanation.content, provider: explanation.provider }
            : {}),
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      if (ev.result.findings.length > 0) {
        await tx.riskFinding.createMany({
          data: ev.result.findings.map((f) => ({
            analysisId: analysis.id,
            findingKey: f.id,
            taskId: f.taskId,
            riskType: f.type,
            severity: f.severity,
            certainty: f.certainty,
            title: f.title,
            detail: f.detail,
            evidence: f.evidence,
            assumptions: f.assumptions,
          })),
        });
      }
      return analysis.id;
    },
  };
}

export type RisksService = ReturnType<typeof createRisksService>;
