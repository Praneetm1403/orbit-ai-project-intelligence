import { apiErrorBodySchema, type ErrorCode } from '@orbit/shared';

/** An error response from the API, carrying the machine-readable code from the error contract. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK_ERROR' | 'UNEXPECTED_RESPONSE',
    message: string,
    public readonly requestId?: string,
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

  const body: unknown = await res.json().catch(() => undefined);
  if (res.ok) return body;

  const parsed = apiErrorBodySchema.safeParse(body);
  if (parsed.success) {
    const { code, message, requestId } = parsed.data.error;
    throw new ApiError(res.status, code, message, requestId);
  }
  throw new ApiError(res.status, 'UNEXPECTED_RESPONSE', `Unexpected response (${res.status}).`);
}
