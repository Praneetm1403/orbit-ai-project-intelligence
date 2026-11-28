import request from 'supertest';
import { Prisma } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { loadConfig } from './config/env';
import { createDb } from './lib/db';
import { testLogger } from './test/helpers';

/**
 * Integration tests: real PostgreSQL with migrations applied (see `npm run test:int`).
 * They prove the migration produced the constraints docs/database.md promises.
 */
const config = loadConfig();
if (!config.databaseUrl.includes('test')) {
  // Guard against wiping a development database by pointing tests at the wrong URL.
  throw new Error('Integration tests must run against a database whose name contains "test"');
}
const db = createDb(config.databaseUrl);

beforeEach(async () => {
  // CASCADE clears dependent tables (sessions, memberships) too.
  await db.$executeRaw`TRUNCATE users, organizations RESTART IDENTITY CASCADE`;
});

afterAll(async () => {
  await db.$disconnect();
});

const isUniqueViolation = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

describe('GET /api/health/ready against a real database', () => {
  it('reports the database as ok', async () => {
    const res = await request(createApp({ db, logger: testLogger })).get('/api/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', checks: { database: 'ok' } });
  });
});

describe('identity schema constraints', () => {
  const user = (email: string) => ({ name: 'Test User', email, passwordHash: 'not-a-real-hash' });

  it('generates UUID primary keys in the database', async () => {
    const created = await db.user.create({ data: user('a@example.com') });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects two users with the same email', async () => {
    await db.user.create({ data: user('dup@example.com') });
    await expect(db.user.create({ data: user('dup@example.com') })).rejects.toSatisfy(
      isUniqueViolation,
    );
  });

  it('allows only one membership per user per organization', async () => {
    const u = await db.user.create({ data: user('member@example.com') });
    const org = await db.organization.create({
      data: { name: 'Acme', slug: 'acme', inviteCode: 'code-1' },
    });
    await db.membership.create({ data: { userId: u.id, organizationId: org.id, role: 'OWNER' } });
    await expect(
      db.membership.create({ data: { userId: u.id, organizationId: org.id, role: 'MEMBER' } }),
    ).rejects.toSatisfy(isUniqueViolation);
  });

  it('rejects duplicate organization slugs', async () => {
    await db.organization.create({ data: { name: 'A', slug: 'same', inviteCode: 'c1' } });
    await expect(
      db.organization.create({ data: { name: 'B', slug: 'same', inviteCode: 'c2' } }),
    ).rejects.toSatisfy(isUniqueViolation);
  });

  it('rejects an email that is not lower-cased (CHECK constraint)', async () => {
    await expect(db.user.create({ data: user('Mixed@Example.com') })).rejects.toThrow(
      /users_email_lowercase/,
    );
  });

  it('rejects a slug that is not URL-safe (CHECK constraint)', async () => {
    await expect(
      db.organization.create({ data: { name: 'X', slug: 'Has Spaces', inviteCode: 'c3' } }),
    ).rejects.toThrow(/organizations_slug_format/);
  });

  it('deletes sessions and memberships when their user is deleted', async () => {
    const u = await db.user.create({ data: user('gone@example.com') });
    const org = await db.organization.create({
      data: { name: 'Acme', slug: 'acme', inviteCode: 'code-2' },
    });
    await db.membership.create({ data: { userId: u.id, organizationId: org.id, role: 'OWNER' } });
    await db.session.create({
      data: { userId: u.id, tokenHash: 'hash', expiresAt: new Date(Date.now() + 60_000) },
    });

    await db.user.delete({ where: { id: u.id } });

    expect(await db.membership.count()).toBe(0);
    expect(await db.session.count()).toBe(0);
    expect(await db.organization.count()).toBe(1); // the org itself is not deleted
  });
});
