/**
 * Dependency-graph algorithms. Pure functions: no database, no I/O, so they are easy to test
 * and the same code runs on the server (cycle checks, M5 risk engine) and in the browser
 * (graph layout).
 *
 * Vocabulary
 *   - A task is a **node**, identified by its id (a string).
 *   - An **edge** `{ predecessorId: A, successorId: B }` means "A must finish before B starts".
 *     Drawn as an arrow A → B.
 *
 * ┌──────────────────────────────────────────────────────────────────────────────────────┐
 * │  YOUR TURN (M4). Two functions below are yours to write: `findPath` and             │
 * │  `topologicalSort`. Their tests are in graph.test.ts. Run them with:                  │
 * │                                                                                      │
 * │      npm test -w @orbit/shared -- graph                                              │
 * │                                                                                      │
 * │  Everything else in M4 (API, database, UI) is already built on top of these two     │
 * │  functions, so once the tests pass, the whole feature works.                         │
 * │  The study note docs/learning/m4.md walks through both algorithms.                   │
 * └──────────────────────────────────────────────────────────────────────────────────────┘
 */

export type Edge = { predecessorId: string; successorId: string };

/**
 * Adjacency list: for each node, the nodes its arrows point to (its successors).
 * Built once, so following an arrow is a Map lookup instead of a scan over every edge.
 * Provided for you; you'll want it in both functions.
 */
export function successorsOf(edges: readonly Edge[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { predecessorId, successorId } of edges) {
    const list = out.get(predecessorId);
    if (list) list.push(successorId);
    else out.set(predecessorId, [successorId]);
  }
  return out;
}

/**
 * Finds a path from `from` to `to` by following arrows, using **breadth-first search** (BFS).
 *
 * Returns the path as a list of node ids starting with `from` and ending with `to`, e.g.
 * `["B", "C", "A"]`, or `null` if `to` can't be reached. If `from === to`, return `[from]`.
 *
 * Why it matters: adding the edge A → B creates a cycle exactly when B can already reach A.
 * The API calls `findPath(edges, B, A)`; a non-null result is the loop to show the user.
 *
 * Hints
 *   1. Use `successorsOf(edges)` to get each node's outgoing arrows.
 *   2. Keep a queue (an array works: push to the back, read from the front with an index).
 *   3. Keep a `Map<string, string>` from each discovered node to the node you reached it from
 *      ("parent"). It doubles as your visited set, and it lets you rebuild the path at the end.
 *   4. When you reach `to`, walk the parents back to `from`, then reverse.
 *   5. Mark a node as visited when you *add* it to the queue, not when you take it out.
 *      Otherwise the same node can be queued many times.
 *
 * Target complexity: O(V + E). Each node is queued at most once, and each edge is followed
 * at most once.
 */
export function findPath(edges: readonly Edge[], from: string, to: string): string[] | null {
  if (from === to) {
    return [from];
  }

  const adjacencyList = successorsOf(edges);
  const queue: string[] = [from];
  const parent = new Map<string, string | null>([[from, null]]);

  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];
    // Never true (the loop condition keeps head in range); it tells TypeScript `current` is a string.
    if (current === undefined) break;

    const neighbours = adjacencyList.get(current) ?? [];

    for (const neighbour of neighbours) {
      if (parent.has(neighbour)) {
        continue;
      }

      parent.set(neighbour, current);
      queue.push(neighbour);

      if (neighbour === to) {
        const path: string[] = [];
        let step: string | null = to;

        while (step !== null) {
          path.push(step);
          step = parent.get(step) ?? null;
        }

        return path.reverse();
      }
    }
  }

  return null;
}

export type TopologicalResult =
  | { ok: true; order: string[] }
  /** `stuck`: the nodes that are on a cycle, or downstream of one, so could never be placed. */
  | { ok: false; stuck: string[] };

/**
 * Orders the nodes so that every edge points forward: if A → B, then A comes before B.
 * Use **Kahn's algorithm**.
 *
 *   1. Count each node's incoming arrows (its "in-degree").
 *   2. Start a queue with every node whose in-degree is 0 (nothing to wait for).
 *   3. Repeatedly take a node from the queue and append it to `order`. For each of its
 *      successors, subtract 1 from that successor's in-degree; if it reaches 0, queue it.
 *   4. If `order` contains every node, return `{ ok: true, order }`. Otherwise some nodes never
 *      reached in-degree 0: they're on a cycle (or wait on one). Return `{ ok: false, stuck }`
 *      with those nodes, in the order they appear in `nodeIds`.
 *
 * Rules the tests check
 *   - `nodeIds` lists every node. Ignore any edge that mentions an id not in `nodeIds`.
 *   - Deterministic: seed the queue with the ready nodes in the order they appear in
 *     `nodeIds`, and when a node's successors become ready, queue them in the order their
 *     edges appear in `edges`. Same input → same output, so the graph layout doesn't jump
 *     around between page loads. (A plain array used as a FIFO queue does exactly this.)
 *
 * Target complexity: O(V + E).
 */
export function topologicalSort(
  nodeIds: readonly string[],
  edges: readonly Edge[],
): TopologicalResult {
  // In-degree = number of arrows pointing into each node. Every node starts at 0.
  const inDegree = new Map<string, number>();
  for (const id of nodeIds) {
    inDegree.set(id, 0);
  }

  for (const { predecessorId, successorId } of edges) {
    // Ignore edges that mention unknown nodes (and skip them again below, so counts balance).
    if (!inDegree.has(predecessorId) || !inDegree.has(successorId)) {
      continue;
    }
    inDegree.set(successorId, (inDegree.get(successorId) ?? 0) + 1);
  }

  const adjacencyList = successorsOf(edges);

  // Seed with the nodes that wait on nothing, in nodeIds order (determinism).
  const queue: string[] = [];

  for (const id of nodeIds) {
    if (inDegree.get(id) === 0) {
      queue.push(id);
    }
  }

  const order: string[] = [];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];
    if (current === undefined) break; // Narrowing only; see findPath.
    order.push(current);

    const successors = adjacencyList.get(current) ?? [];

    for (const successor of successors) {
      const degree = inDegree.get(successor);
      if (degree === undefined) {
        continue; // Unknown node.
      }

      const newDegree = degree - 1;
      inDegree.set(successor, newDegree);

      if (newDegree === 0) {
        queue.push(successor);
      }
    }
  }

  if (order.length === nodeIds.length) {
    return { ok: true, order };
  }

  // Any node that reached 0 was placed, so the ones still above 0 are exactly the stuck ones.
  const stuck = nodeIds.filter((id) => (inDegree.get(id) ?? 0) > 0);

  return { ok: false, stuck };
}

/**
 * Layer ("column") for each node in the graph view: 0 for nodes with no predecessors,
 * otherwise 1 + the deepest predecessor's layer. Computed in topological order, so a
 * node's predecessors are always placed before it. Built on your `topologicalSort`.
 * Nodes on a cycle (which the API never allows) are put in one extra final column.
 */
export function layers(nodeIds: readonly string[], edges: readonly Edge[]): Map<string, number> {
  const known = new Set(nodeIds);
  const valid = edges.filter((e) => known.has(e.predecessorId) && known.has(e.successorId));
  const result = topologicalSort(nodeIds, valid);
  const layer = new Map<string, number>();
  const order = result.ok ? result.order : nodeIds.filter((id) => !result.stuck.includes(id));
  const succ = successorsOf(valid);
  for (const id of order) {
    const mine = layer.get(id) ?? 0;
    layer.set(id, mine);
    for (const next of succ.get(id) ?? []) {
      layer.set(next, Math.max(layer.get(next) ?? 0, mine + 1));
    }
  }
  if (!result.ok) {
    const last = Math.max(0, ...layer.values()) + 1;
    for (const id of result.stuck) layer.set(id, last);
  }
  return layer;
}
