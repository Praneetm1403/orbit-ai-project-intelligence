import { describe, expect, it } from 'vitest';
import {
  acceptPlanRequestSchema,
  generatePlanRequestSchema,
  planSchema,
  validatePlan,
  type Plan,
  type PlanTask,
} from './planner';

const task = (key: string, fields: Partial<PlanTask> = {}): PlanTask => ({
  key,
  title: key.toUpperCase(),
  description: null,
  estimatedDays: 2,
  isMilestone: false,
  priority: 'MEDIUM',
  ...fields,
});

const plan = (tasks: PlanTask[], deps: [string, string][] = []): Plan => ({
  projectName: 'Launch',
  description: null,
  tasks,
  dependencies: deps.map(([before, after]) => ({ before, after })),
  assumptions: [],
});

describe('validatePlan', () => {
  it('accepts a valid plan', () => {
    const p = plan(
      [task('t1'), task('t2'), task('t3'), task('t4', { isMilestone: true, estimatedDays: 0 })],
      [
        ['t1', 't2'],
        ['t1', 't3'],
        ['t2', 't4'],
        ['t3', 't4'],
      ],
    );
    expect(validatePlan(p)).toEqual([]);
  });

  it('accepts unknown estimates (the risk engine reports them; nothing is invented)', () => {
    expect(validatePlan(plan([task('t1', { estimatedDays: null })]))).toEqual([]);
  });

  it('rejects duplicate keys', () => {
    expect(validatePlan(plan([task('t1'), task('t1')]))).toEqual([
      { path: 'tasks.1.key', message: 'Two tasks use the key "t1"' },
    ]);
  });

  it('rejects a milestone with a duration', () => {
    const issues = validatePlan(plan([task('m', { isMilestone: true, estimatedDays: 3 })]));
    expect(issues).toEqual([
      { path: 'tasks.0.estimatedDays', message: '"M" is a milestone, so it takes 0 days' },
    ]);
  });

  it('rejects dependencies on tasks that do not exist (hallucinated references)', () => {
    const issues = validatePlan(
      plan(
        [task('t1')],
        [
          ['t1', 'ghost'],
          ['nope', 't1'],
        ],
      ),
    );
    expect(issues).toEqual([
      { path: 'dependencies.0.after', message: 'No task has the key "ghost"' },
      { path: 'dependencies.1.before', message: 'No task has the key "nope"' },
    ]);
  });

  it('rejects self-dependencies and duplicate links', () => {
    const issues = validatePlan(
      plan(
        [task('t1'), task('t2')],
        [
          ['t1', 't1'],
          ['t1', 't2'],
          ['t1', 't2'],
        ],
      ),
    );
    expect(issues.map((i) => i.path)).toEqual(['dependencies.0', 'dependencies.2']);
  });

  it('rejects a cycle and names the loop by task title', () => {
    const issues = validatePlan(
      plan(
        [task('a'), task('b'), task('c'), task('d')],
        [
          ['a', 'b'],
          ['b', 'c'],
          ['c', 'a'],
          ['c', 'd'],
        ],
      ),
    );
    expect(issues).toEqual([
      {
        path: 'dependencies',
        message:
          'These tasks wait for each other in a loop, so none could ever start: A → B → C → A',
      },
    ]);
  });

  it('reports every problem at once, in a stable order', () => {
    const p = plan([task('t1'), task('t1')], [['t1', 'x']]);
    expect(validatePlan(p).map((i) => i.path)).toEqual(['tasks.1.key', 'dependencies.0.after']);
  });
});

describe('plan schemas', () => {
  it('rejects malformed keys and out-of-range estimates', () => {
    expect(planSchema.safeParse(plan([task('T 1')])).success).toBe(false);
    expect(planSchema.safeParse(plan([task('t1', { estimatedDays: 400 })])).success).toBe(false);
    expect(planSchema.safeParse(plan([task('t1', { estimatedDays: 1.5 })])).success).toBe(false);
    expect(planSchema.safeParse(plan([])).success).toBe(false);
  });

  it('requires a brief of a useful length', () => {
    expect(generatePlanRequestSchema.safeParse({ brief: 'too short' }).success).toBe(false);
    expect(
      generatePlanRequestSchema.safeParse({ brief: 'A mobile app for ordering coffee ahead.' })
        .success,
    ).toBe(true);
  });

  it('checks the accepted project dates are in order and defaults the status', () => {
    const p = plan([task('t1')]);
    expect(
      acceptPlanRequestSchema.safeParse({
        plan: p,
        startDate: '2026-12-10',
        targetDate: '2026-12-01',
      }).success,
    ).toBe(false);
    expect(acceptPlanRequestSchema.parse({ plan: p }).status).toBe('ACTIVE');
  });
});
