import { Router } from 'express';
import { z } from 'zod';
import { createProposalRequestSchema, risksQuerySchema } from '@orbit/shared';
import { getWorkspace } from '../../lib/context';
import { requirePermission } from '../../middleware/workspace';
import type { InsightsService } from './insights.service';

const projectParams = z.object({ projectId: z.uuid('Invalid project id') });
const proposalParams = projectParams.extend({ proposalId: z.uuid('Invalid proposal id') });

/**
 * Mounted next to the project routes (/api/orgs/:orgSlug/projects):
 *   GET  /:projectId/risks/explanation           latest explanation (any member)
 *   POST /:projectId/risks/explanation           explain the current risks (owner, member)
 *   GET  /:projectId/proposals                   list (any member)
 *   POST /:projectId/proposals/suggest           AI suggests a fix (owner, member)
 *   POST /:projectId/proposals                   propose changes by hand (owner, member)
 *   POST /:projectId/proposals/:id/approve       apply it, exactly once (owner only)
 *   POST /:projectId/proposals/:id/reject        (owner only)
 * `?today=YYYY-MM-DD` is the caller's local date, as for /risks.
 */
export function insightsRouter(insights: InsightsService): Router {
  const router = Router({ mergeParams: true });
  const read = requirePermission('workspace.read');
  const decide = requirePermission('proposal.decide');

  router.get('/:projectId/risks/explanation', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    const { today } = risksQuerySchema.parse(req.query);
    res.json({
      explanation: await insights.latestExplanation(getWorkspace(req), projectId, today),
    });
  });

  router.post(
    '/:projectId/risks/explanation',
    requirePermission('risk.explain'),
    async (req, res) => {
      const { projectId } = projectParams.parse(req.params);
      const { today } = risksQuerySchema.parse(req.query);
      res
        .status(201)
        .json({ explanation: await insights.explain(getWorkspace(req), projectId, today) });
    },
  );

  router.get('/:projectId/proposals', read, async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    res.json({ proposals: await insights.listProposals(getWorkspace(req), projectId) });
  });

  router.post(
    '/:projectId/proposals/suggest',
    requirePermission('proposal.create'),
    async (req, res) => {
      const { projectId } = projectParams.parse(req.params);
      const { today } = risksQuerySchema.parse(req.query);
      res
        .status(201)
        .json({ proposal: await insights.suggest(getWorkspace(req), projectId, today) });
    },
  );

  router.post('/:projectId/proposals', requirePermission('proposal.create'), async (req, res) => {
    const { projectId } = projectParams.parse(req.params);
    const input = createProposalRequestSchema.parse(req.body);
    res
      .status(201)
      .json({ proposal: await insights.createProposal(getWorkspace(req), projectId, input) });
  });

  router.post('/:projectId/proposals/:proposalId/approve', decide, async (req, res) => {
    const { projectId, proposalId } = proposalParams.parse(req.params);
    res.json({ proposal: await insights.approve(getWorkspace(req), projectId, proposalId) });
  });

  router.post('/:projectId/proposals/:proposalId/reject', decide, async (req, res) => {
    const { projectId, proposalId } = proposalParams.parse(req.params);
    res.json({ proposal: await insights.reject(getWorkspace(req), projectId, proposalId) });
  });

  return router;
}
