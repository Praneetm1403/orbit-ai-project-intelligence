import { z } from 'zod';
import { isDateOrderValid, isoDateSchema, optionalTextSchema, versionSchema } from './common';

export const PROJECT_STATUSES = ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED'] as const;
export const projectStatusSchema = z.enum(PROJECT_STATUSES);
export type ProjectStatus = z.infer<typeof projectStatusSchema>;

const projectNameSchema = z.string().trim().min(1, 'Name is required').max(120);

const targetAfterStart = {
  message: 'Target date cannot be before the start date',
  path: ['targetDate'],
};

export const createProjectRequestSchema = z
  .object({
    name: projectNameSchema,
    description: optionalTextSchema(2000).optional(),
    status: projectStatusSchema.default('PLANNING'),
    startDate: isoDateSchema.nullable().optional(),
    targetDate: isoDateSchema.nullable().optional(),
  })
  .refine((p) => isDateOrderValid(p.startDate, p.targetDate), targetAfterStart);
export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;

/**
 * Partial update. Omitted fields stay as they are; `null` clears an optional field.
 * Date order is checked again by the server against the *merged* result, because one
 * request may change only the start date.
 */
export const updateProjectRequestSchema = z
  .object({
    version: versionSchema,
    name: projectNameSchema.optional(),
    description: optionalTextSchema(2000).optional(),
    status: projectStatusSchema.optional(),
    startDate: isoDateSchema.nullable().optional(),
    targetDate: isoDateSchema.nullable().optional(),
  })
  .refine((p) => isDateOrderValid(p.startDate, p.targetDate), targetAfterStart);
export type UpdateProjectRequest = z.infer<typeof updateProjectRequestSchema>;

export const projectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  status: projectStatusSchema,
  startDate: isoDateSchema.nullable(),
  targetDate: isoDateSchema.nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  taskCounts: z.object({ total: z.number().int(), done: z.number().int() }),
});
export type Project = z.infer<typeof projectSchema>;

export const projectResponseSchema = z.object({ project: projectSchema });
export const projectsResponseSchema = z.object({ projects: z.array(projectSchema) });
