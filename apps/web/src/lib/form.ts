import type { z } from 'zod';
import { ApiError } from './api';

export type FieldErrors = Partial<Record<string, string>>;

/** First message per field from a failed `schema.safeParse(...)`. */
export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.');
    out[key] ??= issue.message;
  }
  return out;
}

/** Field errors the server sent back (VALIDATION_ERROR details), if any. */
export function apiFieldErrors(err: unknown): FieldErrors {
  const out: FieldErrors = {};
  if (err instanceof ApiError) {
    for (const d of err.details ?? []) out[d.path] ??= d.message;
  }
  return out;
}

/** Empty input → null; otherwise the string. For optional dates and text. */
export const orNull = (value: string): string | null => (value.trim() === '' ? null : value);
