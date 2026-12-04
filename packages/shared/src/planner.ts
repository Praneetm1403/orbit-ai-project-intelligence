import { z } from 'zod';
import { isDateOrderValid, isoDateSchema } from './common';
import { findPath, topologicalSort } from './graph';
import { projectStatusSchema } from './projects';
import { taskPrioritySchema } from './tasks';

/*
 * The AI planner (M6): a brief becomes a structured plan, the user reviews and edits it, and
 * only on accept does it become a real project. Plans refer to tasks by a plan-local `key`
 * ("t1", "t2", ...) because the tasks don't exist yet, so they have no ids.
 */

export const PLAN_LIMITS = {
  briefMin: 20,
  briefMax: 4000,
  tasksMax: 50,
  dependenciesMax: 200,
  assumptionsMax: 10,
} as const;

const planKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, 'Keys are short lower-case ids such as "t1"');

export const planTaskSchema = z.object({
  key: planKeySchema,
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().trim().max(1000).nullable(),
  /** Whole calendar days. null = the planner couldn't tell; the risk engine reports it. */
  estimatedDays: z.number().int('Use whole days').min(0).max(365).nullable(),
  isMilestone: z.boolean(),
  priority: taskPrioritySchema,
});
export type PlanTask = z.infer<typeof planTaskSchema>;

/** `before` must finish before `after` can start (finish-to-start, like task dependencies). */
export const planDependencySchema = z.object({ before: planKeySchema, after: planKeySchema });
export type PlanDependency = z.infer<typeof planDependencySchema>;

export const planSchema = z.object({
  projectName: z.string().trim().min(1, 'Name is required').max(120),
  description: z.string().trim().max(2000).nullable(),
  tasks: z
    .array(planTaskSchema)
    .min(1, 'A plan needs at least one task')
    .max(PLAN_LIMITS.tasksMax, `At most ${PLAN_LIMITS.tasksMax} tasks`),
  dependencies: z.array(planDependencySchema).max(PLAN_LIMITS.dependenciesMax),
  /** What the planner assumed about the brief, shown to the user before they accept. */
  assumptions: z.array(z.string().trim().min(1).max(300)).max(PLAN_LIMITS.assumptionsMax),
});
export type Plan = z.infer<typeof planSchema>;

export type PlanIssue = { path: string; message: string };

/**
 * SEMANTIC validation: the checks a schema can't express. A plan can be perfectly shaped JSON
 * and still be nonsense: two tasks with the same key, a dependency on a task that doesn't
 * exist, a task waiting on itself, the same link twice, a milestone that takes 5 days, or a
 * cycle (A waits for B, B waits for A) that could never be scheduled.
 *
 * Runs on the AI's output (an invalid plan is retried) and again on what the user accepts
 * (they may have edited it). The web app runs it too, to show problems while editing.
 *
 * Returns every problem found, in a stable order; an empty array means the plan is valid.
 * Paths point at the offending field, e.g. "tasks.3.key" or "dependencies.0.after".
 */
export function validatePlan(plan: Plan): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const keys = new Set<string>();

  plan.tasks.forEach((task, i) => {
    if (keys.has(task.key)) {
      issues.push({ path: `tasks.${i}.key`, message: `Two tasks use the key "${task.key}"` });
    }
    keys.add(task.key);
    if (task.isMilestone && task.estimatedDays !== null && task.estimatedDays !== 0) {
      issues.push({
        path: `tasks.${i}.estimatedDays`,
        message: `"${task.title}" is a milestone, so it takes 0 days`,
      });
    }
  });

  const seen = new Set<string>();
  const edges: { predecessorId: string; successorId: string }[] = [];
  plan.dependencies.forEach((dep, i) => {
    const path = `dependencies.${i}`;
    if (!keys.has(dep.before)) {
      issues.push({ path: `${path}.before`, message: `No task has the key "${dep.before}"` });
      return;
    }
    if (!keys.has(dep.after)) {
      issues.push({ path: `${path}.after`, message: `No task has the key "${dep.after}"` });
      return;
    }
    if (dep.before === dep.after) {
      issues.push({ path, message: `"${dep.before}" can't wait for itself` });
      return;
    }
    const id = `${dep.before}\u0000${dep.after}`;
    if (seen.has(id)) {
      issues.push({ path, message: `"${dep.after}" waits for "${dep.before}" twice` });
      return;
    }
    seen.add(id);
    edges.push({ predecessorId: dep.before, successorId: dep.after });
  });

  // Your M4 topologicalSort: if it can't order every task, some of them form a cycle.
  const sorted = topologicalSort([...keys], edges);
  if (!sorted.ok) {
    issues.push({ path: 'dependencies', message: describeCycle(plan, edges, sorted.stuck) });
  }

  return issues;
}

/** "Design → Build → Test → Design" for the first loop found among the stuck tasks. */
function describeCycle(
  plan: Plan,
  edges: readonly { predecessorId: string; successorId: string }[],
  stuck: readonly string[],
): string {
  const title = new Map(plan.tasks.map((t) => [t.key, t.title]));
  const onCycle = new Set(stuck);
  for (const e of edges) {
    if (!onCycle.has(e.predecessorId) || !onCycle.has(e.successorId)) continue;
    // Your M4 findPath: a path back from the successor to the predecessor closes the loop.
    const back = findPath(edges, e.successorId, e.predecessorId);
    if (back) {
      const loop = [e.predecessorId, ...back].map((k) => title.get(k) ?? k);
      return `These tasks wait for each other in a loop, so none could ever start: ${loop.join(' → ')}`;
    }
  }
  return 'Some tasks wait for each other in a loop, so none of them could ever start';
}

// --- API contract ------------------------------------------------------------------------

export const AI_PROVIDERS = ['mock', 'gemini', 'off'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

export const aiStatusSchema = z.object({
  /** false when AI is switched off: the planner is hidden, everything else works. */
  enabled: z.boolean(),
  provider: z.enum(AI_PROVIDERS),
  /** The demo provider builds plans from keywords in the brief, not with an AI model. */
  isDemo: z.boolean(),
});
export type AiStatus = z.infer<typeof aiStatusSchema>;

export const generatePlanRequestSchema = z.object({
  brief: z
    .string()
    .trim()
    .min(
      PLAN_LIMITS.briefMin,
      `Describe the project in at least ${PLAN_LIMITS.briefMin} characters`,
    )
    .max(PLAN_LIMITS.briefMax, `Use at most ${PLAN_LIMITS.briefMax} characters`),
});
export type GeneratePlanRequest = z.infer<typeof generatePlanRequestSchema>;

export const PLAN_DRAFT_STATUSES = ['DRAFT', 'ACCEPTED', 'DISCARDED'] as const;
export const planDraftStatusSchema = z.enum(PLAN_DRAFT_STATUSES);
export type PlanDraftStatus = z.infer<typeof planDraftStatusSchema>;

export const planDraftSchema = z.object({
  id: z.uuid(),
  brief: z.string(),
  plan: planSchema,
  status: planDraftStatusSchema,
  /** Set once accepted (null again if that project is later deleted). */
  projectId: z.uuid().nullable(),
  provider: z.string(),
  createdAt: z.string(),
  acceptedAt: z.string().nullable(),
});
export type PlanDraft = z.infer<typeof planDraftSchema>;

export const planDraftResponseSchema = z.object({ draft: planDraftSchema });

/** The user's reviewed (possibly edited) plan, plus project details the AI doesn't decide. */
export const acceptPlanRequestSchema = z
  .object({
    plan: planSchema,
    status: projectStatusSchema.default('ACTIVE'),
    startDate: isoDateSchema.nullable().optional(),
    targetDate: isoDateSchema.nullable().optional(),
  })
  .refine((p) => isDateOrderValid(p.startDate, p.targetDate), {
    message: 'Target date cannot be before the start date',
    path: ['targetDate'],
  });
export type AcceptPlanRequest = z.infer<typeof acceptPlanRequestSchema>;
