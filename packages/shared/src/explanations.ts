import { z } from 'zod';

/*
 * AI risk explanations (M7). The risk engine decides WHAT is wrong; the explanation only says
 * it in plain language and suggests what to look at first. It may cite only findings that the
 * engine produced (by id), so it can't invent a risk of its own.
 */

export const EXPLANATION_LIMITS = { pointsMax: 8, nextStepsMax: 4 } as const;

/** What the model returns (and what the demo explainer builds). */
export const explanationContentSchema = z.object({
  /** Two or three sentences: where the project stands and the main reason. */
  summary: z.string().trim().min(1).max(800),
  /** One plain-language point per finding it explains, most important first. */
  points: z
    .array(
      z.object({
        findingId: z.string().min(1).max(200),
        text: z.string().trim().min(1).max(500),
      }),
    )
    .max(EXPLANATION_LIMITS.pointsMax), // empty when the engine found nothing
  /** Concrete things to look at first. Suggestions only: nothing changes until a proposal is approved. */
  nextSteps: z.array(z.string().trim().min(1).max(300)).max(EXPLANATION_LIMITS.nextStepsMax),
});
export type ExplanationContent = z.infer<typeof explanationContentSchema>;

/**
 * Semantic checks: every point must cite a finding the engine actually produced, at most once,
 * and every CRITICAL finding must be explained (up to the point limit). Returns problems as
 * sentences (sent back to the model on a retry); empty means valid.
 */
export function validateExplanation(
  content: ExplanationContent,
  findings: readonly { id: string; severity: string }[],
): string[] {
  const known = new Set(findings.map((f) => f.id));
  const issues: string[] = [];
  const cited = new Set<string>();
  content.points.forEach((p, i) => {
    if (!known.has(p.findingId)) {
      issues.push(`points.${i}.findingId: "${p.findingId}" is not one of the findings given`);
    } else if (cited.has(p.findingId)) {
      issues.push(`points.${i}.findingId: "${p.findingId}" is explained twice`);
    }
    cited.add(p.findingId);
  });
  const critical = findings.filter((f) => f.severity === 'CRITICAL').map((f) => f.id);
  const missing = critical.slice(0, EXPLANATION_LIMITS.pointsMax).filter((id) => !cited.has(id));
  if (missing.length > 0) {
    issues.push(`points: explain every CRITICAL finding; missing ${missing.join(', ')}`);
  }
  return issues;
}

export const explanationSchema = z.object({
  /** The stored analysis this explains (a snapshot of the findings at that moment). */
  analysisId: z.uuid(),
  content: explanationContentSchema,
  /** "gemini", "mock" (demo), or "fallback" (built-in summary because the AI failed). */
  provider: z.string(),
  asOf: z.iso.date(),
  createdAt: z.string(),
  createdBy: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** True when the project changed after this was written: the findings may differ now. */
  stale: z.boolean(),
});
export type Explanation = z.infer<typeof explanationSchema>;

export const explanationResponseSchema = z.object({ explanation: explanationSchema.nullable() });
