import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256 } from '../../lib/crypto';
import { db, makeApp, PASSWORD, resetDb, signUp } from '../../test/db';
import { DEMO_PASSWORD } from './demo';

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const app = makeApp();

function sessionCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('orbit_session='));
  if (!cookie) throw new Error('no session cookie set');
  return cookie;
}

describe('POST /api/auth/register', () => {
  it('creates the user, signs them in with an httpOnly cookie, and stores only hashes', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'Ada@Example.com', password: PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      user: { id: expect.any(String), name: 'Ada', email: 'ada@example.com' },
    });

    const cookie = sessionCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const user = await db.user.findUniqueOrThrow({ where: { email: 'ada@example.com' } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.passwordHash).not.toContain(PASSWORD);

    // The token in the cookie is never stored — only its SHA-256.
    const token = decodeURIComponent(cookie.split(';')[0]!.split('=')[1]!);
    const session = await db.session.findFirstOrThrow({ where: { userId: user.id } });
    expect(session.tokenHash).toBe(sha256(token));
    expect(session.tokenHash).not.toBe(token);
  });

  it('rejects a duplicate email regardless of case', async () => {
    await signUp(app, 'dup@example.com');
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Other', email: 'DUP@example.com', password: PASSWORD });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('returns field-level validation errors', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: '', email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password']));
  });

  it('rejects form-encoded bodies (CSRF defense: JSON only)', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .type('form')
      .send({ name: 'Ada', email: 'ada@example.com', password: PASSWORD });
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await signUp(app, 'user@example.com');
  });

  it('signs in with correct credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'USER@example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toBeTruthy();
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'wrong password!!' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.message).toBe(wrongPassword.body.error.message);
    expect(wrongPassword.headers['set-cookie']).toBeUndefined();
  });

  it('is rate limited per client', async () => {
    const limited = makeApp({ authRateLimit: { windowMs: 60_000, max: 3 } });
    const attempt = () =>
      request(limited)
        .post('/api/auth/login')
        .send({ email: 'user@example.com', password: 'nope' });
    for (let i = 0; i < 3; i++) expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('sessions', () => {
  it('GET /api/auth/me returns the user and their workspaces', async () => {
    const { agent } = await signUp(app, 'me@example.com', 'Me');
    await agent.post('/api/orgs').send({ name: 'Acme', slug: 'acme' });

    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      user: { id: expect.any(String), name: 'Me', email: 'me@example.com' },
      workspaces: [{ id: expect.any(String), name: 'Acme', slug: 'acme', role: 'OWNER' }],
    });
  });

  it('GET /api/auth/me without a session is 401', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('a forged cookie is rejected', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'orbit_session=made-up-token');
    expect(res.status).toBe(401);
  });

  it('logout deletes the session server-side, so a copied cookie stops working', async () => {
    const registered = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Out', email: 'out@example.com', password: PASSWORD });
    // Simulate an attacker who copied the cookie value before the user logged out.
    const stolenCookie = sessionCookie(registered).split(';')[0]!;
    expect((await request(app).get('/api/auth/me').set('Cookie', stolenCookie)).status).toBe(200);

    const logout = await request(app).post('/api/auth/logout').set('Cookie', stolenCookie);
    expect(logout.status).toBe(204);
    expect(await db.session.count()).toBe(0);

    const replay = await request(app).get('/api/auth/me').set('Cookie', stolenCookie);
    expect(replay.status).toBe(401);
  });

  it('expired sessions are rejected and removed', async () => {
    const { agent, userId } = await signUp(app, 'old@example.com');
    await db.session.updateMany({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect(await db.session.count({ where: { userId } })).toBe(0);
  });
});

describe('GET /api/auth/demo', () => {
  const demoApp = makeApp({ showDemoAccounts: true });

  it('returns nothing unless the server is configured to show demo accounts', async () => {
    await signUp(app, 'olivia@acme.test', 'Olivia Owner');
    const res = await request(app).get('/api/auth/demo');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ demo: null });
  });

  it('returns nothing before the demo data is seeded', async () => {
    await signUp(app, 'someone@example.com');
    expect((await request(demoApp).get('/api/auth/demo')).body).toEqual({ demo: null });
  });

  it('lists only the demo accounts that exist, in a fixed order, without signing in', async () => {
    await signUp(app, 'vera@acme.test', 'Vera Viewer');
    await signUp(app, 'olivia@acme.test', 'Olivia Owner');
    await signUp(app, 'ada@example.com', 'Ada');
    const res = await request(demoApp).get('/api/auth/demo');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      demo: {
        password: DEMO_PASSWORD,
        accounts: [
          { email: 'olivia@acme.test', name: 'Olivia Owner', about: expect.any(String) },
          { email: 'vera@acme.test', name: 'Vera Viewer', about: expect.any(String) },
        ],
      },
    });
  });
});
