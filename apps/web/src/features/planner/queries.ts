import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  aiStatusSchema,
  planDraftResponseSchema,
  projectResponseSchema,
  type AcceptPlanRequest,
} from '@orbit/shared';
import { api } from '../../lib/api';
import { projectKeys } from '../projects/queries';

export const plannerKeys = {
  ai: (slug: string) => ['workspace', slug, 'ai'] as const,
  draft: (slug: string, id: string) => ['workspace', slug, 'plans', id] as const,
};

/** Is AI on for this server, and is it the demo planner? */
export function useAiStatus(slug: string) {
  return useQuery({
    queryKey: plannerKeys.ai(slug),
    queryFn: async () => (await api.get(`/orgs/${slug}/ai`, z.object({ ai: aiStatusSchema }))).ai,
    staleTime: 5 * 60 * 1000,
  });
}

export function useDraft(slug: string, id: string) {
  return useQuery({
    queryKey: plannerKeys.draft(slug, id),
    queryFn: async () =>
      (await api.get(`/orgs/${slug}/plans/${id}`, planDraftResponseSchema)).draft,
    retry: false,
  });
}

export function useGeneratePlan(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (brief: string) =>
      (await api.post(`/orgs/${slug}/plans`, { brief }, planDraftResponseSchema)).draft,
    onSuccess: (draft) => qc.setQueryData(plannerKeys.draft(slug, draft.id), draft),
  });
}

export function useAcceptPlan(slug: string, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AcceptPlanRequest) =>
      (await api.post(`/orgs/${slug}/plans/${id}/accept`, input, projectResponseSchema)).project,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: projectKeys.all(slug) });
      void qc.invalidateQueries({ queryKey: plannerKeys.draft(slug, id) });
    },
  });
}

export function useDiscardPlan(slug: string, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.post(`/orgs/${slug}/plans/${id}/discard`, {}, planDraftResponseSchema)).draft,
    onSuccess: (draft) => qc.setQueryData(plannerKeys.draft(slug, id), draft),
  });
}
