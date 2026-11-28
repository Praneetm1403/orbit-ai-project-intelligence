import { defineConfig } from 'vitest/config';

// Integration tests run against a real PostgreSQL database (DATABASE_URL from .env.test or CI).
// Files run one at a time because they share that database.
export default defineConfig({
  test: {
    include: ['src/**/*.int.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
