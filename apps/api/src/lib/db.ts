import { Prisma, PrismaClient } from '@prisma/client';

export type Db = PrismaClient;
/** The client passed into `db.$transaction(async (tx) => ...)`. Repos accept either. */
export type Tx = Prisma.TransactionClient;

/**
 * True if `err` is a unique-constraint violation, optionally on a specific column.
 *
 * Pattern used throughout: don't "check then insert" (two requests can both pass the check);
 * insert and let the database's unique index decide, then translate the error.
 */
export function isUniqueViolation(err: unknown, field?: string): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return false;
  if (!field) return true;
  const target = err.meta?.target;
  return Array.isArray(target) ? target.includes(field) : String(target).includes(field);
}

/** One client per process; it manages a connection pool internally. */
export function createDb(databaseUrl: string): Db {
  return new PrismaClient({ datasourceUrl: databaseUrl });
}

/**
 * Cheap round-trip used by the readiness probe.
 * Bounded by a timeout so a hung database cannot hang the health check.
 */
export async function pingDatabase(db: Pick<Db, '$queryRaw'>, timeoutMs = 2000): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('database ping timed out')), timeoutMs);
  });
  try {
    await Promise.race([db.$queryRaw`SELECT 1`, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
