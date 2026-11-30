import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { risksResponseSchema, type RisksResponse } from '@orbit/shared';
import {
  addMember,
  createProject,
  createWorkspace,
  db,
  makeApp,
  resetDb,
  signUp,
} from '../../test/db';

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const app = makeApp();

/** Dates relative to the real today: the API only accepts a "today" within a day of it. */
const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const inDays = (n: number) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

async function setup() {
  const owner = await signUp(app, 'owner@example.com', 'Olivia');
  const ws = await createWorkspace(owner.agent, 'acme');
  const projectId = await createProject(owner.agent, 'acme');
  const base = `/api/orgs/acme/projects/${projectId}`;
  const ids: Record<string, string> = {};
  const addTask = async (title: string, fields: Record<string, unknown> = {}) => {
    const res = await owner.agent.post(`${base}/tasks`).send({ title, ...fields });
    if (res.status !== 201) throw new Error(`task ${title}: ${res.status}`);
    ids[title] = res.body.task.id as string;
    return res.body.task as { id: string; version: number };
  };
  const link = async (from: string, to: string) => {
    const res = await owner.agent
      .post(`${base}/dependencies`)
      .send({ predecessorId: ids[from], successorId: ids[to] });
    if (res.status !== 201) throw new Error(`link ${from}→${to}: ${res.status}`);
  };
  const risks = async (query = `?today=${today}`) => owner.agent.get(`${base}/risks${query}`);
  return { owner, ws, projectId, base, ids, addTask, link, risks };
}

describe('GET /projects/:id/risks', () => {
  it('forecasts the project and explains what is late and why', async () => {
    const { addTask, link, risks, ids } = await setup();
    await addTask('Auth API', { estimatedDays: 5 });
    await addTask('Payments', { estimatedDays: 4, dueDate: inDays(7) });
    await addTask('Release testing', { estimatedDays: 2, dueDate: inDays(20) });
    await addTask('Launch', { isMilestone: true });
    await addTask('Copywriting'); // no estimate
    await link('Auth API', 'Payments');
    await link('Payments', 'Release testing');
    await link('Release testing', 'Launch');

    const res = await risks();
    expect(res.status).toBe(200);
    const body = risksResponseSchema.parse(res.body) satisfies RisksResponse;

    // Auth API: days 0–4. Payments: days 5–8, due day 7 → 1 day late.
    const late = body.findings.find((f) => f.id === `PROJECTED_LATE:${ids.Payments}`);
    expect(late).toMatchObject({
      certainty: 'PROJECTED',
      evidence: {
        path: [ids['Auth API'], ids.Payments],
        dates: { projectedFinish: inDays(8), dueDate: inDays(7) },
        slackDays: -1,
      },
    });
    expect(body.findings.map((f) => f.type)).toContain('MISSING_SCHEDULE_DATA');
    expect(body.summary).toMatchObject({
      asOf: today,
      projectedFinish: inDays(11),
      criticalPath: [ids['Auth API'], ids.Payments, ids['Release testing'], ids.Launch],
      unknownForecasts: 1,
    });
    expect(body.schedule.find((s) => s.taskId === ids['Release testing'])).toMatchObject({
      projectedStart: inDays(9),
      projectedFinish: inDays(10),
      slackDays: 10,
      onCriticalPath: true,
      durationSource: 'estimate',
    });
  });

  it('a finished prerequisite holds nothing up (completedAt is read from the database)', async () => {
    const { owner, base, addTask, link, risks, ids } = await setup();
    const first = await addTask('First', { estimatedDays: 30 });
    await addTask('Second', { estimatedDays: 1, dueDate: inDays(0) });
    await link('First', 'Second');

    let body = (await risks()).body as RisksResponse;
    expect(body.findings.some((f) => f.id === `PROJECTED_LATE:${ids.Second}`)).toBe(true);

    await owner.agent
      .patch(`${base}/tasks/${first.id}`)
      .send({ version: first.version, status: 'DONE' });
    body = (await risks()).body as RisksResponse;
    expect(body.findings.some((f) => f.type === 'PROJECTED_LATE')).toBe(false);
    expect(body.schedule.find((s) => s.taskId === ids.First)).toMatchObject({
      durationSource: 'done',
      projectedFinish: today,
    });
  });

  it('uses the project target date for the summary', async () => {
    const { owner, base, addTask, risks } = await setup();
    const project = (await owner.agent.get(base)).body.project as { version: number };
    await owner.agent.patch(base).send({ version: project.version, targetDate: inDays(2) });
    await addTask('Big job', { estimatedDays: 5 });
    const body = (await risks()).body as RisksResponse;
    expect(body.summary).toMatchObject({ targetDate: inDays(2), targetSlackDays: -2 });
  });

  it('returns an empty analysis for an empty project', async () => {
    const { risks } = await setup();
    const body = (await risks()).body as RisksResponse;
    expect(body.findings).toEqual([]);
    expect(body.summary).toMatchObject({ projectedFinish: null, criticalPath: [] });
  });

  it('uses the server date when no "today" is given, and refuses a far-off one', async () => {
    const { risks } = await setup();
    const res = await risks('');
    expect(res.status).toBe(200);
    expect([inDays(-1), today, inDays(1)]).toContain(res.body.summary.asOf);

    const farOff = await risks(`?today=${inDays(10)}`);
    expect(farOff.status).toBe(400);
    expect(farOff.body.error.code).toBe('VALIDATION_ERROR');
    expect((await risks('?today=yesterday')).status).toBe(400);
  });

  it('VIEWER can read risks; other workspaces get 404', async () => {
    const { owner, ws, base } = await setup();
    const viewer = await addMember(app, owner.agent, ws, 'viewer@example.com', 'VIEWER');
    expect((await viewer.agent.get(`${base}/risks`)).status).toBe(200);

    const outsider = await signUp(app, 'outsider@example.com');
    await createWorkspace(outsider.agent, 'other');
    expect((await outsider.agent.get(`${base}/risks`)).status).toBe(404);
    const crossTenant = await outsider.agent.get(
      `/api/orgs/other/projects/${base.split('/').pop() ?? ''}/risks`,
    );
    expect(crossTenant.status).toBe(404);
  });
});
