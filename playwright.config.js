// @ts-check
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './web/test/e2e',
  // サーバーはワーカーごとに別に立てる（web/test/e2e/fixtures.js）ので、並べて走らせてよい
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'line',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    // 別の版の Chromium を使うときに場所を渡す
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
});
