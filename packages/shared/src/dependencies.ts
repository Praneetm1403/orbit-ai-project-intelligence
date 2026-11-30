import { z } from 'zod';
import { taskSchema } from './tasks';

/** "Predecessor must finish before successor starts" (finish-to-start, the only MVP type). */
export const dependencySchema = z.object({
  id: z.uuid(),
  predecessorId: z.uuid(),
  successorId: z.uuid(),
  createdAt: z.string(),
});
export type Dependency = z.infer<typeof dependencySchema>;

export const createDependencyRequestSchema = z
  .object({
    predecessorId: z.uuid('Invalid task'),
    successorId: z.uuid('Invalid task'),
  })
  .refine((d) => d.predecessorId !== d.successorId, {
    message: 'A task cannot depend on itself',
    path: ['predecessorId'],
  });
export type CreateDependencyRequest = z.infer<typeof createDependencyRequestSchema>;

export const dependencyResponseSchema = z.object({ dependency: dependencySchema });
export const dependenciesResponseSchema = z.object({ dependencies: z.array(dependencySchema) });

/** Everything the graph view needs in one request. */
export const graphResponseSchema = z.object({
  tasks: z.array(taskSchema),
  dependencies: z.array(dependencySchema),
  /** Task ids in dependency order (each task after everything it waits on). */
  order: z.array(z.uuid()),
});
export type GraphResponse = z.infer<typeof graphResponseSchema>;
