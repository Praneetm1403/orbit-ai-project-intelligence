import { Router } from 'express';
import { z } from 'zod';
import {
  createWorkspaceRequestSchema,
  joinWorkspaceRequestSchema,
  updateMemberRoleRequestSchema,
} from '@orbit/shared';
import type { Config } from '../../config/env';
import type { Db } from '../../lib/db';
import { getAuth, getWorkspace } from '../../lib/context';
import { requireAuth } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/security';
import { loadWorkspace, requirePermission } from '../../middleware/workspace';
import type { OrgsService } from './orgs.service';

const memberParamsSchema = z.object({ userId: z.uuid('Invalid user id') });

/**
 * Routes are thin: validate input → call the service → shape the response.
 * Every /:orgSlug route runs `loadWorkspace` first, which proves membership,
 * then `requirePermission`, which checks the role.
 */
export function orgsRouter(
  orgs: OrgsService,
  db: Db,
  config: Config,
  /** Feature routers mounted under /:orgSlug, e.g. { '/projects': projectsRouter(...) }. */
  workspaceRouters: Record<string, Router> = {},
): Router {
  const router = Router();
  router.use(requireAuth);

  router.post('/', async (req, res) => {
    const input = createWorkspaceRequestSchema.parse(req.body);
    res.status(201).json({ workspace: await orgs.create(getAuth(req).userId, input) });
  });

  router.post('/join', authRateLimiter(config.authRateLimit), async (req, res) => {
    const { inviteCode } = joinWorkspaceRequestSchema.parse(req.body);
    res.json({ workspace: await orgs.join(getAuth(req).userId, inviteCode) });
  });

  const scoped = Router({ mergeParams: true });
  scoped.use(loadWorkspace(db));

  scoped.get('/', requirePermission('workspace.read'), async (req, res) => {
    res.json({ workspace: await orgs.get(getWorkspace(req)) });
  });

  scoped.post('/invite-code', requirePermission('invite.regenerate'), async (req, res) => {
    res.json(await orgs.regenerateInviteCode(getWorkspace(req)));
  });

  scoped.get('/members', requirePermission('workspace.read'), async (req, res) => {
    res.json({ members: await orgs.listMembers(getWorkspace(req)) });
  });

  scoped.patch('/members/:userId', requirePermission('members.manage'), async (req, res) => {
    const { userId } = memberParamsSchema.parse(req.params);
    const { role } = updateMemberRoleRequestSchema.parse(req.body);
    res.json({ member: await orgs.updateRole(getWorkspace(req), userId, role) });
  });

  // Permission is decided in the service: owners remove anyone, members may remove themselves.
  scoped.delete('/members/:userId', requirePermission('workspace.read'), async (req, res) => {
    const { userId } = memberParamsSchema.parse(req.params);
    await orgs.removeMember(getWorkspace(req), userId);
    res.status(204).end();
  });

  for (const [path, child] of Object.entries(workspaceRouters)) scoped.use(path, child);

  router.use('/:orgSlug', scoped);
  return router;
}
