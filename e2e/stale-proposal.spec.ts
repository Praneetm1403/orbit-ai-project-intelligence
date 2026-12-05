import { expect, test } from '@playwright/test';
import { LATE_PROJECT, MAX, OLIVIA, openProject, resetDemoData, signIn } from './support';

test.beforeEach(() => resetDemoData());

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
test.fixme('a proposal goes out of date when its task is edited first, and nothing is applied', async ({
  page,
  browser,
}) => {
  // Step 1: Olivia suggests a fix.
  await signIn(page, OLIVIA);
  await openProject(page, LATE_PROJECT);

  // Steps 2–5: your code here.
  void browser;
  void MAX;
  await expect(page).toHaveURL(/./);
});
