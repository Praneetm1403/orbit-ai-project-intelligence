import { describe, expect, it } from 'vitest';
import { apiErrorBodySchema } from './errors';

describe('apiErrorBodySchema', () => {
  it('accepts a well-formed error body', () => {
    const body = { error: { code: 'NOT_FOUND', message: 'Task not found', requestId: 'abc' } };
    expect(apiErrorBodySchema.parse(body)).toEqual(body);
  });

  it('rejects unknown error codes so the contract cannot drift silently', () => {
    const result = apiErrorBodySchema.safeParse({ error: { code: 'OOPS', message: 'x' } });
    expect(result.success).toBe(false);
  });
});
