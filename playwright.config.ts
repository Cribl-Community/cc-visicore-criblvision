import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  // The approved pictures come from the PR check. Other systems draw text differently.
  ignoreSnapshots: !process.env.CI,
  snapshotPathTemplate: '{testDir}/pages/{arg}{ext}',
  expect: { toHaveScreenshot: { maxDiffPixels: 100 } },
  use: {
    baseURL: 'http://localhost:4173',
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    timezoneId: 'UTC',
  },
  webServer: { command: 'npm run preview', url: 'http://localhost:4173' },
});
