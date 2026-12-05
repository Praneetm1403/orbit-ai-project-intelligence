import { expect, test } from '@playwright/test';
import { LATE_PROJECT, OLIVIA, openProject, resetDemoData, signIn } from './support';

test.beforeEach(() => resetDemoData());

test('explain the risks, suggest a fix, approve it: the plan changes once, with history', async ({
  page,
}) => {
  await signIn(page, OLIVIA);
  await openProject(page, LATE_PROJECT);
  await page.getByRole('tab', { name: 'Risks' }).click();

  // Explanation: written by the demo AI from the engine's findings.
  await page.getByRole('button', { name: 'Explain these risks' }).click();
  await expect(page.getByText('Demo AI')).toBeVisible();

  // Suggest a fix → it opens in the Proposals tab, pending an owner's decision.
  await page.getByRole('button', { name: 'Suggest a fix' }).first().click();
  await expect(page).toHaveURL(/view=proposals/);
  await expect(page.getByText('Waiting for an owner')).toBeVisible();

  // Approve asks first, then applies every change in one go.
  await page.getByRole('button', { name: /^Approve and apply/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and apply' }).click();
  await expect(page.getByText('Applied', { exact: true })).toBeVisible();
  await expect(page.getByText(/Approved and applied by Olivia/)).toBeVisible();

  // The history says where the change came from.
  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(page.getByText('(from an approved proposal)').first()).toBeVisible();
});
