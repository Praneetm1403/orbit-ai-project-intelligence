import { z } from 'zod';
import {
  isDateOrderValid,
  isoDateSchema,
  optionalTextSchema,
  userRefSchema,
  versionSchema,
} from './common';

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE'] as const;
export const taskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

const titleSchema = z.string().trim().min(1, 'Title is required').max(200);
const estimateSchema = z
  .number()
  .int('Use whole days')
  .min(0, 'Cannot be negative')
  .max(365, 'At most 365 days');

const dueAfterStart = { message: 'Due date cannot be before the start date', path: ['dueDate'] };

/** Fields a client may set. Server-managed fields (completedAt, version, ...) are excluded. */
const editableFields = {
  title: titleSchema,
  description: optionalTextSchema(5000),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  isMilestone: z.boolean(),
  assigneeId: z.uuid('Invalid assignee').nullable(),
  startDate: isoDateSchema.nullable(),
  dueDate: isoDateSchema.nullable(),
  estimatedDays: estimateSchema.nullable(),
  blockedReason: optionalTextSchema(500),
};

export const createTaskRequestSchema = z
  .object({
    title: editableFields.title,
    description: editableFields.description.optional(),
    status: editableFields.status.default('TODO'),
    priority: editableFields.priority.default('MEDIUM'),
    isMilestone: editableFields.isMilestone.default(false),
    assigneeId: editableFields.assigneeId.optional(),
    startDate: editableFields.startDate.optional(),
    dueDate: editableFields.dueDate.optional(),
    estimatedDays: editableFields.estimatedDays.optional(),
    blockedReason: editableFields.blockedReason.optional(),
  })
  .refine((t) => isDateOrderValid(t.startDate, t.dueDate), dueAfterStart);
export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

export const updateTaskRequestSchema = z
  .object({
    version: versionSchema,
    title: editableFields.title.optional(),
    description: editableFields.description.optional(),
    status: editableFields.status.optional(),
    priority: editableFields.priority.optional(),
    isMilestone: editableFields.isMilestone.optional(),
    assigneeId: editableFields.assigneeId.optional(),
    startDate: editableFields.startDate.optional(),
    dueDate: editableFields.dueDate.optional(),
    estimatedDays: editableFields.estimatedDays.optional(),
    blockedReason: editableFields.blockedReason.optional(),
  })
  .refine((t) => isDateOrderValid(t.startDate, t.dueDate), dueAfterStart);
export type UpdateTaskRequest = z.infer<typeof updateTaskRequestSchema>;

export const taskSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  title: z.string(),
  description: z.string().nullable(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  isMilestone: z.boolean(),
  assignee: userRefSchema.nullable(),
  startDate: isoDateSchema.nullable(),
  dueDate: isoDateSchema.nullable(),
  estimatedDays: z.number().int().nullable(),
  blockedReason: z.string().nullable(),
  completedAt: z.string().nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Task = z.infer<typeof taskSchema>;

export const taskResponseSchema = z.object({ task: taskSchema });
export const tasksResponseSchema = z.object({ tasks: z.array(taskSchema) });
