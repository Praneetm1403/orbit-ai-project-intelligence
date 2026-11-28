import { z } from 'zod';

export const healthStatusSchema = z.enum(['ok', 'unavailable']);

export const readinessResponseSchema = z.object({
  status: healthStatusSchema,
  checks: z.object({
    database: healthStatusSchema,
  }),
});

export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
