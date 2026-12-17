import { expect, test } from '@playwright/test';
import { registerNewUser, signIn, VERA } from './support';

test('a new user signs up, creates a workspace and lands on its empty project list', async ({
  page,
}) => {
  const { slug } = await registerNewUser(page);

  await page.getByLabel('Workspace name').fill('Erin’s team');
  await page.getByLabel('Workspace URL').fill(slug);
  await page.getByRole('button', { name: 'Create workspace' }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create a project' })).toBeVisible(); // empty state
});

test('a deep link while signed out goes to sign-in, then back to that page', async ({ page }) => {
  await page.goto('/w/acme-demo/members');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Sign in to pick up where you left off.')).toBeVisible();

  await page.getByLabel('Email').fill(VERA);
  await page.getByLabel('Password').fill('orbit-demo-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/w\/acme-demo\/members$/);
});

test('signing out ends the session, and a wrong password is refused', async ({ page }) => {
  await signIn(page, VERA);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto('/w/acme-demo');
  await expect(page).toHaveURL(/\/login$/); // the old session no longer works

  await page.getByLabel('Email').fill(VERA);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
});

test('a visitor tries the public demo with one click', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Try the demo' })).toBeVisible();
  await page.getByRole('button', { name: /^Sign in as Olivia Owner/ }).click();
  await expect(page).toHaveURL(/\/w\/acme-demo$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
});
