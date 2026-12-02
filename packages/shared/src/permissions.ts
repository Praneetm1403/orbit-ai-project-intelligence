import { z } from 'zod';

export const ROLES = ['OWNER', 'MEMBER', 'VIEWER'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

/**
 * The permission matrix from docs/architecture.md §6, as data.
 *
 * The API uses it to ENFORCE access; the web app uses the same table only to decide which
 * buttons to show. Hiding a button is a convenience — the server check is the security.
 * Keeping one table means the two can never disagree.
 */
const MATRIX = {
  'workspace.read': ['OWNER', 'MEMBER', 'VIEWER'],
  'members.manage': ['OWNER'],
  'invite.view': ['OWNER'],
  'invite.regenerate': ['OWNER'],
  'project.write': ['OWNER', 'MEMBER'],
  'project.delete': ['OWNER'],
  'plan.generate': ['OWNER', 'MEMBER'],
  'risk.explain': ['OWNER', 'MEMBER'],
  'proposal.create': ['OWNER', 'MEMBER'],
  'proposal.decide': ['OWNER'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof MATRIX;

export function can(role: Role, permission: Permission): boolean {
  return (MATRIX[permission] as readonly Role[]).includes(role);
}

export const PERMISSIONS = Object.keys(MATRIX) as Permission[];
