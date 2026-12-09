import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Connection,
  type Edge as FlowEdge,
  type Node,
  type NodeProps,
  useNodesInitialized,
  useReactFlow,
  useStore,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { dependencyResponseSchema, layers, type GraphResponse, type Task } from '@orbit/shared';
import { Alert, Spinner, StatusDot } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { formatDate, taskStatusLabel, taskStatusTone } from './labels';
import { projectKeys, projectPath, useGraph, useRisks } from './queries';

const COLUMN_WIDTH = 250;
const ROW_HEIGHT = 96;
const FIT = { padding: 0.06, maxZoom: 1.1 } as const;

/**
 * Re-fits the view once the nodes have been measured and whenever the canvas changes size.
 * React Flow's own `fitView` prop runs once, sometimes before the canvas has its final width,
 * which left the graph small in a corner.
 */
function AutoFit() {
  const { fitView } = useReactFlow();
  const ready = useNodesInitialized();
  const size = useStore((s) => `${s.width}x${s.height}`);
  useEffect(() => {
    if (ready) void fitView(FIT);
  }, [ready, size, fitView]);
  return null;
}

const statusStyle: Record<Task['status'], string> = {
  TODO: 'border-border',
  IN_PROGRESS: 'border-accent/70 shadow-[0_0_24px_-8px_var(--color-accent)]',
  BLOCKED: 'border-danger/70 shadow-[0_0_24px_-8px_var(--color-danger)]',
  DONE: 'border-ok/60',
};

type TaskNode = Node<{ task: Task; critical: boolean }, 'task'>;

function TaskNodeView({ data }: NodeProps<TaskNode>) {
  const { task, critical } = data;
  return (
    <div
      className={`w-[208px] cursor-pointer rounded-xl border bg-surface px-3.5 py-2.5 text-left text-xs text-ink transition-[border-color,box-shadow] duration-200 hover:border-accent ${statusStyle[task.status]} ${critical ? 'ring-2 ring-accent/50 ring-offset-2 ring-offset-canvas' : ''}`}
    >
      <Handle type="target" position={Position.Left} />
      <div className="truncate text-sm font-medium">
        {task.isMilestone ? <span className="text-accent">◆ </span> : null}
        {task.title}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-muted">
        <StatusDot tone={taskStatusTone[task.status]} />
        <span className="truncate">
          {taskStatusLabel[task.status]}
          {task.dueDate ? ` · due ${formatDate(task.dueDate)}` : ''}
          {task.estimatedDays === null ? ' · no estimate' : ` · ${task.estimatedDays}d`}
        </span>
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
function layout(
  graph: GraphResponse,
  criticalPath: readonly string[],
): { nodes: TaskNode[]; edges: FlowEdge[] } {
  const onPath = new Set(criticalPath);
  // Links between consecutive tasks on the critical path.
  const criticalLinks = new Set(criticalPath.slice(1).map((id, i) => `${criticalPath[i]}>${id}`));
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
      data: { task, critical: onPath.has(id) },
      // What a screen reader says when the task gets keyboard focus (Enter opens it).
      ariaLabel: `${task.title}, ${taskStatusLabel[task.status]}${onPath.has(id) ? ', on the critical path' : ''}`,
    });
  }
  const edges: FlowEdge[] = graph.dependencies.map((d) => {
    const critical = criticalLinks.has(`${d.predecessorId}>${d.successorId}`);
    const color = critical
      ? 'var(--color-accent)'
      : 'color-mix(in oklab, var(--color-accent) 40%, var(--color-muted))';
    const from = byId.get(d.predecessorId)?.title ?? 'a task';
    const to = byId.get(d.successorId)?.title ?? 'a task';
    return {
      id: d.id,
      source: d.predecessorId,
      target: d.successorId,
      ariaLabel: `${to} waits on ${from}`,
      animated: critical,
      style: { stroke: color, strokeWidth: critical ? 2.5 : 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 18, height: 18 },
    };
  });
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
  const risks = useRisks(slug, projectId);
  const criticalPath = risks.data?.summary.criticalPath;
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
    () => (graph.data ? layout(graph.data, criticalPath ?? []) : { nodes: [], edges: [] }),
    [graph.data, criticalPath],
  );

  if (graph.isPending) return <Spinner label="Loading graph" />;
  if (graph.isError) return <Alert>{errorMessage(graph.error)}</Alert>;

  return (
    <div className="space-y-3">
      {error ? <Alert>{error}</Alert> : null}
      <p className="text-sm text-muted">
        Arrows point from a task to the tasks that wait on it.
        {criticalPath?.length ? ' The highlighted chain is the critical path.' : ''}
        {canWrite
          ? ' Drag from a task’s right edge to another task to link them; select an arrow and press Delete to remove it.'
          : ''}
        {canWrite
          ? ' With the keyboard, Tab to a task and press Enter to open it (links can be added there too), or Tab to an arrow and press Delete.'
          : ' With the keyboard, Tab to a task and press Enter to open it.'}
      </p>
      {/* React Flow makes tasks focusable but only opens them on click: Enter does it too. */}
      <div
        className="glass h-[clamp(380px,65vh,620px)] animate-rise overflow-hidden rounded-2xl"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.target instanceof HTMLElement)) return;
          const id = e.target.closest('.react-flow__node')?.getAttribute('data-id');
          if (!id) return;
          e.preventDefault(); // or the same Enter would submit the editor that opens
          onOpenTask(id);
        }}
      >
        <ReactFlow
          // Remount (and so re-fit the view) when tasks or links are added or removed.
          key={`${nodes.length}:${edges.length}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode="system"
          fitView
          fitViewOptions={FIT}
          minZoom={0.2}
          // Let the mouse wheel scroll the page; zoom with pinch or the +/- buttons instead.
          zoomOnScroll={false}
          preventScrolling={false}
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
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1.2}
            color="color-mix(in oklab, var(--color-muted) 45%, transparent)"
          />
          <Controls showInteractive={false} fitViewOptions={FIT} />
          <AutoFit />
        </ReactFlow>
      </div>
    </div>
  );
}
