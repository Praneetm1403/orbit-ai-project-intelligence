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
  const projectId = await createProject(owner.agent, 'acme');
  const tasks = `/api/orgs/acme/projects/${projectId}/tasks`;
  return { owner, ws, projectId, tasks };
}

describe('task CRUD and rules', () => {
  it('creates a task with defaults and records an event', async () => {
    const { owner, tasks, projectId } = await setup();
    const res = await owner.agent.post(tasks).send({ title: 'Auth API', estimatedDays: 3 });
    expect(res.status).toBe(201);
    expect(res.body.task).toMatchObject({
      projectId,
      title: 'Auth API',
      status: 'TODO',
      priority: 'MEDIUM',
      estimatedDays: 3,
      assignee: null,
      completedAt: null,
      version: 1,
    });
    const event = await db.activityEvent.findFirst({ where: { eventType: 'task.created' } });
    expect(event).toMatchObject({ entityId: res.body.task.id, projectId });
  });

  it('stamps completedAt on DONE and clears it when reopened', async () => {
    const { owner, tasks } = await setup();
    const { body } = await owner.agent.post(tasks).send({ title: 'T' });
    const done = await owner.agent
      .patch(`${tasks}/${body.task.id}`)
      .send({ version: 1, status: 'DONE' });
    expect(done.body.task.completedAt).not.toBeNull();
    const reopened = await owner.agent
      .patch(`${tasks}/${body.task.id}`)
      .send({ version: 2, status: 'IN_PROGRESS' });
    expect(reopened.body.task).toMatchObject({ completedAt: null, version: 3 });
  });

  it('keeps a blocked reason only while BLOCKED', async () => {
    const { owner, tasks } = await setup();
    const { body } = await owner.agent
      .post(tasks)
      .send({ title: 'T', status: 'BLOCKED', blockedReason: 'Waiting on vendor' });
    expect(body.task.blockedReason).toBe('Waiting on vendor');
    const unblocked = await owner.agent
      .patch(`${tasks}/${body.task.id}`)
      .send({ version: 1, status: 'TODO' });
    expect(unblocked.body.task.blockedReason).toBeNull();
  });

  it('gives milestones a zero estimate and refuses a positive one', async () => {
    const { owner, tasks } = await setup();
    const ok = await owner.agent.post(tasks).send({ title: 'Launch', isMilestone: true });
    expect(ok.body.task.estimatedDays).toBe(0);
    const bad = await owner.agent
      .post(tasks)
      .send({ title: 'Launch', isMilestone: true, estimatedDays: 4 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('estimatedDays');
  });

  it('records exactly the changed fields, and skips no-op saves', async () => {
    const { owner, tasks } = await setup();
    const { body } = await owner.agent.post(tasks).send({ title: 'T', dueDate: '2026-12-01' });
    const id = body.task.id as string;
    const res = await owner.agent
      .patch(`${tasks}/${id}`)
      .send({ version: 1, title: 'T', dueDate: '2026-12-04', priority: 'HIGH' });
    expect(res.body.task.version).toBe(2);

    const event = await db.activityEvent.findFirstOrThrow({ where: { eventType: 'task.updated' } });
    expect(event.metadata).toEqual({
      title: 'T',
      changes: { dueDate: ['2026-12-01', '2026-12-04'], priority: ['MEDIUM', 'HIGH'] },
    });

    const noop = await owner.agent.patch(`${tasks}/${id}`).send({ version: 2, title: 'T' });
    expect(noop.body.task.version).toBe(2);
    expect(await db.activityEvent.count({ where: { eventType: 'task.updated' } })).toBe(1);
  });

  it('checks due date against the stored start date', async () => {
    const { owner, tasks } = await setup();
    const { body } = await owner.agent.post(tasks).send({ title: 'T', startDate: '2026-12-10' });
    const res = await owner.agent
      .patch(`${tasks}/${body.task.id}`)
      .send({ version: 1, dueDate: '2026-12-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('dueDate');
  });

  it('deletes a task and records the deletion', async () => {
    const { owner, tasks } = await setup();
    const { body } = await owner.agent.post(tasks).send({ title: 'Gone soon' });
    expect((await owner.agent.delete(`${tasks}/${body.task.id}`)).status).toBe(204);
    expect((await owner.agent.get(`${tasks}/${body.task.id}`)).status).toBe(404);
    const event = await db.activityEvent.findFirstOrThrow({ where: { eventType: 'task.deleted' } });
    expect(event.metadata).toEqual({ title: 'Gone soon', dependenciesRemoved: 0 });
  });

  it('VIEWER can read tasks but not change them', async () => {
    const { owner, ws, tasks } = await setup();
    const viewer = await addMember(app, owner.agent, ws, 'viewer@example.com', 'VIEWER');
    const { body } = await owner.agent.post(tasks).send({ title: 'T' });
    expect((await viewer.agent.get(tasks)).body.tasks).toHaveLength(1);
    expect((await viewer.agent.post(tasks).send({ title: 'No' })).status).toBe(403);
    const patch = await viewer.agent
      .patch(`${tasks}/${body.task.id}`)
      .send({ version: 1, title: 'X' });
    expect(patch.status).toBe(403);
    expect((await viewer.agent.delete(`${tasks}/${body.task.id}`)).status).toBe(403);
  });

  it('a task id from another project in the same workspace is 404', async () => {
    const { owner, tasks } = await setup();
    const otherProject = await createProject(owner.agent, 'acme', 'Other');
    const { body } = await owner.agent.post(tasks).send({ title: 'T' });
    const res = await owner.agent.get(
      `/api/orgs/acme/projects/${otherProject}/tasks/${body.task.id}`,
    );
    expect(res.status).toBe(404);
  });
});

describe('optimistic concurrency', () => {
  it('rejects a stale version and leaves the first edit intact', async () => {
    const { owner, tasks } = await setup();
    const { body } = await owner.agent.post(tasks).send({ title: 'T' });
    const id = body.task.id as string;
    await owner.agent.patch(`${tasks}/${id}`).send({ version: 1, title: 'First' });
    const stale = await owner.agent.patch(`${tasks}/${id}`).send({ version: 1, title: 'Second' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect((await db.task.findUniqueOrThrow({ where: { id } })).title).toBe('First');
  });

  it('two simultaneous edits of the same version: exactly one wins', async () => {
    const { owner, ws, tasks } = await setup();
    const member = await addMember(app, owner.agent, ws, 'member@example.com');
    const { body } = await owner.agent.post(tasks).send({ title: 'T' });
    const id = body.task.id as string;

    const results = await Promise.all([
      owner.agent.patch(`${tasks}/${id}`).send({ version: 1, title: 'Owner edit' }),
      member.agent.patch(`${tasks}/${id}`).send({ version: 1, title: 'Member edit' }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);

    const winner = results.find((r) => r.status === 200);
    const row = await db.task.findUniqueOrThrow({ where: { id } });
    expect(row.title).toBe(winner?.body.task.title);
    expect(row.version).toBe(2);
    expect(await db.activityEvent.count({ where: { eventType: 'task.updated' } })).toBe(1);
  });
});

describe('assignees', () => {
  it('assigns a workspace member and refuses a non-member', async () => {
    const { owner, ws, tasks } = await setup();
    const member = await addMember(app, owner.agent, ws, 'member@example.com');
    const outsider = await signUp(app, 'outsider@example.com');

    const ok = await owner.agent.post(tasks).send({ title: 'T', assigneeId: member.userId });
    expect(ok.body.task.assignee).toEqual({ id: member.userId, name: 'member' });

    const bad = await owner.agent.post(tasks).send({ title: 'T', assigneeId: outsider.userId });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details[0].path).toBe('assigneeId');
  });

  it('removing a member unassigns their tasks, bumps versions and records why', async () => {
    const { owner, ws, tasks } = await setup();
    const member = await addMember(app, owner.agent, ws, 'member@example.com');
    const a = await owner.agent.post(tasks).send({ title: 'A', assigneeId: member.userId });
    await owner.agent.post(tasks).send({ title: 'B', assigneeId: owner.userId });

    const removed = await owner.agent.delete(`/api/orgs/acme/members/${member.userId}`);
    expect(removed.status).toBe(204);

    const rows = await db.task.findMany({ orderBy: { title: 'asc' } });
    expect(rows.map((r) => [r.title, r.assigneeId, r.version])).toEqual([
      ['A', null, 2],
      ['B', owner.userId, 1],
    ]);
    const event = await db.activityEvent.findFirstOrThrow({
      where: { eventType: 'task.unassigned' },
    });
    expect(event).toMatchObject({ entityId: a.body.task.id, actorId: owner.userId });
    expect(event.metadata).toMatchObject({ reason: 'member_removed' });
  });

  it('assigning while the member is being removed never leaves a task with a non-member', async () => {
    const { owner, ws, tasks } = await setup();
    const member = await addMember(app, owner.agent, ws, 'member@example.com');
    const { body } = await owner.agent.post(tasks).send({ title: 'T' });

    const [assigned, removed] = await Promise.all([
      owner.agent.patch(`${tasks}/${body.task.id}`).send({ version: 1, assigneeId: member.userId }),
      owner.agent.delete(`/api/orgs/acme/members/${member.userId}`),
    ]);
    expect(removed.status).toBe(204); // the removal always succeeds
    expect([200, 400]).toContain(assigned.status); // the assignment wins (then is undone) or loses

    const row = await db.task.findUniqueOrThrow({ where: { id: body.task.id } });
    const stillMember = await db.membership.count({ where: { userId: member.userId } });
    expect(stillMember).toBe(0);
    expect(row.assigneeId).toBeNull();
  });

  it('a removal never deadlocks with an assignment in flight (forced interleaving)', async () => {
    // The race above depends on timing; this forces the order that once deadlocked in CI.
    const { owner, ws } = await setup();
    const member = await addMember(app, owner.agent, ws, 'member@example.com');
    const org = await db.organization.findUniqueOrThrow({ where: { slug: 'acme' } });
    const membership = await db.membership.findFirstOrThrow({ where: { userId: member.userId } });

    let removal: Promise<{ status: number }> | undefined;
    await db.$transaction(
      async (tx) => {
        // An assignment in flight has checked the membership and holds a SHARE lock on it...
        await tx.$queryRaw`SELECT id FROM memberships WHERE id = ${membership.id}::uuid FOR SHARE`;
        removal = owner.agent.delete(`/api/orgs/acme/members/${member.userId}`).then((r) => r);
        await new Promise((r) => setTimeout(r, 500)); // the removal now waits for that lock
        // ...and then records its activity event, which references the workspace row.
        await tx.activityEvent.create({
          data: {
            organizationId: org.id,
            eventType: 'task.updated',
            entityType: 'task',
            entityId: membership.id,
          },
        });
      },
      { timeout: 10_000 },
    );

    expect((await removal)?.status).toBe(204);
    expect(await db.membership.count({ where: { id: membership.id } })).toBe(0);
  });
});
