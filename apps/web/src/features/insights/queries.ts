import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  explanationResponseSchema,
  proposalResponseSchema,
  proposalsResponseSchema,
} from '@orbit/shared';
import { api } from '../../lib/api';
import { localToday, projectKeys, projectPath } from '../projects/queries';

/**
 * Keys sit under the project's, so a task edit (which invalidates the project) also refreshes
 * whether an explanation is stale and what each proposal would change.
 */
export const insightKeys = {
  explanation: (slug: string, id: string) => [...projectKeys.one(slug, id), 'explanation'] as const,
  proposals: (slug: string, id: string) => [...projectKeys.one(slug, id), 'proposals'] as const,
};

export function useExplanation(slug: string, projectId: string) {
  const today = localToday();
  return useQuery({
    queryKey: [...insightKeys.explanation(slug, projectId), today],
    queryFn: async () =>
      (
        await api.get(
          `${projectPath(slug, projectId)}/risks/explanation?today=${today}`,
          explanationResponseSchema,
        )
      ).explanation,
  });
}

export function useExplain(slug: string, projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (
        await api.post(
          `${projectPath(slug, projectId)}/risks/explanation?today=${localToday()}`,
          {},
          explanationResponseSchema,
        )
      ).explanation,
    onSuccess: () => qc.invalidateQueries({ queryKey: insightKeys.explanation(slug, projectId) }),
  });
}

export function useProposals(slug: string, projectId: string) {
  return useQuery({
    queryKey: insightKeys.proposals(slug, projectId),
    queryFn: async () =>
      (await api.get(`${projectPath(slug, projectId)}/proposals`, proposalsResponseSchema))
        .proposals,
  });
}

export function useSuggestProposal(slug: string, projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (
        await api.post(
          `${projectPath(slug, projectId)}/proposals/suggest?today=${localToday()}`,
          {},
          proposalResponseSchema,
        )
      ).proposal,
    onSuccess: () => qc.invalidateQueries({ queryKey: insightKeys.proposals(slug, projectId) }),
  });
}

/** Approve or reject. Approving changes tasks and the project, so refresh all of it. */
export function useDecideProposal(slug: string, projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) =>
      (
        await api.post(
          `${projectPath(slug, projectId)}/proposals/${id}/${decision}`,
          {},
          proposalResponseSchema,
        )
      ).proposal,
    // Also after a 409 (stale): the proposal's status changed on the server.
    onSettled: () => qc.invalidateQueries({ queryKey: projectKeys.one(slug, projectId) }),
  });
}
