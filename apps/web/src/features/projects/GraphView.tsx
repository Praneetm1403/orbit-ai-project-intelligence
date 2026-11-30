import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Connection,
  type Edge as FlowEdge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { dependencyResponseSchema, layers, type GraphResponse, type Task } from '@orbit/shared';
import { Alert, Spinner } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { formatDate, taskStatusLabel } from './labels';
import { projectKeys, projectPath, useGraph } from './queries';

const COLUMN_WIDTH = 260;
const ROW_HEIGHT = 96;

const statusBorder: Record<Task['status'], string> = {
  TODO: 'border-border',
  IN_PROGRESS: 'border-accent',
  BLOCKED: 'border-danger',
  DONE: 'border-ok',
};

type TaskNode = Node<{ task: Task }, 'task'>;

function TaskNodeView({ data }: NodeProps<TaskNode>) {
  const { task } = data;
  return (
    <div
      className={`w-[220px] rounded-lg border-2 bg-surface px-3 py-2 text-left text-xs text-ink shadow-sm ${statusBorder[task.status]}`}
    >
      <Handle type="target" position={Position.Left} />
      <div className="truncate text-sm font-medium">
        {task.isMilestone ? '◆ ' : ''}
        {task.title}
      </div>
      <div className="mt-1 text-muted">
        {taskStatusLabel[task.status]}
        {task.dueDate ? ` · due ${formatDate(task.dueDate)}` : ''}
        {task.estimatedDays === null ? ' · no estimate' : ` · ${task.estimatedDays}d`}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { task: TaskNodeView };

/**
 * Left-to-right layout: each task's column is one more than its deepest predecessor's
 * (`layers`, built on your topologicalSort). Within a column, tasks keep the server's order.
 */
function layout(graph: GraphResponse): { nodes: TaskNode[]; edges: FlowEdge[] } {
  const ids = graph.order;
  const column = layers(ids, graph.dependencies);
  const rowInColumn = new Map<number, number>();
  const byId = new Map(graph.tasks.map((t) => [t.id, t]));
  const nodes: TaskNode[] = [];
  for (const id of ids) {
    const task = byId.get(id);
    if (!task) continue;
    const col = column.get(id) ?? 0;
    const row = rowInColumn.get(col) ?? 0;
    rowInColumn.set(col, row + 1);
    nodes.push({
      id,
      type: 'task',
      position: { x: col * COLUMN_WIDTH, y: row * ROW_HEIGHT },
      data: { task },
    });
  }
  const edges: FlowEdge[] = graph.dependencies.map((d) => ({
    id: d.id,
    source: d.predecessorId,
    target: d.successorId,
    style: { stroke: 'var(--color-muted)', strokeWidth: 1.5 },
    markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--color-muted)', width: 18, height: 18 },
  }));
  return { nodes, edges };
}

/**
 * The project's dependency graph. Arrows point from a task to the tasks waiting on it.
 * Writers can drag from a task's right handle to another task to link them, or select an
 * arrow and press Delete/Backspace to remove it. Clicking a task opens its editor.
 */
export function GraphView({
  slug,
  projectId,
  canWrite,
  onOpenTask,
}: {
  slug: string;
  projectId: string;
  canWrite: boolean;
  onOpenTask: (taskId: string) => void;
}) {
  const queryClient = useQueryClient();
  const graph = useGraph(slug, projectId);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: projectKeys.all(slug) });
  const base = `${projectPath(slug, projectId)}/dependencies`;

  const link = useMutation({
    mutationFn: (c: { predecessorId: string; successorId: string }) =>
      api.post(base, c, dependencyResponseSchema),
    onSuccess: refresh,
    onError: (err) => setError(errorMessage(err)),
  });
  const unlink = useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map((id) => api.send('DELETE', `${base}/${id}`))),
    onSettled: refresh,
    onError: (err) => setError(errorMessage(err)),
  });

  const { nodes, edges } = useMemo(
    () => (graph.data ? layout(graph.data) : { nodes: [], edges: [] }),
    [graph.data],
  );

  if (graph.isPending) return <Spinner label="Loading graph" />;
  if (graph.isError) return <Alert>{errorMessage(graph.error)}</Alert>;

  return (
    <div className="space-y-3">
      {error ? <Alert>{error}</Alert> : null}
      <p className="text-sm text-muted">
        Arrows point from a task to the tasks that wait on it.
        {canWrite
          ? ' Drag from a task’s right edge to another task to link them; select an arrow and press Delete to remove it.'
          : ''}
      </p>
      <div className="h-[560px] overflow-hidden rounded-xl border border-border bg-canvas">
        <ReactFlow
          // Remount (and so re-fit the view) when tasks or links are added or removed.
          key={`${nodes.length}:${edges.length}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode="system"
          fitView
          fitViewOptions={{ padding: 0.15 }}
          minZoom={0.2}
          nodesDraggable={false}
          nodesConnectable={canWrite}
          edgesFocusable={canWrite}
          deleteKeyCode={canWrite ? ['Backspace', 'Delete'] : null}
          onConnect={(c: Connection) => {
            setError(null);
            if (c.source && c.target && c.source !== c.target) {
              link.mutate({ predecessorId: c.source, successorId: c.target });
            }
          }}
          onEdgesDelete={(deleted) => {
            setError(null);
            unlink.mutate(deleted.map((e) => e.id));
          }}
          onNodeClick={(_e, node) => onOpenTask(node.id)}
          proOptions={{ hideAttribution: false }}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}
