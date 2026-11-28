import type { RequestHandler } from 'express';
import { can, slugSchema, type Permission } from '@orbit/shared';
import type { Db } from '../lib/db';
import { getAuth, getWorkspace } from '../lib/context';
import { AppError, forbidden } from '../lib/errors';

const workspaceNotFound = () => new AppError(404, 'NOT_FOUND', 'Workspace not found');

/**
 * Resolves `:orgSlug` to a workspace **through the caller's membership**.
 *
 * The query is "the membership of THIS user in the org with THIS slug". If the org doesn't
 * exist, or exists but the user isn't a member, the result is the same: 404. A non-member
 * therefore cannot even learn whether a workspace exists (ADR-0006).
 */
export function loadWorkspace(db: Db): RequestHandler {
  return async (req, _res, next) => {
    const { userId } = getAuth(req);
    const slug = slugSchema.safeParse(req.params.orgSlug);
    if (!slug.success) return next(workspaceNotFound());

    const membership = await db.membership.findFirst({
      where: { userId, organization: { slug: slug.data } },
      select: { role: true, organizationId: true },
    });
    if (!membership) return next(workspaceNotFound());

    req.workspace = {
      organizationId: membership.organizationId,
      slug: slug.data,
      userId,
      role: membership.role,
    };
    next();
  };
}

/** Checks the caller's role against the shared permission matrix. 403 if not allowed. */
export function requirePermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    next(can(getWorkspace(req).role, permission) ? undefined : forbidden());
  };
}
