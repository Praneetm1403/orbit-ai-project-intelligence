import type { Request } from 'express';
import type { Role } from '@orbit/shared';
import { AppError, unauthenticated } from './errors';

/** Who is making the request. Set by the `authenticate` middleware from the session cookie. */
export type AuthContext = {
  userId: string;
  sessionId: string;
};

/**
 * Which workspace the request is about, and the caller's role in it.
 * Set by `loadWorkspace` from the URL slug **and the caller's own membership row**,
 * so the organization id and role always come from the database, never from the client.
 */
export type WorkspaceContext = {
  organizationId: string;
  slug: string;
  userId: string;
  role: Role;
};

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
    workspace?: WorkspaceContext;
  }
}

/** Use in handlers behind `requireAuth`. Throws (→ 401) rather than returning undefined. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}

/** Use in handlers behind `loadWorkspace`. A missing context is a wiring bug, hence 500. */
export function getWorkspace(req: Request): WorkspaceContext {
  if (!req.workspace) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Workspace context missing');
  }
  return req.workspace;
}
