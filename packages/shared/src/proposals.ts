import { z } from 'zod';
import { isoDateSchema, userRefSchema } from './common';
import { taskPrioritySchema } from './tasks';

/*
 * Change proposals (M7). A proposal is a list of exact field changes, each pinned to the
 * version of the record it was written against. Nothing changes until an OWNER approves it;
 * approving applies every change in one transaction, or none if anything moved since
 * (docs/decisions/0007-approve-applies-atomically.md).
 *
 * Only an allow-list of fields can be changed this way.
 */

export const PROPOSAL_STATUSES = ['PENDING', 'APPLIED', 'REJECTED', 'STALE'] as const;
export const proposalStatusSchema = z.enum(PROPOSAL_STATUSES);
export type ProposalStatus = z.infer<typeof proposalStatusSchema>;

export const PROPOSAL_SOURCES = ['AI', 'USER'] as const;
export type ProposalSource = (typeof PROPOSAL_SOURCES)[number];

export const PROPOSAL_LIMITS = { changesMax: 20, titleMax: 160, rationaleMax: 2000 } as const;

const estimateSchema = z.number().int('Use whole days').min(0).max(365);

/** The task fields a proposal may change. */
export const taskChangeSetSchema = z
  .object({
    startDate: isoDateSchema.nullable(),
    dueDate: isoDateSchema.nullable(),
    estimatedDays: estimateSchema.nullable(),
    priority: taskPrioritySchema,
    assigneeId: z.uuid().nullable(),
  })
  .partial()
  .strict()
  .refine((s) => Object.keys(s).length > 0, 'Change at least one field');
export type TaskChangeSet = z.infer<typeof taskChangeSetSchema>;

/** The project fields a proposal may change. */
export const projectChangeSetSchema = z
  .object({ targetDate: isoDateSchema.nullable() })
  .partial()
  .strict()
  .refine((s) => Object.keys(s).length > 0, 'Change at least one field');
export type ProjectChangeSet = z.infer<typeof projectChangeSetSchema>;

/** A change as requested (by the AI or a user), before the server pins versions. */
export const requestedChangeSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('UPDATE_TASK'), taskId: z.uuid(), set: taskChangeSetSchema }),
  z.object({ op: z.literal('UPDATE_PROJECT'), set: projectChangeSetSchema }),
]);
export type RequestedChange = z.infer<typeof requestedChangeSchema>;

/** A stored change: the server adds the version of the record it was written against. */
export const proposalChangeSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('UPDATE_TASK'),
    taskId: z.uuid(),
    expectedVersion: z.number().int().min(1),
    set: taskChangeSetSchema,
  }),
  z.object({
    op: z.literal('UPDATE_PROJECT'),
    expectedVersion: z.number().int().min(1),
    set: projectChangeSetSchema,
  }),
]);
export type ProposalChange = z.infer<typeof proposalChangeSchema>;

const proposalTextFields = {
  title: z.string().trim().min(1, 'Title is required').max(PROPOSAL_LIMITS.titleMax),
  rationale: z.string().trim().min(1, 'Say why').max(PROPOSAL_LIMITS.rationaleMax),
};

/** What the model returns for "suggest a fix" (also what a user sends to propose by hand). */
export const proposalContentSchema = z.object({
  ...proposalTextFields,
  changes: z
    .array(requestedChangeSchema)
    .min(1, 'Propose at least one change')
    .max(PROPOSAL_LIMITS.changesMax),
  assumptions: z.array(z.string().trim().min(1).max(300)).max(5),
});
export type ProposalContent = z.infer<typeof proposalContentSchema>;

export const createProposalRequestSchema = proposalContentSchema.extend({
  assumptions: proposalContentSchema.shape.assumptions.default([]),
});
export type CreateProposalRequest = z.infer<typeof createProposalRequestSchema>;

/**
 * Checks that need the project: each task exists, appears at most once, and the project
 * appears at most once. Field-level rules (dates in order on the merged task, milestones,
 * assignees) are checked again on approve against the data as it is then.
 */
export function validateRequestedChanges(
  changes: readonly RequestedChange[],
  taskIds: ReadonlySet<string>,
): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  changes.forEach((c, i) => {
    const target = c.op === 'UPDATE_TASK' ? c.taskId : 'project';
    if (c.op === 'UPDATE_TASK' && !taskIds.has(c.taskId)) {
      issues.push(`changes.${i}.taskId: "${c.taskId}" is not a task in this project`);
      return;
    }
    if (seen.has(target)) {
      const what = target === 'project' ? 'the project' : `task "${target}"`;
      issues.push(`changes.${i}: ${what} is changed twice; combine the fields into one change`);
    }
    seen.add(target);
  });
  return issues;
}

export const proposalSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  source: z.enum(PROPOSAL_SOURCES),
  status: proposalStatusSchema,
  title: z.string(),
  rationale: z.string(),
  changes: z.array(proposalChangeSchema),
  assumptions: z.array(z.string()),
  /** The stored analysis (snapshot of findings) the proposal was based on, if any. */
  analysisId: z.uuid().nullable(),
  /** Which AI provider wrote it (null for USER proposals). */
  provider: z.string().nullable(),
  createdBy: userRefSchema.nullable(),
  decidedBy: userRefSchema.nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  appliedAt: z.string().nullable(),
  /** Why it went STALE, e.g. which task changed. */
  failureReason: z.string().nullable(),
});
export type Proposal = z.infer<typeof proposalSchema>;

export const proposalResponseSchema = z.object({ proposal: proposalSchema });
export const proposalsResponseSchema = z.object({ proposals: z.array(proposalSchema) });
