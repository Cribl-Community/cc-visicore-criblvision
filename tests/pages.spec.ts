import { expect, test, type Page } from '@playwright/test';

/** Opens each page in the menu, then calls `check` with a name such as `nodes-coverage`. */
async function openEveryPage(page: Page, check: (name: string) => Promise<void>) {
  // The Nodes page also shows the Coverage link.
  await page.goto('/nodes');
  const menu = page.locator('.nav-link');
  await expect(menu.first()).toBeVisible();
  const paths = await menu.evaluateAll((links) => links.map((link) => link.getAttribute('href')!));

  for (const path of paths) {
    const link = page.locator(`.nav-link[href="${path}"]`);
    await link.click();
    // The menu marks a link active when its page is on screen.
    await expect(link).toHaveClass(/active/);
    await check(path.slice(1).replaceAll('/', '-') || 'overview');
  }
}

test('every page opens when Cribl returns nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => Object.assign(window, { CRIBL_API_URL: '/api/v1' }));
  await page.route('**/api/v1/**', (route) => route.fulfill({ json: { items: [], count: 0 } }));

  await openEveryPage(page, async (name) => {
    await expect(page.locator('.content')).not.toBeEmpty();
    expect(errors, name).toEqual([]);
  });
});

test('every page looks like its approved picture', async ({ page }) => {
  // The moment the demo data was captured.
  await page.clock.setFixedTime('2026-07-06T20:15:04Z');

  await openEveryPage(page, async (name) => {
    await expect(page.locator('.load-bar, .spinner')).toHaveCount(0);
    // A window as tall as the page, so the menu fills the picture's full height.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: 1440, height });
    await expect.soft(page).toHaveScreenshot(`${name}.png`);
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});
