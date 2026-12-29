import { expect, test } from '@playwright/test';

test('rows, headings and pop-ups work with the keyboard', async ({ page }) => {
  await page.goto('/sources');
  const row = page.locator('.row-expandable').first();
  await row.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'true');

  const heading = page.getByRole('columnheader', { name: 'Group' });
  await heading.press('Enter');
  await expect(heading).toContainText('▾');

  await page.goto('/nodes');
  const node = page.locator('.row-expandable').first();
  await node.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(node).toBeFocused();
});
