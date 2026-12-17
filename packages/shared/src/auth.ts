import { z } from 'zod';
import { roleSchema } from './permissions';

/** Trimmed and lower-cased so "Ada@Example.com " and "ada@example.com" are the same account. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a valid email address' }).max(254));

/**
 * Length is the only rule: long passphrases beat complexity rules (NIST SP 800-63B).
 * The upper bound stops someone sending megabytes to the (deliberately slow) hash function.
 */
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters');

export const registerRequestSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  // No length rules on login: never tell an attacker anything about the policy via errors.
  password: z.string().min(1, 'Password is required').max(128),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const userSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
});
export type User = z.infer<typeof userSchema>;

export const workspaceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  role: roleSchema,
});
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>;

export const meResponseSchema = z.object({
  user: userSchema,
  workspaces: z.array(workspaceSummarySchema),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

/**
 * The public demo accounts shown on the sign-in page. `demo` is null unless the server was
 * started with SHOW_DEMO_ACCOUNTS=true and the demo data has been seeded.
 */
export const demoAccountsResponseSchema = z.object({
  demo: z
    .object({
      password: z.string(),
      accounts: z.array(z.object({ email: z.string(), name: z.string(), about: z.string() })),
    })
    .nullable(),
});
export type DemoAccountsResponse = z.infer<typeof demoAccountsResponseSchema>;
