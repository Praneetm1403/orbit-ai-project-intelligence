import { z } from 'zod';

/**
 * Machine-readable error codes returned by the API.
 * The web app switches on these, so they are part of the API contract:
 * add new codes freely, but never rename or reuse an existing one.
 */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_JSON',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'NOT_FOUND',
  'ROUTE_NOT_FOUND',
  'CONFLICT',
  'EMAIL_TAKEN',
  'SLUG_TAKEN',
  'ALREADY_MEMBER',
  'INVALID_INVITE_CODE',
  'LAST_OWNER',
  'VERSION_CONFLICT',
  'DEPENDENCY_EXISTS',
  'DEPENDENCY_CYCLE',
  'RATE_LIMITED',
  'AI_UNAVAILABLE',
  'AI_INVALID_OUTPUT',
  'PROPOSAL_STALE',
  'DATABASE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    requestId: z.string().optional(),
    /** Field-level problems for VALIDATION_ERROR, e.g. [{ path: "dueDate", message: "..." }] */
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;
