import { z } from 'zod';

/**
 * All configuration comes from environment variables and is validated once at startup.
 * A missing or malformed value stops the process immediately with a clear message,
 * instead of failing later in the middle of a request.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required')
      .refine((v) => v.startsWith('postgresql://') || v.startsWith('postgres://'), {
        message: 'DATABASE_URL must be a postgresql:// connection string',
      }),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    /** Max auth attempts (register, login, join) per client IP per 15-minute window. */
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
    /**
     * Which AI provider to use (docs/architecture.md §8):
     * - mock: a built-in demo planner, no network, no key (default outside production);
     * - gemini: Google Gemini, needs GEMINI_API_KEY;
     * - off: AI features are hidden; everything else works (default in production).
     */
    AI_PROVIDER: z.enum(['mock', 'gemini', 'off']).optional(),
    GEMINI_API_KEY: z.string().trim().optional(),
    /**
     * A model code from https://ai.google.dev/gemini-api/docs/models. Exactly this model is
     * called; there is no fallback to another one. Checked on a free-tier key (Dec 2026):
     * gemini-3.5-flash-lite answered in about 6 s for a plan; gemini-3.6-flash hung, and
     * gemini-3.8-flash was refused for high demand.
     */
    GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
    /** Max AI calls per workspace per hour (counted from ai_requests). */
    AI_RATE_LIMIT_PER_HOUR: z.coerce.number().int().min(1).default(30),
    /**
     * Where the built web app is. In production it defaults to apps/web/dist, next to the API
     * build. Set it to serve the web app in other environments.
     */
    WEB_DIST_DIR: z.string().trim().min(1).optional(),
    /**
     * Show the seeded demo accounts and their public password on the sign-in page. Only for
     * a public demo whose data was seeded with the default password (docs/deployment.md).
     */
    SHOW_DEMO_ACCOUNTS: z.enum(['true', 'false']).default('false'),
  })
  .refine((e) => e.AI_PROVIDER !== 'gemini' || Boolean(e.GEMINI_API_KEY), {
    message: 'GEMINI_API_KEY is required when AI_PROVIDER is gemini',
    path: ['GEMINI_API_KEY'],
  });

export type AiConfig =
  | { provider: 'off' | 'mock'; timeoutMs: number; ratePerHour: number }
  | {
      provider: 'gemini';
      timeoutMs: number;
      ratePerHour: number;
      gemini: { apiKey: string; model: string };
    };

export type Config = {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  logLevel: z.infer<typeof envSchema>['LOG_LEVEL'];
  databaseUrl: string;
  sessionTtlMs: number;
  authRateLimit: { windowMs: number; max: number };
  /** Cookies get the Secure flag (HTTPS only) in production. */
  secureCookies: boolean;
  ai: AiConfig;
  /** Built web app to serve; undefined means "the default for this environment". */
  webDistDir?: string;
  /** The sign-in page lists the demo accounts (public demo only). */
  showDemoAccounts: boolean;
};

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    // Report variable names and problems only — never echo values, which may be secrets.
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const e = result.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    sessionTtlMs: e.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    authRateLimit: { windowMs: 15 * 60 * 1000, max: e.AUTH_RATE_LIMIT_MAX },
    secureCookies: e.NODE_ENV === 'production',
    ai: aiConfig(e),
    webDistDir: e.WEB_DIST_DIR,
    showDemoAccounts: e.SHOW_DEMO_ACCOUNTS === 'true',
  };
}

function aiConfig(e: z.infer<typeof envSchema>): AiConfig {
  const provider = e.AI_PROVIDER ?? (e.NODE_ENV === 'production' ? 'off' : 'mock');
  const common = { timeoutMs: e.AI_TIMEOUT_MS, ratePerHour: e.AI_RATE_LIMIT_PER_HOUR };
  if (provider !== 'gemini') return { provider, ...common };
  // The refine above guarantees the key is present for gemini.
  return { provider, ...common, gemini: { apiKey: e.GEMINI_API_KEY ?? '', model: e.GEMINI_MODEL } };
}
