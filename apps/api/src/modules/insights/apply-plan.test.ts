import { describe, expect, it } from 'vitest';
import type { ProposalChange } from '@orbit/shared';
import { planApply, type CurrentProject, type CurrentTask } from './apply-plan';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const GONE = '33333333-3333-4333-8333-333333333333';

const task = (id: string, fields: Partial<CurrentTask> = {}): CurrentTask => ({
  id,
  title: id === A ? 'Payments' : 'Launch',
  version: 3,
  isMilestone: false,
  startDate: null,
  dueDate: null,
  ...fields,
});
const tasks = (...list: CurrentTask[]) => new Map(list.map((t) => [t.id, t]));
const project: CurrentProject = { version: 2, startDate: '2026-12-01', targetDate: '2026-12-20' };

describe('planApply', () => {
  it('returns the writes when nothing changed since', () => {
    const changes: ProposalChange[] = [
      { op: 'UPDATE_TASK', taskId: A, expectedVersion: 3, set: { dueDate: '2026-12-24' } },
      { op: 'UPDATE_PROJECT', expectedVersion: 2, set: { targetDate: '2026-12-24' } },
    ];
    expect(planApply(changes, tasks(task(A)), project)).toEqual({
      ok: true,
      tasks: [{ taskId: A, set: { dueDate: '2026-12-24' } }],
      project: { targetDate: '2026-12-24' },
    });
  });

  it('is STALE when a task was edited since (and names it)', () => {
    const changes: ProposalChange[] = [
      { op: 'UPDATE_TASK', taskId: A, expectedVersion: 2, set: { priority: 'HIGH' } },
    ];
    expect(planApply(changes, tasks(task(A)), project)).toEqual({
      ok: false,
      reason: 'STALE',
      message: '“Payments” was changed after this proposal was made.',
    });
  });

  it('is STALE when a task was deleted since', () => {
    const changes: ProposalChange[] = [
      { op: 'UPDATE_TASK', taskId: GONE, expectedVersion: 1, set: { priority: 'HIGH' } },
    ];
    const plan = planApply(changes, tasks(task(A)), project);
    expect(plan).toMatchObject({ ok: false, reason: 'STALE' });
  });

  it('is STALE when the project was edited since', () => {
    const changes: ProposalChange[] = [
      { op: 'UPDATE_PROJECT', expectedVersion: 1, set: { targetDate: '2026-12-24' } },
    ];
    expect(planApply(changes, tasks(), project)).toMatchObject({ ok: false, reason: 'STALE' });
  });

  it('checks dates on the merged task: a new start after the current due date is INVALID', () => {
    const current = task(A, { dueDate: '2026-12-10' });
    const changes: ProposalChange[] = [
      { op: 'UPDATE_TASK', taskId: A, expectedVersion: 3, set: { startDate: '2026-12-12' } },
    ];
    expect(planApply(changes, tasks(current), project)).toEqual({
      ok: false,
      reason: 'INVALID',
      message: '“Payments” would be due before it starts.',
    });
    // Moving both together is fine.
    const both: ProposalChange[] = [
      {
        op: 'UPDATE_TASK',
        taskId: A,
        expectedVersion: 3,
        set: { startDate: '2026-12-12', dueDate: '2026-12-15' },
      },
    ];
    expect(planApply(both, tasks(current), project).ok).toBe(true);
  });

  it('refuses a target date before the project starts, and an estimate on a milestone', () => {
    const early: ProposalChange[] = [
      { op: 'UPDATE_PROJECT', expectedVersion: 2, set: { targetDate: '2026-11-30' } },
    ];
    expect(planApply(early, tasks(), project)).toMatchObject({ ok: false, reason: 'INVALID' });
    const milestone: ProposalChange[] = [
      { op: 'UPDATE_TASK', taskId: B, expectedVersion: 3, set: { estimatedDays: 2 } },
    ];
    expect(planApply(milestone, tasks(task(B, { isMilestone: true })), project)).toEqual({
      ok: false,
      reason: 'INVALID',
      message: '“Launch” is a milestone, so it can’t take days.',
    });
  });

  it('reports the first problem, checking changes in order', () => {
    const changes: ProposalChange[] = [
      { op: 'UPDATE_TASK', taskId: A, expectedVersion: 1, set: { priority: 'HIGH' } }, // stale
      { op: 'UPDATE_PROJECT', expectedVersion: 2, set: { targetDate: '2026-11-01' } }, // invalid
    ];
    expect(planApply(changes, tasks(task(A)), project)).toMatchObject({ reason: 'STALE' });
  });

  it('clearing a date (null) is allowed and never out of order', () => {
    const changes: ProposalChange[] = [
      { op: 'UPDATE_TASK', taskId: A, expectedVersion: 3, set: { dueDate: null } },
    ];
    const current = task(A, { startDate: '2026-12-05', dueDate: '2026-12-08' });
    expect(planApply(changes, tasks(current), project).ok).toBe(true);
  });
});
