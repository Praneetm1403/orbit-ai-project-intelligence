/*
 * Demo data (docs/database.md §5). Run with:  npm run db:seed          (keeps existing demo data)
 *                                             npm run db:seed -- --reset  (replaces it)
 *
 * Creates two workspaces through the app's own services, so every row passes the same
 * validation as a real request and the activity log tells the story:
 *
 *   "Acme Learning (demo)"  owner, member and viewer accounts; a launch project that is
 *                            running late (with a critical path, a blocked task, an overdue
 *                            task and a missing estimate) and a second project on track.
 *   "Globex (demo)"         a separate workspace, to show tenant isolation.
 *
 * Dates are relative to today, so the demo always looks current. Only the demo workspaces and
 * demo accounts (emails ending in @acme.test / @globex.test) are ever touched.
 */
import { createTaskRequestSchema, type CreateTaskRequest, type Role } from '@orbit/shared';
import { loadConfig } from '../src/config/env';
import type { WorkspaceContext } from '../src/lib/context';
import { createDb } from '../src/lib/db';
import { createAuthService } from '../src/modules/auth/auth.service';
import { DEMO_PASSWORD } from '../src/modules/auth/demo';
import { createDependenciesService } from '../src/modules/dependencies/dependencies.service';
import { createOrgsService } from '../src/modules/orgs/orgs.service';
import { createProjectsService } from '../src/modules/projects/projects.service';
import { createTasksService } from '../src/modules/tasks/tasks.service';

const PASSWORD = process.env.SEED_PASSWORD ?? DEMO_PASSWORD;
const DEMO_SLUGS = ['acme-demo', 'globex-demo'];
const DEMO_EMAIL = /@(acme|globex)\.test$/;

const config = loadConfig();
const db = createDb(config.databaseUrl);
const auth = createAuthService(db, config);
const orgs = createOrgsService(db);
const projects = createProjectsService(db);
const tasks = createTasksService(db);
const dependencies = createDependenciesService(db);

/** A CLI script: writes to stdout directly (the app itself logs through pino). */
const say = (text: string) =>
  process.stdout.write(`${text}
`);

const DAY = 86_400_000;
const today = Date.parse(new Date().toISOString().slice(0, 10));
const day = (offset: number) => new Date(today + offset * DAY).toISOString().slice(0, 10);

type TaskSpec = Partial<Omit<CreateTaskRequest, 'assigneeId'>> & {
  title: string;
  after?: string[];
  assignee?: 'owner' | 'member';
  done?: boolean;
};

async function user(name: string, email: string) {
  const { user } = await auth.register({ name, email, password: PASSWORD });
  return user.id;
}

async function workspace(ownerId: string, name: string, slug: string) {
  const ws = await orgs.create(ownerId, { name, slug });
  const ctx: WorkspaceContext = {
    organizationId: ws.id,
    slug,
    userId: ownerId,
    role: 'OWNER',
  };
  return ctx;
}

async function addMember(ctx: WorkspaceContext, userId: string, role: Role) {
  await db.membership.create({ data: { organizationId: ctx.organizationId, userId, role } });
}

/** Creates a project, its tasks (in order) and their links; returns task ids by title. */
async function project(
  ctx: WorkspaceContext,
  people: { owner: string; member?: string },
  fields: {
    name: string;
    description: string;
    startDate: string;
    targetDate: string;
    status: 'ACTIVE' | 'PLANNING';
  },
  specs: TaskSpec[],
) {
  const p = await projects.create(ctx, { ...fields });
  const ids = new Map<string, string>();
  for (const spec of specs) {
    const { after, assignee, done, ...rest } = spec;
    void after; // links are created below, once every task exists
    const input = createTaskRequestSchema.parse({
      ...rest,
      assigneeId: assignee ? (people[assignee] ?? null) : null,
    });
    const task = await tasks.create(ctx, p.id, input);
    ids.set(spec.title, task.id);
    if (done) await tasks.update(ctx, p.id, task.id, { version: task.version, status: 'DONE' });
  }
  for (const spec of specs) {
    for (const before of spec.after ?? []) {
      const predecessorId = ids.get(before);
      const successorId = ids.get(spec.title);
      if (!predecessorId || !successorId) throw new Error(`Unknown task in link: ${before}`);
      await dependencies.create(ctx, p.id, { predecessorId, successorId });
    }
  }
  return p;
}

async function removeDemoData() {
  // Deleting a workspace cascades its projects, tasks, links, memberships, drafts and AI log.
  await db.organization.deleteMany({ where: { slug: { in: DEMO_SLUGS } } });
  const users = await db.user.findMany({ select: { id: true, email: true } });
  const demoIds = users.filter((u) => DEMO_EMAIL.test(u.email)).map((u) => u.id);
  // Demo users may still own data elsewhere only if someone used them outside the demo.
  await db.user.deleteMany({ where: { id: { in: demoIds } } });
}

async function main() {
  if (config.nodeEnv === 'production' && !process.argv.includes('--allow-production')) {
    throw new Error('Refusing to seed a production database without --allow-production.');
  }
  const existing = await db.organization.count({ where: { slug: { in: DEMO_SLUGS } } });
  if (existing > 0) {
    if (!process.argv.includes('--reset')) {
      say('Demo data already exists. Run with --reset to replace it.');
      return;
    }
    await removeDemoData();
    say('Removed the previous demo data.');
  }

  // --- Acme Learning (demo) -------------------------------------------------------------
  const owner = await user('Olivia Owner', 'olivia@acme.test');
  const member = await user('Max Member', 'max@acme.test');
  const viewer = await user('Vera Viewer', 'vera@acme.test');
  const acme = await workspace(owner, 'Acme Learning (demo)', 'acme-demo');
  await addMember(acme, member, 'MEMBER');
  await addMember(acme, viewer, 'VIEWER');
  const people = { owner, member };

  // Running late: Payments (18 days) pushes billing, Release testing and the launch past their dates.
  await project(
    acme,
    people,
    {
      name: 'Subscription platform launch',
      description:
        'Launch paid subscriptions for the learning platform: accounts, payments, billing rules and a new marketing site.',
      status: 'ACTIVE',
      startDate: day(-12),
      targetDate: day(21),
    },
    [
      {
        title: 'Product requirements',
        estimatedDays: 3,
        priority: 'HIGH',
        assignee: 'owner',
        done: true,
      },
      {
        title: 'Authentication API',
        estimatedDays: 5,
        priority: 'HIGH',
        assignee: 'member',
        done: true,
        after: ['Product requirements'],
      },
      {
        title: 'Payments integration',
        description: 'Card payments, receipts and refunds through the payment provider.',
        status: 'IN_PROGRESS',
        estimatedDays: 18,
        startDate: day(-3),
        dueDate: day(10),
        priority: 'URGENT',
        assignee: 'member',
        after: ['Authentication API'],
      },
      {
        title: 'Subscription billing rules',
        estimatedDays: 4,
        dueDate: day(14),
        priority: 'HIGH',
        after: ['Payments integration'],
      },
      {
        title: 'Mobile-friendly checkout',
        estimatedDays: 4,
        priority: 'MEDIUM',
        after: ['Payments integration'],
      },
      {
        title: 'Security review',
        estimatedDays: 3,
        priority: 'HIGH',
        assignee: 'owner',
        after: ['Authentication API', 'Payments integration'],
      },
      {
        title: 'Content CMS',
        status: 'IN_PROGRESS',
        estimatedDays: 5,
        startDate: day(-4),
        dueDate: day(2),
        priority: 'MEDIUM',
        assignee: 'owner',
        after: ['Product requirements'],
      },
      {
        title: 'Marketing site',
        estimatedDays: 6,
        dueDate: day(18),
        priority: 'MEDIUM',
        after: ['Content CMS'],
      },
      { title: 'Launch blog post', priority: 'LOW', after: ['Content CMS'] }, // no estimate: uncertainty
      {
        title: 'Email notifications',
        status: 'BLOCKED',
        blockedReason: 'Waiting for the email provider to approve our sending domain.',
        estimatedDays: 3,
        priority: 'MEDIUM',
        after: ['Authentication API'],
      },
      {
        title: 'Analytics events plan',
        estimatedDays: 2,
        dueDate: day(-2),
        priority: 'LOW',
        assignee: 'member',
      }, // overdue
      {
        title: 'Support playbook',
        estimatedDays: 2,
        priority: 'LOW',
        after: ['Product requirements'],
      },
      {
        title: 'Release testing',
        estimatedDays: 4,
        dueDate: day(20),
        priority: 'HIGH',
        after: [
          'Subscription billing rules',
          'Mobile-friendly checkout',
          'Security review',
          'Email notifications',
        ],
      },
      {
        title: 'Production launch',
        isMilestone: true,
        dueDate: day(21),
        priority: 'URGENT',
        after: ['Release testing', 'Support playbook', 'Marketing site'],
      },
      {
        title: 'Launch announcement',
        estimatedDays: 1,
        priority: 'LOW',
        after: ['Production launch', 'Launch blog post'],
      },
    ],
  );

  // On track, for contrast.
  await project(
    acme,
    people,
    {
      name: 'Customer onboarding revamp',
      description: 'A shorter, friendlier first week for new customers.',
      status: 'PLANNING',
      startDate: day(0),
      targetDate: day(30),
    },
    [
      {
        title: 'Interview five new customers',
        estimatedDays: 4,
        priority: 'HIGH',
        assignee: 'owner',
      },
      {
        title: 'Map the current onboarding',
        estimatedDays: 2,
        priority: 'MEDIUM',
        after: ['Interview five new customers'],
      },
      {
        title: 'Design the welcome flow',
        estimatedDays: 5,
        priority: 'HIGH',
        assignee: 'member',
        after: ['Map the current onboarding'],
      },
      {
        title: 'Write the welcome emails',
        estimatedDays: 3,
        priority: 'MEDIUM',
        after: ['Map the current onboarding'],
      },
      {
        title: 'New onboarding live',
        isMilestone: true,
        dueDate: day(25),
        priority: 'HIGH',
        after: ['Design the welcome flow', 'Write the welcome emails'],
      },
    ],
  );

  // --- Globex (demo): a separate tenant ---------------------------------------------------
  const gus = await user('Gus Globex', 'gus@globex.test');
  const globex = await workspace(gus, 'Globex (demo)', 'globex-demo');
  await project(
    globex,
    { owner: gus },
    {
      name: 'Warehouse system upgrade',
      description: 'Globex’s own project: Acme’s accounts can’t see it.',
      status: 'ACTIVE',
      startDate: day(-5),
      targetDate: day(20),
    },
    [
      {
        title: 'Choose the new scanners',
        estimatedDays: 3,
        priority: 'MEDIUM',
        done: true,
        assignee: 'owner',
      },
      {
        title: 'Install scanners',
        estimatedDays: 5,
        priority: 'HIGH',
        after: ['Choose the new scanners'],
      },
      {
        title: 'Train warehouse staff',
        estimatedDays: 2,
        priority: 'MEDIUM',
        after: ['Install scanners'],
      },
      {
        title: 'Go live',
        isMilestone: true,
        dueDate: day(20),
        priority: 'HIGH',
        after: ['Train warehouse staff'],
      },
    ],
  );

  say(`Demo data created. Sign in with any of these (password: ${PASSWORD === DEMO_PASSWORD ? DEMO_PASSWORD : 'from SEED_PASSWORD'}):
  olivia@acme.test   Owner of "Acme Learning (demo)"
  max@acme.test      Member
  vera@acme.test     Viewer (read-only)
  gus@globex.test    Owner of "Globex (demo)", a separate workspace`);
}

main()
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}
`);
    process.exitCode = 1;
  })
  .finally(() => void db.$disconnect());
