import { describe, expect, it } from 'vitest';
import { loginRequestSchema, registerRequestSchema } from './auth';
import { slugSchema } from './workspaces';

describe('registerRequestSchema', () => {
  it('normalizes email to trimmed lower case', () => {
    const parsed = registerRequestSchema.parse({
      name: ' Ada ',
      email: '  Ada@Example.COM ',
      password: 'correct horse battery',
    });
    expect(parsed).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'correct horse battery',
    });
  });

  it('rejects short passwords and invalid emails', () => {
    const result = registerRequestSchema.safeParse({ name: 'A', email: 'nope', password: 'short' });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['email', 'password']));
  });

  it('rejects passwords over 128 characters', () => {
    const result = registerRequestSchema.safeParse({
      name: 'A',
      email: 'a@b.co',
      password: 'x'.repeat(129),
    });
    expect(result.success).toBe(false);
  });
});

describe('loginRequestSchema', () => {
  it('does not apply the registration length policy', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@b.co', password: 'short' }).success).toBe(true);
  });
});

describe('slugSchema', () => {
  it('lower-cases and accepts URL-safe slugs', () => {
    expect(slugSchema.parse('Acme-Labs')).toBe('acme-labs');
  });

  it('rejects spaces, symbols and bad lengths', () => {
    for (const bad of ['has space', 'ab', 'x'.repeat(41), 'acme_labs', 'ünï']) {
      expect(slugSchema.safeParse(bad).success).toBe(false);
    }
  });
});
