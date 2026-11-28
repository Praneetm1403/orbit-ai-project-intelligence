import { defineConfig } from 'vitest/config';

// Unit tests: fast, no database. Integration tests (*.int.test.ts) use vitest.int.config.ts.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.int.test.ts'],
    environment: 'node',
  },
});
