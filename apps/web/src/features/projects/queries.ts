import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  activityPageSchema,
  graphResponseSchema,
  projectResponseSchema,
  projectsResponseSchema,
  risksResponseSchema,
  tasksResponseSchema,
} from '@orbit/shared';
import { api } from '../../lib/api';

/** Keys nest under the workspace key, so invalidating the workspace refreshes all of these. */
export const projectKeys = {
  all: (slug: string) => ['workspace', slug, 'projects'] as const,
  one: (slug: string, id: string) => ['workspace', slug, 'projects', id] as const,
  tasks: (slug: string, id: string) => ['workspace', slug, 'projects', id, 'tasks'] as const,
  activity: (slug: string, id: string) => ['workspace', slug, 'projects', id, 'activity'] as const,
};

export const projectPath = (slug: string, id?: string) =>
  `/orgs/${slug}/projects${id ? `/${id}` : ''}`;

export function useProjects(slug: string) {
  return useQuery({
    queryKey: projectKeys.all(slug),
    queryFn: async () => (await api.get(projectPath(slug), projectsResponseSchema)).projects,
  });
}

export function useProject(slug: string, id: string) {
  return useQuery({
    queryKey: projectKeys.one(slug, id),
    queryFn: async () => (await api.get(projectPath(slug, id), projectResponseSchema)).project,
    retry: false,
  });
}

export function useTasks(slug: string, id: string) {
  return useQuery({
    queryKey: projectKeys.tasks(slug, id),
    queryFn: async () =>
      (await api.get(`${projectPath(slug, id)}/tasks`, tasksResponseSchema)).tasks,
  });
}

/** Newest first; "Load older" fetches the next page using the cursor the server returned. */
export function useActivity(slug: string, id: string) {
  return useInfiniteQuery({
    queryKey: projectKeys.activity(slug, id),
    queryFn: ({ pageParam }) =>
      api.get(
        `${projectPath(slug, id)}/activity?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
        activityPageSchema,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Tasks + dependency edges + dependency order for one project. */
export function useGraph(slug: string, id: string) {
  return useQuery({
    queryKey: [...projectKeys.one(slug, id), 'graph'] as const,
    queryFn: () => api.get(`${projectPath(slug, id)}/graph`, graphResponseSchema),
  });
}

/** Today's date where the user is (not UTC), as YYYY-MM-DD. */
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * The risk engine's analysis, computed by the server on every request (never stored). The
 * key sits under the project's, so any task or link change refreshes it.
 */
export function useRisks(slug: string, id: string) {
  const today = localToday();
  return useQuery({
    queryKey: [...projectKeys.one(slug, id), 'risks', today] as const,
    queryFn: () => api.get(`${projectPath(slug, id)}/risks?today=${today}`, risksResponseSchema),
  });
}
