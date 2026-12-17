import { defineConfig, devices } from '@playwright/test';
import { E2E_DATABASE_URL, E2E_PORT } from './env';

/*
 * End-to-end tests: a real browser against the production build (the same server, headers and
 * CSP that Render runs), on its own database (orbit_e2e) with Orbit's demo AI.
 *
 *   npm run test:e2e                     builds, then runs every journey
 *   npx playwright test -c e2e --ui      pick and watch tests (after a build)
 *
 * Tests run one at a time: several of them reset the shared demo data.
 */
export default defineConfig({
  testDir: '.',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // In CI, stop a stuck run well inside the job's limit, so it ends as a failure that still
  // reports which test hung (a job cancelled at its time limit keeps no report).
  globalTimeout: process.env.CI ? 10 * 60_000 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : [['list']],
  globalSetup: './global-setup.ts',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://localhost:${E2E_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node apps/api/dist/server.js',
    cwd: '..',
    url: `http://localhost:${E2E_PORT}/api/health/live`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      NODE_ENV: 'production',
      PORT: String(E2E_PORT),
      DATABASE_URL: E2E_DATABASE_URL,
      AI_PROVIDER: 'mock',
      LOG_LEVEL: 'warn',
      // Every test signs in from the same address; keep the brute-force limit out of the way.
      AUTH_RATE_LIMIT_MAX: '10000',
      SHOW_DEMO_ACCOUNTS: 'true',
    },
  },
});
