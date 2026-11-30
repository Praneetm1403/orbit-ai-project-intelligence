import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { can, memberSchema, ROLES, type Member, type Role } from '@orbit/shared';
import { api, errorMessage } from '../../lib/api';
import {
  Alert,
  Avatar,
  Button,
  Card,
  inputClass,
  PageHeader,
  RoleBadge,
  Spinner,
} from '../../components/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { meQueryKey, useMe } from '../auth/session';
import { useMembers, useWorkspace, useWorkspaceSlug, workspaceQueryKey } from './useWorkspace';

function InviteCodePanel() {
  const slug = useWorkspaceSlug();
  const { data: workspace } = useWorkspace();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);

  const regenerate = useMutation({
    mutationFn: () =>
      api.post(`/orgs/${slug}/invite-code`, undefined, z.object({ inviteCode: z.string() })),
    onSuccess: async () => {
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug) });
    },
  });

  if (!workspace?.inviteCode) return null;
  const code = workspace.inviteCode;

  return (
    <Card>
      <h2 className="font-semibold">Invite code</h2>
      <p className="mt-1 text-sm text-muted">
        Anyone with this code can join as a Member. Share it privately; replace it if it leaks.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <code className="rounded-lg border border-accent/30 bg-accent/10 px-3.5 py-2 font-mono text-sm tracking-wider text-ink">
          {code}
        </code>
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button variant="danger" onClick={() => setConfirming(true)}>
          Replace code
        </Button>
      </div>
      {regenerate.isError ? (
        <div className="mt-3">
          <Alert>{errorMessage(regenerate.error)}</Alert>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Replace the invite code?"
        confirmLabel="Replace code"
        pending={regenerate.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => regenerate.mutate()}
      >
        The current code stops working immediately. Existing members are not affected.
      </ConfirmDialog>
    </Card>
  );
}

function MemberRow({
  member,
  isSelf,
  canManage,
  onRemove,
}: {
  member: Member;
  isSelf: boolean;
  canManage: boolean;
  onRemove: (m: Member) => void;
}) {
  const slug = useWorkspaceSlug();
  const queryClient = useQueryClient();

  const changeRole = useMutation({
    mutationFn: (role: Role) =>
      api.patch(
        `/orgs/${slug}/members/${member.userId}`,
        { role },
        z.object({ member: memberSchema }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workspace', slug] }),
  });

  return (
    <li className="flex flex-wrap items-center gap-3 py-3.5">
      <Avatar name={member.name} className="size-9 text-xs" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {member.name}{' '}
          {isSelf ? <span className="text-sm font-normal text-muted">(you)</span> : null}
        </p>
        <p className="truncate text-sm text-muted">{member.email}</p>
        {changeRole.isError ? (
          <p className="mt-1 text-sm text-danger">{errorMessage(changeRole.error)}</p>
        ) : null}
      </div>
      {canManage ? (
        <label>
          <span className="sr-only">Role for {member.name}</span>
          <select
            value={member.role}
            disabled={changeRole.isPending}
            onChange={(e) => changeRole.mutate(e.target.value as Role)}
            className={`${inputClass} w-auto py-1.5`}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r.charAt(0) + r.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <RoleBadge role={member.role} />
      )}
      {canManage || isSelf ? (
        <Button variant="ghost" onClick={() => onRemove(member)}>
          {isSelf ? 'Leave' : 'Remove'}
        </Button>
      ) : null}
    </li>
  );
}

export function MembersPage() {
  const slug = useWorkspaceSlug();
  const { data: workspace } = useWorkspace();
  const me = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [removing, setRemoving] = useState<Member | null>(null);

  const members = useMembers();

  const selfId = me.data?.user.id;
  const remove = useMutation({
    mutationFn: (m: Member) => api.send('DELETE', `/orgs/${slug}/members/${m.userId}`),
    onSuccess: async (_data, m) => {
      setRemoving(null);
      if (m.userId === selfId) {
        await queryClient.invalidateQueries({ queryKey: meQueryKey });
        void navigate('/', { replace: true });
      } else {
        // Whole workspace, not just members: their tasks were unassigned too.
        await queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug) });
      }
    },
  });

  if (!workspace) return null;
  const canManage = can(workspace.role, 'members.manage');
  const leavingSelf = removing?.userId === selfId;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={workspace.name}
        title="Members"
        subtitle="Owners manage members and approve changes. Members edit projects. Viewers have read-only access."
      />

      <InviteCodePanel />

      <Card>
        {members.isPending ? (
          <Spinner label="Loading members" />
        ) : members.isError ? (
          <Alert>{errorMessage(members.error)}</Alert>
        ) : (
          <ul className="-my-3.5 divide-y divide-border">
            {members.data.map((m) => (
              <MemberRow
                key={m.userId}
                member={m}
                isSelf={m.userId === selfId}
                canManage={canManage}
                onRemove={setRemoving}
              />
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={removing !== null}
        title={leavingSelf ? 'Leave this workspace?' : `Remove ${removing?.name ?? ''}?`}
        confirmLabel={leavingSelf ? 'Leave workspace' : 'Remove member'}
        pending={remove.isPending}
        onCancel={() => {
          setRemoving(null);
          remove.reset();
        }}
        onConfirm={() => removing && remove.mutate(removing)}
      >
        {leavingSelf
          ? 'You will lose access until someone shares an invite code with you again.'
          : 'They will lose access to this workspace immediately.'}
        {remove.isError ? (
          <div className="mt-3">
            <Alert>{errorMessage(remove.error)}</Alert>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
