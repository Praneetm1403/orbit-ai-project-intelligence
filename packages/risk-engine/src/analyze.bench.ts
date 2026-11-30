import { bench, describe } from 'vitest';
import type { Edge } from '@orbit/shared';
import { analyzeProject } from './analyze';
import type { EngineTask } from './types';

/**
 * `npm run bench -w @orbit/risk-engine`. Synthetic projects: each task waits on the previous
 * one and on one about 20 back, with a few missing estimates and due dates sprinkled in.
 */
function project(n: number) {
  const tasks: EngineTask[] = Array.from({ length: n }, (_, i) => ({
    id: `T${i}`,
    title: `Task ${i}`,
    status: i % 11 === 0 ? 'DONE' : 'TODO',
    isMilestone: i === n - 1,
    startDate: null,
    dueDate: i % 4 === 0 ? '2026-12-20' : null,
    estimatedDays: i % 29 === 0 ? null : (i % 5) + 1,
    completedOn: i % 11 === 0 ? '2026-11-20' : null,
    blockedReason: null,
  }));
  const dependencies: Edge[] = [];
  for (let i = 1; i < n; i++) {
    dependencies.push({ predecessorId: `T${i - 1}`, successorId: `T${i}` });
    if (i > 20) dependencies.push({ predecessorId: `T${i - 20}`, successorId: `T${i}` });
  }
  return { tasks, dependencies, targetDate: '2026-12-31', today: '2026-12-01' };
}

describe('analyzeProject', () => {
  for (const n of [100, 1_000, 10_000]) {
    const input = project(n);
    bench(`${n.toLocaleString('en')} tasks`, () => {
      analyzeProject(input);
    });
  }
});
