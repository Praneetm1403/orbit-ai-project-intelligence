import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { createQueryClient } from './queryClient';
import { returnPath } from '../features/auth/session';

const ME = ['auth', 'me'];
const me = { user: { id: 'u' }, workspaces: [] };
const unauthenticated = () => new ApiError(401, 'UNAUTHENTICATED', 'Sign in');

describe('session expiry', () => {
  it('signs the user out locally when any request says the session is gone', async () => {
    const client = createQueryClient();
    client.setQueryData(ME, me);
    await client
      .fetchQuery({
        queryKey: ['projects'],
        queryFn: () => Promise.reject(unauthenticated()),
        retry: false,
      })
      .catch(() => undefined);
    expect(client.getQueryData(ME)).toBeNull();
  });

  it('does the same for a failed change (mutation)', async () => {
    const client = createQueryClient();
    client.setQueryData(ME, me);
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(unauthenticated()) })
      .execute(undefined)
      .catch(() => undefined);
    expect(client.getQueryData(ME)).toBeNull();
  });

  it('ignores other errors, including a wrong password', async () => {
    const client = createQueryClient();
    client.setQueryData(ME, me);
    for (const err of [
      new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'),
      new ApiError(403, 'FORBIDDEN', 'No'),
    ]) {
      await client
        .fetchQuery({ queryKey: [err.code], queryFn: () => Promise.reject(err), retry: false })
        .catch(() => undefined);
    }
    expect(client.getQueryData(ME)).toEqual(me);
  });

  it('does not retry answers that retrying cannot change', () => {
    const retry = createQueryClient().getDefaultOptions().queries?.retry;
    if (typeof retry !== 'function') throw new Error('expected a retry function');
    expect(retry(0, new ApiError(404, 'NOT_FOUND', 'x'))).toBe(false);
    expect(retry(0, new ApiError(503, 'DATABASE_UNAVAILABLE', 'x'))).toBe(true);
    expect(retry(1, new ApiError(503, 'DATABASE_UNAVAILABLE', 'x'))).toBe(false);
  });
});

describe('returnPath (where sign-in sends you)', () => {
  it('returns to the page the session expired on', () => {
    expect(returnPath({ from: '/w/acme/projects/1?tab=risks' })).toBe(
      '/w/acme/projects/1?tab=risks',
    );
  });

  it('never leaves Orbit (no open redirect)', () => {
    for (const from of ['//evil.example', 'https://evil.example', 'javascript:alert(1)', 42]) {
      expect(returnPath({ from })).toBe('/');
    }
    expect(returnPath(null)).toBe('/');
    expect(returnPath(undefined)).toBe('/');
  });
});
