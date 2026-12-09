import path from 'node:path';

/** The API package, where Prisma and the seed live. */
export const API_DIR = path.join(import.meta.dirname, '..', 'apps', 'api');

/** Where the end-to-end tests run. Local-only credentials, as in apps/api/.env.example. */
export const E2E_PORT = 3200;
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://orbit:orbit_local_dev@localhost:5432/orbit_e2e';
