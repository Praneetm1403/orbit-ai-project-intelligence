import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkspace, db, makeApp, resetDb, signUp } from '../../test/db';

/**
 * Two organizations, two users. Alice owns "alpha", Bob owns "bravo".
 * Every workspace-scoped endpoint must treat Bob's workspace as if it doesn't exist for
 * Alice — for reads AND writes — and give exactly the same response as a slug that truly
 * doesn't exist, so Alice can't even probe which workspaces exist.
 */
beforeEach(resetDb);
afterAll(() => db.$disconnect());

const app = makeApp();

async function twoTenants() {
  const alice = await signUp(app, 'alice@example.com', 'Alice');
  const bob = await signUp(app, 'bob@example.com', 'Bob');
  await createWorkspace(alice.agent, 'alpha');
  const bravo = await createWorkspace(bob.agent, 'bravo');
  return { alice, bob, bravo };
}

describe('cross-tenant access', () => {
  it('Alice gets 404 on every endpoint of Bob’s workspace', async () => {
    const { alice, bob } = await twoTenants();
    const attempts = [
      alice.agent.get('/api/orgs/bravo'),
      alice.agent.get('/api/orgs/bravo/members'),
      alice.agent.post('/api/orgs/bravo/invite-code'),
      alice.agent.patch(`/api/orgs/bravo/members/${bob.userId}`).send({ role: 'VIEWER' }),
      alice.agent.delete(`/api/orgs/bravo/members/${bob.userId}`),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });

  it('nothing in Bob’s workspace changed after Alice’s attempts', async () => {
    const { alice, bob, bravo } = await twoTenants();
    await alice.agent.patch(`/api/orgs/bravo/members/${bob.userId}`).send({ role: 'VIEWER' });
    await alice.agent.delete(`/api/orgs/bravo/members/${bob.userId}`);
    await alice.agent.post('/api/orgs/bravo/invite-code');

    const members = await db.membership.findMany({ where: { organizationId: bravo.id } });
    expect(members).toEqual([expect.objectContaining({ userId: bob.userId, role: 'OWNER' })]);
    const org = await db.organization.findUniqueOrThrow({ where: { id: bravo.id } });
    expect(org.inviteCode).toBe(bravo.inviteCode);
  });

  it('an existing-but-forbidden workspace looks identical to a non-existent one', async () => {
    const { alice } = await twoTenants();
    const forbidden = await alice.agent.get('/api/orgs/bravo');
    const missing = await alice.agent.get('/api/orgs/does-not-exist');
    expect(forbidden.status).toBe(missing.status);
    expect(forbidden.body.error.code).toBe(missing.body.error.code);
    expect(forbidden.body.error.message).toBe(missing.body.error.message);
  });

  it('Alice cannot act on Bob through her own workspace’s URL', async () => {
    // Bob's user id is real, but he isn't in "alpha": the target lookup is scoped to alpha.
    const { alice, bob } = await twoTenants();
    const res = await alice.agent
      .patch(`/api/orgs/alpha/members/${bob.userId}`)
      .send({ role: 'VIEWER' });
    expect(res.status).toBe(404);
    expect((await bob.agent.get('/api/orgs/bravo')).body.workspace.role).toBe('OWNER');
  });

  it('Alice’s /me lists only her own workspaces', async () => {
    const { alice } = await twoTenants();
    const me = await alice.agent.get('/api/auth/me');
    expect((me.body.workspaces as { slug: string }[]).map((w) => w.slug)).toEqual(['alpha']);
  });

  it('anonymous requests to workspace routes are 401, not 404', async () => {
    await twoTenants();
    const res = await request(app).get('/api/orgs/bravo');
    expect(res.status).toBe(401);
  });
});
