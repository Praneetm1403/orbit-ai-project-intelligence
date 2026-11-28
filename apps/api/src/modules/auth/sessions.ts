import type { Db } from '../../lib/db';
import { generateToken, sha256 } from '../../lib/crypto';

export const SESSION_COOKIE = 'orbit_session';

/**
 * Creates a session and returns the RAW token for the cookie. Only its hash is stored,
 * so someone who reads the sessions table cannot use the values to log in (ADR-0003).
 */
export async function createSession(
  db: Pick<Db, 'session'>,
  userId: string,
  ttlMs: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + ttlMs);
  await db.session.create({ data: { userId, tokenHash: sha256(token), expiresAt } });
  return { token, expiresAt };
}

/** Returns the live session for a raw token, or null. Expired sessions are deleted on sight. */
export async function findActiveSession(db: Pick<Db, 'session'>, token: string) {
  const session = await db.session.findUnique({ where: { tokenHash: sha256(token) } });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  return session;
}

export async function deleteSession(db: Pick<Db, 'session'>, sessionId: string): Promise<void> {
  // deleteMany: deleting an already-deleted session is not an error (logout is idempotent)
  await db.session.deleteMany({ where: { id: sessionId } });
}

/** Housekeeping on login so expired rows don't accumulate forever. */
export async function deleteExpiredSessions(db: Pick<Db, 'session'>, userId: string) {
  await db.session.deleteMany({ where: { userId, expiresAt: { lte: new Date() } } });
}
