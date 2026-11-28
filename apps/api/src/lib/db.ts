import { PrismaClient } from '@prisma/client';

export type Db = PrismaClient;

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
