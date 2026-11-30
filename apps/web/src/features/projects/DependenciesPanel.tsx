import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dependencyResponseSchema, type Task } from '@orbit/shared';
import { Alert, Badge, Button } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { taskStatusLabel, taskStatusTone } from './labels';
import { projectKeys, projectPath, useGraph } from './queries';

/**
 * "Waits on" and "Blocks" lists for one task. Links are saved immediately, separately from the
 * task form: an edge is its own record, so adding one doesn't touch the task's version.
 */
export function DependenciesPanel({
  slug,
  projectId,
  task,
  canWrite,
}: {
  slug: string;
  projectId: string;
  task: Task;
  canWrite: boolean;
}) {
  const queryClient = useQueryClient();
  const graph = useGraph(slug, projectId);
  const [adding, setAdding] = useState('');
  const base = `${projectPath(slug, projectId)}/dependencies`;
  const refresh = () => queryClient.invalidateQueries({ queryKey: projectKeys.all(slug) });

  const add = useMutation({
    mutationFn: (predecessorId: string) =>
      api.post(base, { predecessorId, successorId: task.id }, dependencyResponseSchema),
    onSuccess: async () => {
      setAdding('');
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (dependencyId: string) => api.send('DELETE', `${base}/${dependencyId}`),
    onSuccess: refresh,
  });

  if (!graph.data) return null;
  const byId = new Map(graph.data.tasks.map((t) => [t.id, t]));
  const waitsOn = graph.data.dependencies.filter((d) => d.successorId === task.id);
  const blocks = graph.data.dependencies.filter((d) => d.predecessorId === task.id);
  const linked = new Set(waitsOn.map((d) => d.predecessorId));
  const candidates = graph.data.tasks.filter((t) => t.id !== task.id && !linked.has(t.id));

  const row = (dependencyId: string, other: Task | undefined) => (
    <li key={dependencyId} className="flex items-center justify-between gap-2 py-1.5 text-sm">
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate">{other?.title ?? 'Unknown task'}</span>
        {other ? (
          <Badge tone={taskStatusTone[other.status]}>{taskStatusLabel[other.status]}</Badge>
        ) : null}
      </span>
      {canWrite ? (
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          aria-label={`Remove link to ${other?.title ?? 'task'}`}
          onClick={() => remove.mutate(dependencyId)}
          disabled={remove.isPending}
        >
          Remove
        </Button>
      ) : null}
    </li>
  );

  return (
    <section aria-labelledby="deps-title" className="rounded-lg border border-border p-4">
      <h3 id="deps-title" className="text-sm font-semibold">
        Dependencies
      </h3>
      {add.isError || remove.isError ? (
        <div className="mt-2">
          <Alert>{errorMessage(add.error ?? remove.error)}</Alert>
        </div>
      ) : null}

      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-medium text-muted">Waits on (must finish first)</p>
          {waitsOn.length ? (
            <ul className="divide-y divide-border">
              {waitsOn.map((d) => row(d.id, byId.get(d.predecessorId)))}
            </ul>
          ) : (
            <p className="py-1.5 text-sm text-muted">Nothing</p>
          )}
          {canWrite && candidates.length ? (
            <div className="mt-2 flex gap-2">
              <label htmlFor="add-dep" className="sr-only">
                Add a task this one waits on
              </label>
              <select
                id="add-dep"
                value={adding}
                onChange={(e) => setAdding(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
              >
                <option value="">Add a task it waits on…</option>
                {candidates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                onClick={() => {
                  add.reset();
                  add.mutate(adding);
                }}
                disabled={!adding || add.isPending}
              >
                Add
              </Button>
            </div>
          ) : null}
        </div>
        <div>
          <p className="text-xs font-medium text-muted">Blocks (waits on this one)</p>
          {blocks.length ? (
            <ul className="divide-y divide-border">
              {blocks.map((d) => row(d.id, byId.get(d.successorId)))}
            </ul>
          ) : (
            <p className="py-1.5 text-sm text-muted">Nothing</p>
          )}
        </div>
      </div>
    </section>
  );
}
