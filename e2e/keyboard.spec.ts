import { expect, test } from '@playwright/test';
import { LATE_PROJECT, OLIVIA, openProject, resetDemoData, signIn } from './support';

/*
 * The keyboard-only path through the main journey (docs/testing.md, "Keyboard"): skip the
 * header, switch views with the arrow keys, open a task from the board and from the graph
 * with Enter, and land back where you were after Escape.
 */
test.beforeAll(() => resetDemoData());

test('the project can be worked with the keyboard alone', async ({ page }) => {
  await signIn(page, OLIVIA);

  // The first Tab stop skips the header.
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await skip.press('Enter');
  await expect(page.locator('main#main')).toBeFocused();

  await openProject(page, LATE_PROJECT);

  // The views are one Tab stop; the arrow keys move between them.
  const board = page.getByRole('tab', { name: 'Board' });
  await board.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Table' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Table' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(board).toBeFocused();

  // Open a task from the board, close it, and carry on from the same card.
  const card = page.getByRole('button', { name: /Security review/ });
  await card.focus();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('dialog', { name: 'Edit task' });
  await expect(editor).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await expect(card).toBeFocused();

  // In the graph, tasks are announced by name and Enter opens them, without saving anything.
  await page.getByRole('tab', { name: 'Graph' }).click();
  const node = page.getByRole('group', { name: /^Payments integration, In progress/ });
  await node.focus();
  await page.keyboard.press('Enter');
  await expect(editor).toBeVisible();
  await expect(editor.getByLabel('Title')).toHaveValue('Payments integration');
  await page.keyboard.press('Escape');
  await expect(node).toBeFocused();
  await expect(
    page.getByRole('group', { name: /waits on Payments integration/ }).first(),
  ).toBeAttached();
});
