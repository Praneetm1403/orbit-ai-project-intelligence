import { apiErrorBodySchema, type ErrorCode } from '@orbit/shared';
import type { z } from 'zod';

/** An error response from the API, carrying the machine-readable code from the error contract. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK_ERROR' | 'UNEXPECTED_RESPONSE',
    message: string,
    public readonly requestId?: string,
    public readonly details?: { path: string; message: string }[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Thin fetch wrapper: same-origin `/api` URLs, cookies included, JSON in/out,
 * and every failure normalized into an ApiError so screens can show a useful message.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: { Accept: 'application/json', ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the Orbit server.');
  }

  if (res.status === 204) return undefined;
  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return body;

  const parsed = apiErrorBodySchema.safeParse(body);
  if (parsed.success) {
    const { code, message, requestId, details } = parsed.data.error;
    throw new ApiError(res.status, code, message, requestId, details);
  }
  throw new ApiError(res.status, 'UNEXPECTED_RESPONSE', `Unexpected response (${res.status}).`);
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

/**
 * Typed helpers. Responses are validated with the shared Zod schema, so if the server and
 * client ever disagree about a shape we get a clear error instead of `undefined` deep in the UI.
 */
export const api = {
  get: async <S extends z.ZodType>(path: string, schema: S): Promise<z.infer<S>> =>
    schema.parse(await apiFetch(path)),
  post: async <S extends z.ZodType>(path: string, body: unknown, schema: S): Promise<z.infer<S>> =>
    schema.parse(await apiFetch(path, json('POST', body))),
  patch: async <S extends z.ZodType>(path: string, body: unknown, schema: S): Promise<z.infer<S>> =>
    schema.parse(await apiFetch(path, json('PATCH', body))),
  /** For endpoints that answer 204 No Content. */
  send: async (method: 'POST' | 'DELETE', path: string): Promise<void> => {
    await apiFetch(path, json(method));
  },
};

/** A user-facing message for any error thrown by a query or mutation. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return 'Something went wrong. Please try again.';
}
