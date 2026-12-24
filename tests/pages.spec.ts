import { expect, test } from '@playwright/test';

test('every page in the menu opens', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  // Stands in for Cribl: every request gets an empty list.
  await page.addInitScript(() => Object.assign(window, { CRIBL_API_URL: '/api/v1' }));
  await page.route('**/api/v1/**', (route) => route.fulfill({ json: { items: [], count: 0 } }));

  // The Nodes page also shows the Coverage link.
  await page.goto('/nodes');
  const menu = page.locator('.nav-link');
  await expect(menu.first()).toBeVisible();
  const paths = await menu.evaluateAll((links) => links.map((link) => link.getAttribute('href')!));

  for (const [index, path] of paths.entries()) {
    const link = page.locator(`.nav-link[href="${path}"]`);
    await link.click();
    // The menu marks a link active when its page is on screen.
    await expect(link).toHaveClass(/active/);
    await expect(page.locator('.content')).not.toBeEmpty();
    // Numbered in menu order, such as 01-overview.png.
    const number = String(index + 1).padStart(2, '0');
    const name = `${number}-${path.slice(1).replaceAll('/', '-') || 'overview'}`;
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
    expect(errors, path).toEqual([]);
  }
});
