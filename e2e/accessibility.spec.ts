import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { LATE_PROJECT, OLIVIA, openProject, resetDemoData, signIn } from './support';

/*
 * Automated accessibility checks (axe-core) against WCAG 2.1 A and AA on every main screen,
 * in the default (dark) theme and the light one. Automated checks find roughly a third of
 * real problems; keyboard use and screen-reader labels are also covered by the journeys,
 * which find everything by role and accessible name, as assistive technology does.
 */
async function expectNoViolations(page: Page, screen: string) {
  // Let entrance animations finish, so colour contrast is measured at full opacity.
  await page.evaluate(() =>
    document.getAnimations().forEach((a) => {
      if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime))) a.finish();
    }),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const summary = violations.map((v) => {
    const nodes = v.nodes.slice(0, 5).map((n) => {
      const why = n.failureSummary?.split('\n').slice(1).join(' ').trim();
      return `${n.target.join(' ')}${why ? `: ${why}` : ''}`;
    });
    return `${v.id} (${v.impact}): ${v.help}\n    ${nodes.join('\n    ')}`;
  });
  // Soft: one run reports every screen's problems, not just the first screen's.
  expect.soft(summary, `Accessibility problems on ${screen}`).toEqual([]);
}

for (const scheme of ['dark', 'light'] as const) {
  test.describe(`${scheme} theme`, () => {
    // Reduced motion: no half-faded text mid-animation (the app honours this setting).
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' });

    test('public pages', async ({ page }) => {
      for (const [path, name] of [
        ['/welcome', 'landing page'],
        ['/login', 'sign-in'],
        ['/register', 'registration'],
        ['/status', 'status page'],
        ['/no-such-page', 'not-found page'],
      ] as const) {
        await page.goto(path);
        await expect(page.locator('main').first()).toBeVisible();
        await expectNoViolations(page, name);
      }
    });

    test('workspace and project screens', async ({ page }) => {
      resetDemoData();
      await signIn(page, OLIVIA);
      await expectNoViolations(page, 'project list');

      await openProject(page, LATE_PROJECT);
      for (const tab of ['Board', 'Table', 'Graph', 'Risks', 'Proposals', 'Activity']) {
        await page.getByRole('tab', { name: tab }).click();
        await page.waitForLoadState('networkidle');
        await expectNoViolations(page, `project ${tab} tab`);
      }

      await page.getByRole('tab', { name: 'Board' }).click();
      await page.getByRole('button', { name: 'Edit' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoViolations(page, 'project editor dialog');
      await page.keyboard.press('Escape');

      await page.getByRole('link', { name: 'Members' }).click();
      await page.waitForLoadState('networkidle');
      await expectNoViolations(page, 'members page');

      await page.getByRole('link', { name: 'Projects' }).click();
      await page.getByRole('link', { name: 'Plan with AI' }).first().click();
      await page.waitForLoadState('networkidle');
      await expectNoViolations(page, 'planner');
      await page.getByRole('button', { name: 'Office move' }).click();
      await page.getByRole('button', { name: 'Generate plan' }).click();
      await expect(page.getByRole('heading', { name: 'Review your plan' })).toBeVisible();
      await expectNoViolations(page, 'plan review');
    });
  });
}
