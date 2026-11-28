import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import {
  can,
  memberSchema,
  membersResponseSchema,
  ROLES,
  type Member,
  type Role,
} from '@orbit/shared';
import { api, errorMessage } from '../../lib/api';
import { Alert, Button, Card, RoleBadge, Spinner } from '../../components/ui';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { meQueryKey, useMe } from '../auth/session';
import { useWorkspace, useWorkspaceSlug, workspaceQueryKey } from './useWorkspace';

const membersKey = (slug: string) => ['workspace', slug, 'members'] as const;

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
        <code className="rounded-md border border-border bg-canvas px-3 py-2 font-mono text-sm">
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
    <li className="flex flex-wrap items-center gap-3 py-3">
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
            className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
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

  const members = useQuery({
    queryKey: membersKey(slug),
    queryFn: async () => (await api.get(`/orgs/${slug}/members`, membersResponseSchema)).members,
  });

  const selfId = me.data?.user.id;
  const remove = useMutation({
    mutationFn: (m: Member) => api.send('DELETE', `/orgs/${slug}/members/${m.userId}`),
    onSuccess: async (_data, m) => {
      setRemoving(null);
      if (m.userId === selfId) {
        await queryClient.invalidateQueries({ queryKey: meQueryKey });
        void navigate('/', { replace: true });
      } else {
        await queryClient.invalidateQueries({ queryKey: membersKey(slug) });
      }
    },
  });

  if (!workspace) return null;
  const canManage = can(workspace.role, 'members.manage');
  const leavingSelf = removing?.userId === selfId;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        <p className="mt-1 text-muted">
          Owners manage members and approve changes. Members edit projects. Viewers have read-only
          access.
        </p>
      </div>

      <InviteCodePanel />

      <Card>
        {members.isPending ? (
          <Spinner label="Loading members" />
        ) : members.isError ? (
          <Alert>{errorMessage(members.error)}</Alert>
        ) : (
          <ul className="divide-y divide-border">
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
