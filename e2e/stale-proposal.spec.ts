/*
 * YOUR M8 ASSIGNMENT (docs/learning/m8.md): the stale proposal, end to end.
 *
 * Two people, two separate browser sessions: Olivia (owner) and Max (member).
 *
 *   1. Olivia signs in, opens the late project, Risks tab → "Suggest a fix".
 *      On the Proposals tab, the change table has one row per changed field; rows that start
 *      with a task's title are task changes ("Project" rows change the target date). Pick one
 *      of those tasks: the built-in advisor re-dates the late ones, such as “Payments
 *      integration”. Open the page and look before you hard-code anything.
 *   2. Max, in his own page from `browser.newPage()`, signs in and edits that same task: on
 *      the Board each task card is a button named after its title; the editor has a
 *      "Priority" select and a "Save" button. Wait until the editor dialog has closed.
 *   3. Olivia reloads the Proposals tab. Expect the "changed since" warning on that row.
 *   4. Olivia clicks Approve and confirms in the dialog. Expect the error message
 *      “<title>” was changed after this proposal was made. … and the badge "Out of date".
 *      (That message appears twice: in the error alert and as the decided proposal's reason.
 *      Playwright refuses an ambiguous locator, so say which one you mean.)
 *   5. Prove nothing was applied: the Activity tab has no "(from an approved proposal)".
 *
 * Hints: use roles and visible text, as the other specs do (getByRole, getByText). Run just
 * this file with:  npx playwright test stale-proposal --headed   (after `npm run build`)
 * `--headed` shows the browser; `--ui` lets you step through it.
 *
 * Remove `.fixme` when you start. It marks the test as "known unfinished", so it's skipped.
 */

import { expect, test } from '@playwright/test';
import { LATE_PROJECT, MAX, OLIVIA, openProject, resetDemoData, signIn } from './support';

test.beforeEach(() => resetDemoData());

test('a proposal goes out of date when its task is edited first, and nothing is applied', async ({
  page,
  browser,
}) => {
  // Step 1: Olivia suggests a fix.
  await signIn(page, OLIVIA);
  await openProject(page, LATE_PROJECT);

  await page.getByRole('tab', { name: 'Risks' }).click();
  await page.getByRole('button', { name: 'Suggest a fix' }).first().click();

  await expect(page).toHaveURL(/view=proposals/);
  await expect(page.getByText('Waiting for an owner')).toBeVisible();

  const taskTitle = 'Payments integration';

  await expect(page.getByRole('row').filter({ hasText: taskTitle }).first()).toBeVisible();

  // Step 2: Max edits the same task in a separate session.
  const maxPage = await browser.newPage();

  await signIn(maxPage, MAX);
  await openProject(maxPage, LATE_PROJECT);

  await maxPage.getByRole('tab', { name: 'Board' }).click();
  await maxPage.getByRole('button', { name: taskTitle }).click();

  const editor = maxPage.getByRole('dialog');
  await expect(editor).toBeVisible();

  const priority = editor.getByLabel('Priority');
  await expect(priority).toHaveValue('URGENT');
  await priority.selectOption('HIGH');

  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).not.toBeVisible();

  // Step 3: Olivia reloads and sees the stale warning.
  await page.reload();

  await expect(
    page
      .getByRole('row')
      .filter({ hasText: taskTitle })
      .filter({ hasText: /changed since/i })
      .first(),
  ).toBeVisible();

  // Step 4: Olivia attempts to approve the stale proposal.
  await page
    .getByRole('button', {
      name: /^Approve and apply/,
    })
    .click();

  await page
    .getByRole('dialog')
    .getByRole('button', {
      name: 'Approve and apply',
    })
    .click();

  await expect(
    page.getByRole('alert').filter({
      hasText: `${taskTitle}” was changed after this proposal was made.`,
    }),
  ).toBeVisible();

  await expect(page.getByText('Out of date', { exact: true })).toBeVisible();

  // Step 5: Verify nothing was applied.
  await page.getByRole('tab', { name: 'Activity' }).click();
  // Wait for the feed: Max's edit must be there...
  await expect(page.getByText(`Max Member updated “${taskTitle}”`)).toBeVisible();
  // ...then prove the proposal's changes are not.
  await expect(page.getByText('(from an approved proposal)')).toHaveCount(0);

  await maxPage.close();
});
