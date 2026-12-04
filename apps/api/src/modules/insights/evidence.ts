import type { ProjectEvidence } from '../risks/risks.service';

/**
 * The facts an AI explanation or proposal may use, as one JSON object. Built by the app from the
 * risk engine's output (never raw database access), sent inside <evidence> tags, and read back
 * by the demo advisor, so the mock and a real model see exactly the same thing.
 *
 * Bounded: at most 150 tasks and 30 findings, so a large project can't blow up the prompt.
 */
export type PromptEvidence = {
  today: string;
  project: { name: string; startDate: string | null; targetDate: string | null };
  forecast: {
    projectedFinish: string | null;
    /** Target date minus projected finish; negative = late. */
    targetSlackDays: number | null;
    /** Task ids, earliest first. */
    criticalPath: string[];
    unknownForecasts: number;
  };
  tasks: {
    id: string;
    title: string;
    status: string;
    isMilestone: boolean;
    estimatedDays: number | null;
    startDate: string | null;
    dueDate: string | null;
    projectedFinish: string | null;
    slackDays: number | null;
    onCriticalPath: boolean;
    waitsFor: string[];
    priority: string;
    assignee: string | null;
    blockedReason: string | null;
  }[];
  findings: {
    id: string;
    type: string;
    severity: string;
    certainty: string;
    taskId: string;
    title: string;
    detail: string;
  }[];
};

export const EVIDENCE_LIMITS = { tasks: 150, findings: 30 } as const;

export function toPromptEvidence(ev: ProjectEvidence): PromptEvidence {
  const schedule = new Map(ev.result.schedule.map((s) => [s.taskId, s]));
  const waitsFor = new Map<string, string[]>();
  for (const d of ev.dependencies) {
    const list = waitsFor.get(d.successorId) ?? [];
    list.push(d.predecessorId);
    waitsFor.set(d.successorId, list);
  }
  const { summary } = ev.result;
  return {
    today: ev.today,
    project: {
      name: ev.project.name,
      startDate: ev.project.startDate,
      targetDate: ev.project.targetDate,
    },
    forecast: {
      projectedFinish: summary.projectedFinish,
      targetSlackDays: summary.targetSlackDays,
      criticalPath: summary.criticalPath,
      unknownForecasts: summary.unknownForecasts,
    },
    tasks: ev.tasks.slice(0, EVIDENCE_LIMITS.tasks).map((t) => {
      const s = schedule.get(t.id);
      return {
        id: t.id,
        title: t.title,
        status: t.status,
        isMilestone: t.isMilestone,
        estimatedDays: t.estimatedDays,
        startDate: t.startDate,
        dueDate: t.dueDate,
        projectedFinish: s?.projectedFinish ?? null,
        slackDays: s?.slackDays ?? null,
        onCriticalPath: s?.onCriticalPath ?? false,
        waitsFor: waitsFor.get(t.id) ?? [],
        priority: t.priority,
        assignee: t.assigneeName,
        blockedReason: t.blockedReason,
      };
    }),
    findings: ev.result.findings.slice(0, EVIDENCE_LIMITS.findings).map((f) => ({
      id: f.id,
      type: f.type,
      severity: f.severity,
      certainty: f.certainty,
      taskId: f.taskId,
      title: f.title,
      detail: f.detail,
    })),
  };
}

/** Reads the evidence back out of a prompt (the demo advisor's input). */
export function evidenceFromPrompt(prompt: string): PromptEvidence | null {
  const match = /<evidence>\s*([\s\S]*?)\s*<\/evidence>/.exec(prompt);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]) as PromptEvidence;
  } catch {
    return null;
  }
}
