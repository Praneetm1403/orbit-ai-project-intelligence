import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env';

const validEnv = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

describe('loadConfig', () => {
  it('applies defaults for optional variables', () => {
    const config = loadConfig(validEnv);
    expect(config).toEqual({
      nodeEnv: 'development',
      port: 3000,
      logLevel: 'info',
      databaseUrl: validEnv.DATABASE_URL,
      sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
      authRateLimit: { windowMs: 15 * 60 * 1000, max: 20 },
      secureCookies: false,
    });
  });

  it('enables secure cookies only in production', () => {
    expect(loadConfig({ ...validEnv, NODE_ENV: 'production' }).secureCookies).toBe(true);
    expect(loadConfig({ ...validEnv, NODE_ENV: 'test' }).secureCookies).toBe(false);
  });

  it('coerces PORT from a string', () => {
    expect(loadConfig({ ...validEnv, PORT: '8080' }).port).toBe(8080);
  });

  it('fails fast when DATABASE_URL is missing', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });

  it('rejects a non-postgres DATABASE_URL', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://x' })).toThrow(/postgresql/);
  });

  it('never includes variable values in the error message', () => {
    const secret = 'mysql://user:super-secret-password@host/db';
    try {
      loadConfig({ DATABASE_URL: secret });
      expect.fail('expected loadConfig to throw');
    } catch (err) {
      expect(String(err)).not.toContain('super-secret-password');
    }
  });
});
