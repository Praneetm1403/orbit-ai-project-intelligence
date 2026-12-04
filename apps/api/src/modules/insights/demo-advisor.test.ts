import { describe, expect, it } from 'vitest';
import {
  explanationContentSchema,
  proposalContentSchema,
  validateExplanation,
  validateRequestedChanges,
} from '@orbit/shared';
import { demoExplanation, demoProposal } from './demo-advisor';
import { evidenceFromPrompt, type PromptEvidence } from './evidence';
import { evidencePrompt } from './prompts';

const PAY = '11111111-1111-4111-8111-111111111111';
const TEST = '22222222-2222-4222-8222-222222222222';
const LAUNCH = '33333333-3333-4333-8333-333333333333';
const COPY = '44444444-4444-4444-8444-444444444444';

const t = (
  id: string,
  title: string,
  fields: Partial<PromptEvidence['tasks'][number]> = {},
): PromptEvidence['tasks'][number] => ({
  id,
  title,
  status: 'TODO',
  isMilestone: false,
  estimatedDays: 3,
  startDate: null,
  dueDate: null,
  projectedFinish: null,
  slackDays: null,
  onCriticalPath: false,
  waitsFor: [],
  priority: 'MEDIUM',
  assignee: null,
  blockedReason: null,
  ...fields,
});

/** The café launch: Payments is late and drags Release testing and Launch with it. */
const late: PromptEvidence = {
  today: '2026-12-01',
  project: { name: 'Café app', startDate: '2026-11-20', targetDate: '2026-12-12' },
  forecast: {
    projectedFinish: '2026-12-15',
    targetSlackDays: -3,
    criticalPath: [PAY, TEST, LAUNCH],
    unknownForecasts: 1,
  },
  tasks: [
    t(PAY, 'Payments', {
      estimatedDays: 10,
      dueDate: '2026-12-05',
      projectedFinish: '2026-12-10',
      slackDays: -5,
      onCriticalPath: true,
    }),
    t(TEST, 'Release testing', {
      estimatedDays: 4,
      dueDate: '2026-12-11',
      projectedFinish: '2026-12-14',
      slackDays: -3,
      onCriticalPath: true,
      waitsFor: [PAY],
    }),
    t(LAUNCH, 'Launch', {
      isMilestone: true,
      estimatedDays: 0,
      dueDate: '2026-12-12',
      projectedFinish: '2026-12-15',
      slackDays: -3,
      onCriticalPath: true,
      waitsFor: [TEST],
    }),
    t(COPY, 'Copy', { estimatedDays: null }),
  ],
  findings: [
    {
      id: `PROJECTED_LATE:${PAY}`,
      type: 'PROJECTED_LATE',
      severity: 'CRITICAL',
      certainty: 'PROJECTED',
      taskId: PAY,
      title: '“Payments” is projected 5 days late',
      detail: 'It can finish on 10 Dec 2026 at the earliest.',
    },
    {
      id: `PROJECTED_LATE:${LAUNCH}`,
      type: 'PROJECTED_LATE',
      severity: 'HIGH',
      certainty: 'PROJECTED',
      taskId: LAUNCH,
      title: '“Launch” is projected 3 days late',
      detail: 'It can happen on 15 Dec 2026 at the earliest.',
    },
    {
      id: `MISSING_SCHEDULE_DATA:${COPY}`,
      type: 'MISSING_SCHEDULE_DATA',
      severity: 'LOW',
      certainty: 'CONFIRMED',
      taskId: COPY,
      title: '“Copy” has no estimate',
      detail: 'Orbit can’t forecast it.',
    },
  ],
};

describe('demo explanation', () => {
  it('summarises the forecast against the target and the critical path', () => {
    const e = demoExplanation(late);
    expect(e.summary).toBe(
      '“Café app” is forecast to finish on 15 Dec 2026, 3 days after its 12 Dec 2026 target. The finish is set by Payments → Release testing → Launch. 2 risks need attention now.',
    );
  });

  it('cites only the engine’s findings, and passes the same checks as an AI reply', () => {
    const e = demoExplanation(late);
    expect(explanationContentSchema.safeParse(e).success).toBe(true);
    expect(validateExplanation(e, late.findings)).toEqual([]);
    expect(e.points.map((p) => p.findingId)).toEqual(late.findings.map((f) => f.id));
    expect(e.points[0]?.text).toMatch(/on the critical path/);
  });

  it('suggests shortening the first unfinished critical task, or moving the date', () => {
    const steps = demoExplanation(late).nextSteps;
    expect(steps[0]).toMatch(/^Shorten “Payments”/);
    expect(steps[1]).toMatch(/set the target to 15 Dec 2026/);
    expect(steps).toContain('Estimate “Copy”.');
  });

  it('says so honestly when the finish can’t be forecast', () => {
    const unknown = {
      ...late,
      forecast: { ...late.forecast, projectedFinish: null, targetSlackDays: null },
    };
    expect(demoExplanation(unknown).summary).toMatch(
      /^Orbit can’t forecast the finish yet: 1 task has no estimate/,
    );
  });
});

describe('demo proposal', () => {
  it('moves the target to the forecast and re-dates the late tasks to theirs', () => {
    const p = demoProposal(late);
    expect(p?.changes).toEqual([
      { op: 'UPDATE_PROJECT', set: { targetDate: '2026-12-15' } },
      { op: 'UPDATE_TASK', taskId: PAY, set: { dueDate: '2026-12-10' } },
      { op: 'UPDATE_TASK', taskId: LAUNCH, set: { dueDate: '2026-12-15' } },
    ]);
    expect(p?.title).toBe('Move the target to 15 Dec 2026 and re-date 2 late tasks');
    expect(p?.rationale).toMatch(/reject this and shorten “Payments” instead/);
    expect(proposalContentSchema.safeParse(p).success).toBe(true);
    expect(validateRequestedChanges(p?.changes ?? [], new Set([PAY, TEST, LAUNCH, COPY]))).toEqual(
      [],
    );
  });

  it('never gives an estimate (Copy has none and stays that way)', () => {
    const json = JSON.stringify(demoProposal(late));
    expect(json).not.toContain('estimatedDays');
  });

  it('returns null when nothing is late or overdue', () => {
    const calm = { ...late, forecast: { ...late.forecast, targetSlackDays: 2 }, findings: [] };
    expect(demoProposal(calm)).toBeNull();
  });
});

describe('evidence in prompts', () => {
  it('round-trips through the prompt, so the demo advisor sees what a model sees', () => {
    expect(evidenceFromPrompt(evidencePrompt('Explain.', late))).toEqual(late);
    expect(evidenceFromPrompt('no tags here')).toBeNull();
  });
});
