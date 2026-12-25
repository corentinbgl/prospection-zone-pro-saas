import { expect, test, type Page } from '@playwright/test';
import type { BillingAccount, BillingInvoice } from '@prospection/shared';

const operation = process.env.PZ_STRIPE_REAL_STEP;
test.skip(
  !operation,
  'Définir explicitement PZ_STRIPE_REAL_STEP après configuration du bac à sable.',
);

async function account(page: Page) {
  const email = process.env.PZ_STRIPE_REAL_EMAIL;
  const password = process.env.PZ_STRIPE_REAL_PASSWORD;
  if (!email || !password)
    throw new Error('Renseigner les identifiants du compte pilote de test dans l’environnement.');
  await page.goto('/connexion');
  await page.getByLabel('Adresse email').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app\//);
  const response = await page.request.get('/api/billing/account');
  expect(response.status()).toBe(200);
  const data = (await response.json()) as BillingAccount;
  expect(data.stripeConfigured).toBe(true);
  expect(data.owner).toBe(true);
  return data;
}

test('ouvre une session hébergée de test en passant par le catalogue réel', async ({ page }) => {
  test.skip(operation !== 'checkout', 'Réservé au contrôle Checkout.');
  await account(page);
  await page.goto('/app/abonnement');
  const offer = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Starter', exact: true }) });
  await offer.getByRole('button', { name: 'Ouvrir Stripe en mode test' }).click();
  await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\/.+cs_test_/, { timeout: 20000 });
});

test('vérifie l’état réconcilié après une opération du bac à sable', async ({ page }) => {
  test.skip(operation !== 'etat', 'Réservé au contrôle après une opération de paiement.');
  const result = await account(page);
  const expected = process.env.PZ_STRIPE_REAL_STATUS;
  if (!expected) throw new Error('Renseigner le statut Stripe attendu dans PZ_STRIPE_REAL_STATUS.');
  expect(result.status).toBe(expected);
  if (expected === 'ACTIVE' || expected === 'CANCEL_SCHEDULED') {
    const response = await page.request.get('/api/billing/invoices');
    const invoices = (await response.json()) as BillingInvoice[];
    expect(response.status()).toBe(200);
    expect(invoices.some((invoice) => invoice.status === 'paid')).toBe(true);

    await page.goto('/app/abonnement');
    const offer = page.locator('section').filter({
      has: page.getByRole('heading', { name: result.plan.name, level: 2, exact: true }),
    });
    await expect(
      offer.getByText(expected === 'ACTIVE' ? 'Actif' : 'Résiliation programmée', {
        exact: true,
      }),
    ).toBeVisible();
    const invoiceList = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Factures', exact: true }),
    });
    await expect(invoiceList.getByText(/· Payée/).first()).toBeVisible();
  }
});
