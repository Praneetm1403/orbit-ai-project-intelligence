import { Router } from 'express';
import { z } from 'zod';
import {
  activityQuerySchema,
  createDependencyRequestSchema,
  createProjectRequestSchema,
  createTaskRequestSchema,
  risksQuerySchema,
  updateProjectRequestSchema,
  updateTaskRequestSchema,
} from '@orbit/shared';
import type { Db } from '../../lib/db';
import { getWorkspace } from '../../lib/context';
import { requirePermission } from '../../middleware/workspace';
import { listProjectActivity } from '../activity/activity';
import type { DependenciesService } from '../dependencies/dependencies.service';
import type { RisksService } from '../risks/risks.service';
import type { TasksService } from '../tasks/tasks.service';
import { requireProject, type ProjectsService } from './projects.service';

const projectParams = z.object({ projectId: z.uuid('Invalid project id') });
const taskParams = projectParams.extend({ taskId: z.uuid('Invalid task id') });
const dependencyParams = projectParams.extend({
  dependencyId: z.uuid('Invalid dependency id'),
});

/**
 * Mounted at /api/orgs/:orgSlug/projects, behind `loadWorkspace`, so every handler already
 * knows the caller's workspace and role. Reads need `workspace.read` (any member, including
 * VIEWER); changes need `project.write`; deleting a whole project needs `project.delete`.
 */
export function projectsRouter(
  projects: ProjectsService,
  tasks: TasksService,
  dependencies: DependenciesService,
  risks: RisksService,
  db: Db,
  /** More project-scoped routers (explanations and proposals), mounted at the same path. */
  extra: Router[] = [],
): Router {
  const router = Router({ mergeParams: true });
  for (const r of extra) router.use(r);
  const read = requirePermission('workspace.read');
  const write = requirePermission('project.write');

  router.get('/', read, async (req, res) => {
    res.json({ projects: await projects.list(getWorkspace(req)) });
  });

  router.post('/', write, async (req, res) => {
    const input = createProjectRequestSchema.parse(req.body);
    res.status(201).json({ project: await projects.create(getWorkspace(req), input) });
  });

  router.get('/:projectId', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    res.json({ project: await projects.get(getWorkspace(req), projectId) });
  });

  router.patch('/:projectId', write, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    const input = updateProjectRequestSchema.parse(req.body);
    res.json({ project: await projects.update(getWorkspace(req), projectId, input) });
  });

  router.delete('/:projectId', requirePermission('project.delete'), async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    await projects.remove(getWorkspace(req), projectId);
    res.status(204).end();
  });

  router.get('/:projectId/activity', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    const query = activityQuerySchema.parse(req.query);
    await requireProject(db, getWorkspace(req), projectId);
    res.json(await listProjectActivity(db, projectId, query));
  });

  router.get('/:projectId/tasks', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    res.json({ tasks: await tasks.list(getWorkspace(req), projectId) });
  });

  router.post('/:projectId/tasks', write, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    const input = createTaskRequestSchema.parse(req.body);
    res.status(201).json({ task: await tasks.create(getWorkspace(req), projectId, input) });
  });

  router.get('/:projectId/tasks/:taskId', read, async (req, res) => {
    const { projectId, taskId } = taskParams.parse(req.params);
    res.json({ task: await tasks.get(getWorkspace(req), projectId, taskId) });
  });

  router.patch('/:projectId/tasks/:taskId', write, async (req, res) => {
    const { projectId, taskId } = taskParams.parse(req.params);
    const input = updateTaskRequestSchema.parse(req.body);
    res.json({ task: await tasks.update(getWorkspace(req), projectId, taskId, input) });
  });

  router.delete('/:projectId/tasks/:taskId', write, async (req, res) => {
    const { projectId, taskId } = taskParams.parse(req.params);
    await tasks.remove(getWorkspace(req), projectId, taskId);
    res.status(204).end();
  });

  router.get('/:projectId/graph', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    res.json(await dependencies.graph(getWorkspace(req), projectId));
  });

  router.get('/:projectId/risks', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    const { today } = risksQuerySchema.parse(req.query);
    res.json(await risks.analyze(getWorkspace(req), projectId, today));
  });

  router.get('/:projectId/dependencies', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    res.json({ dependencies: await dependencies.list(getWorkspace(req), projectId) });
  });

  router.post('/:projectId/dependencies', write, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    const input = createDependencyRequestSchema.parse(req.body);
    res
      .status(201)
      .json({ dependency: await dependencies.create(getWorkspace(req), projectId, input) });
  });

  router.delete('/:projectId/dependencies/:dependencyId', write, async (req, res) => {
    const { projectId, dependencyId } = dependencyParams.parse(req.params);
    await dependencies.remove(getWorkspace(req), projectId, dependencyId);
    res.status(204).end();
  });

  return router;
}
