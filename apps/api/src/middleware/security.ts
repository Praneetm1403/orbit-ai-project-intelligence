import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../lib/errors';

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Mutating requests that carry a body must be JSON.
 *
 * Defense in depth against CSRF: an attacker's web page can submit an HTML <form> to our
 * domain (sent as form-encoded), but cannot send `application/json` cross-site without a
 * CORS preflight, which we never approve. Our SameSite=Lax cookie already blocks most CSRF;
 * this closes the remaining gap and costs nothing.
 */
export const requireJsonBody: RequestHandler = (req, _res, next) => {
  const hasBody =
    req.headers['transfer-encoding'] !== undefined ||
    (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0');
  if (BODY_METHODS.has(req.method) && hasBody && !req.is('application/json')) {
    return next(
      new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Request body must be application/json'),
    );
  }
  next();
};

/**
 * Limits attempts per client IP on endpoints that are attractive to brute-force
 * (login, register, joining with an invite code). Counts are kept in memory, so the
 * limit is per server instance — a documented limitation (docs/security.md).
 */
export function authRateLimiter(options: { windowMs: number; max: number }): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.'));
    },
  });
}
