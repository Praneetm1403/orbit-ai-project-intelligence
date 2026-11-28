import { describe, expect, it } from 'vitest';
import { can, PERMISSIONS, ROLES } from './permissions';

describe('permission matrix', () => {
  it('only OWNER can manage members, see/regenerate invites, delete projects or decide proposals', () => {
    for (const p of [
      'members.manage',
      'invite.view',
      'invite.regenerate',
      'project.delete',
      'proposal.decide',
    ] as const) {
      expect(ROLES.filter((r) => can(r, p))).toEqual(['OWNER']);
    }
  });

  it('VIEWER can read and nothing else', () => {
    expect(PERMISSIONS.filter((p) => can('VIEWER', p))).toEqual(['workspace.read']);
  });

  it('MEMBER can write projects, generate plans and create proposals', () => {
    expect(can('MEMBER', 'project.write')).toBe(true);
    expect(can('MEMBER', 'plan.generate')).toBe(true);
    expect(can('MEMBER', 'proposal.create')).toBe(true);
    expect(can('MEMBER', 'proposal.decide')).toBe(false);
  });

  it('OWNER has every permission', () => {
    expect(PERMISSIONS.every((p) => can('OWNER', p))).toBe(true);
  });
});
