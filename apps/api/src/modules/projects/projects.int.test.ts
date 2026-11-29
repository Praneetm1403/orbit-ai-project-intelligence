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

async function setup() {
  const owner = await signUp(app, 'owner@example.com', 'Olivia');
  const ws = await createWorkspace(owner.agent, 'acme');
  return { owner, ws, base: `/api/orgs/${ws.slug}/projects` };
}

describe('projects', () => {
  it('creates, lists and reads a project with task counts', async () => {
    const { owner, base } = await setup();
    const created = await owner.agent.post(base).send({
      name: ' Subscription launch ',
      startDate: '2026-12-01',
      targetDate: '2027-02-01',
    });
    expect(created.status).toBe(201);
    expect(created.body.project).toMatchObject({
      name: 'Subscription launch',
      status: 'PLANNING',
      startDate: '2026-12-01',
      targetDate: '2027-02-01',
      version: 1,
      taskCounts: { total: 0, done: 0 },
    });
    const id = created.body.project.id as string;
    await owner.agent.post(`${base}/${id}/tasks`).send({ title: 'A' });
    await owner.agent.post(`${base}/${id}/tasks`).send({ title: 'B', status: 'DONE' });

    const list = await owner.agent.get(base);
    expect(list.body.projects).toHaveLength(1);
    expect(list.body.projects[0].taskCounts).toEqual({ total: 2, done: 1 });
  });

  it('checks date order on the merged record when only one date changes', async () => {
    const { owner, base } = await setup();
    const res = await owner.agent
      .post(base)
      .send({ name: 'P', startDate: '2026-12-01', targetDate: '2026-12-31' });
    const id = res.body.project.id as string;
    const bad = await owner.agent
      .patch(`${base}/${id}`)
      .send({ version: 1, startDate: '2027-01-15' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('targetDate');
  });

  it('rejects a stale version with 409 and keeps the first change', async () => {
    const { owner, base } = await setup();
    const id = await createProject(owner.agent, 'acme');
    const first = await owner.agent.patch(`${base}/${id}`).send({ version: 1, status: 'ACTIVE' });
    expect(first.status).toBe(200);
    expect(first.body.project.version).toBe(2);

    const stale = await owner.agent.patch(`${base}/${id}`).send({ version: 1, name: 'Renamed' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    const row = await db.project.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ name: 'Launch', status: 'ACTIVE', version: 2 });
  });

  it('lets MEMBER create and edit, but only OWNER delete; VIEWER is read-only', async () => {
    const { owner, ws, base } = await setup();
    const member = await addMember(app, owner.agent, ws, 'member@example.com');
    const viewer = await addMember(app, owner.agent, ws, 'viewer@example.com', 'VIEWER');

    expect((await member.agent.post(base).send({ name: 'By member' })).status).toBe(201);
    const id = await createProject(owner.agent, 'acme');

    expect((await viewer.agent.get(`${base}/${id}`)).status).toBe(200);
    expect((await viewer.agent.post(base).send({ name: 'No' })).status).toBe(403);
    expect(
      (await viewer.agent.patch(`${base}/${id}`).send({ version: 1, name: 'No' })).status,
    ).toBe(403);
    expect((await member.agent.delete(`${base}/${id}`)).status).toBe(403);
    expect((await owner.agent.delete(`${base}/${id}`)).status).toBe(204);
  });

  it('deleting a project cascades its tasks but keeps history rows', async () => {
    const { owner, base } = await setup();
    const id = await createProject(owner.agent, 'acme');
    await owner.agent.post(`${base}/${id}/tasks`).send({ title: 'A' });

    expect((await owner.agent.delete(`${base}/${id}`)).status).toBe(204);
    expect(await db.task.count()).toBe(0);
    const events = await db.activityEvent.findMany();
    expect(events.map((e) => e.eventType).sort()).toEqual([
      'project.created',
      'project.deleted',
      'task.created',
    ]);
    expect(events.every((e) => e.projectId === null)).toBe(true);
    const deleted = events.find((e) => e.eventType === 'project.deleted');
    expect(deleted?.metadata).toMatchObject({ name: 'Launch', tasksDeleted: 1 });
  });

  it('a project in another workspace is 404 even with its real id', async () => {
    const { owner } = await setup();
    const id = await createProject(owner.agent, 'acme');
    const outsider = await signUp(app, 'outsider@example.com');
    await createWorkspace(outsider.agent, 'globex');

    const paths = ['', '/tasks', '/activity'];
    for (const p of paths) {
      const res = await outsider.agent.get(`/api/orgs/globex/projects/${id}${p}`);
      expect(res.status).toBe(404);
    }
    const write = await outsider.agent
      .patch(`/api/orgs/globex/projects/${id}`)
      .send({ version: 1, name: 'Hijacked' });
    expect(write.status).toBe(404);
    expect((await db.project.findUniqueOrThrow({ where: { id } })).name).toBe('Launch');
  });

  it('the database refuses a task whose organization differs from its project’s', async () => {
    const { owner } = await setup();
    const id = await createProject(owner.agent, 'acme');
    const other = await signUp(app, 'other@example.com');
    const otherWs = await createWorkspace(other.agent, 'globex');
    // Bypass the API on purpose: this proves the composite foreign key itself holds.
    await expect(
      db.task.create({
        data: {
          title: 'cross-tenant',
          projectId: id,
          organizationId: otherWs.id,
          createdById: other.userId,
        },
      }),
    ).rejects.toThrow();
  });
});

describe('project activity feed', () => {
  it('returns newest first and pages with a cursor without gaps or repeats', async () => {
    const { owner, base } = await setup();
    const id = await createProject(owner.agent, 'acme');
    for (let i = 1; i <= 5; i++) {
      await owner.agent.post(`${base}/${id}/tasks`).send({ title: `Task ${i}` });
    }

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const url: string = `${base}/${id}/activity?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const res = await owner.agent.get(url);
      expect(res.status).toBe(200);
      const page = res.body as { events: { id: string }[]; nextCursor: string | null };
      seen.push(...page.events.map((e) => e.id));
      cursor = page.nextCursor;
    } while (cursor);

    // Same order as the database's (created_at DESC, id DESC), every event exactly once.
    const expected = await db.activityEvent.findMany({
      where: { projectId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    expect(seen).toEqual(expected.map((e) => e.id));
    expect(seen).toHaveLength(6);
  });

  it('rejects a malformed cursor with 400', async () => {
    const { owner, base } = await setup();
    const id = await createProject(owner.agent, 'acme');
    const res = await owner.agent.get(`${base}/${id}/activity?cursor=garbage`);
    expect(res.status).toBe(400);
  });
});
