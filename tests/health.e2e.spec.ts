import { expect, test } from '@playwright/test';

test('affiche la réponse PostgreSQL transmise par le proxy Angular', async ({ page }) => {
  const healthRequest = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/health',
  );

  await page.goto('/etat');

  const health = await healthRequest;
  expect(health.ok()).toBe(true);
  expect(await health.json()).toEqual({ status: 'ok', database: 'up' });
  await expect(page.getByRole('status')).toHaveText('API connectée à PostgreSQL.');
});
