import {
  can,
  type ActivityEventType,
  type CreateWorkspaceRequest,
  type Member,
  type Role,
  type WorkspaceDetail,
  type WorkspaceSummary,
} from '@orbit/shared';
import type { Db, Tx } from '../../lib/db';
import { isUniqueViolation } from '../../lib/db';
import { generateToken } from '../../lib/crypto';
import type { WorkspaceContext } from '../../lib/context';
import { AppError, forbidden } from '../../lib/errors';

/** 128-bit random invite codes: unguessable, and joining is rate-limited on top. */
const newInviteCode = () => generateToken(16);

const memberNotFound = () => new AppError(404, 'NOT_FOUND', 'Member not found');
const lastOwner = () =>
  new AppError(
    409,
    'LAST_OWNER',
    'A workspace must keep at least one owner. Promote someone first.',
  );

/**
 * Locks the organization row until the transaction ends.
 *
 * Why: "is there another owner?" followed by "demote this owner" is a check-then-act race.
 * If two owners demote each other at the same moment, both checks can see two owners and
 * both updates succeed, leaving zero owners. Taking this lock first makes concurrent
 * membership changes in the same workspace run one after another, so the second one sees
 * the first one's result.
 *
 * Why NO KEY UPDATE and not UPDATE: inserting any row that references the workspace (every
 * activity event does) makes PostgreSQL take a KEY SHARE lock on the workspace row, to check
 * the foreign key. FOR UPDATE blocks that; FOR NO KEY UPDATE doesn't, but still blocks other
 * membership changes. With FOR UPDATE, removing a member deadlocked with an assignment in
 * flight: the removal waited for the assignment's lock on the membership, while the
 * assignment, writing its activity event, waited for the removal's lock on the workspace.
 * (Found by CI; reproduced by "a removal never deadlocks…" in tasks.int.test.ts.)
 */
async function lockOrganization(tx: Tx, organizationId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR NO KEY UPDATE`;
}

async function countOwners(tx: Tx, organizationId: string): Promise<number> {
  return tx.membership.count({ where: { organizationId, role: 'OWNER' } });
}

/** A removed member's tasks become unassigned, each with a history entry saying why. */
async function unassignTasks(tx: Tx, ctx: WorkspaceContext, userId: string): Promise<void> {
  const where = { organizationId: ctx.organizationId, assigneeId: userId };
  const tasks = await tx.task.findMany({
    where,
    select: { id: true, projectId: true, title: true },
  });
  if (tasks.length === 0) return;
  // Bumping the version makes any editor still holding the old version reload first.
  await tx.task.updateMany({ where, data: { assigneeId: null, version: { increment: 1 } } });
  await tx.activityEvent.createMany({
    data: tasks.map((t) => ({
      organizationId: ctx.organizationId,
      projectId: t.projectId,
      actorId: ctx.userId,
      eventType: 'task.unassigned' satisfies ActivityEventType,
      entityType: 'task',
      entityId: t.id,
      metadata: {
        title: t.title,
        reason: 'member_removed',
        changes: { assigneeId: [userId, null] },
      },
    })),
  });
}

export function createOrgsService(db: Db) {
  return {
    async create(userId: string, input: CreateWorkspaceRequest): Promise<WorkspaceSummary> {
      try {
        // Org and the creator's OWNER membership succeed or fail together.
        return await db.$transaction(async (tx) => {
          const org = await tx.organization.create({
            data: { name: input.name, slug: input.slug, inviteCode: newInviteCode() },
          });
          await tx.membership.create({
            data: { organizationId: org.id, userId, role: 'OWNER' },
          });
          return { id: org.id, name: org.name, slug: org.slug, role: 'OWNER' as const };
        });
      } catch (err) {
        if (isUniqueViolation(err, 'slug')) {
          throw new AppError(409, 'SLUG_TAKEN', 'That workspace URL is already taken');
        }
        throw err;
      }
    },

    async join(userId: string, inviteCode: string): Promise<WorkspaceSummary> {
      const org = await db.organization.findUnique({ where: { inviteCode } });
      if (!org) {
        throw new AppError(
          404,
          'INVALID_INVITE_CODE',
          'This invite code is invalid or has been replaced',
        );
      }
      try {
        await db.membership.create({ data: { organizationId: org.id, userId, role: 'MEMBER' } });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppError(409, 'ALREADY_MEMBER', 'You are already a member of this workspace');
        }
        throw err;
      }
      return { id: org.id, name: org.name, slug: org.slug, role: 'MEMBER' };
    },

    async get(ctx: WorkspaceContext): Promise<WorkspaceDetail> {
      const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.organizationId } });
      return {
        id: org.id,
        name: org.name,
        slug: org.slug,
        role: ctx.role,
        // The invite code is a secret that grants access: only roles allowed to see it get it.
        ...(can(ctx.role, 'invite.view') ? { inviteCode: org.inviteCode } : {}),
      };
    },

    /** Replacing the code immediately invalidates the old one. */
    async regenerateInviteCode(ctx: WorkspaceContext): Promise<{ inviteCode: string }> {
      const org = await db.organization.update({
        where: { id: ctx.organizationId },
        data: { inviteCode: newInviteCode() },
      });
      return { inviteCode: org.inviteCode };
    },

    async listMembers(ctx: WorkspaceContext): Promise<Member[]> {
      // Bounded: workspaces are small teams. Revisit with cursor pagination if that changes.
      const rows = await db.membership.findMany({
        where: { organizationId: ctx.organizationId },
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'asc' },
        take: 500,
      });
      return rows.map((m) => ({
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        role: m.role,
        joinedAt: m.createdAt.toISOString(),
      }));
    },

    async updateRole(ctx: WorkspaceContext, targetUserId: string, role: Role): Promise<Member> {
      return db.$transaction(async (tx) => {
        await lockOrganization(tx, ctx.organizationId);
        const target = await tx.membership.findUnique({
          where: {
            organizationId_userId: { organizationId: ctx.organizationId, userId: targetUserId },
          },
        });
        if (!target) throw memberNotFound();
        if (
          target.role === 'OWNER' &&
          role !== 'OWNER' &&
          (await countOwners(tx, ctx.organizationId)) <= 1
        ) {
          throw lastOwner();
        }
        const updated = await tx.membership.update({
          where: { id: target.id },
          data: { role },
          include: { user: { select: { id: true, name: true, email: true } } },
        });
        return {
          userId: updated.user.id,
          name: updated.user.name,
          email: updated.user.email,
          role: updated.role,
          joinedAt: updated.createdAt.toISOString(),
        };
      });
    },

    /** Owners can remove anyone; everyone can remove themselves (leave). */
    async removeMember(ctx: WorkspaceContext, targetUserId: string): Promise<void> {
      const isSelf = targetUserId === ctx.userId;
      if (!isSelf && !can(ctx.role, 'members.manage')) throw forbidden();

      await db.$transaction(async (tx) => {
        await lockOrganization(tx, ctx.organizationId);
        const target = await tx.membership.findUnique({
          where: {
            organizationId_userId: { organizationId: ctx.organizationId, userId: targetUserId },
          },
        });
        if (!target) throw memberNotFound();
        if (target.role === 'OWNER' && (await countOwners(tx, ctx.organizationId)) <= 1) {
          throw lastOwner();
        }
        // Order matters. Deleting the membership first takes an exclusive lock on that row,
        // so it waits for any transaction currently assigning a task to this person (those
        // hold a SHARE lock on it, see tasks.service.ts). Once it proceeds, the unassign
        // below sees their committed assignment, and any later attempt finds no membership.
        await tx.membership.delete({ where: { id: target.id } });
        await unassignTasks(tx, ctx, targetUserId);
      });
    },
  };
}

export type OrgsService = ReturnType<typeof createOrgsService>;
