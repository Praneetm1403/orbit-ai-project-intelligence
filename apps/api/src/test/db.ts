import request from 'supertest';
import type { Config } from '../config/env';
import { createApp } from '../app';
import { loadConfig } from '../config/env';
import { createDb } from '../lib/db';
import type { LlmProvider } from '../modules/ai/provider';
import { testConfig, testLogger } from './helpers';

/**
 * Shared setup for integration tests (*.int.test.ts). One Prisma client per test file.
 * Guard: refuse to run against any database whose name doesn't contain "test".
 */
const { databaseUrl } = loadConfig();
if (!new URL(databaseUrl).pathname.includes('test')) {
  throw new Error('Integration tests must run against a database whose name contains "test"');
}

export const db = createDb(databaseUrl);

export async function resetDb(): Promise<void> {
  // CASCADE also clears every table that references these (sessions, memberships, ...).
  await db.$executeRaw`TRUNCATE users, organizations RESTART IDENTITY CASCADE`;
}

export function makeApp(overrides: Partial<Config> = {}, aiProvider?: LlmProvider | null) {
  return createApp({ config: testConfig(overrides), db, logger: testLogger, aiProvider });
}

export const PASSWORD = 'correct horse battery staple';

/**
 * Registers a user and returns a supertest *agent*: it stores cookies like a browser,
 * so later requests through it are authenticated as that user.
 */
export async function signUp(app: ReturnType<typeof makeApp>, email: string, name = 'Test User') {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ name, email, password: PASSWORD });
  if (res.status !== 201)
    throw new Error(`signUp failed: ${res.status} ${JSON.stringify(res.body)}`);
  const body = res.body as { user: { id: string } };
  return { agent, userId: body.user.id };
}

/** Creates a workspace as `agent` (who becomes OWNER) and returns its slug and invite code. */
export async function createWorkspace(agent: ReturnType<typeof request.agent>, slug: string) {
  const res = await agent.post('/api/orgs').send({ name: `Workspace ${slug}`, slug });
  if (res.status !== 201) throw new Error(`createWorkspace failed: ${res.status}`);
  const detail = await agent.get(`/api/orgs/${slug}`);
  const body = detail.body as { workspace: { id: string; inviteCode: string } };
  return { slug, id: body.workspace.id, inviteCode: body.workspace.inviteCode };
}

type Agent = ReturnType<typeof request.agent>;

/** Signs up a new user, joins `ws`, and (if needed) has the owner set their role. */
export async function addMember(
  app: ReturnType<typeof makeApp>,
  owner: Agent,
  ws: { slug: string; inviteCode: string },
  email: string,
  role: 'OWNER' | 'MEMBER' | 'VIEWER' = 'MEMBER',
) {
  const user = await signUp(app, email, email.split('@')[0]);
  const joined = await user.agent.post('/api/orgs/join').send({ inviteCode: ws.inviteCode });
  if (joined.status !== 200) throw new Error(`join failed: ${joined.status}`);
  if (role !== 'MEMBER') {
    const res = await owner.patch(`/api/orgs/${ws.slug}/members/${user.userId}`).send({ role });
    if (res.status !== 200) throw new Error(`role change failed: ${res.status}`);
  }
  return user;
}

/** Creates a project in `slug` and returns its id. */
export async function createProject(agent: Agent, slug: string, name = 'Launch') {
  const res = await agent.post(`/api/orgs/${slug}/projects`).send({ name });
  if (res.status !== 201) throw new Error(`createProject failed: ${res.status}`);
  return (res.body as { project: { id: string } }).project.id;
}
