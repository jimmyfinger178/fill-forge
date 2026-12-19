import { defineConfig } from '@playwright/test';

// E2E tests load the unpacked extension (dist-e2e) into Chromium and drive the local demo page.
// The manifest used for e2e adds http://127.0.0.1/* host permission so the service worker can
// inject content.js without a user gesture; the shipped manifest stays activeTab-only.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: 'test-results',
  webServer: {
    command: 'node scripts/serve-demo.mjs',
    url: 'http://127.0.0.1:4173/demo/',
    reuseExistingServer: true,
    timeout: 15_000,
  },
  use: {
    headless: false,
    viewport: { width: 1280, height: 900 },
    locale: 'ru-RU',
    trace: 'off',
    video: 'off',
  },
});
