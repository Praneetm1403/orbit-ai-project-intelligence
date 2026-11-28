import type { RequestHandler } from 'express';
import type { Db } from '../lib/db';
import { unauthenticated } from '../lib/errors';
import { findActiveSession, SESSION_COOKIE } from '../modules/auth/sessions';

/**
 * Runs on every API request. If a valid session cookie is present, attaches `req.auth`.
 * It never rejects: public routes (health, login) must still work without a session.
 */
export function authenticate(db: Db): RequestHandler {
  return async (req, _res, next) => {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const token = cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token.length > 0 && token.length <= 128) {
      const session = await findActiveSession(db, token);
      if (session) {
        req.auth = { userId: session.userId, sessionId: session.id };
        req.log = req.log.child({ userId: session.userId });
      }
    }
    next();
  };
}

/** Rejects requests without a valid session with 401 UNAUTHENTICATED. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  next(req.auth ? undefined : unauthenticated());
};
