import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkspace, db, makeApp, resetDb, signUp } from '../../test/db';

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const app = makeApp();

type Member = { userId: string; role: string };

describe('creating and joining workspaces', () => {
  it('makes the creator OWNER and generates an invite code', async () => {
    const { agent } = await signUp(app, 'owner@example.com');
    const res = await agent.post('/api/orgs').send({ name: 'Acme', slug: 'Acme-Labs' });
    expect(res.status).toBe(201);
    expect(res.body.workspace).toMatchObject({ slug: 'acme-labs', role: 'OWNER' });

    const detail = await agent.get('/api/orgs/acme-labs');
    expect(detail.body.workspace.inviteCode).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('rejects a taken slug', async () => {
    const a = await signUp(app, 'a@example.com');
    const b = await signUp(app, 'b@example.com');
    await createWorkspace(a.agent, 'acme');
    const res = await b.agent.post('/api/orgs').send({ name: 'Other', slug: 'acme' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLUG_TAKEN');
  });

  it('joins with a valid invite code as MEMBER, and only once', async () => {
    const owner = await signUp(app, 'owner@example.com');
    const ws = await createWorkspace(owner.agent, 'acme');
    const member = await signUp(app, 'member@example.com');

    const joined = await member.agent.post('/api/orgs/join').send({ inviteCode: ws.inviteCode });
    expect(joined.status).toBe(200);
    expect(joined.body.workspace).toMatchObject({ slug: 'acme', role: 'MEMBER' });

    const again = await member.agent.post('/api/orgs/join').send({ inviteCode: ws.inviteCode });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_MEMBER');
  });

  it('rejects an unknown invite code', async () => {
    const { agent } = await signUp(app, 'x@example.com');
    const res = await agent.post('/api/orgs/join').send({ inviteCode: 'not-a-real-code' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('INVALID_INVITE_CODE');
  });

  it('regenerating the invite code invalidates the old one', async () => {
    const owner = await signUp(app, 'owner@example.com');
    const ws = await createWorkspace(owner.agent, 'acme');
    const regen = await owner.agent.post('/api/orgs/acme/invite-code');
    expect(regen.status).toBe(200);
    expect(regen.body.inviteCode).not.toBe(ws.inviteCode);

    const late = await signUp(app, 'late@example.com');
    const old = await late.agent.post('/api/orgs/join').send({ inviteCode: ws.inviteCode });
    expect(old.body.error.code).toBe('INVALID_INVITE_CODE');
    const fresh = await late.agent
      .post('/api/orgs/join')
      .send({ inviteCode: regen.body.inviteCode });
    expect(fresh.status).toBe(200);
  });
});

describe('role-based access', () => {
  async function workspaceWithMember() {
    const owner = await signUp(app, 'owner@example.com', 'Owner');
    const ws = await createWorkspace(owner.agent, 'acme');
    const member = await signUp(app, 'member@example.com', 'Member');
    await member.agent.post('/api/orgs/join').send({ inviteCode: ws.inviteCode });
    return { owner, member, ws };
  }

  it('members can see the member list but not the invite code', async () => {
    const { member } = await workspaceWithMember();
    const detail = await member.agent.get('/api/orgs/acme');
    expect(detail.status).toBe(200);
    expect(detail.body.workspace.role).toBe('MEMBER');
    expect(detail.body.workspace.inviteCode).toBeUndefined();

    const members = await member.agent.get('/api/orgs/acme/members');
    expect((members.body.members as Member[]).map((m) => m.role)).toEqual(['OWNER', 'MEMBER']);
  });

  it('members cannot regenerate invites or change roles (enforced by the API, not the UI)', async () => {
    const { member, owner } = await workspaceWithMember();
    const regen = await member.agent.post('/api/orgs/acme/invite-code');
    expect(regen.status).toBe(403);
    expect(regen.body.error.code).toBe('FORBIDDEN');

    const promote = await member.agent
      .patch(`/api/orgs/acme/members/${member.userId}`)
      .send({ role: 'OWNER' });
    expect(promote.status).toBe(403);

    const remove = await member.agent.delete(`/api/orgs/acme/members/${owner.userId}`);
    expect(remove.status).toBe(403);
  });

  it('owners can change roles; a VIEWER is then read-only', async () => {
    const { owner, member } = await workspaceWithMember();
    const res = await owner.agent
      .patch(`/api/orgs/acme/members/${member.userId}`)
      .send({ role: 'VIEWER' });
    expect(res.status).toBe(200);
    expect(res.body.member.role).toBe('VIEWER');

    expect((await member.agent.get('/api/orgs/acme')).body.workspace.role).toBe('VIEWER');
    expect((await member.agent.post('/api/orgs/acme/invite-code')).status).toBe(403);
  });

  it('a member can leave; an owner can remove a member', async () => {
    const { owner, member } = await workspaceWithMember();
    expect((await member.agent.delete(`/api/orgs/acme/members/${member.userId}`)).status).toBe(204);
    expect((await member.agent.get('/api/orgs/acme')).status).toBe(404);

    const again = await signUp(app, 'third@example.com');
    const code = (await owner.agent.get('/api/orgs/acme')).body.workspace.inviteCode as string;
    await again.agent.post('/api/orgs/join').send({ inviteCode: code });
    expect((await owner.agent.delete(`/api/orgs/acme/members/${again.userId}`)).status).toBe(204);
  });

  it('rejects malformed member ids with 400 instead of a database error', async () => {
    const { owner } = await workspaceWithMember();
    const res = await owner.agent
      .patch('/api/orgs/acme/members/not-a-uuid')
      .send({ role: 'VIEWER' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('the last-owner rule', () => {
  it('the only owner can neither demote themselves nor leave', async () => {
    const owner = await signUp(app, 'owner@example.com');
    await createWorkspace(owner.agent, 'acme');

    const demote = await owner.agent
      .patch(`/api/orgs/acme/members/${owner.userId}`)
      .send({ role: 'MEMBER' });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('LAST_OWNER');

    const leave = await owner.agent.delete(`/api/orgs/acme/members/${owner.userId}`);
    expect(leave.body.error.code).toBe('LAST_OWNER');
  });

  it('two owners demoting each other at the same moment still leaves one owner', async () => {
    const a = await signUp(app, 'a@example.com');
    const ws = await createWorkspace(a.agent, 'acme');
    const b = await signUp(app, 'b@example.com');
    await b.agent.post('/api/orgs/join').send({ inviteCode: ws.inviteCode });
    await a.agent.patch(`/api/orgs/acme/members/${b.userId}`).send({ role: 'OWNER' });

    // Fire both requests concurrently. Without the row lock in the service, both could
    // see "2 owners" and both succeed, leaving the workspace with no owner.
    const [ra, rb] = await Promise.all([
      a.agent.patch(`/api/orgs/acme/members/${b.userId}`).send({ role: 'MEMBER' }),
      b.agent.patch(`/api/orgs/acme/members/${a.userId}`).send({ role: 'MEMBER' }),
    ]);

    // One of the two loses its OWNER role (and its permission) first; the other request then
    // fails either with LAST_OWNER (lock waited) or FORBIDDEN (role already gone).
    const statuses = [ra.status, rb.status].sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    expect(await db.membership.count({ where: { organizationId: ws.id, role: 'OWNER' } })).toBe(1);
  });
});
