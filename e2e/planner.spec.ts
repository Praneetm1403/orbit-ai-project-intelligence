import { expect, test } from '@playwright/test';
import { registerNewUser } from './support';

test('plan a project with AI: brief → draft → review → a real project', async ({ page }) => {
  const { slug } = await registerNewUser(page);
  await page.getByLabel('Workspace name').fill('Planning team');
  await page.getByLabel('Workspace URL').fill(slug);
  await page.getByRole('button', { name: 'Create workspace' }).click();

  await page.getByRole('link', { name: 'Plan with AI' }).first().click();
  await page.getByRole('button', { name: 'Website redesign' }).click(); // fills an example brief
  await page.getByRole('button', { name: 'Generate plan' }).click();

  // The demo AI answers instantly; nothing is saved until the plan is accepted.
  await expect(page.getByRole('heading', { name: 'Review your plan' })).toBeVisible();
  await expect(page.getByText('Made by the demo planner')).toBeVisible();
  await expect(page.getByText('Forecast', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Accept and create project' }).click();

  await expect(page).toHaveURL(new RegExp(`/w/${slug}/projects/`));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: 'Table' }).click();
  await expect(page.getByRole('row').nth(3)).toBeVisible(); // header + at least 3 planned tasks

  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(page.getByText(/created the project/i).first()).toBeVisible();
});
