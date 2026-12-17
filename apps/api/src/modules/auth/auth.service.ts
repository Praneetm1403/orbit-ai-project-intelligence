import type {
  DemoAccountsResponse,
  LoginRequest,
  MeResponse,
  RegisterRequest,
  User,
} from '@orbit/shared';
import type { Config } from '../../config/env';
import type { Db } from '../../lib/db';
import { isUniqueViolation } from '../../lib/db';
import { getDummyPasswordHash, hashPassword, verifyPassword } from '../../lib/crypto';
import { AppError, unauthenticated } from '../../lib/errors';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo';
import { createSession, deleteExpiredSessions, deleteSession } from './sessions';

type NewSession = { user: User; token: string; expiresAt: Date };

const toUser = (u: { id: string; name: string; email: string }): User => ({
  id: u.id,
  name: u.name,
  email: u.email,
});

export function createAuthService(db: Db, config: Pick<Config, 'sessionTtlMs'>) {
  return {
    /** Creates the account and signs the user in. */
    async register(input: RegisterRequest): Promise<NewSession> {
      const passwordHash = await hashPassword(input.password);
      try {
        return await db.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: { name: input.name, email: input.email, passwordHash },
          });
          const session = await createSession(tx, user.id, config.sessionTtlMs);
          return { user: toUser(user), ...session };
        });
      } catch (err) {
        if (isUniqueViolation(err, 'email')) {
          throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw err;
      }
    },

    /**
     * Same error, same timing, whether the email is unknown or the password is wrong,
     * so the login form can't be used to discover which emails have accounts.
     */
    async login(input: LoginRequest): Promise<NewSession> {
      const user = await db.user.findUnique({ where: { email: input.email } });
      const valid = await verifyPassword(
        user?.passwordHash ?? (await getDummyPasswordHash()),
        input.password,
      );
      if (!user || !valid) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }
      await deleteExpiredSessions(db, user.id);
      const session = await createSession(db, user.id, config.sessionTtlMs);
      return { user: toUser(user), ...session };
    },

    async logout(sessionId: string): Promise<void> {
      await deleteSession(db, sessionId);
    },

    async me(userId: string): Promise<MeResponse> {
      const user = await db.user.findUnique({
        where: { id: userId },
        include: {
          memberships: {
            include: { organization: { select: { id: true, name: true, slug: true } } },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      // A valid session whose user was deleted: treat as signed out.
      if (!user) throw unauthenticated();
      return {
        user: toUser(user),
        workspaces: user.memberships.map((m) => ({ ...m.organization, role: m.role })),
      };
    },

    /**
     * The demo accounts that exist in this database, in a fixed order. Null before the demo
     * data is seeded, so the sign-in page never offers accounts that would be refused.
     */
    async demoAccounts(): Promise<DemoAccountsResponse['demo']> {
      const users = await db.user.findMany({
        where: { email: { in: DEMO_ACCOUNTS.map((a) => a.email) } },
        select: { email: true, name: true },
      });
      const names = new Map(users.map((u) => [u.email, u.name]));
      const accounts = DEMO_ACCOUNTS.flatMap((a) => {
        const name = names.get(a.email);
        return name ? [{ email: a.email, name, about: a.about }] : [];
      });
      return accounts.length > 0 ? { password: DEMO_PASSWORD, accounts } : null;
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
