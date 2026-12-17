import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { API_DIR, E2E_DATABASE_URL } from './env';

/** Seed accounts (apps/api/prisma/seed.ts). Local, throwaway values. */
export const DEMO_PASSWORD = 'orbit-demo-password';
export const OLIVIA = 'olivia@acme.test'; // Owner
export const MAX = 'max@acme.test'; // Member
export const VERA = 'vera@acme.test'; // Viewer
export const GUS = 'gus@globex.test'; // owner of another workspace
export const LATE_PROJECT = 'Subscription platform launch';

/** Puts the demo workspaces back exactly as the seed creates them. */
export function resetDemoData(): void {
  execSync('npx tsx prisma/seed.ts --reset', {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL, NODE_ENV: 'test', LOG_LEVEL: 'silent' },
    stdio: 'ignore',
  });
}

export async function signIn(page: Page, email: string, password = DEMO_PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** A brand-new account, unique per test run. */
export async function registerNewUser(page: Page): Promise<{ email: string; slug: string }> {
  const id = randomUUID().slice(0, 8);
  const email = `e2e-${id}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Name').fill('Erin Example');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(`e2e-password-${id}`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  return { email, slug: `e2e-${id}` };
}

export async function openProject(page: Page, name: string): Promise<void> {
  await page
    .getByRole('link', { name: new RegExp(name) })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
