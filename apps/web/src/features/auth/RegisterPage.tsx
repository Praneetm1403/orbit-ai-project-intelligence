import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { registerRequestSchema, userSchema } from '@orbit/shared';
import { ApiError, api, errorMessage } from '../../lib/api';
import { Alert, Button, Field } from '../../components/ui';
import { AuthLayout } from './AuthLayout';
import { meQueryKey } from './session';

type RegisterInput = z.input<typeof registerRequestSchema>;
type RegisterOutput = z.output<typeof registerRequestSchema>;

export function RegisterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RegisterInput, unknown, RegisterOutput>({
    resolver: zodResolver(registerRequestSchema),
  });

  const signUp = useMutation({
    mutationFn: (input: RegisterOutput) =>
      api.post('/auth/register', input, z.object({ user: userSchema })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      void navigate('/onboarding', { replace: true });
    },
    onError: (err) => {
      // Show "email taken" next to the email field rather than as a generic banner.
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
        setError('email', { message: err.message });
      }
    },
  });

  const bannerError =
    signUp.isError && !(signUp.error instanceof ApiError && signUp.error.code === 'EMAIL_TAKEN');

  return (
    <AuthLayout title="Create your account" subtitle="Plan, track and de-risk your team’s work.">
      <form onSubmit={handleSubmit((v) => signUp.mutate(v))} noValidate className="space-y-4">
        {bannerError ? <Alert>{errorMessage(signUp.error)}</Alert> : null}
        <Field
          label="Name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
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
          autoComplete="new-password"
          hint="At least 10 characters. A short phrase works well."
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" className="w-full" disabled={signUp.isPending}>
          {signUp.isPending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
