import type { Config } from '../config/env';
import { createLogger } from '../lib/logger';

/** Silent logger so test output only shows test results. */
export const testLogger = createLogger({ logLevel: 'silent', nodeEnv: 'test' });

/** Config for tests. Rate limits are high so only the dedicated rate-limit test trips them. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    nodeEnv: 'test',
    port: 0,
    logLevel: 'silent',
    databaseUrl: process.env.DATABASE_URL ?? 'postgresql://unused',
    sessionTtlMs: 60 * 60 * 1000,
    authRateLimit: { windowMs: 60_000, max: 10_000 },
    secureCookies: false,
    ai: { provider: 'mock', timeoutMs: 5_000, ratePerHour: 1_000 },
    showDemoAccounts: false,
    ...overrides,
  };
}
