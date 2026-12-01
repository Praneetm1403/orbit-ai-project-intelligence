import { Router } from 'express';
import { z } from 'zod';
import { acceptPlanRequestSchema, generatePlanRequestSchema } from '@orbit/shared';
import { getWorkspace } from '../../lib/context';
import { requirePermission } from '../../middleware/workspace';
import type { AiService } from '../ai/ai.service';
import type { PlannerService } from './planner.service';

const draftParams = z.object({ draftId: z.uuid('Invalid plan id') });

/**
 * Mounted at /api/orgs/:orgSlug, behind `loadWorkspace`:
 *   GET  /ai                    → is AI on, and is it the demo provider?
 *   POST /plans                 → generate a draft from a brief
 *   GET  /plans/:id             → read your draft
 *   POST /plans/:id/accept      → create the project from the reviewed plan
 *   POST /plans/:id/discard
 */
export function plannerRouter(planner: PlannerService, ai: AiService): Router {
  const router = Router({ mergeParams: true });
  const plan = requirePermission('plan.generate');

  router.get('/ai', requirePermission('workspace.read'), (_req, res) => {
    res.json({ ai: ai.status() });
  });

  router.post('/plans', plan, async (req, res) => {
    const input = generatePlanRequestSchema.parse(req.body);
    res.status(201).json({ draft: await planner.generate(getWorkspace(req), input) });
  });

  router.get('/plans/:draftId', plan, async (req, res) => {
    const { draftId } = draftParams.parse(req.params);
    res.json({ draft: await planner.get(getWorkspace(req), draftId) });
  });

  router.post('/plans/:draftId/accept', plan, async (req, res) => {
    const { draftId } = draftParams.parse(req.params);
    const input = acceptPlanRequestSchema.parse(req.body);
    const { project, created } = await planner.accept(getWorkspace(req), draftId, input);
    res.status(created ? 201 : 200).json({ project });
  });

  router.post('/plans/:draftId/discard', plan, async (req, res) => {
    const { draftId } = draftParams.parse(req.params);
    res.json({ draft: await planner.discard(getWorkspace(req), draftId) });
  });

  return router;
}
