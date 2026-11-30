import { afterAll, beforeEach, describe, expect, it } from 'vitest';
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

async function setup(titles = ['A', 'B', 'C', 'D']) {
  const owner = await signUp(app, 'owner@example.com', 'Olivia');
  const ws = await createWorkspace(owner.agent, 'acme');
  const projectId = await createProject(owner.agent, 'acme');
  const base = `/api/orgs/acme/projects/${projectId}`;
  const ids: Record<string, string> = {};
  for (const title of titles) {
    const res = await owner.agent.post(`${base}/tasks`).send({ title });
    ids[title] = res.body.task.id as string;
  }
  const link = (from: string, to: string, agent = owner.agent) =>
    agent.post(`${base}/dependencies`).send({ predecessorId: ids[from], successorId: ids[to] });
  return { owner, ws, projectId, base, ids, link };
}

describe('creating dependencies', () => {
  it('links two tasks and records an event', async () => {
    const { link, ids, projectId } = await setup();
    const res = await link('A', 'B');
    expect(res.status).toBe(201);
    expect(res.body.dependency).toMatchObject({ predecessorId: ids.A, successorId: ids.B });

    const event = await db.activityEvent.findFirstOrThrow({
      where: { eventType: 'dependency.created' },
    });
    expect(event).toMatchObject({ projectId, entityType: 'dependency' });
    expect(event.metadata).toMatchObject({
      predecessor: { title: 'A' },
      successor: { title: 'B' },
    });
  });

  it('rejects a self-dependency and a duplicate', async () => {
    const { link } = await setup();
    expect((await link('A', 'A')).status).toBe(400);
    await link('A', 'B');
    const dup = await link('A', 'B');
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DEPENDENCY_EXISTS');
  });

  it('rejects a direct cycle', async () => {
    const { link } = await setup();
    await link('A', 'B');
    const res = await link('B', 'A');
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DEPENDENCY_CYCLE');
  });

  it('rejects an indirect cycle and names the loop', async () => {
    const { link } = await setup();
    await link('A', 'B');
    await link('B', 'C');
    await link('C', 'D');
    const res = await link('D', 'A');
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('“D” → “A” → “B” → “C” → “D”');
    expect(await db.taskDependency.count()).toBe(3);
  });

  it('allows diamonds (two paths to one task are not a cycle)', async () => {
    const { link } = await setup();
    for (const [p, s] of [
      ['A', 'B'],
      ['A', 'C'],
      ['B', 'D'],
      ['C', 'D'],
    ] as const) {
      expect((await link(p, s)).status).toBe(201);
    }
  });

  it('refuses tasks from another project', async () => {
    const { owner, base, ids } = await setup();
    const other = await createProject(owner.agent, 'acme', 'Other');
    const foreign = await owner.agent
      .post(`/api/orgs/acme/projects/${other}/tasks`)
      .send({ title: 'X' });
    const res = await owner.agent
      .post(`${base}/dependencies`)
      .send({ predecessorId: ids.A, successorId: foreign.body.task.id });
    expect(res.status).toBe(404);
  });

  it('the database refuses a cross-project edge even without the API', async () => {
    const { owner, projectId, ids } = await setup();
    const other = await createProject(owner.agent, 'acme', 'Other');
    const foreign = await owner.agent
      .post(`/api/orgs/acme/projects/${other}/tasks`)
      .send({ title: 'X' });
    await expect(
      db.taskDependency.create({
        data: {
          projectId,
          predecessorId: ids.A as string,
          successorId: foreign.body.task.id as string,
          createdById: owner.userId,
        },
      }),
    ).rejects.toThrow();
  });

  it('VIEWER can read the graph but not change it; other tenants get 404', async () => {
    const { owner, ws, base, link } = await setup();
    const viewer = await addMember(app, owner.agent, ws, 'viewer@example.com', 'VIEWER');
    expect((await link('A', 'B', viewer.agent)).status).toBe(403);
    expect((await viewer.agent.get(`${base}/graph`)).status).toBe(200);

    const outsider = await signUp(app, 'outsider@example.com');
    expect((await outsider.agent.get(`${base}/graph`)).status).toBe(404);
  });
});

describe('concurrency', () => {
  it('two requests that together would form a cycle: exactly one succeeds', async () => {
    const { link } = await setup();
    // Each edge is fine alone; together A→B and B→A are a loop. Without the project lock,
    // both cycle checks could run before either insert and both would pass.
    const results = await Promise.all([link('A', 'B'), link('B', 'A')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.taskDependency.count()).toBe(1);
  });

  it('a longer race: closing a 3-task loop from both ends', async () => {
    const { link } = await setup();
    await link('A', 'B');
    const results = await Promise.all([link('B', 'C'), link('C', 'A')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });
});

describe('graph and deletion', () => {
  it('returns tasks, edges and a valid dependency order', async () => {
    const { owner, base, link, ids } = await setup();
    await link('C', 'B');
    await link('B', 'A');
    const res = await owner.agent.get(`${base}/graph`);
    expect(res.status).toBe(200);
    expect(res.body.tasks).toHaveLength(4);
    expect(res.body.dependencies).toHaveLength(2);
    const order = res.body.order as string[];
    expect(order.indexOf(ids.C as string)).toBeLessThan(order.indexOf(ids.B as string));
    expect(order.indexOf(ids.B as string)).toBeLessThan(order.indexOf(ids.A as string));
  });

  it('deletes an edge and records it', async () => {
    const { owner, base, link } = await setup();
    const created = await link('A', 'B');
    const del = await owner.agent.delete(`${base}/dependencies/${created.body.dependency.id}`);
    expect(del.status).toBe(204);
    expect(await db.taskDependency.count()).toBe(0);
    expect(await db.activityEvent.count({ where: { eventType: 'dependency.deleted' } })).toBe(1);
  });

  it('deleting a task removes its edges and notes how many', async () => {
    const { owner, base, link, ids } = await setup();
    await link('A', 'B');
    await link('B', 'C');
    await owner.agent.delete(`${base}/tasks/${ids.B}`);
    expect(await db.taskDependency.count()).toBe(0);
    const event = await db.activityEvent.findFirstOrThrow({ where: { eventType: 'task.deleted' } });
    expect(event.metadata).toMatchObject({ title: 'B', dependenciesRemoved: 2 });
  });
});
