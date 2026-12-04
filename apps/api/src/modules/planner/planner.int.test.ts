import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  planDraftResponseSchema,
  risksResponseSchema,
  type Plan,
  type PlanDraft,
} from '@orbit/shared';
import { createMockProvider, demoPlan } from '../ai/mock.provider';
import { ProviderError } from '../ai/provider';
import { addMember, createWorkspace, db, makeApp, resetDb, signUp } from '../../test/db';

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const BRIEF = 'Launch a coffee ordering app for our three cafés before the spring menu.';

async function setup(app = makeApp()) {
  const owner = await signUp(app, 'owner@example.com', 'Olivia');
  const ws = await createWorkspace(owner.agent, 'acme');
  const generate = async (agent = owner.agent) => {
    const res = await agent.post('/api/orgs/acme/plans').send({ brief: BRIEF });
    return res;
  };
  const draftOf = (res: { body: unknown }): PlanDraft =>
    planDraftResponseSchema.parse(res.body).draft;
  return { app, owner, ws, generate, draftOf };
}

describe('AI planner', () => {
  it('reports whether AI is on and whether it is the demo', async () => {
    const { owner } = await setup();
    const res = await owner.agent.get('/api/orgs/acme/ai');
    expect(res.body).toEqual({ ai: { enabled: true, provider: 'mock', isDemo: true } });
  });

  it('generates a draft without creating any project data, and logs the call (no text)', async () => {
    const { owner, generate, draftOf } = await setup();
    const res = await generate();
    expect(res.status).toBe(201);
    const draft = draftOf(res);
    expect(draft).toMatchObject({
      status: 'DRAFT',
      brief: BRIEF,
      projectId: null,
      provider: 'mock',
    });
    expect(draft.plan.tasks.length).toBeGreaterThan(3);

    // PRD: generated plans are never persisted as project data until accepted.
    expect(await db.project.count()).toBe(0);
    expect(await db.task.count()).toBe(0);

    const log = await db.aiRequest.findFirstOrThrow();
    expect(log).toMatchObject({ kind: 'PLAN', provider: 'mock', status: 'SUCCEEDED', attempts: 1 });
    expect(JSON.stringify(log)).not.toContain('coffee'); // no prompt or reply stored

    const again = await owner.agent.get(`/api/orgs/acme/plans/${draft.id}`);
    expect(draftOf(again)).toEqual(draft);
  });

  it('accepts an edited plan: project, tasks and links in one go, then forecasts it', async () => {
    const { owner, generate, draftOf } = await setup();
    const draft = draftOf(await generate());
    const removed = draft.plan.tasks[1]?.key; // the user removed a task
    const plan: Plan = {
      ...draft.plan,
      projectName: 'Café app',
      tasks: draft.plan.tasks.filter((t) => t.key !== removed),
      dependencies: draft.plan.dependencies.filter(
        (d) => d.before !== removed && d.after !== removed,
      ),
    };
    const res = await owner.agent
      .post(`/api/orgs/acme/plans/${draft.id}/accept`)
      .send({ plan, startDate: '2026-12-07', targetDate: '2027-01-31' });
    expect(res.status).toBe(201);
    const project = res.body.project as { id: string; name: string; taskCounts: { total: number } };
    expect(project).toMatchObject({ name: 'Café app', taskCounts: { total: plan.tasks.length } });

    const tasks = await owner.agent.get(`/api/orgs/acme/projects/${project.id}/tasks`);
    expect((tasks.body.tasks as { title: string }[]).map((t) => t.title)).toEqual(
      plan.tasks.map((t) => t.title), // plan order kept
    );
    const deps = await owner.agent.get(`/api/orgs/acme/projects/${project.id}/dependencies`);
    expect(deps.body.dependencies).toHaveLength(plan.dependencies.length);

    // The new project can be forecast right away: estimates came from the plan.
    const risks = risksResponseSchema.parse(
      (await owner.agent.get(`/api/orgs/acme/projects/${project.id}/risks`)).body,
    );
    expect(risks.summary.projectedFinish).not.toBeNull();
    expect(risks.summary.criticalPath.length).toBeGreaterThan(2);

    const draftNow = draftOf(await owner.agent.get(`/api/orgs/acme/plans/${draft.id}`));
    expect(draftNow).toMatchObject({ status: 'ACCEPTED', projectId: project.id });
    const event = await db.activityEvent.findFirstOrThrow({
      where: { eventType: 'project.created' },
    });
    expect(event.metadata).toMatchObject({ source: 'plan', tasks: plan.tasks.length });
  });

  it('creates the project exactly once, even when accept is sent twice at the same time', async () => {
    const { owner, generate, draftOf } = await setup();
    const draft = draftOf(await generate());
    const accept = () =>
      owner.agent.post(`/api/orgs/acme/plans/${draft.id}/accept`).send({ plan: draft.plan });
    const [a, b] = await Promise.all([accept(), accept()]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.project.id).toBe(b.body.project.id);
    expect(await db.project.count()).toBe(1);
    expect(await db.task.count()).toBe(draft.plan.tasks.length);
  });

  it('re-validates the accepted plan: a loop added while editing is refused, nothing saved', async () => {
    const { owner, generate, draftOf } = await setup();
    const draft = draftOf(await generate());
    const last = draft.plan.tasks.at(-1)?.key ?? '';
    const plan = {
      ...draft.plan,
      dependencies: [...draft.plan.dependencies, { before: last, after: 't1' }],
    };
    const res = await owner.agent.post(`/api/orgs/acme/plans/${draft.id}/accept`).send({ plan });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0]).toMatchObject({ path: 'plan.dependencies' });
    expect(res.body.error.message).toMatch(/loop/);
    expect(await db.project.count()).toBe(0);
    expect(draftOf(await owner.agent.get(`/api/orgs/acme/plans/${draft.id}`)).status).toBe('DRAFT');
  });

  it('retries invalid AI output with feedback, then succeeds', async () => {
    const loop = demoPlan(BRIEF);
    loop.dependencies.push({ before: loop.tasks.at(-1)?.key ?? '', after: 't1' });
    const mock = createMockProvider(['not json', JSON.stringify(loop)]);
    const { generate } = await setup(makeApp({}, mock));
    expect((await generate()).status).toBe(201);
    expect(mock.calls).toHaveLength(3);
    expect(mock.calls[1]?.user).toContain('The reply was not valid JSON.');
    expect(mock.calls[2]?.user).toMatch(/loop/);
    expect(await db.aiRequest.findFirstOrThrow()).toMatchObject({
      status: 'SUCCEEDED',
      attempts: 3,
    });
  });

  it('gives up after 3 invalid answers: 502, nothing saved, failure logged', async () => {
    const mock = createMockProvider(['{}', '{}', '{}']);
    const { generate } = await setup(makeApp({}, mock));
    const res = await generate();
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('AI_INVALID_OUTPUT');
    expect(await db.planDraft.count()).toBe(0);
    expect(await db.aiRequest.findFirstOrThrow()).toMatchObject({
      status: 'INVALID_OUTPUT',
      attempts: 3,
    });
  });

  it('answers 503 on a timeout without retrying', async () => {
    const mock = createMockProvider([new ProviderError('TIMEOUT', 'slow')]);
    const { generate } = await setup(makeApp({}, mock));
    const res = await generate();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AI_UNAVAILABLE');
    expect(mock.calls).toHaveLength(1);
    expect(await db.aiRequest.findFirstOrThrow()).toMatchObject({
      status: 'TIMEOUT',
      errorCode: 'TIMEOUT',
    });
  });

  it('works with AI switched off: planner refuses, everything else works', async () => {
    const app = makeApp({ ai: { provider: 'off', timeoutMs: 1000, ratePerHour: 10 } }, null);
    const { owner, generate } = await setup(app);
    expect((await owner.agent.get('/api/orgs/acme/ai')).body.ai).toMatchObject({ enabled: false });
    const res = await generate();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AI_UNAVAILABLE');
    const project = await owner.agent.post('/api/orgs/acme/projects').send({ name: 'Manual' });
    expect(project.status).toBe(201);
  });

  it('limits AI calls per workspace per hour', async () => {
    const app = makeApp({ ai: { provider: 'mock', timeoutMs: 1000, ratePerHour: 2 } });
    const { generate } = await setup(app);
    expect((await generate()).status).toBe(201);
    expect((await generate()).status).toBe(201);
    const third = await generate();
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMITED');
  });

  it('keeps drafts private: viewers cannot plan, other members and workspaces get 404', async () => {
    const { app, owner, ws, generate, draftOf } = await setup();
    const draft = draftOf(await generate());
    const viewer = await addMember(app, owner.agent, ws, 'viewer@example.com', 'VIEWER');
    expect((await generate(viewer.agent)).status).toBe(403);

    const member = await addMember(app, owner.agent, ws, 'member@example.com');
    expect((await member.agent.get(`/api/orgs/acme/plans/${draft.id}`)).status).toBe(404);
    const steal = await member.agent
      .post(`/api/orgs/acme/plans/${draft.id}/accept`)
      .send({ plan: draft.plan });
    expect(steal.status).toBe(404);

    const outsider = await signUp(app, 'eve@example.com');
    await createWorkspace(outsider.agent, 'evil');
    expect((await outsider.agent.get(`/api/orgs/evil/plans/${draft.id}`)).status).toBe(404);
  });

  it('discards a draft; a discarded draft cannot be accepted', async () => {
    const { owner, generate, draftOf } = await setup();
    const draft = draftOf(await generate());
    const discarded = await owner.agent.post(`/api/orgs/acme/plans/${draft.id}/discard`);
    expect(draftOf(discarded).status).toBe('DISCARDED');
    const res = await owner.agent
      .post(`/api/orgs/acme/plans/${draft.id}/accept`)
      .send({ plan: draft.plan });
    expect(res.status).toBe(409);
    expect(await db.project.count()).toBe(0);
  });
});
