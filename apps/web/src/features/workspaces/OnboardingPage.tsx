import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import {
  createWorkspaceRequestSchema,
  joinWorkspaceRequestSchema,
  workspaceSummarySchema,
} from '@orbit/shared';
import { ApiError, api, errorMessage } from '../../lib/api';
import { Alert, Button, Card, Field } from '../../components/ui';
import { Logo } from '../../components/Logo';
import { meQueryKey, useMe } from '../auth/session';

const workspaceResponse = z.object({ workspace: workspaceSummarySchema });

/** Suggest a URL slug from the name as the user types, e.g. "Acme Labs" → "acme-labs". */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function CreateWorkspaceForm() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    getFieldState,
    formState: { errors },
  } = useForm<
    z.input<typeof createWorkspaceRequestSchema>,
    unknown,
    z.output<typeof createWorkspaceRequestSchema>
  >({
    resolver: zodResolver(createWorkspaceRequestSchema),
    defaultValues: { name: '', slug: '' },
  });

  const create = useMutation({
    mutationFn: (input: z.output<typeof createWorkspaceRequestSchema>) =>
      api.post('/orgs', input, workspaceResponse),
    onSuccess: async ({ workspace }) => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      void navigate(`/w/${workspace.slug}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'SLUG_TAKEN')
        setError('slug', { message: err.message });
    },
  });

  const nameField = register('name', {
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      // Keep suggesting a slug until the user edits the slug field themselves.
      if (!getFieldState('slug').isDirty) setValue('slug', slugify(e.target.value));
    },
  });

  return (
    <form onSubmit={handleSubmit((v) => create.mutate(v))} noValidate className="space-y-4">
      {create.isError &&
      !(create.error instanceof ApiError && create.error.code === 'SLUG_TAKEN') ? (
        <Alert>{errorMessage(create.error)}</Alert>
      ) : null}
      <Field
        label="Workspace name"
        placeholder="Acme Engineering"
        error={errors.name?.message}
        {...nameField}
      />
      <Field
        label="Workspace URL"
        hint="Lower-case letters, numbers and hyphens."
        error={errors.slug?.message}
        {...register('slug')}
      />
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? 'Creating…' : 'Create workspace'}
      </Button>
    </form>
  );
}

function JoinWorkspaceForm() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<
    z.input<typeof joinWorkspaceRequestSchema>,
    unknown,
    z.output<typeof joinWorkspaceRequestSchema>
  >({
    resolver: zodResolver(joinWorkspaceRequestSchema),
  });

  const join = useMutation({
    mutationFn: (input: z.output<typeof joinWorkspaceRequestSchema>) =>
      api.post('/orgs/join', input, workspaceResponse),
    onSuccess: async ({ workspace }) => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      void navigate(`/w/${workspace.slug}`);
    },
  });

  return (
    <form onSubmit={handleSubmit((v) => join.mutate(v))} noValidate className="space-y-4">
      {join.isError ? <Alert>{errorMessage(join.error)}</Alert> : null}
      <Field
        label="Invite code"
        autoComplete="off"
        hint="Ask a workspace owner for the code."
        error={errors.inviteCode?.message}
        {...register('inviteCode')}
      />
      <Button type="submit" variant="secondary" disabled={join.isPending}>
        {join.isPending ? 'Joining…' : 'Join workspace'}
      </Button>
    </form>
  );
}

export function OnboardingPage() {
  const me = useMe();
  const existing = me.data?.workspaces ?? [];
  return (
    <main className="mx-auto max-w-3xl animate-rise px-4 py-14 sm:py-20">
      <Logo />
      <h1 className="mt-10 text-4xl font-semibold tracking-tight">
        Set up your <span className="text-nebula">workspace</span>
      </h1>
      <p className="mt-2 max-w-xl text-muted">
        A workspace holds your team’s projects. Create one, or join your team’s with an invite code.
      </p>
      <div className="mt-10 grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="mb-5 text-lg font-semibold">Create a workspace</h2>
          <CreateWorkspaceForm />
        </Card>
        <Card>
          <h2 className="mb-5 text-lg font-semibold">Join with an invite code</h2>
          <JoinWorkspaceForm />
        </Card>
      </div>
      {existing.length > 0 ? (
        <p className="mt-6 text-sm text-muted">
          Or go back to{' '}
          <Link to={`/w/${existing[0]!.slug}`} className="font-medium text-accent hover:underline">
            {existing[0]!.name}
          </Link>
          .
        </p>
      ) : null}
    </main>
  );
}
