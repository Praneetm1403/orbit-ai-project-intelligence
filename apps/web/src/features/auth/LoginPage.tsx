import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { loginRequestSchema, userSchema } from '@orbit/shared';
import { api, errorMessage } from '../../lib/api';
import { Alert, Button, Field } from '../../components/ui';
import { AuthLayout } from './AuthLayout';
import { meQueryKey, returnPath } from './session';

type LoginInput = z.input<typeof loginRequestSchema>;
type LoginOutput = z.output<typeof loginRequestSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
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
      // Whoever used this browser before (maybe another account) must not leave data behind.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== meQueryKey[0] });
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      void navigate(returnPath(location.state), { replace: true });
    },
  });

  return (
    <AuthLayout
      title="Sign in"
      subtitle={
        returnPath(location.state) === '/'
          ? 'Welcome back to your workspace.'
          : 'Sign in to pick up where you left off.'
      }
    >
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
