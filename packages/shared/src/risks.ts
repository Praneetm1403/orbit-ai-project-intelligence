import { z } from 'zod';
import { isoDateSchema } from './common';

/**
 * The risk engine's output, as the API returns it. The engine itself lives in
 * `@orbit/risk-engine` (pure functions, no I/O); these schemas are the contract between it,
 * the API and the web app. See docs/risk-engine.md.
 */

export const RISK_TYPES = [
  'OVERDUE',
  'BLOCKED',
  'DUE_SOON',
  'PROJECTED_LATE',
  'DOWNSTREAM_IMPACT',
  'MISSING_SCHEDULE_DATA',
] as const;
export type RiskType = (typeof RISK_TYPES)[number];

export const RISK_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

/**
 * How sure the engine is:
 * - CONFIRMED: a fact (a date has passed, a field is empty).
 * - PROJECTED: computed from complete data on the path.
 * - POSSIBLE: depends on something the engine can't know (an unknown estimate, how long a
 *   blocked task stays blocked).
 */
export const RISK_CERTAINTIES = ['CONFIRMED', 'PROJECTED', 'POSSIBLE'] as const;
export type RiskCertainty = (typeof RISK_CERTAINTIES)[number];

export const riskFindingSchema = z.object({
  /** Stable within an analysis: `${type}:${taskId}`. */
  id: z.string(),
  type: z.enum(RISK_TYPES),
  severity: z.enum(RISK_SEVERITIES),
  certainty: z.enum(RISK_CERTAINTIES),
  taskId: z.uuid(),
  /** One line, e.g. "Payments is projected 3 days late". */
  title: z.string(),
  /** A sentence or two on why. */
  detail: z.string(),
  evidence: z.object({
    /** The tasks the finding refers to, its own task first. At most 50; see affectedCount. */
    taskIds: z.array(z.uuid()),
    /** When more tasks are affected than `taskIds` lists, how many in total (excluding its own). */
    affectedCount: z.number().int().optional(),
    /** The chain of tasks that causes it, earliest first, when there is one. */
    path: z.array(z.uuid()).optional(),
    /** The dates the engine used, by name, e.g. `{ dueDate, projectedFinish }`. */
    dates: z.record(z.string(), isoDateSchema).optional(),
    /** Positive: days to spare. Negative: days late. */
    slackDays: z.number().int().optional(),
  }),
  assumptions: z.array(z.string()),
});
export type RiskFinding = z.infer<typeof riskFindingSchema>;

export const DURATION_SOURCES = ['estimate', 'milestone', 'dates', 'unknown', 'done'] as const;
export type DurationSource = (typeof DURATION_SOURCES)[number];

/** The engine's forecast for one task. Dates are null when they can't be known. */
export const scheduledTaskSchema = z.object({
  taskId: z.uuid(),
  projectedStart: isoDateSchema.nullable(),
  projectedFinish: isoDateSchema.nullable(),
  durationDays: z.number().int().nullable(),
  /** Where the duration came from: an estimate, a milestone (0 days), the task's own dates, … */
  durationSource: z.enum(DURATION_SOURCES),
  /** Due date minus projected finish, in days; null without both. */
  slackDays: z.number().int().nullable(),
  onCriticalPath: z.boolean(),
});
export type ScheduledTask = z.infer<typeof scheduledTaskSchema>;

export const riskSummarySchema = z.object({
  engineVersion: z.string(),
  /** The "today" the engine used. */
  asOf: isoDateSchema,
  counts: z.record(z.enum(RISK_SEVERITIES), z.number().int()),
  /** When the last task on the critical path is projected to finish; null if unknown. */
  projectedFinish: isoDateSchema.nullable(),
  targetDate: isoDateSchema.nullable(),
  /** Target date minus projected finish; negative means the project is projected late. */
  targetSlackDays: z.number().int().nullable(),
  /** Task ids from the first task on the critical path to the last. */
  criticalPath: z.array(z.uuid()),
  /** Unfinished tasks whose forecast is unknown (missing estimates on or before them). */
  unknownForecasts: z.number().int(),
  /** Model assumptions that apply to every finding. */
  assumptions: z.array(z.string()),
});
export type RiskSummary = z.infer<typeof riskSummarySchema>;

export const risksResponseSchema = z.object({
  summary: riskSummarySchema,
  findings: z.array(riskFindingSchema),
  schedule: z.array(scheduledTaskSchema),
});
export type RisksResponse = z.infer<typeof risksResponseSchema>;

/** `?today=YYYY-MM-DD` lets the browser say what day it is where the user is. */
export const risksQuerySchema = z.object({ today: isoDateSchema.optional() });
