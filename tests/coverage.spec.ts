import { expect, test } from '@playwright/test';

test('Coverage shows the last run before a new one', async ({ page }) => {
  const lastRun = { at: 0, rangeId: '1h', expected: 500, found: 280, deployed: 450, connected: 300, active: 0, online: 320, sent: 288 };
  await page.addInitScript(() => Object.assign(window, { CRIBL_API_URL: '/api/v1' }));
  await page.route('**/api/v1/**', (route) => route.fulfill({ json: { items: [], count: 0 } }));
  await page.route('**/kvstore/vision/prefs', (route) => route.fulfill({ json: { coverage: { lastRun } } }));

  await page.goto('/nodes');
  await page.getByRole('link', { name: 'Coverage' }).click();

  const tile = (label: string) => page.locator('.stat', { hasText: label });
  await expect(tile('Expected').first()).toContainText('500');
  await expect(tile('% of online')).toContainText('90.0%');
  await expect(tile('Missing')).toContainText('220');
});
