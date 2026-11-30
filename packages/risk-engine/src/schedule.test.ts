import { describe, expect, it } from 'vitest';
import { topologicalSort, type Edge } from '@orbit/shared';
import { fromDay, toDay } from './days';
import { criticalPath, forwardPass, predecessorsOf } from './schedule';
import type { EngineTask } from './types';

const TODAY = '2026-12-01';

function task(id: string, fields: Partial<EngineTask> = {}): EngineTask {
  return {
    id,
    title: id,
    status: 'TODO',
    isMilestone: false,
    startDate: null,
    dueDate: null,
    estimatedDays: 1,
    completedOn: null,
    blockedReason: null,
    ...fields,
  };
}

const edge = (p: string, s: string): Edge => ({ predecessorId: p, successorId: s });

/** Runs the forward pass and returns readable dates per task. */
function run(list: EngineTask[], edges: Edge[] = [], today = TODAY) {
  const sorted = topologicalSort(
    list.map((t) => t.id),
    edges,
  );
  if (!sorted.ok) throw new Error('test graph has a cycle');
  const tasks = new Map(list.map((t) => [t.id, t]));
  const schedule = forwardPass(sorted.order, tasks, predecessorsOf(edges), toDay(today));
  const view = (id: string) => {
    const s = schedule.get(id);
    if (!s) return undefined;
    return {
      known: s.known,
      start: s.start === null ? null : fromDay(s.start),
      finish: s.finish === null ? null : fromDay(s.finish),
      driver: s.driverId,
    };
  };
  return { schedule, view, order: sorted.order, tasks };
}

describe('forwardPass', () => {
  it('schedules a single task from today: a 3-day task finishes on the third day', () => {
    const { view } = run([task('A', { estimatedDays: 3 })]);
    expect(view('A')).toEqual({
      known: true,
      start: '2026-12-01',
      finish: '2026-12-03',
      driver: null,
    });
  });

  it('chains tasks: each starts the day after the one it waits on finishes', () => {
    const { view } = run(
      [task('A', { estimatedDays: 2 }), task('B', { estimatedDays: 3 }), task('C')],
      [edge('A', 'B'), edge('B', 'C')],
    );
    expect(view('A')).toMatchObject({ start: '2026-12-01', finish: '2026-12-02' });
    expect(view('B')).toMatchObject({ start: '2026-12-03', finish: '2026-12-05', driver: 'A' });
    expect(view('C')).toMatchObject({ start: '2026-12-06', finish: '2026-12-06', driver: 'B' });
  });

  it('waits for the LATEST of several prerequisites, and records it as the driver', () => {
    const { view } = run(
      [task('Short', { estimatedDays: 1 }), task('Long', { estimatedDays: 5 }), task('Join')],
      [edge('Short', 'Join'), edge('Long', 'Join')],
    );
    expect(view('Join')).toMatchObject({ start: '2026-12-06', driver: 'Long' });
  });

  it('on a tie, keeps the first predecessor listed as the driver', () => {
    const { view } = run(
      [task('P1', { estimatedDays: 2 }), task('P2', { estimatedDays: 2 }), task('S')],
      [edge('P1', 'S'), edge('P2', 'S')],
    );
    expect(view('S')).toMatchObject({ start: '2026-12-03', driver: 'P1' });
  });

  it('never starts before the planned start date, or before today', () => {
    const { view } = run([
      task('Later', { startDate: '2026-12-10', estimatedDays: 2 }),
      task('Past', { startDate: '2026-11-20', estimatedDays: 2 }),
    ]);
    expect(view('Later')).toMatchObject({ start: '2026-12-10', finish: '2026-12-11' });
    expect(view('Past')).toMatchObject({ start: '2026-12-01', finish: '2026-12-02' });
  });

  it('a planned start later than the predecessors wins, and then there is no driver', () => {
    const { view } = run(
      [task('A', { estimatedDays: 1 }), task('B', { startDate: '2026-12-20' })],
      [edge('A', 'B')],
    );
    expect(view('B')).toMatchObject({ start: '2026-12-20', driver: null });
  });

  it('ignores DONE predecessors: they hold nothing up', () => {
    const { view, schedule } = run(
      [
        task('Done', { status: 'DONE', completedOn: '2026-11-25', estimatedDays: 30 }),
        task('Next', { estimatedDays: 2 }),
      ],
      [edge('Done', 'Next')],
    );
    expect(schedule.get('Done')).toMatchObject({ done: true, known: true, nextStart: null });
    expect(view('Done')).toMatchObject({ finish: '2026-11-25' });
    expect(view('Next')).toMatchObject({ start: '2026-12-01', finish: '2026-12-02', driver: null });
  });

  it('a milestone takes 0 days: it falls on the day its predecessors allow, and so do its successors', () => {
    const { view } = run(
      [
        task('Build', { estimatedDays: 2 }),
        task('Launch', { isMilestone: true, estimatedDays: null }),
        task('Party'),
      ],
      [edge('Build', 'Launch'), edge('Launch', 'Party')],
    );
    expect(view('Launch')).toMatchObject({ start: '2026-12-03', finish: '2026-12-03' });
    expect(view('Party')).toMatchObject({ start: '2026-12-03' });
  });

  it('infers the duration from start and due dates when there is no estimate', () => {
    const { view, schedule } = run([
      task('Dated', { estimatedDays: null, startDate: '2026-12-02', dueDate: '2026-12-04' }),
    ]);
    expect(view('Dated')).toMatchObject({ known: true, start: '2026-12-02', finish: '2026-12-04' });
    expect(schedule.get('Dated')?.duration).toEqual({ days: 3, source: 'dates' });
  });

  it('no estimate and no dates: start is known, finish is unknown', () => {
    const { view } = run([task('A', { estimatedDays: null })]);
    expect(view('A')).toEqual({ known: false, start: '2026-12-01', finish: null, driver: null });
  });

  it('propagates "unknown" downstream instead of inventing a number', () => {
    const { view } = run(
      [
        task('A', { estimatedDays: null }),
        task('B'),
        task('C'),
        task('Other', { estimatedDays: 2 }),
      ],
      [edge('A', 'B'), edge('B', 'C')],
    );
    expect(view('B')).toEqual({ known: false, start: null, finish: null, driver: null });
    expect(view('C')).toEqual({ known: false, start: null, finish: null, driver: null });
    expect(view('Other')).toMatchObject({ known: true }); // unaffected branch stays known
  });

  it('an in-progress task counts from its actual start, but cannot finish in the past', () => {
    const { view } = run([
      task('Started', { status: 'IN_PROGRESS', startDate: '2026-11-28', estimatedDays: 5 }),
      task('Overrun', { status: 'IN_PROGRESS', startDate: '2026-11-20', estimatedDays: 3 }),
    ]);
    expect(view('Started')).toMatchObject({ start: '2026-11-28', finish: '2026-12-02' });
    expect(view('Overrun')).toMatchObject({ start: '2026-11-20', finish: '2026-12-01' });
  });

  it('handles a diamond (branch and join)', () => {
    const { view } = run(
      [
        task('Top', { estimatedDays: 1 }),
        task('Left', { estimatedDays: 4 }),
        task('Right', { estimatedDays: 2 }),
        task('Bottom', { estimatedDays: 1 }),
      ],
      [edge('Top', 'Left'), edge('Top', 'Right'), edge('Left', 'Bottom'), edge('Right', 'Bottom')],
    );
    expect(view('Left')).toMatchObject({ start: '2026-12-02', finish: '2026-12-05' });
    expect(view('Right')).toMatchObject({ start: '2026-12-02', finish: '2026-12-03' });
    expect(view('Bottom')).toMatchObject({ start: '2026-12-06', driver: 'Left' });
  });

  it('runs 10,000 tasks and ~30,000 links in well under 200 ms', () => {
    const n = 10_000;
    const list = Array.from({ length: n }, (_, i) => task(`T${i}`, { estimatedDays: (i % 5) + 1 }));
    const edges: Edge[] = [];
    for (let i = 1; i < n; i++) {
      edges.push(edge(`T${i - 1}`, `T${i}`));
      if (i > 10) edges.push(edge(`T${i - 11}`, `T${i}`));
      if (i > 100) edges.push(edge(`T${i - 97}`, `T${i}`));
    }
    const started = performance.now();
    const { schedule } = run(list, edges);
    const elapsed = performance.now() - started;
    expect(schedule.size).toBe(n);
    expect(schedule.get(`T${n - 1}`)?.known).toBe(true);
    expect(elapsed).toBeLessThan(200);
  });
});

describe('criticalPath', () => {
  it('follows drivers back from the last milestone', () => {
    const { schedule, order, tasks } = run(
      [
        task('Design', { estimatedDays: 2 }),
        task('Api', { estimatedDays: 5 }),
        task('Docs', { estimatedDays: 1 }),
        task('Launch', { isMilestone: true }),
        task('Late cleanup', { estimatedDays: 30 }), // finishes later, but isn't a milestone
      ],
      [
        edge('Design', 'Api'),
        edge('Design', 'Docs'),
        edge('Api', 'Launch'),
        edge('Docs', 'Launch'),
      ],
    );
    expect(criticalPath(order, schedule, tasks)).toEqual(['Design', 'Api', 'Launch']);
  });

  it('without milestones, ends at the task that finishes last', () => {
    const { schedule, order, tasks } = run(
      [
        task('A', { estimatedDays: 1 }),
        task('B', { estimatedDays: 9 }),
        task('C', { estimatedDays: 1 }),
      ],
      [edge('A', 'C')],
    );
    expect(criticalPath(order, schedule, tasks)).toEqual(['B']);
  });

  it('is empty when nothing can be forecast', () => {
    const { schedule, order, tasks } = run([task('A', { estimatedDays: null })]);
    expect(criticalPath(order, schedule, tasks)).toEqual([]);
  });
});
