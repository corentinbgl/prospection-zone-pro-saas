import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/stripe-real',
  outputDir: './test-results/stripe-real',
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4200',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
