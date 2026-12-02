import { z } from 'zod';
import { userRefSchema } from './common';

/**
 * Every event type the application writes. The activity log is append-only: events are
 * never updated or deleted by the app, so this list only ever grows.
 */
export const ACTIVITY_EVENT_TYPES = [
  'project.created',
  'project.updated',
  'project.deleted',
  'task.created',
  'task.updated',
  'task.deleted',
  'task.unassigned',
  'dependency.created',
  'dependency.deleted',
  'proposal.created',
  'proposal.applied',
  'proposal.rejected',
  'proposal.stale',
] as const;
export type ActivityEventType = (typeof ACTIVITY_EVENT_TYPES)[number];

export const activityEventSchema = z.object({
  id: z.uuid(),
  eventType: z.enum(ACTIVITY_EVENT_TYPES),
  entityType: z.string(),
  entityId: z.uuid(),
  /** null when the system did it, or the user account no longer exists. */
  actor: userRefSchema.nullable(),
  /**
   * Event details, e.g. `{ title, changes: { dueDate: ["2026-12-01", "2026-12-04"] } }`.
   * `changes` maps each changed field to [before, after].
   */
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type ActivityEvent = z.infer<typeof activityEventSchema>;

export const activityPageSchema = z.object({
  events: z.array(activityEventSchema),
  /** Pass as `?cursor=` to get the next (older) page; null when there are no more. */
  nextCursor: z.string().nullable(),
});
export type ActivityPage = z.infer<typeof activityPageSchema>;

export const activityQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
