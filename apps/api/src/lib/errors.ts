import type { ErrorCode } from '@orbit/shared';

export type ErrorDetail = { path: string; message: string };

/**
 * An error we expect and know how to describe to the client.
 * Services throw these; the error-handler middleware turns them into JSON responses.
 * Anything that is NOT an AppError is treated as a bug and returned as a generic 500.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = (message = 'Resource not found') => new AppError(404, 'NOT_FOUND', message);

export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);

export const forbidden = (message = 'You do not have permission to perform this action') =>
  new AppError(403, 'FORBIDDEN', message);

export const unauthenticated = (message = 'Authentication required') =>
  new AppError(401, 'UNAUTHENTICATED', message);

/** A single-field validation failure detected by a service (e.g. against the merged record). */
export const invalidField = (path: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', message, [{ path, message }]);

/**
 * Optimistic-concurrency failure: the client edited version N, but the record is no longer at N
 * because someone else saved first. The client should reload and re-apply its change.
 */
export const versionConflict = (entity: 'task' | 'project') =>
  new AppError(
    409,
    'VERSION_CONFLICT',
    `This ${entity} was changed by someone else after you opened it. Reload to see the latest version.`,
  );
