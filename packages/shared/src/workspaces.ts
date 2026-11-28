import { z } from 'zod';
import { roleSchema } from './permissions';

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{3,40}$/, 'Use 3–40 lower-case letters, numbers or hyphens');

export const createWorkspaceRequestSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  slug: slugSchema,
});
export type CreateWorkspaceRequest = z.infer<typeof createWorkspaceRequestSchema>;

export const joinWorkspaceRequestSchema = z.object({
  inviteCode: z.string().trim().min(1, 'Invite code is required').max(100),
});
export type JoinWorkspaceRequest = z.infer<typeof joinWorkspaceRequestSchema>;

export const workspaceDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  role: roleSchema,
  /** Only present for roles with the `invite.view` permission. */
  inviteCode: z.string().optional(),
});
export type WorkspaceDetail = z.infer<typeof workspaceDetailSchema>;

export const memberSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: roleSchema,
  joinedAt: z.string(),
});
export type Member = z.infer<typeof memberSchema>;

export const membersResponseSchema = z.object({ members: z.array(memberSchema) });
export type MembersResponse = z.infer<typeof membersResponseSchema>;

export const updateMemberRoleRequestSchema = z.object({ role: roleSchema });
export type UpdateMemberRoleRequest = z.infer<typeof updateMemberRoleRequestSchema>;
