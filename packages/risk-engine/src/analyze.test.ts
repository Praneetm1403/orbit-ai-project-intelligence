import { describe, expect, it } from 'vitest';
import { risksResponseSchema, type Edge } from '@orbit/shared';
import { analyzeProject } from './analyze';
import type { EngineInput, EngineTask } from './types';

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

function analyze(tasks: EngineTask[], dependencies: Edge[] = [], extra: Partial<EngineInput> = {}) {
  return analyzeProject({ tasks, dependencies, targetDate: null, today: TODAY, ...extra });
}
const types = (r: ReturnType<typeof analyze>) => r.findings.map((f) => `${f.type}:${f.taskId}`);
const find = (r: ReturnType<typeof analyze>, id: string) => r.findings.find((f) => f.id === id);

/** The PRD's demo story: Auth API slips, Payments and Release testing are projected late. */
function launchProject() {
  return analyze(
    [
      task('Auth API', { status: 'IN_PROGRESS', startDate: '2026-11-28', estimatedDays: 8 }),
      task('Payments', { estimatedDays: 4, dueDate: '2026-12-08' }),
      task('Content CMS', { status: 'DONE', completedOn: '2026-11-27' }),
      task('Marketing site', { estimatedDays: 2, dueDate: '2026-12-12' }),
      task('Release testing', { estimatedDays: 3, dueDate: '2026-12-12' }),
      task('Launch', { isMilestone: true, dueDate: '2026-12-14' }),
    ],
    [
      edge('Auth API', 'Payments'),
      edge('Content CMS', 'Marketing site'),
      edge('Payments', 'Release testing'),
      edge('Marketing site', 'Release testing'),
      edge('Release testing', 'Launch'),
    ],
    { targetDate: '2026-12-14' },
  );
}

describe('analyzeProject', () => {
  it('tells the launch story: one delay, the late tasks after it, and the root cause', () => {
    const r = launchProject();
    // Auth API: 28 Nov + 8 days → finishes 5 Dec. Payments 6–9 Dec (due 8th: 1 day late).
    // Release testing 10–12 Dec (due 12th: on time). Launch on 13 Dec.
    expect(find(r, 'PROJECTED_LATE:Payments')).toMatchObject({
      certainty: 'PROJECTED',
      severity: 'HIGH', // 1 day late = MEDIUM, bumped: it's on the critical path
      title: '“Payments” is projected 1 day late',
      evidence: {
        path: ['Auth API', 'Payments'],
        dates: {
          projectedStart: '2026-12-06',
          projectedFinish: '2026-12-09',
          dueDate: '2026-12-08',
        },
        slackDays: -1,
      },
    });
    expect(find(r, 'PROJECTED_LATE:Payments')?.detail).toBe(
      'It can start on 6 Dec 2026 at the earliest, after “Auth API” finishes, and takes 4 days, so it finishes on 9 Dec 2026. It’s due on 8 Dec 2026.',
    );
    expect(find(r, 'PROJECTED_LATE:Payments')?.assumptions).toEqual([
      '“Auth API” is in progress; its whole estimate is counted from its start date.',
    ]);
    // The chain is reported once, from its root cause.
    expect(find(r, 'DOWNSTREAM_IMPACT:Payments')).toMatchObject({
      certainty: 'PROJECTED',
      severity: 'HIGH',
      evidence: { taskIds: ['Payments', 'Release testing', 'Launch'] },
    });
    expect(r.summary).toMatchObject({
      projectedFinish: '2026-12-13',
      targetSlackDays: 1,
      criticalPath: ['Auth API', 'Payments', 'Release testing', 'Launch'],
      unknownForecasts: 0,
      engineVersion: '1.0.0',
      asOf: TODAY,
    });
    expect(r.schedule.find((s) => s.taskId === 'Content CMS')).toMatchObject({
      durationSource: 'done',
      onCriticalPath: false,
    });
  });

  it('a completed predecessor raises nothing and holds nothing up', () => {
    const r = analyze(
      [
        task('Done', { status: 'DONE', completedOn: '2026-11-20' }),
        task('Next', { dueDate: '2026-12-09' }),
      ],
      [edge('Done', 'Next')],
    );
    expect(r.findings).toEqual([]);
  });

  it('flags overdue work as a confirmed fact, and more severe after a week', () => {
    const r = analyze([
      task('Yesterday', { dueDate: '2026-11-30' }),
      task('Long ago', { dueDate: '2026-11-20' }),
      task('Done late', { dueDate: '2026-11-20', status: 'DONE', completedOn: '2026-11-22' }),
    ]);
    expect(find(r, 'OVERDUE:Yesterday')).toMatchObject({
      severity: 'HIGH',
      certainty: 'CONFIRMED',
      title: '“Yesterday” is 1 day overdue',
      evidence: { slackDays: -1 },
    });
    expect(find(r, 'OVERDUE:Long ago')).toMatchObject({ severity: 'CRITICAL' });
    expect(types(r)).not.toContain('OVERDUE:Done late');
    // An overdue task isn't also reported as "projected late".
    expect(types(r)).not.toContain('PROJECTED_LATE:Yesterday');
  });

  it('flags tasks marked blocked, and tasks due to start that still wait on others', () => {
    const r = analyze(
      [
        task('Vendor', { status: 'BLOCKED', blockedReason: 'Waiting for API keys' }),
        task('Prep', { estimatedDays: 3 }),
        task('Should have started', { startDate: '2026-11-30' }),
      ],
      [edge('Prep', 'Should have started')],
    );
    expect(find(r, 'BLOCKED:Vendor')).toMatchObject({
      certainty: 'CONFIRMED',
      detail: 'Reason given: Waiting for API keys',
    });
    expect(find(r, 'BLOCKED:Should have started')).toMatchObject({
      title: '“Should have started” can’t start yet',
      evidence: { taskIds: ['Should have started', 'Prep'] },
    });
  });

  it('warns about work due within three days', () => {
    const r = analyze([
      task('Today', { dueDate: '2026-12-01' }),
      task('Soon', { dueDate: '2026-12-04', estimatedDays: 1 }),
      task('Later', { dueDate: '2026-12-05' }),
    ]);
    expect(find(r, 'DUE_SOON:Today')?.title).toBe('“Today” is due today');
    expect(find(r, 'DUE_SOON:Soon')?.title).toBe('“Soon” is due in 3 days');
    expect(types(r)).not.toContain('DUE_SOON:Later');
  });

  it('reports missing estimates as uncertainty, naming the milestone they hide', () => {
    const r = analyze(
      [
        task('Mystery', { estimatedDays: null }),
        task('After'),
        task('Ship', { isMilestone: true }),
      ],
      [edge('Mystery', 'After'), edge('After', 'Ship')],
    );
    expect(find(r, 'MISSING_SCHEDULE_DATA:Mystery')).toMatchObject({
      severity: 'MEDIUM',
      certainty: 'CONFIRMED',
      evidence: { taskIds: ['Mystery', 'After', 'Ship'] },
    });
    expect(find(r, 'MISSING_SCHEDULE_DATA:Mystery')?.detail).toContain('the milestone “Ship”');
    expect(r.summary).toMatchObject({
      unknownForecasts: 3,
      projectedFinish: null,
      criticalPath: [],
    });
    expect(r.schedule.find((s) => s.taskId === 'After')).toMatchObject({
      projectedFinish: null,
      slackDays: null,
    });
    // No invented numbers: nothing downstream of the unknown is "projected late".
    expect(r.findings.some((f) => f.type === 'PROJECTED_LATE')).toBe(false);
  });

  it('reports one downstream impact covering every task after a blocked one, as POSSIBLE', () => {
    const r = analyze(
      [task('Root', { status: 'BLOCKED' }), task('A'), task('B'), task('C'), task('Unrelated')],
      [edge('Root', 'A'), edge('Root', 'B'), edge('B', 'C')],
    );
    const impacts = r.findings.filter((f) => f.type === 'DOWNSTREAM_IMPACT');
    expect(impacts).toHaveLength(1);
    expect(impacts[0]).toMatchObject({
      taskId: 'Root',
      certainty: 'POSSIBLE',
      title: '“Root” holds up 3 tasks',
    });
    expect(impacts[0]?.evidence.taskIds).toEqual(['Root', 'A', 'B', 'C']);
  });

  it('sorts findings most serious first, then surest first', () => {
    const r = launchProject();
    const order = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    const ranks = r.findings.map((f) => order.indexOf(f.severity));
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
  });

  it('is deterministic: the same input gives the same output', () => {
    expect(launchProject()).toEqual(launchProject());
  });

  it('ignores links to unknown tasks, and survives a cycle (which the API never stores)', () => {
    const r = analyze(
      [task('A'), task('B'), task('Free', { estimatedDays: 2 })],
      [edge('A', 'B'), edge('B', 'A'), edge('ghost', 'Free')],
    );
    expect(r.schedule.find((s) => s.taskId === 'Free')).toMatchObject({
      projectedFinish: '2026-12-02',
    });
    expect(r.schedule.find((s) => s.taskId === 'A')).toMatchObject({ projectedFinish: null });
  });

  it('matches the API contract (risksResponseSchema)', () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const r = analyze(
      [
        task(id(1), { estimatedDays: 5, dueDate: '2026-12-02' }),
        task(id(2), { estimatedDays: null }),
        task(id(3), { status: 'BLOCKED' }),
      ],
      [edge(id(1), id(3))],
      { targetDate: '2026-12-31' },
    );
    expect(() => risksResponseSchema.parse(r)).not.toThrow();
  });

  it('caps evidence lists so overlapping "everything after" lists stay small', () => {
    const list = [
      task('Gap', { estimatedDays: null }),
      ...Array.from({ length: 80 }, (_, i) => task(`N${i}`)),
    ];
    const edges = [
      edge('Gap', 'N0'),
      ...Array.from({ length: 79 }, (_, i) => edge(`N${i}`, `N${i + 1}`)),
    ];
    const r = analyze(list, edges);
    const gap = find(r, 'MISSING_SCHEDULE_DATA:Gap');
    expect(gap?.evidence.taskIds).toHaveLength(50);
    expect(gap?.evidence.affectedCount).toBe(80);
    expect(gap?.detail).toContain('the 80 tasks after it');
  });

  it('only the first missing estimate on a path lists what it hides', () => {
    const r = analyze(
      [
        task('First', { estimatedDays: null }),
        task('Second', { estimatedDays: null }),
        task('End'),
      ],
      [edge('First', 'Second'), edge('Second', 'End')],
    );
    expect(find(r, 'MISSING_SCHEDULE_DATA:First')?.evidence.taskIds).toEqual([
      'First',
      'Second',
      'End',
    ]);
    expect(find(r, 'MISSING_SCHEDULE_DATA:Second')?.evidence.taskIds).toEqual(['Second']);
  });

  it('analyses 10,000 tasks in well under half a second', () => {
    const n = 10_000;
    const list = Array.from({ length: n }, (_, i) =>
      task(`T${i}`, {
        estimatedDays: i % 37 === 0 ? null : (i % 5) + 1,
        dueDate: i % 3 === 0 ? '2026-12-20' : null,
        isMilestone: i === n - 1,
      }),
    );
    const edges: Edge[] = [];
    for (let i = 1; i < n; i++) {
      if (i % 10 !== 0) edges.push(edge(`T${i - 1}`, `T${i}`));
      if (i > 50) edges.push(edge(`T${i - 50}`, `T${i}`));
    }
    const started = performance.now();
    const r = analyze(list, edges);
    expect(performance.now() - started).toBeLessThan(500);
    expect(r.schedule).toHaveLength(n);
  });
});
