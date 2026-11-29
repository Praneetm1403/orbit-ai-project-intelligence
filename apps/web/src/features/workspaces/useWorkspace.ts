import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { z } from 'zod';
import { membersResponseSchema, workspaceDetailSchema } from '@orbit/shared';
import { api } from '../../lib/api';

/**
 * Every query about a workspace lives under ['workspace', slug, ...]. Invalidating
 * ['workspace', slug] therefore refreshes everything in it at once, e.g. after a member is
 * removed (which also unassigns their tasks on the server).
 */
export const workspaceQueryKey = (slug: string) => ['workspace', slug] as const;
export const membersQueryKey = (slug: string) => ['workspace', slug, 'members'] as const;

export function useWorkspaceSlug(): string {
  const { slug } = useParams();
  if (!slug) throw new Error('useWorkspaceSlug used outside /w/:slug');
  return slug;
}

/** The current workspace and the caller's role in it (decided by the server). */
export function useWorkspace() {
  const slug = useWorkspaceSlug();
  return useQuery({
    queryKey: workspaceQueryKey(slug),
    queryFn: async () =>
      (await api.get(`/orgs/${slug}`, z.object({ workspace: workspaceDetailSchema }))).workspace,
    retry: false,
  });
}

export function useMembers() {
  const slug = useWorkspaceSlug();
  return useQuery({
    queryKey: membersQueryKey(slug),
    queryFn: async () => (await api.get(`/orgs/${slug}/members`, membersResponseSchema)).members,
  });
}
