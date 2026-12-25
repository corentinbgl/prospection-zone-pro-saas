import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results/playwright',
  testIgnore: '**/stripe-real/**',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:14200',
    locale: 'fr-FR',
  },
  webServer: [
    {
      command: 'npm run start:test -w @prospection/backend',
      url: 'http://127.0.0.1:13000/api/health',
      reuseExistingServer: false,
    },
    {
      command: 'npm run dev:test -w @prospection/frontend',
      url: 'http://127.0.0.1:14200',
      reuseExistingServer: false,
    },
  ],
});
