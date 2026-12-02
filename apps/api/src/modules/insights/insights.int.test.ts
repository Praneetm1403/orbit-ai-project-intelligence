import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  explanationResponseSchema,
  proposalResponseSchema,
  proposalsResponseSchema,
  risksResponseSchema,
  type Proposal,
} from '@orbit/shared';
import { createMockProvider } from '../ai/mock.provider';
import {
  addMember,
  createProject,
  createWorkspace,
  db,
  makeApp,
  PASSWORD,
  resetDb,
  signUp,
} from '../../test/db';

beforeEach(resetDb);
afterAll(() => db.$disconnect());

/** Dates relative to the real today: the API only accepts a "today" within a day of it. */
const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const inDays = (n: number) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * A late project: Payments (10 days) is due in 5, so Release testing and Launch slip past
 * the target. Copy has no estimate.
 */
async function setup(app = makeApp()) {
  const owner = await signUp(app, 'owner@example.com', 'Olivia');
  const ws = await createWorkspace(owner.agent, 'acme');
  const projectId = await createProject(owner.agent, 'acme');
  const base = `/api/orgs/acme/projects/${projectId}`;
  await owner.agent.patch(base).send({ version: 1, targetDate: inDays(12) });
  const ids: Record<string, string> = {};
  const add = async (title: string, fields: Record<string, unknown> = {}) => {
    const res = await owner.agent.post(`${base}/tasks`).send({ title, ...fields });
    if (res.status !== 201) throw new Error(`task ${title}: ${res.status}`);
    ids[title] = res.body.task.id as string;
  };
  const link = async (from: string, to: string) => {
    const res = await owner.agent
      .post(`${base}/dependencies`)
      .send({ predecessorId: ids[from], successorId: ids[to] });
    if (res.status !== 201) throw new Error(`link: ${res.status}`);
  };
  await add('Payments', { estimatedDays: 10, dueDate: inDays(5) });
  await add('Release testing', { estimatedDays: 4, dueDate: inDays(11) });
  await add('Launch', { isMilestone: true, dueDate: inDays(12) });
  await add('Copy');
  await link('Payments', 'Release testing');
  await link('Release testing', 'Launch');
  const q = `?today=${today}`;
  return { app, owner, ws, projectId, base, ids, q };
}

const proposalOf = (res: { body: unknown }): Proposal =>
  proposalResponseSchema.parse(res.body).proposal;

describe('risk explanations', () => {
  it('explains the engine’s findings, cites only them, and stores the snapshot', async () => {
    const { owner, base, q, projectId } = await setup();
    const res = await owner.agent.post(`${base}/risks/explanation${q}`);
    expect(res.status).toBe(201);
    const { explanation } = explanationResponseSchema.parse(res.body);
    expect(explanation).toMatchObject({ provider: 'mock', stale: false, asOf: today });

    const risks = risksResponseSchema.parse((await owner.agent.get(`${base}/risks${q}`)).body);
    const ids = new Set(risks.findings.map((f) => f.id));
    for (const p of explanation?.content.points ?? []) expect(ids.has(p.findingId)).toBe(true);
    expect(explanation?.content.summary).toMatch(/after its .* target/);

    const analysis = await db.riskAnalysis.findFirstOrThrow({ include: { findings: true } });
    expect(analysis).toMatchObject({ projectId, trigger: 'EXPLANATION', provider: 'mock' });
    expect(analysis.findings).toHaveLength(risks.findings.length);
  });

  it('marks the explanation stale once the project changes', async () => {
    const { owner, base, q, ids } = await setup();
    await owner.agent.post(`${base}/risks/explanation${q}`);
    const before = explanationResponseSchema.parse(
      (await owner.agent.get(`${base}/risks/explanation${q}`)).body,
    );
    expect(before.explanation?.stale).toBe(false);
    await owner.agent.patch(`${base}/tasks/${ids.Copy}`).send({ version: 1, estimatedDays: 2 });
    const after = explanationResponseSchema.parse(
      (await owner.agent.get(`${base}/risks/explanation${q}`)).body,
    );
    expect(after.explanation?.stale).toBe(true);
  });

  it('falls back to the built-in summary when the AI fails or is off', async () => {
    const broken = createMockProvider(['{}', '{}', '{}']);
    const { owner, base, q } = await setup(makeApp({}, broken));
    const res = await owner.agent.post(`${base}/risks/explanation${q}`);
    expect(res.status).toBe(201);
    expect(res.body.explanation.provider).toBe('fallback');

    await resetDb();
    const off = makeApp({ ai: { provider: 'off', timeoutMs: 1000, ratePerHour: 10 } }, null);
    const s = await setup(off);
    const offRes = await s.owner.agent.post(`${s.base}/risks/explanation${s.q}`);
    expect(offRes.body.explanation.provider).toBe('fallback');
  });

  it('rejects a model that cites a finding the engine never produced, then retries', async () => {
    const lying = createMockProvider([
      JSON.stringify({
        summary: 'All fine.',
        points: [{ findingId: 'MADE_UP:1', text: 'x' }],
        nextSteps: [],
      }),
    ]);
    const { owner, base, q } = await setup(makeApp({}, lying));
    const res = await owner.agent.post(`${base}/risks/explanation${q}`);
    expect(res.body.explanation.provider).toBe('mock'); // the retry used the real evidence
    expect(lying.calls[1]?.user).toContain('"MADE_UP:1" is not one of the findings given');
  });

  it('lets viewers read but not request explanations', async () => {
    const { app, owner, ws, base, q } = await setup();
    const viewer = await addMember(app, owner.agent, ws, 'v@example.com', 'VIEWER');
    expect((await viewer.agent.post(`${base}/risks/explanation${q}`)).status).toBe(403);
    expect((await viewer.agent.get(`${base}/risks/explanation${q}`)).body).toEqual({
      explanation: null,
    });
  });
});

describe('change proposals', () => {
  it('suggests a fix pinned to current versions, and applies it on approval', async () => {
    const { owner, base, q, ids } = await setup();
    const suggested = await owner.agent.post(`${base}/proposals/suggest${q}`);
    expect(suggested.status).toBe(201);
    const proposal = proposalOf(suggested);
    expect(proposal).toMatchObject({ status: 'PENDING', source: 'AI', provider: 'mock' });
    expect(proposal.analysisId).not.toBeNull();
    const project = proposal.changes.find((c) => c.op === 'UPDATE_PROJECT');
    expect(project?.set.targetDate).toBe(inDays(14)); // the forecast finish
    expect(proposal.changes.every((c) => c.expectedVersion >= 1)).toBe(true);

    // Nothing changes until it's approved.
    const before = risksResponseSchema.parse((await owner.agent.get(`${base}/risks${q}`)).body);
    expect(before.summary.targetSlackDays).toBeLessThan(0);

    const approved = await owner.agent.post(`${base}/proposals/${proposal.id}/approve`);
    expect(approved.status).toBe(200);
    expect(proposalOf(approved)).toMatchObject({ status: 'APPLIED' });

    const after = risksResponseSchema.parse((await owner.agent.get(`${base}/risks${q}`)).body);
    expect(after.summary.targetSlackDays).toBe(0);
    expect(after.findings.some((f) => f.type === 'PROJECTED_LATE')).toBe(false);

    const payments = await db.task.findUniqueOrThrow({ where: { id: ids.Payments } });
    expect(payments.version).toBe(2);
    const events = await db.activityEvent.findMany({
      where: { eventType: { in: ['task.updated', 'project.updated', 'proposal.applied'] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.eventType)).toContain('proposal.applied');
    const fromProposal = events.filter(
      (e) => (e.metadata as { proposalId?: string }).proposalId === proposal.id,
    );
    expect(fromProposal.length).toBe(proposal.changes.length);
  });

  it('applies exactly once when two owners approve at the same moment', async () => {
    const { app, owner, ws, base, q, ids } = await setup();
    const other = await addMember(app, owner.agent, ws, 'o2@example.com', 'OWNER');
    const proposal = proposalOf(await owner.agent.post(`${base}/proposals/suggest${q}`));
    const [a, b] = await Promise.all([
      owner.agent.post(`${base}/proposals/${proposal.id}/approve`),
      other.agent.post(`${base}/proposals/${proposal.id}/approve`),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(proposalOf(a).status).toBe('APPLIED');
    expect(proposalOf(b).status).toBe('APPLIED');
    // Each task was written once: version 1 → 2, never 3.
    expect((await db.task.findUniqueOrThrow({ where: { id: ids.Payments } })).version).toBe(2);
    expect(await db.activityEvent.count({ where: { eventType: 'proposal.applied' } })).toBe(1);
  });

  it('refuses a proposal whose tasks changed since: STALE, 409, nothing applied', async () => {
    const { owner, base, q, ids } = await setup();
    const proposal = proposalOf(await owner.agent.post(`${base}/proposals/suggest${q}`));
    await owner.agent
      .patch(`${base}/tasks/${ids.Payments}`)
      .send({ version: 1, priority: 'URGENT' });

    const res = await owner.agent.post(`${base}/proposals/${proposal.id}/approve`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PROPOSAL_STALE');
    expect(res.body.error.message).toMatch(/“Payments” was changed/);

    const stored = await db.changeProposal.findUniqueOrThrow({ where: { id: proposal.id } });
    expect(stored).toMatchObject({ status: 'STALE', appliedAt: null });
    expect(stored.failureReason).toMatch(/Payments/);
    const project = await db.project.findFirstOrThrow();
    expect(project.version).toBe(2); // only the setup's own edit
    // And a stale proposal can't be approved later.
    const again = await owner.agent.post(`${base}/proposals/${proposal.id}/approve`);
    expect(proposalOf(again).status).toBe('STALE');
  });

  it('only owners decide; members propose; viewers only read', async () => {
    const { app, owner, ws, base, q } = await setup();
    const member = await addMember(app, owner.agent, ws, 'm@example.com');
    const viewer = await addMember(app, owner.agent, ws, 'v@example.com', 'VIEWER');
    expect((await viewer.agent.post(`${base}/proposals/suggest${q}`)).status).toBe(403);
    const proposal = proposalOf(await member.agent.post(`${base}/proposals/suggest${q}`));
    expect((await member.agent.post(`${base}/proposals/${proposal.id}/approve`)).status).toBe(403);
    expect((await member.agent.post(`${base}/proposals/${proposal.id}/reject`)).status).toBe(403);
    const list = proposalsResponseSchema.parse((await viewer.agent.get(`${base}/proposals`)).body);
    expect(list.proposals).toHaveLength(1);

    const rejected = await owner.agent.post(`${base}/proposals/${proposal.id}/reject`);
    expect(proposalOf(rejected)).toMatchObject({
      status: 'REJECTED',
      decidedBy: { name: 'Olivia' },
    });
    const after = await owner.agent.post(`${base}/proposals/${proposal.id}/approve`);
    expect(proposalOf(after).status).toBe('REJECTED'); // a decided proposal stays decided
  });

  it('holds AI proposals to the rules: no invented estimates, no unknown tasks', async () => {
    // Build the project with the normal app, then sign in to an app whose AI is scripted.
    const { base, q, ids } = await setup();
    const bad = createMockProvider([
      JSON.stringify({
        title: 'Guess an estimate',
        rationale: 'Copy probably takes 3 days.',
        changes: [{ op: 'UPDATE_TASK', taskId: ids.Copy, set: { estimatedDays: 3 } }],
        assumptions: [],
      }),
      JSON.stringify({
        title: 'Ghost',
        rationale: 'Change a task that does not exist.',
        changes: [{ op: 'UPDATE_TASK', taskId: randomUUID(), set: { priority: 'HIGH' } }],
        assumptions: [],
      }),
    ]);
    const agent = request.agent(makeApp({}, bad));
    await agent.post('/api/auth/login').send({ email: 'owner@example.com', password: PASSWORD });
    const res = await agent.post(`${base}/proposals/suggest${q}`);
    expect(res.status).toBe(201); // third attempt: the built-in advisor's valid proposal
    expect(bad.calls[1]?.user).toMatch(/has no estimate, and Orbit never invents one/);
    expect(bad.calls[2]?.user).toMatch(/is not a task in this project/);
  });

  it('says when there is nothing to correct', async () => {
    const owner = await signUp(makeApp(), 'calm@example.com');
    await createWorkspace(owner.agent, 'calm');
    const projectId = await createProject(owner.agent, 'calm');
    const res = await owner.agent.post(
      `/api/orgs/calm/projects/${projectId}/proposals/suggest?today=${today}`,
    );
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Nothing to correct/);
  });

  it('accepts proposals written by hand, validated like any other', async () => {
    const { owner, base, ids } = await setup();
    const bad = await owner.agent.post(`${base}/proposals`).send({
      title: 'Start after due',
      rationale: 'Oops',
      changes: [{ op: 'UPDATE_TASK', taskId: ids.Payments, set: { startDate: inDays(9) } }],
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/due before it starts/);

    const good = await owner.agent.post(`${base}/proposals`).send({
      title: 'Payments is urgent',
      rationale: 'It drives the critical path.',
      changes: [{ op: 'UPDATE_TASK', taskId: ids.Payments, set: { priority: 'URGENT' } }],
    });
    expect(proposalOf(good)).toMatchObject({ source: 'USER', provider: null, analysisId: null });
  });

  it('keeps proposals inside their workspace', async () => {
    const { app, base, q } = await setup();
    const outsider = await signUp(app, 'eve@example.com');
    await createWorkspace(outsider.agent, 'evil');
    expect((await outsider.agent.post(`${base}/proposals/suggest${q}`)).status).toBe(404);
    const theirs = base.replace('/acme/', '/evil/');
    expect((await outsider.agent.get(`${theirs}/proposals`)).status).toBe(404);
  });
});
