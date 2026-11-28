import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '@orbit/shared';
import { AppError } from '../lib/errors';

/** Unmatched /api routes → consistent 404 instead of Express's default HTML page. */
export const apiNotFound: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

/** Prisma error types that mean "cannot reach the database", not "bad query". */
function isDatabaseUnavailable(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientInitializationError ||
    (err instanceof Prisma.PrismaClientKnownRequestError &&
      ['P1001', 'P1002', 'P1017'].includes(err.code))
  );
}

/** Express's JSON body parser attaches `type` to its errors. */
function bodyParserErrorType(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'type' in err && typeof err.type === 'string') {
    return err.type;
  }
  return undefined;
}

/**
 * The single place where errors become HTTP responses. Every error body has the same shape:
 *   { "error": { "code": "...", "message": "...", "requestId": "..." } }
 * Unexpected errors are logged in full but the client only sees a generic message,
 * so stack traces and SQL never leak.
 */
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  const requestId = typeof req.id === 'string' ? req.id : undefined;
  let status: number;
  let body: ApiErrorBody;

  if (err instanceof AppError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details } };
  } else if (err instanceof ZodError) {
    status = 400;
    body = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    };
  } else if (bodyParserErrorType(err) === 'entity.parse.failed') {
    status = 400;
    body = { error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' } };
  } else if (bodyParserErrorType(err) === 'entity.too.large') {
    status = 413;
    body = { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' } };
  } else if (isDatabaseUnavailable(err)) {
    status = 503;
    body = {
      error: { code: 'DATABASE_UNAVAILABLE', message: 'The service is temporarily unavailable' },
    };
    req.log.error({ err }, 'database unavailable');
  } else {
    status = 500;
    body = { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } };
    req.log.error({ err }, 'unhandled error');
  }

  body.error.requestId = requestId;
  res.status(status).json(body);
};
