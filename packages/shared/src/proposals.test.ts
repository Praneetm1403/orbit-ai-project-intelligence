import { describe, expect, it } from 'vitest';
import { validateExplanation, type ExplanationContent } from './explanations';
import { createProposalRequestSchema, validateRequestedChanges } from './proposals';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('proposal schemas', () => {
  it('allows only the allow-listed fields', () => {
    const base = { title: 'T', rationale: 'R' };
    const ok = createProposalRequestSchema.safeParse({
      ...base,
      changes: [{ op: 'UPDATE_TASK', taskId: A, set: { dueDate: '2026-12-10', priority: 'HIGH' } }],
    });
    expect(ok.success).toBe(true);
    for (const set of [{ status: 'DONE' }, { title: 'Renamed' }, {}]) {
      const res = createProposalRequestSchema.safeParse({
        ...base,
        changes: [{ op: 'UPDATE_TASK', taskId: A, set }],
      });
      expect(res.success).toBe(false);
    }
    const project = createProposalRequestSchema.safeParse({
      ...base,
      changes: [{ op: 'UPDATE_PROJECT', set: { name: 'New name' } }],
    });
    expect(project.success).toBe(false);
  });

  it('rejects unknown tasks and changing the same target twice', () => {
    const issues = validateRequestedChanges(
      [
        { op: 'UPDATE_TASK', taskId: A, set: { priority: 'HIGH' } },
        { op: 'UPDATE_TASK', taskId: A, set: { dueDate: null } },
        { op: 'UPDATE_TASK', taskId: B, set: { priority: 'LOW' } },
        { op: 'UPDATE_PROJECT', set: { targetDate: null } },
        { op: 'UPDATE_PROJECT', set: { targetDate: '2026-12-01' } },
      ],
      new Set([A]),
    );
    expect(issues).toEqual([
      `changes.1: task "${A}" is changed twice; combine the fields into one change`,
      `changes.2.taskId: "${B}" is not a task in this project`,
      'changes.4: the project is changed twice; combine the fields into one change',
    ]);
  });
});

describe('validateExplanation', () => {
  const findings = [
    { id: 'PROJECTED_LATE:a', severity: 'CRITICAL' },
    { id: 'DUE_SOON:b', severity: 'LOW' },
  ];
  const content = (ids: string[]): ExplanationContent => ({
    summary: 'S',
    points: ids.map((findingId) => ({ findingId, text: 'T' })),
    nextSteps: [],
  });

  it('accepts points that cite real findings, covering every critical one', () => {
    expect(validateExplanation(content(['PROJECTED_LATE:a']), findings)).toEqual([]);
  });

  it('rejects invented findings, duplicates, and a missing critical finding', () => {
    expect(validateExplanation(content(['MADE_UP', 'DUE_SOON:b', 'DUE_SOON:b']), findings)).toEqual(
      [
        'points.0.findingId: "MADE_UP" is not one of the findings given',
        'points.2.findingId: "DUE_SOON:b" is explained twice',
        'points: explain every CRITICAL finding; missing PROJECTED_LATE:a',
      ],
    );
  });
});
