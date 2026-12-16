import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { demoAccountsResponseSchema, loginRequestSchema, userSchema } from '@orbit/shared';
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

  // Only a public demo turns this on (SHOW_DEMO_ACCOUNTS); everywhere else it's null.
  const demo = useQuery({
    queryKey: ['auth', 'demo'],
    queryFn: () => api.get('/auth/demo', demoAccountsResponseSchema),
    staleTime: Infinity,
    retry: false,
  });
  const demoAccounts = demo.data?.demo;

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
      {demoAccounts ? (
        <section aria-labelledby="demo-heading" className="mt-6 border-t border-border pt-5">
          <h2 id="demo-heading" className="text-sm font-semibold">
            Try the demo
          </h2>
          <p className="mt-1 text-xs text-muted">
            Fictional data, reset from time to time. Every account uses the password{' '}
            <code className="font-mono">{demoAccounts.password}</code>.
          </p>
          <ul className="mt-3 space-y-2">
            {demoAccounts.accounts.map((a) => (
              <li key={a.email}>
                <Button
                  variant="secondary"
                  className="w-full"
                  disabled={login.isPending}
                  onClick={() => login.mutate({ email: a.email, password: demoAccounts.password })}
                >
                  <span className="flex w-full items-baseline justify-between gap-3 text-left">
                    <span className="font-medium">
                      <span className="sr-only">Sign in as </span>
                      {a.name}
                    </span>
                    <span className="text-xs text-muted">{a.about}</span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="mt-6 text-sm text-muted">
        New to Orbit?{' '}
        <Link to="/register" className="font-medium text-accent hover:underline">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
