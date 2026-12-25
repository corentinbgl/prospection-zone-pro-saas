import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  captureLink,
  resetSubject,
  verificationSubject,
} from '../apps/backend/src/testing/mailpit.js';

const initialPassword = 'un premier mot de passe de navigateur';
const resetPassword = 'un nouveau mot de passe de navigateur';
const changedPassword = 'une phrase de passe encore plus longue';

async function signup(page: Page) {
  const id = randomUUID();
  const email = `${id}@browser.example.test`;
  const name = `Équipe navigateur ${id.slice(0, 8)}`;
  await page.goto('/');
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Commencer gratuitement', exact: true })
    .first()
    .click();
  await page.getByLabel('Prénom', { exact: true }).fill('Camille');
  await page.getByLabel('Nom', { exact: true }).fill('Martin');
  await page.getByLabel('Nom de l’organisation').fill(name);
  await page.getByLabel('Adresse email').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(initialPassword);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('status')).toContainText('lien de vérification');
  const link = await captureLink(email, verificationSubject);
  await page.goto(link.href);
  await expect(page).toHaveURL(/\/verification-email$/);
  await page.getByRole('button', { name: 'Vérifier mon email' }).click();
  await expect(page.getByRole('status')).toContainText('adresse email est vérifiée');
  return { email, name };
}

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/connexion');
  await page.getByLabel('Adresse email').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
}

test('inscription, vérification Mailpit, session après actualisation, profil et refus administrateur', async ({
  page,
}) => {
  const anonymousSession = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/auth/me' && response.status() === 401,
  );
  await page.goto('/app/dashboard');
  await anonymousSession;
  await expect(page).toHaveURL(/\/connexion$/);
  const { email, name } = await signup(page);
  await login(page, email, initialPassword);
  await expect(page.getByRole('main').getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByText(/Propriétaire/)).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  await expect(page.getByRole('main').getByText(name, { exact: true })).toBeVisible();

  const sessionCookie = (await page.context().cookies()).find(({ name }) => name === 'pz_session');
  expect({ httpOnly: sessionCookie?.httpOnly, sameSite: sessionCookie?.sameSite }).toEqual({
    httpOnly: true,
    sameSite: 'Lax',
  });
  expect(await page.evaluate(() => localStorage.length)).toBe(0);

  await page
    .getByRole('navigation', { name: 'Navigation client' })
    .getByRole('link', { name: 'Mon profil', exact: true })
    .click();
  await page.getByLabel('Prénom').fill('Alex');
  await page.getByLabel('Téléphone (facultatif)').fill('0612345678');
  await page.getByRole('button', { name: 'Enregistrer le profil' }).click();
  await expect(page.getByRole('status')).toHaveText('Profil enregistré.');
  await page.reload();
  await expect(page.getByLabel('Prénom')).toHaveValue('Alex');

  await page.goto('/admin/dashboard');
  await expect(page).toHaveURL(/\/403$/);
  await expect(page.getByRole('heading', { name: 'Accès refusé' })).toBeVisible();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  await page.goto('/app/profil');
  await expect(page).toHaveURL(/\/connexion$/);
});

test('réinitialise le mot de passe depuis Mailpit et révoque les sessions précédentes', async ({
  page,
  browser,
}) => {
  const { email } = await signup(page);
  await login(page, email, initialPassword);

  const recovery = await browser.newPage();
  try {
    await recovery.goto('/mot-de-passe-oublie');
    await recovery.getByLabel('Adresse email').fill(email);
    await recovery.getByRole('button', { name: 'Envoyer un lien' }).click();
    await expect(recovery.getByRole('status')).toContainText('recevrez un lien');
    const link = await captureLink(email, resetSubject);
    await recovery.goto(link.href);
    await expect(recovery).toHaveURL(/\/reinitialisation-mot-de-passe$/);
    await recovery.getByLabel('Nouveau mot de passe').fill(resetPassword);
    await recovery.getByRole('button', { name: 'Réinitialiser mon mot de passe' }).click();
    await expect(recovery.getByRole('status')).toContainText('mot de passe a été réinitialisé');

    await page.reload();
    await expect(page).toHaveURL(/\/connexion$/);
    await login(recovery, email, resetPassword);

    await recovery.getByRole('link', { name: 'Paramètres', exact: true }).click();
    await expect(recovery.getByText('Session actuelle')).toBeVisible();
    await recovery.getByLabel('Mot de passe actuel', { exact: true }).fill(resetPassword);
    await recovery.getByLabel('Nouveau mot de passe', { exact: true }).fill(changedPassword);
    await recovery.getByRole('button', { name: 'Modifier le mot de passe' }).click();
    await recovery
      .getByRole('dialog')
      .getByRole('button', { name: 'Confirmer la modification' })
      .click();
    await expect(recovery.getByRole('status')).toContainText('Mot de passe modifié');
    await recovery.getByRole('button', { name: 'Fermer cette session' }).click();
    await recovery
      .getByRole('dialog')
      .getByRole('button', { name: 'Confirmer la fermeture' })
      .click();
    await expect(recovery).toHaveURL(/\/connexion$/);
    await login(recovery, email, changedPassword);
  } finally {
    await recovery.close();
  }
});

test('affiche une page introuvable pour une adresse inconnue', async ({ page }) => {
  await page.goto('/adresse-inconnue');
  await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible();
});
