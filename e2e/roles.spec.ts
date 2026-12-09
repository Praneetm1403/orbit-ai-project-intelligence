import { expect, test } from '@playwright/test';
import {
  GUS,
  LATE_PROJECT,
  MAX,
  OLIVIA,
  openProject,
  resetDemoData,
  signIn,
  VERA,
} from './support';

test.beforeAll(() => resetDemoData());

test('a viewer can read everything but change nothing', async ({ page }) => {
  await signIn(page, VERA);
  await openProject(page, LATE_PROJECT);
  await expect(page.getByRole('button', { name: 'Add task' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);

  await page.getByRole('tab', { name: 'Risks' }).click();
  await expect(page.getByText('Projected finish', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suggest a fix' })).toHaveCount(0);
});

test('a member can suggest a fix, but only an owner can approve it', async ({ browser }) => {
  const max = await browser.newPage();
  await signIn(max, MAX);
  await openProject(max, LATE_PROJECT);
  await max.getByRole('tab', { name: 'Risks' }).click();
  await max.getByRole('button', { name: 'Suggest a fix' }).first().click();
  await expect(max.getByText('Only a workspace owner can approve or reject this.')).toBeVisible();
  await expect(max.getByRole('button', { name: /Approve/ })).toHaveCount(0);

  const olivia = await browser.newPage(); // a separate browser session
  await signIn(olivia, OLIVIA);
  await openProject(olivia, LATE_PROJECT);
  await olivia.getByRole('tab', { name: 'Proposals' }).click();
  await expect(olivia.getByRole('button', { name: /^Approve and apply/ }).first()).toBeVisible();
});

test('another workspace’s data is invisible, even by URL', async ({ page }) => {
  await signIn(page, GUS);
  await page.goto('/w/acme-demo');
  await expect(page.getByText('Workspace not found')).toBeVisible();
  await expect(page.getByText(LATE_PROJECT)).toHaveCount(0);
});
