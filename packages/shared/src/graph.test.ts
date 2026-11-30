import { describe, expect, it } from 'vitest';
import { findPath, layers, topologicalSort, type Edge } from './graph';

/** Shorthand: edges('A>B', 'B>C') */
const edges = (...pairs: string[]): Edge[] =>
  pairs.map((p) => {
    const [predecessorId = '', successorId = ''] = p.split('>');
    return { predecessorId, successorId };
  });

/** True if every edge points forward in `order`. */
function respectsEdges(order: string[], es: Edge[]): boolean {
  const pos = new Map(order.map((id, i) => [id, i]));
  return es.every((e) => (pos.get(e.predecessorId) ?? -1) < (pos.get(e.successorId) ?? -1));
}

describe('findPath (BFS)', () => {
  it('finds a direct edge', () => {
    expect(findPath(edges('A>B'), 'A', 'B')).toEqual(['A', 'B']);
  });

  it('follows arrows only forwards', () => {
    expect(findPath(edges('A>B'), 'B', 'A')).toBeNull();
  });

  it('returns [from] when from === to', () => {
    expect(findPath([], 'A', 'A')).toEqual(['A']);
  });

  it('returns null for unknown or unconnected nodes', () => {
    expect(findPath(edges('A>B', 'C>D'), 'A', 'D')).toBeNull();
    expect(findPath(edges('A>B'), 'X', 'B')).toBeNull();
  });

  it('finds a path several steps long', () => {
    expect(findPath(edges('A>B', 'B>C', 'C>D'), 'A', 'D')).toEqual(['A', 'B', 'C', 'D']);
  });

  it('returns a shortest path (that is what BFS guarantees)', () => {
    // Long way: A→B→C→D→E. Short way: A→X→E.
    const es = edges('A>B', 'B>C', 'C>D', 'D>E', 'A>X', 'X>E');
    expect(findPath(es, 'A', 'E')).toEqual(['A', 'X', 'E']);
  });

  it('terminates on graphs that already contain cycles', () => {
    expect(findPath(edges('A>B', 'B>A', 'B>C'), 'A', 'C')).toEqual(['A', 'B', 'C']);
    expect(findPath(edges('A>B', 'B>A'), 'A', 'Z')).toBeNull();
  });

  it('handles a diamond without revisiting nodes', () => {
    const path = findPath(edges('A>B', 'A>C', 'B>D', 'C>D', 'D>E'), 'A', 'E');
    expect(path?.[0]).toBe('A');
    expect(path?.at(-1)).toBe('E');
    expect(path).toHaveLength(4);
  });

  it('detects the cycle a new edge would create', () => {
    // Existing chain A→B→C. A new edge P→S is a cycle iff S can already reach P.
    // For C→A: can A reach C? Yes, so C→A is rejected. For A→C: can C reach A? No, so it's fine.
    const existing = edges('A>B', 'B>C');
    expect(findPath(existing, 'A', 'C')).toEqual(['A', 'B', 'C']); // so C→A is a cycle
    expect(findPath(existing, 'C', 'A')).toBeNull(); // so A→C would be fine
  });

  it('is fast on a long chain (O(V + E), not exponential)', () => {
    const n = 20_000;
    const chain: Edge[] = [];
    for (let i = 0; i < n - 1; i++)
      chain.push({ predecessorId: `t${i}`, successorId: `t${i + 1}` });
    const start = performance.now();
    expect(findPath(chain, 't0', `t${n - 1}`)).toHaveLength(n);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('topologicalSort (Kahn)', () => {
  it('orders a simple chain', () => {
    expect(topologicalSort(['C', 'B', 'A'], edges('A>B', 'B>C'))).toEqual({
      ok: true,
      order: ['A', 'B', 'C'],
    });
  });

  it('keeps nodes with no edges, in input order', () => {
    expect(topologicalSort(['X', 'Y', 'Z'], [])).toEqual({ ok: true, order: ['X', 'Y', 'Z'] });
  });

  it('starts with ready nodes in input order (deterministic)', () => {
    // B and A have nothing to wait for; B is listed first, so it goes first.
    expect(topologicalSort(['B', 'A', 'C'], edges('A>C'))).toEqual({
      ok: true,
      order: ['B', 'A', 'C'],
    });
  });

  it('queues successors in the order their edges are listed', () => {
    // After A, both B and C become ready; the A>B edge comes first, so B goes first.
    expect(topologicalSort(['A', 'C', 'B', 'D'], edges('A>B', 'A>C', 'B>D', 'C>D'))).toEqual({
      ok: true,
      order: ['A', 'B', 'C', 'D'],
    });
  });

  it('every edge points forward in a larger graph', () => {
    const es = edges('a>d', 'b>d', 'c>e', 'd>f', 'e>f', 'f>g', 'b>g', 'a>c');
    const result = topologicalSort(['g', 'f', 'e', 'd', 'c', 'b', 'a'], es);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.order).toHaveLength(7);
      expect(respectsEdges(result.order, es)).toBe(true);
    }
  });

  it('reports the nodes stuck on or behind a cycle', () => {
    // A → B → C → B is a loop between B and C; D waits on C. A is fine.
    const result = topologicalSort(['A', 'B', 'C', 'D'], edges('A>B', 'B>C', 'C>B', 'C>D'));
    expect(result).toEqual({ ok: false, stuck: ['B', 'C', 'D'] });
  });

  it('ignores edges that mention unknown nodes', () => {
    expect(topologicalSort(['A', 'B'], edges('A>B', 'Z>A', 'B>Q'))).toEqual({
      ok: true,
      order: ['A', 'B'],
    });
  });

  it('counts duplicate edges consistently', () => {
    expect(topologicalSort(['A', 'B'], edges('A>B', 'A>B'))).toEqual({
      ok: true,
      order: ['A', 'B'],
    });
  });

  it('is fast on a large graph', () => {
    const ids = Array.from({ length: 5000 }, (_, i) => `t${i}`);
    const es: Edge[] = [];
    for (let i = 0; i < ids.length; i++) {
      for (const j of [i + 1, i + 7, i + 31]) {
        if (j < ids.length) es.push({ predecessorId: `t${i}`, successorId: `t${j}` });
      }
    }
    const start = performance.now();
    const result = topologicalSort([...ids].reverse(), es);
    expect(performance.now() - start).toBeLessThan(500);
    expect(result.ok && respectsEdges(result.order, es)).toBe(true);
  });
});

describe('layers (provided, built on topologicalSort)', () => {
  it('puts each node one column right of its deepest predecessor', () => {
    const l = layers(['A', 'B', 'C', 'D'], edges('A>B', 'B>C', 'A>C', 'D>C'));
    expect(Object.fromEntries(l)).toEqual({ A: 0, B: 1, C: 2, D: 0 });
  });
});
