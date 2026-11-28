import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { loginRequestSchema, userSchema } from '@orbit/shared';
import { api, errorMessage } from '../../lib/api';
import { Alert, Button, Field } from '../../components/ui';
import { AuthLayout } from './AuthLayout';
import { meQueryKey } from './session';

type LoginInput = z.input<typeof loginRequestSchema>;
type LoginOutput = z.output<typeof loginRequestSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginInput, unknown, LoginOutput>({ resolver: zodResolver(loginRequestSchema) });

  const login = useMutation({
    mutationFn: (input: LoginOutput) =>
      api.post('/auth/login', input, z.object({ user: userSchema })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      void navigate('/', { replace: true });
    },
  });

  return (
    <AuthLayout title="Sign in" subtitle="Welcome back to your workspace.">
      <form onSubmit={handleSubmit((v) => login.mutate(v))} noValidate className="space-y-4">
        {login.isError ? <Alert>{errorMessage(login.error)}</Alert> : null}
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" className="w-full" disabled={login.isPending}>
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted">
        New to Orbit?{' '}
        <Link to="/register" className="font-medium text-accent hover:underline">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
