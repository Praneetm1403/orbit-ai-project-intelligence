import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { API_DIR, E2E_DATABASE_URL } from './env';
import { resetDemoData } from './support';

/** Creates the e2e database if it's missing, applies the migrations, and loads the demo data. */
export default async function globalSetup(): Promise<void> {
  const url = new URL(E2E_DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unexpected database name: ${name}`);
  if (!name.includes('e2e')) throw new Error('The e2e database name must contain "e2e".'); // never wipe a real one

  const admin = new PrismaClient({
    datasourceUrl: Object.assign(new URL(url), { pathname: '/postgres' }).toString(),
  });
  try {
    const rows = await admin.$queryRaw<
      unknown[]
    >`SELECT 1 FROM pg_database WHERE datname = ${name}`;
    if (rows.length === 0) await admin.$executeRawUnsafe(`CREATE DATABASE ${name}`);
  } finally {
    await admin.$disconnect();
  }

  execSync('npx prisma migrate deploy', {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL },
    stdio: 'ignore',
  });

  resetDemoData();
}
