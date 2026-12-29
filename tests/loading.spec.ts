import { expect, test } from '@playwright/test';

test('old numbers stay while new ones load and after a failed load', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { CRIBL_API_URL: '/api/v1' }));
  await page.route('**/api/v1/**', (route) => route.fulfill({ json: { items: [], count: 0 } }));
  const message = { id: 'disk', severity: 'error', title: 'Disk full', text: 'Disk full', time: Date.now() };
  await page.route('**/system/messages', (route) => route.fulfill({ json: { items: [message] } }));

  await page.goto('/notifications');
  const errors = page.locator('.stat', { hasText: 'Errors' });
  await expect(errors).toContainText('1');

  let failRequest = () => {};
  const waiting = new Promise<void>((resolve) => (failRequest = resolve));
  await page.route('**/system/messages', async (route) => {
    await waiting;
    await route.fulfill({ status: 500 });
  });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(errors).toContainText('1');

  failRequest();
  await expect(page.getByText("Cribl couldn't complete this request")).toBeVisible();
  await expect(errors).toContainText('1');
});
