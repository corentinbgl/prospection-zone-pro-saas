import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { DataSource } from 'typeorm';
import ExcelJS from 'exceljs';
import {
  captureLink,
  linkToken,
  verificationSubject,
} from '../apps/backend/src/testing/mailpit.js';
import { testEnvironment } from '../apps/backend/src/testing/test-environment.js';
import { grantTestPlan } from '../apps/backend/src/testing/billing-fixture.js';

const settings = testEnvironment();
const password = 'un mot de passe de démonstration isolée';

test('parcourt le CRM de la recherche au rendez-vous et capture les écrans de la phase 5', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const fixture = await registerFixture(page, false, true);
  await signIn(page, fixture.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  const shot = async (name: string) => {
    await page.screenshot({
      path: join(testInfo.project.outputDir, 'phase-5', name + '.png'),
      fullPage: true,
      animations: 'disabled',
    });
  };
  await page.goto('/app/recherche');
  await page.getByLabel('Nom, SIREN ou SIRET').fill('Atelier Démo Apt');
  await page.getByRole('button', { name: 'Lancer la recherche' }).click();
  await page.getByRole('button', { name: 'Ajouter au CRM', exact: true }).click({ timeout: 15000 });
  await expect(page.getByRole('link', { name: 'Déjà dans le CRM' })).toBeVisible();
  await shot('recherche-ajout');
  await page.goto('/app/listes');
  await page.getByLabel('Nom', { exact: true }).fill('Prospection test');
  await page.getByRole('button', { name: 'Créer la liste' }).click();
  await expect(page.getByText('Prospection test · 0 prospects')).toBeVisible();
  await shot('listes');
  await page.goto('/app/prospects');
  await expect(page.getByRole('link', { name: 'Atelier Démo Apt', exact: true })).toBeVisible();
  await shot('prospects');
  await page.getByRole('button', { name: 'Pipeline Kanban' }).click();
  await expect(page.getByRole('link', { name: 'Atelier Démo Apt', exact: true })).toBeVisible();
  await page.getByLabel('Déplacer vers').selectOption('CONTACTED');
  await expect(page.getByRole('heading', { name: 'Contacté (1)' })).toBeVisible();
  await shot('pipeline');
  await page.getByRole('link', { name: 'Atelier Démo Apt', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Contacts', exact: true })).toBeVisible();
  const detailUrl = page.url();
  await page.getByRole('button', { name: 'Ajouter un contact' }).click();
  await page.getByLabel('Nom du contact').fill('Contact de test');
  await page.getByLabel('Téléphone professionnel', { exact: true }).fill('0102030405');
  await page.getByLabel('Contact principal').check();
  await page.getByRole('button', { name: 'Enregistrer le contact' }).click();
  await expect(page.getByRole('link', { name: 'Appeler 0102030405' })).toBeVisible();
  await page.getByLabel('Contenu de la note').fill('Note privée de test.');
  await page.getByRole('button', { name: 'Ajouter la note' }).click();
  await expect(page.getByText('Note privée de test.')).toBeVisible();
  await page.getByRole('button', { name: 'Créer une relance' }).click();
  await page.getByLabel('Intitulé ou motif').fill('Relance de test');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByText(/Relance de test ·/)).toBeVisible();
  await shot('fiche-prospect');
  await page.goto('/app/import');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Import test');
  sheet.addRow(['SIRET', 'Contact']);
  sheet.addRow(['99004000100001', 'Contact de test']);
  const upload = page.getByLabel('Fichier à importer');
  await expect(upload).toBeEnabled();
  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  const [previewResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/crm/import/analyze') &&
        response.request().method() === 'POST',
    ),
    upload.setInputFiles({
      name: 'crm.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    }),
  ]);
  expect(previewResponse.status()).toBe(201);
  await expect(page.getByRole('heading', { name: 'Destination des prospects' })).toBeVisible();
  await expect(page.getByLabel('Nom de la liste')).toHaveValue('crm');
  await shot('import-excel');
  await page.getByRole('button', { name: 'Importer les prospects' }).click();
  await expect(page.getByRole('heading', { name: 'Import terminé' })).toBeVisible();
  await page.goto(detailUrl);
  await page.getByRole('link', { name: 'Enregistrer un appel via le phoning' }).click();
  await page.getByRole('button', { name: 'Commencer le phoning' }).click();
  await expect(page.getByRole('heading', { name: 'Session de phoning' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Appeler 0102030405' })).toBeVisible();
  await shot('phoning');
  await expect(page).toHaveURL(/session=/);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Appeler 0102030405' })).toBeVisible();
  for (const width of [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    if (width === 375) await shot('phoning-mobile');
  }
  await page.getByRole('button', { name: 'Rendez-vous pris', exact: true }).click();
  await page.getByLabel('Motif du rendez-vous').fill('Rendez-vous de test');
  await page.getByRole('button', { name: 'Enregistrer et passer au suivant' }).click();
  await expect(page.getByRole('heading', { name: 'Session terminée' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/app/calendrier');
  await expect(page.getByRole('heading', { name: /^lun\. \d+$/ })).toBeVisible();
  await expect(page.getByText('Rendez-vous de test', { exact: true })).toBeVisible();
  await shot('calendrier');
  await page.goto('/app/relances');
  await expect(page.getByRole('heading', { name: 'Relance de test' })).toBeVisible();
  await shot('relances');
  await page.goto('/app/dashboard');
  await expect(page.getByText('Appels aujourd’hui', { exact: true })).toBeVisible();
  await shot('tableau-de-bord');
});

test('importe un CSV en lot et traite une liste depuis le phoning mobile', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  const fixture = await registerFixture(page, false, true);
  await signIn(page, fixture.email);
  const shot = (name: string) =>
    page.screenshot({
      path: join(testInfo.project.outputDir, 'phase-5-1', name + '.png'),
      fullPage: true,
      animations: 'disabled',
    });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/app/prospects');
  await expect(page.getByRole('link', { name: 'Consulter mes listes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Créer une liste' })).toBeVisible();
  await page.getByRole('link', { name: 'Importer un fichier' }).click();
  const upload = page.getByLabel('Fichier à importer');
  await expect(upload).toBeEnabled();
  await upload.setInputFiles({
    name: 'Appels Apt.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Nom de l’entreprise;Ville;Nom du gérant ou dirigeant;SIRET;Adresse complète\nAtelier Démo Apt;Apt;Léa Démo;99004000100001;10 Rue des Ateliers\nAtelier Démo Calavon;Apt;Léa Démo;99004000200001;10 Rue des Ateliers\nException;Apt;;12;',
    ),
  });
  await expect(page.getByLabel('Nom de la liste')).toHaveValue('Appels Apt');
  await expect(page.getByRole('button', { name: 'Importer les prospects' })).toBeEnabled();
  await shot('import-destination');
  await page.getByRole('button', { name: 'Importer les prospects' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await shot('import-progression');
  await expect(page).toHaveURL(/import=/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Import terminé' })).toBeVisible({
    timeout: 15000,
  });
  await shot('import-bilan');
  await page.getByText('Lignes à vérifier et lignes exclues').click();
  await expect(page.getByText('SIRET invalide.')).toBeVisible();
  const [report] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Télécharger les lignes non importées' }).click(),
  ]);
  expect(report.suggestedFilename()).toBe('lignes-non-importees.csv');
  await page.getByRole('link', { name: 'Commencer le phoning' }).click();
  await expect(page.getByRole('button', { name: /Appels Apt/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await shot('phoning-liste');
  await page.goto('/app/listes');
  await page.getByRole('link', { name: 'Phoning · Appels Apt' }).click();
  await expect(page.getByRole('button', { name: /Appels Apt/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.goto('/app/phoning');
  await page.getByRole('button', { name: /Appels Apt/ }).click();
  await page.getByRole('button', { name: 'Commencer le phoning' }).click();
  await expect(page.getByRole('heading', { name: 'Session de phoning' })).toBeVisible();
  const google = page.getByRole('link', { name: 'Chercher le numéro sur Google' });
  const query = await google.getAttribute('href');
  expect(new URL(query!).searchParams.get('q')).toMatch(/Atelier Démo (Apt|Calavon) Apt/);
  const company = await page.locator('article h3').first().innerText();
  await page.setViewportSize({ width: 375, height: 850 });
  await shot('phoning-sans-telephone-mobile');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await shot('phoning-mobile-sombre');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByLabel('Téléphone professionnel').fill('0102030407');
  await page.getByRole('button', { name: 'Enregistrer le contact' }).click();
  await expect(page.getByRole('link', { name: 'Appeler 0102030407' })).toHaveAttribute(
    'href',
    'tel:0102030407',
  );
  await page.getByRole('button', { name: 'À rappeler', exact: true }).click();
  await expect(page.getByLabel('Date et heure du rappel')).not.toHaveValue('');
  await shot('phoning-rappel-mobile');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: 'Enregistrer et passer au suivant' }).click();
  await expect(page.locator('article h3').first()).not.toHaveText(company);
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect(page.getByText('Session en pause.', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Reprendre la session' }).click();
  await expect(google).toBeVisible();
  await page.getByRole('button', { name: 'Numéro incorrect ou introuvable' }).click();
  await page.getByRole('button', { name: 'Enregistrer et passer au suivant' }).click();
  await expect(page.getByRole('heading', { name: 'Session terminée' })).toBeVisible();
  await expect(page.getByText('1 appel enregistré.')).toBeVisible();
});

async function capture(page: Page, testInfo: TestInfo, file: string): Promise<void> {
  if (process.env.PZ_CAPTURE_UI !== '1') return;
  await page.screenshot({
    path: join(testInfo.project.outputDir, 'phase-3', file),
    animations: 'disabled',
    fullPage: true,
  });
}

async function captureSearch(page: Page, testInfo: TestInfo, file: string): Promise<void> {
  if (process.env.PZ_CAPTURE_REAL_TILES === '1' && (await page.locator('.business-map').count())) {
    await page.waitForFunction(
      () => {
        const tiles = Array.from(
          document.querySelectorAll<HTMLImageElement>('.business-map img.leaflet-tile'),
        );
        return tiles.length > 0 && tiles.every((tile) => tile.complete && tile.naturalWidth > 0);
      },
      undefined,
      { timeout: 10000 },
    );
  }
  await page.screenshot({
    path: join(testInfo.project.outputDir, 'phase-4', file),
    animations: 'disabled',
    fullPage: true,
  });
}

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const source = message.location().url;
    const expectedGuest = source.endsWith('/api/auth/me') && message.text().includes('401');
    const expectedAccessDenial =
      source.endsWith('/api/admin/access') && message.text().includes('403');
    if (!expectedGuest && !expectedAccessDenial) {
      errors.push(message.text());
    }
  });
  return errors;
}

async function registerFixture(page: Page, admin = false, commercial = false) {
  const id = randomUUID();
  const email = `${id}@design.example.test`;
  const name = `Équipe démo ${id.slice(0, 6)}`;
  const request = async (path: string, data: object) => {
    expect((await page.request.get('/api/auth/csrf')).status()).toBe(204);
    const cookie = (await page.context().cookies()).find(({ name }) => name === 'XSRF-TOKEN');
    if (!cookie) throw new Error('Cookie CSRF absent de la pile de test.');
    return page.request.post(path, {
      data,
      headers: { Origin: settings.appOrigin, 'X-XSRF-TOKEN': cookie.value },
    });
  };
  expect(
    (
      await request('/api/auth/register', {
        email,
        password,
        firstName: 'Camille',
        lastName: 'Démo',
        organizationName: name,
      })
    ).status(),
  ).toBe(202);
  const token = linkToken(await captureLink(email, verificationSubject));
  expect((await request('/api/auth/verify-email', { token })).status()).toBe(204);

  const secondId = randomUUID();
  const secondName = `Équipe secondaire ${id.slice(0, 6)}`;
  await withFixtureDatabase((database) =>
    database.transaction(async (manager) => {
      const [user] = await manager.query<{ id: string }[]>(
        'SELECT id FROM users WHERE email = $1',
        [email],
      );
      if (commercial) {
        const [membership] = await manager.query<{ org: string }[]>(
          "SELECT organization_id AS org FROM organization_members WHERE user_id=$1 AND role='OWNER'",
          [user.id],
        );
        await grantTestPlan(manager, membership.org, user.id);
      }
      if (admin) {
        await manager.query("UPDATE users SET global_role = 'SUPER_ADMIN' WHERE id = $1", [
          user.id,
        ]);
      } else {
        await manager.query('INSERT INTO organizations (id, name, slug) VALUES ($1, $2, $3)', [
          secondId,
          secondName,
          secondId,
        ]);
        await manager.query(
          "INSERT INTO organization_members (user_id, organization_id, role) VALUES ($1, $2, 'VIEWER')",
          [user.id, secondId],
        );
      }
    }),
  );
  return { email, name, secondId, secondName };
}

async function withFixtureDatabase(
  action: (database: DataSource) => Promise<unknown>,
): Promise<void> {
  const environment = settings.values;
  const database = new DataSource({
    type: 'postgres',
    host: environment.POSTGRES_HOST,
    port: Number(environment.POSTGRES_PORT),
    database: environment.POSTGRES_DB,
    username: environment.POSTGRES_USER,
    password: environment.POSTGRES_PASSWORD,
  });
  await database.initialize();
  try {
    const [target] = await database.query<{ database: string; user: string }[]>(
      'SELECT current_database() AS database, current_user AS "user"',
    );
    if (target.database !== 'prospection_zone_pro_test' || target.user !== 'prospection_test') {
      throw new Error('Les fixtures nécessitent PostgreSQL de test.');
    }
    await action(database);
  } finally {
    await database.destroy();
  }
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto('/connexion');
  await page.getByLabel('Adresse email').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  const toggle = page.getByRole('button', { name: 'Afficher le mot de passe' });
  await toggle.click();
  await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveAttribute('type', 'text');
  await toggle.click();
  await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveAttribute(
    'type',
    'password',
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
}

test('la vitrine mène aux tarifs, à la maquette, aux brouillons et à l’inscription', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Trouvez les entreprises de votre secteur en quelques clics.',
    { timeout: 15000 },
  );
  await expect(page.getByRole('img', { name: /carte illustrative/i })).toBeVisible();
  expect(
    await page
      .getByRole('img', { name: /carte illustrative/i })
      .evaluate((element: HTMLImageElement) => element.naturalWidth),
  ).toBeGreaterThan(0);
  await capture(page, testInfo, 'accueil.png');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Aller au contenu' })).toBeFocused();

  const navigation = page.getByRole('navigation', { name: 'Navigation principale' });
  await navigation.getByRole('link', { name: 'Tarifs' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tarifs');
  await expect(page.getByText('39 €', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Annuel' }).click();
  await expect(page.getByText('390 €', { exact: true })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('20 000 nouveaux SIRET exportables par mois');
  await page.getByRole('button', { name: 'Mensuel' }).click();
  await expect(page.getByText('39 €', { exact: true })).toBeVisible();
  await capture(page, testInfo, 'tarifs.png');

  const legal = page.getByRole('navigation', { name: 'Informations juridiques' });
  for (const [label, heading] of [
    ['Mentions légales', 'Éditeur du service'],
    ['Conditions d’utilisation', 'Respecter les personnes contactées'],
    ['Conditions de vente', 'Renouvellement et résiliation'],
    ['Confidentialité', 'Cookies et préférences'],
  ]) {
    await legal.getByRole('link', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.getByText('Brouillon juridique — à valider')).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow');
  }
  await page.getByRole('link', { name: 'Démonstration' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Démonstration');
  await expect(page.getByRole('img', { name: /carte illustrative/i })).toBeVisible();
  await navigation.getByRole('link', { name: 'Fonctionnalités' }).click();
  await expect(page.getByRole('heading', { name: 'Recherche géographique' })).toBeVisible();
  await expect(page.locator('meta[name=description]')).toHaveAttribute(
    'content',
    /modules disponibles/,
  );
  await navigation.getByRole('link', { name: 'Solutions' }).click();
  await expect(page.getByRole('heading', { name: 'Télécommunications' })).toBeVisible();
  await navigation.getByRole('link', { name: 'Contact' }).click();
  await expect(page.getByText('Le canal de contact est en préparation.')).toBeVisible();
  await navigation.getByRole('link', { name: 'Accueil' }).click();
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Commencer gratuitement', exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/inscription$/);
  const notices = page.getByRole('navigation', { name: 'Informations avant inscription' });
  await expect(notices.getByRole('link', { name: 'Conditions d’utilisation' })).toHaveAttribute(
    'href',
    '/cgu',
  );
  await expect(notices.getByRole('link', { name: 'Politique de confidentialité' })).toHaveAttribute(
    'href',
    '/confidentialite',
  );
  await capture(page, testInfo, 'inscription.png');
  const signInLink = page.getByRole('link', { name: 'Connexion', exact: true });
  await signInLink.hover();
  await expect(signInLink).toHaveCSS('background-color', 'rgb(37, 54, 80)');
  await signInLink.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Se connecter');
  await capture(page, testInfo, 'connexion.png');
  expect(errors).toEqual([]);
});

test('la vitrine, les tarifs et les formulaires s’adaptent aux quatre largeurs', async ({
  page,
}) => {
  for (const width of [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/tarifs', '/inscription']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const overflowing = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflowing, `${path} à ${width} px`).toBe(false);
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Ouvrir le menu' });
  await trigger.click();
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

test('le thème suit le système puis conserve la préférence choisie', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/');
  const root = page.locator('html');
  const theme = page.getByRole('combobox', { name: 'Thème' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(theme).toHaveValue('system');
  await theme.selectOption('light');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await theme.selectOption('dark');
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['pz-theme']);
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await theme.selectOption('system');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('pz-theme'))).toBeNull();
});

test('l’espace client sélectionne une organisation et garde le menu accessible sur mobile', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const fixture = await registerFixture(page);
  await signIn(page, fixture.email);
  const main = page.getByRole('main');
  const nav = page.getByRole('navigation', { name: 'Navigation client' });
  await expect(main.getByText(fixture.name, { exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Tableau de bord' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow');
  await page.getByRole('button', { name: 'Réduire le menu' }).click();
  await expect(page.getByRole('button', { name: 'Déplier le menu' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await page.getByRole('button', { name: 'Déplier le menu' }).click();
  await capture(page, testInfo, 'tableau-de-bord.png');

  await page.getByRole('combobox', { name: 'Organisation active' }).selectOption(fixture.secondId);
  await expect(main.getByText(fixture.secondName, { exact: true })).toBeVisible();
  const accountLoaded = page.waitForResponse('**/api/billing/account');
  await page.reload();
  await expect(main.getByText(fixture.secondName, { exact: true })).toBeVisible();
  expect((await accountLoaded).ok()).toBe(true);

  const checks: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/auth/me' || path === '/api/billing/account') checks.push(path);
  });
  await nav.getByRole('link', { name: 'Historique des recherches' }).click();
  await expect(page).toHaveURL(/\/app\/historique$/);
  await nav.getByRole('link', { name: 'Support', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/support$/);
  await nav.getByRole('link', { name: 'Tableau de bord' }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
  expect(checks).toEqual([]);

  await page.getByRole('combobox', { name: 'Thème' }).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await capture(page, testInfo, 'theme-sombre.png');
  await page.getByRole('combobox', { name: 'Thème' }).selectOption('light');

  await nav.getByRole('link', { name: 'Mon profil' }).click();
  await expect(main.getByRole('heading', { name: 'Mon profil' })).toBeVisible();
  await capture(page, testInfo, 'profil.png');

  for (const width of [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const overflowing = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflowing, `profil à ${width} px`).toBe(false);
  }

  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Ouvrir le menu de navigation' }).click();
  await expect(nav).toBeVisible();
  await capture(page, testInfo, 'navigation-mobile.png');
  await nav.getByRole('link', { name: 'Mes tournées' }).click();
  await expect(
    main.getByRole('heading', { name: 'Tournées optimisées', exact: true }),
  ).toBeVisible();
  await expect(main.getByText('Disponible à partir de l’offre')).toBeVisible();
  await expect(nav).toBeHidden();
  await page.getByRole('button', { name: 'Ouvrir le menu de navigation' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Ouvrir le menu de navigation' })).toBeFocused();
  expect(errors).toEqual([]);
});

test('les routes administratives et privées sont protégées et l’administrateur peut naviguer', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin/paiements');
  await expect(page).toHaveURL(/\/connexion$/);
  const fixture = await registerFixture(page, true);
  try {
    await signIn(page, fixture.email);
    await page.getByLabel('Menu du profil').click();
    await page.getByRole('link', { name: 'Administration', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Super administration');
    await expect(page.getByText('Accès administrateur vérifié')).toBeVisible();
    await capture(page, testInfo, 'administration.png');
    const admin = page.getByRole('navigation', { name: 'Navigation administrative' });
    await admin.getByRole('link', { name: 'Paiements' }).click();
    await expect(
      page.getByRole('heading', { name: 'Paiements et factures', exact: true }),
    ).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    await page.getByRole('button', { name: 'Ouvrir le menu de navigation' }).click();
    await page.getByLabel('Retour à l’espace client').click();
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    await page.getByLabel('Menu du profil').click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/connexion$/);
    await page.goto('/app/recherche');
    await expect(page).toHaveURL(/\/connexion$/);
    expect(errors).toEqual([]);
  } finally {
    await withFixtureDatabase((db) =>
      db.query("UPDATE users SET global_role = 'USER' WHERE email = $1", [fixture.email]),
    );
  }
});

test('le support traite un ticket entre le client et l’administration', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000);
  const customer = await registerFixture(page);
  const agent = await browser.newPage({ baseURL: settings.appOrigin, locale: 'fr-FR' });
  const admin = await registerFixture(agent, true);
  const subject = 'Facture ' + randomUUID();
  try {
    await signIn(page, customer.email);
    await page.goto('/app/support');
    await page.getByRole('button', { name: 'Nouveau ticket' }).click();
    await page.getByLabel('Sujet').fill(subject);
    await page.getByLabel('Message', { exact: true }).fill('Comment consulter ma facture ?');
    await page.getByRole('button', { name: 'Envoyer le ticket' }).click();
    const conversation = page.getByRole('region', { name: 'Conversation' });
    await expect(conversation).toContainText('À traiter');
    await page.getByLabel('Organisation active').selectOption(customer.secondId);
    await expect(page.getByText('Aucun ticket pour ce filtre.')).toBeVisible();
    await expect(conversation).not.toContainText(subject);
    await signIn(agent, admin.email);
    await agent.goto('/admin/support');
    await agent.getByRole('combobox', { name: 'Statut', exact: true }).selectOption('OPEN');
    await agent.getByRole('button', { name: new RegExp(subject) }).click();
    await agent.getByLabel('Réponse', { exact: true }).fill('Ouvrez Mon abonnement.');
    await agent.getByRole('button', { name: 'Envoyer la réponse' }).click();
    await expect(agent.getByRole('region', { name: 'Conversation' })).toContainText('Répondu');
    await agent.getByRole('button', { name: 'Fermer le ticket' }).click();
    await expect(agent.getByRole('button', { name: 'Rouvrir le ticket' })).toBeVisible();
    await page.getByLabel('Organisation active').selectOption({ label: customer.name });
    await page.getByRole('button', { name: new RegExp(subject) }).click();
    await expect(conversation).toContainText('Ouvrez Mon abonnement.');
    await expect(conversation).toContainText('Fermé');
    await page.getByRole('button', { name: 'Rouvrir le ticket' }).click();
    await expect(conversation).toContainText('À traiter');
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
  } finally {
    await agent.close();
    await withFixtureDatabase((db) =>
      db.query("UPDATE users SET global_role = 'USER' WHERE email = $1", [admin.email]),
    );
  }
});

test('la recherche multi-communes garde son historique et permet de consulter et exporter les résultats', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  const fixture = await registerFixture(page, false, true);
  await signIn(page, fixture.email);
  await page.goto('/app/recherche');
  await expect(page.getByRole('heading', { name: 'Rechercher des entreprises' })).toBeVisible();
  await page.getByLabel('Rechercher par').selectOption('communes');
  const input = page.getByRole('searchbox', { name: 'Ajouter une commune' });
  await input.fill('84400');
  await page.getByRole('button', { name: /^Apt · 84003/ }).click();
  await input.fill('Saturnin');
  await page.getByRole('button', { name: /^Saint-Saturnin-lès-Apt · 84118/ }).click();
  await expect(
    page.getByRole('list', { name: 'Communes sélectionnées' }).getByRole('listitem'),
  ).toHaveCount(2);
  await captureSearch(page, testInfo, 'multi-communes.png');
  await page.getByRole('button', { name: 'Lancer la recherche' }).click();
  await expect(page.getByRole('link', { name: 'Atelier Démo Apt', exact: true })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText('Terminée', { exact: true })).toBeVisible();
  await expect(page.getByText('5 établissements après filtrage')).toBeVisible();
  await captureSearch(page, testInfo, 'resultats.png');
  const url = page.url();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(page.getByText('5 établissements après filtrage')).toBeVisible();
  await page.getByLabel('Ancienneté de l’entreprise').selectOption('true');
  await expect(page.getByText('3 établissements après filtrage')).toBeVisible();
  await page.getByRole('button', { name: 'Sélectionner tous les résultats filtrés' }).click();
  await expect(page.getByText('3 sélectionnés')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exporter Excel' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  await page.getByRole('link', { name: 'Atelier Démo Apt', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Atelier Démo Apt', exact: true })).toBeVisible();
  await expect(page.getByText('10 Rue des Ateliers 84400 Apt', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Google Maps' })).toHaveAttribute(
    'href',
    /10%20Rue%20des%20Ateliers/,
  );
  await captureSearch(page, testInfo, 'fiche-entreprise.png');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('link', { name: 'Retour à la recherche' }).click();
  await expect(page.getByRole('link', { name: 'Atelier Démo Apt', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await captureSearch(page, testInfo, 'interface-mobile.png');
  expect(errors).toEqual([]);
});

test('la carte permet de dessiner un rayon et de modifier un polygone', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  const fixture = await registerFixture(page, false, true);
  await signIn(page, fixture.email);
  await page.goto('/app/carte');
  const map = page.getByRole('region', { name: 'Carte interactive des établissements' });
  await expect(map).toBeVisible();
  await page.getByLabel('Latitude', { exact: true }).fill('43.878');
  await page.getByLabel('Longitude', { exact: true }).fill('5.398');
  await page.getByLabel(/Rayon à vol/).fill('1');
  await expect(map.locator('.leaflet-overlay-pane path')).toHaveCount(1);
  await page.getByRole('button', { name: 'Lancer la recherche' }).click();
  await expect(page.getByText('Résultats partiels', { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByText('3 établissements après filtrage')).toBeVisible();
  await captureSearch(page, testInfo, 'recherche-cartographique.png');
  await page.getByLabel('Rechercher par').selectOption('polygon');
  const bounds = await map.boundingBox();
  if (!bounds) throw new Error('Surface cartographique absente.');
  for (const [x, y] of [
    [0.35, 0.35],
    [0.65, 0.35],
    [0.65, 0.65],
    [0.35, 0.65],
  ]) {
    await page.mouse.click(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
  }
  await expect(page.getByText('4 / 40 sommets')).toBeVisible();
  await page.getByRole('button', { name: 'Retirer le dernier point' }).click();
  await expect(page.getByText('3 / 40 sommets')).toBeVisible();
  await expect(map.locator('.business-map-handle')).toHaveCount(3);
  await captureSearch(page, testInfo, 'polygone.png');
  await page.getByRole('button', { name: 'Lancer la recherche' }).click();
  await expect(page.getByText(/Critères appliqués · Polygone/)).toBeVisible();
  await expect(page.getByText('Résultats partiels', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('les tuiles restent dans la carte sur quatre largeurs et dans les deux thèmes', async ({
  page,
}, testInfo) => {
  const errors = trackPageErrors(page);
  if (process.env.PZ_CAPTURE_REAL_TILES !== '1') {
    await page.route('https://tiles.fixture.test/**', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cfe2df"/></svg>',
      }),
    );
    await page.route('**/api/search/references', async (route) => {
      const response = await route.fetch();
      const references = await response.json();
      await route.fulfill({
        response,
        json: {
          ...references,
          tiles: { url: 'https://tiles.fixture.test/{z}/{x}/{y}', attribution: 'Fond de test' },
        },
      });
    });
  }
  const fixture = await registerFixture(page, false, true);
  await signIn(page, fixture.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/app/recherche');
  await page.getByLabel('Nom, SIREN ou SIRET').fill('Atelier Démo Apt');
  await page.getByRole('button', { name: 'Lancer la recherche' }).click();
  await expect(page.getByRole('link', { name: 'Atelier Démo Apt', exact: true })).toBeVisible({
    timeout: 15000,
  });
  const map = page.getByRole('region', { name: 'Carte interactive des établissements' });
  const initialSurface = await map.elementHandle();
  await expect(page.getByRole('status').filter({ hasText: 'Terminée' })).toBeVisible();
  if (!initialSurface) throw new Error('Surface cartographique absente.');
  const firstTile = map.locator('.leaflet-tile-loaded').first();
  await expect(firstTile).toBeVisible();
  const tileZoom = (value: string) => {
    const url = new URL(value);
    return Number(url.searchParams.get('TILEMATRIX') ?? url.pathname.split('/')[1]);
  };
  const previousTile = await firstTile.getAttribute('src');
  if (!previousTile) throw new Error('URL de tuile absente.');
  const previousZoom = tileZoom(previousTile);
  await map.getByRole('button', { name: 'Zoom out' }).click();
  await expect
    .poll(async () =>
      (
        await map
          .locator('img.leaflet-tile')
          .evaluateAll((elements) => elements.map((element) => (element as HTMLImageElement).src))
      ).some((url) => tileZoom(url) === previousZoom - 1),
    )
    .toBe(true);
  await page.getByRole('button', { name: 'Voir sur la carte' }).click();
  await expect(map.locator('.leaflet-popup')).toContainText('Atelier Démo Apt');
  await page.getByRole('button', { name: 'Exporter Excel' }).click({ trial: true });
  await expect(page.getByRole('region', { name: 'Tableau des établissements' })).toBeVisible();
  for (const mode of ['radius', 'polygon', 'company']) {
    await page.getByLabel('Rechercher par').selectOption(mode);
    await expect(map).toHaveCount(1);
    expect(await map.evaluate((element, initial) => element === initial, initialSurface)).toBe(
      true,
    );
  }
  for (const width of [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await map.scrollIntoViewIfNeeded();
    await expect(firstTile).toBeVisible();
    const layout = await map.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const tile = element.querySelector('.leaflet-tile');
      const pane = element.querySelector('.leaflet-tile-pane');
      const probes: [[number, number], [number, number], [number, number], [number, number]] = [
        [bounds.left - 2, bounds.top + bounds.height / 2],
        [bounds.right + 2, bounds.top + bounds.height / 2],
        [bounds.left + bounds.width / 2, bounds.top - 2],
        [bounds.left + bounds.width / 2, bounds.bottom + 2],
      ];
      return {
        overflow: getComputedStyle(element).overflow,
        position: getComputedStyle(element).position,
        tilePosition: tile && getComputedStyle(tile).position,
        panePosition: pane && getComputedStyle(pane).position,
        documentWidth: document.documentElement.scrollWidth,
        leaks: probes.filter(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit && element.contains(hit);
        }).length,
      };
    });
    expect(layout).toMatchObject({
      overflow: 'hidden',
      position: 'relative',
      tilePosition: 'absolute',
      panePosition: 'absolute',
      leaks: 0,
    });
    expect(layout.documentWidth).toBeLessThanOrEqual(width);
    if (width === 375) {
      await page.getByRole('button', { name: 'Ouvrir le menu de navigation' }).click();
      await expect(page.getByRole('navigation', { name: 'Navigation client' })).toBeVisible();
      await page.keyboard.press('Escape');
    }
    if (width === 375 || width === 1280) {
      await page
        .getByRole('combobox', { name: 'Thème' })
        .selectOption(width === 375 ? 'dark' : 'light');
      await expect(page.locator('html')).toHaveAttribute(
        'data-theme',
        width === 375 ? 'dark' : 'light',
      );
      await captureSearch(page, testInfo, 'phase-4.1-carte-' + width + '.png');
    }
  }
  expect(errors).toEqual([]);
});

test('affiche Découverte, le quota et un accès Pro offert par l’administration', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const captureBilling = (name: string) =>
    page.screenshot({
      path: join(testInfo.project.outputDir, 'phase-6', name + '.png'),
      fullPage: true,
      animations: 'disabled',
    });
  const customer = await registerFixture(page);
  await signIn(page, customer.email);
  await page.goto('/app/abonnement');
  await expect(page.getByRole('heading', { name: 'Découverte', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Conditions générales de vente' })).toHaveAttribute(
    'href',
    '/cgv',
  );
  await expect(
    page.getByText('Les paiements Stripe de test ne sont pas configurés.'),
  ).toBeVisible();
  await captureBilling('abonnement');
  await page
    .locator('#consommation')
    .screenshot({ path: join(testInfo.project.outputDir, 'phase-6', 'consommation.png') });
  await page.goto('/tarifs');
  await page.getByRole('button', { name: 'Annuel', exact: true }).click();
  await expect(page.getByText('390 €', { exact: true })).toBeVisible();
  await captureBilling('offres');
  await page.goto('/app/phoning');
  await expect(page.getByRole('heading', { name: 'Phoning', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Découvrir les abonnements' })).toBeVisible();
  await captureBilling('fonctionnalite-verrouillee');

  const post = async (path: string, data: object) => {
    await page.request.get('/api/auth/csrf');
    const token = (await page.context().cookies()).find(({ name }) => name === 'XSRF-TOKEN')?.value;
    if (!token) throw new Error('Jeton CSRF absent.');
    return page.request.post(path, {
      data,
      headers: { Origin: settings.appOrigin, 'X-XSRF-TOKEN': token },
    });
  };
  for (let i = 0; i < 5; i++) {
    const response = await post('/api/search/jobs', { mode: 'communes', communes: ['84003'] });
    expect(response.status()).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect([201, 409]).toContain(
      (await post('/api/search/jobs/' + id + '/state/cancel', {})).status(),
    );
  }
  await page.goto('/app/recherche');
  await page.getByRole('searchbox', { name: 'Ajouter une commune' }).fill('Apt');
  await page.getByRole('button', { name: /^Apt · 84003/ }).click();
  await page.getByRole('button', { name: 'Lancer la recherche' }).click();
  await expect(page.getByRole('alert')).toContainText('Quota atteint');
  await captureBilling('quota-atteint');
  await page.goto('/admin/offres');
  await expect(page).toHaveURL(/\/403$/);

  await page.goto('/app/dashboard');
  await page.getByLabel('Menu du profil').click();
  await expect(page.getByRole('link', { name: 'Administration', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  const admin = await registerFixture(page, true);
  try {
    await signIn(page, admin.email);
    await page.goto('/app/dashboard');
    await page.getByLabel('Menu du profil').click();
    await page.getByRole('link', { name: 'Administration', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/dashboard$/);
    await expect(page.getByText('MRR contractuel')).toBeVisible();
    await page.getByLabel('Menu du profil').click();
    await page
      .locator('.profile-menu')
      .getByRole('link', { name: 'Retour à l’espace client' })
      .click();
    await expect(page).toHaveURL(/\/app\/dashboard$/);
    await page.goto('/admin/dashboard');
    await captureBilling('admin-dashboard');
    await page.goto('/admin/organisations');
    await page.getByRole('searchbox', { name: 'Rechercher' }).fill(customer.name);
    await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await expect(page.getByRole('heading', { name: customer.name, exact: true })).toBeVisible();
    await captureBilling('admin-organisations');
    await page.getByRole('button', { name: 'Attribuer un accès offert' }).click();
    await page.getByLabel('Accès sans expiration').check();
    await page.getByLabel('Motif').fill('Validation du parcours de test');
    await captureBilling('admin-acces-offert');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Modification enregistrée');
    await page.goto('/admin/offres');
    await expect(page.getByRole('heading', { name: /^Pro · Version/ })).toBeVisible();
    await captureBilling('admin-offres');
    await page.getByLabel('Menu du profil').click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await signIn(page, customer.email);
    await page.goto('/app/abonnement');
    await expect(page.getByText('Accès offert', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pro', exact: true }).first()).toBeVisible();
    await page.setViewportSize({ width: 375, height: 850 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
    await captureBilling('mobile');
    await page.goto('/app/phoning');
    await expect(
      page.getByText('Choisissez votre liste de prospects pour commencer.'),
    ).toBeVisible();
  } finally {
    await withFixtureDatabase((db) =>
      db.query("UPDATE users SET global_role='USER' WHERE email=$1", [admin.email]),
    );
  }
});
test('optimise une tournée depuis une liste et alimente le CRM en mode terrain', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const user = await registerFixture(page);
  await withFixtureDatabase((db) =>
    db.transaction(async (tx) => {
      const [actor] = await tx.query<{ id: string; org: string }[]>(
        `SELECT u.id,m.organization_id AS org FROM users u
      JOIN organization_members m ON m.user_id=u.id AND m.role='OWNER' WHERE u.email=$1`,
        [user.email],
      );
      await grantTestPlan(tx, actor.org, actor.id, 'PRO');
      const [list] = await tx.query<{ id: string }[]>(
        `INSERT INTO prospect_lists(organization_id,name,creator_id)
      VALUES($1,'Secteur Apt',$2) RETURNING id`,
        [actor.org, actor.id],
      );
      for (const [index, name, lon, lat] of [
        [1, 'Atelier Gargas', 5.3389, 43.88],
        [2, 'Bureau Apt', 5.3771, 43.8898],
        [3, 'Atelier Saignon', 5.4286, 43.8641],
      ] as const) {
        const siren = '99007000' + index;
        const siret = siren + '00001';
        await tx.query(
          `INSERT INTO companies(siren,profile,source,updated_at,valid_until)
        VALUES($1,$2,'FIXTURE',now(),now()+interval '1 day') ON CONFLICT(siren) DO UPDATE SET valid_until=excluded.valid_until`,
          [siren, JSON.stringify({ name, siren })],
        );
        await tx.query(
          `INSERT INTO establishments(siret,siren,profile,commune_code,location,updated_at,valid_until)
        VALUES($1,$2,$3,'84003',ST_SetSRID(ST_MakePoint($4,$5),4326),now(),now()+interval '1 day')
        ON CONFLICT(siret) DO UPDATE SET valid_until=excluded.valid_until`,
          [
            siret,
            siren,
            JSON.stringify({
              siret,
              address: '10 rue des Ateliers ' + name,
              communeName: 'Apt',
              status: 'A',
            }),
            lon,
            lat,
          ],
        );
        const [p] = await tx.query<{ id: string }[]>(
          `INSERT INTO prospects(organization_id,siret,source)
        VALUES($1,$2,'SEARCH') RETURNING id`,
          [actor.org, siret],
        );
        await tx.query(
          'INSERT INTO prospect_list_members(organization_id,list_id,prospect_id) VALUES($1,$2,$3)',
          [actor.org, list.id, p.id],
        );
        if (index === 3)
          await tx.query(
            `INSERT INTO appointments(organization_id,prospect_id,assignee_id,title,starts_at,ends_at,type,status)
        VALUES($1,$2,$3,'Rendez-vous terrain fixe','2027-01-18T09:30:00Z','2027-01-18T10:00:00Z','MEETING','SCHEDULED')`,
            [actor.org, p.id, actor.id],
          );
      }
    }),
  );
  const shot = async (name: string) =>
    page.screenshot({
      path: join(testInfo.project.outputDir, 'phase-7', name + '.png'),
      fullPage: true,
      animations: 'disabled',
    });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, user.email);
  await page.goto('/app/tournees');
  await expect(page.getByRole('heading', { name: 'Mes tournées' })).toBeVisible();
  await expect(page.getByText('0 / 50 tournées optimisées utilisées')).toBeVisible();
  await shot('mes-tournees');
  await page.goto('/app/listes');
  await page.getByRole('link', { name: 'Créer une tournée' }).click();
  await expect(page.getByLabel('Secteur Apt · 3 prospects')).toBeChecked();
  await shot('selection-liste');
  await page.getByRole('button', { name: 'Organiser la journée', exact: true }).click();
  await page.getByLabel('Nom de la tournée').fill('Visites du Luberon');
  await page.getByLabel('Date', { exact: true }).fill('2027-01-18');
  await page.getByLabel('Adresse de départ', { exact: true }).fill('788 avenue Victor Hugo Apt');
  await page.getByText('Coordonnées de départ vérifiées', { exact: true }).click();
  await page.getByLabel('Latitude de départ').fill('43.880553');
  await page.getByLabel('Longitude de départ').fill('5.385005');
  await page.getByLabel(/Rendez-vous terrain fixe/).check();
  await shot('preparation-journee');
  await page.getByRole('button', { name: 'Calculer ma tournée' }).click();
  await expect(page.getByRole('heading', { name: 'Tournée optimisée' })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText('1 / 50 tournées optimisées utilisées')).toBeVisible();
  if (process.env.SEARCH_TILE_URL && process.env.PZ_VERIFY_OSRM === 'true') {
    await expect(page.locator('.route-map .leaflet-tile-loaded').first()).toBeVisible({
      timeout: 15000,
    });
  }
  await shot('tournee-optimisee');
  await page
    .getByLabel('Carte de la tournée')
    .screenshot({ path: join(testInfo.project.outputDir, 'phase-7', 'carte.png') });
  await page
    .getByRole('heading', { name: 'Programme horaire' })
    .locator('..')
    .screenshot({ path: join(testInfo.project.outputDir, 'phase-7', 'programme-horaire.png') });
  await page.getByText('Modifier l’ordre et la durée').click();
  await page.getByRole('button', { name: 'Appliquer l’ordre manuel' }).click();
  await expect(page.getByText('1 recalculs réussis', { exact: false })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText('1 / 50 tournées optimisées utilisées')).toBeVisible();
  for (const width of [375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('button', { name: 'Démarrer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mode terrain' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ouvrir dans Waze' })).toHaveAttribute(
    'href',
    /^https:\/\/waze\.com\/ul/,
  );
  await shot('mode-terrain-mobile');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await page.getByRole('combobox', { name: 'Résultat', exact: true }).selectOption('FOLLOW_UP');
  await page
    .getByLabel('Note', { exact: true })
    .fill('Résultat de visite testé dans le navigateur.');
  await page.getByLabel('Programmer une relance').fill('2027-01-20T09:00');
  await shot('resultat-visite');
  await page.getByRole('button', { name: 'Enregistrer et passer au suivant' }).click();
  await expect(page.getByText('Résultat enregistré dans le CRM.')).toBeVisible();
  await expect(page.getByText('1 / 3 visites réalisées')).toBeVisible();
  await page.getByRole('combobox', { name: 'Résultat', exact: true }).selectOption('APPOINTMENT');
  await page.getByRole('button', { name: 'Enregistrer et passer au suivant' }).click();
  await expect(
    page.getByRole('heading', { name: 'Créer un rendez-vous', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Intitulé ou motif').fill('Rendez-vous après visite terrain');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Créer un rendez-vous', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Enregistrer et passer au suivant' }).click();
  await page.getByRole('button', { name: 'Terminer la tournée' }).click();
  await expect(page.getByRole('heading', { name: 'Bilan de tournée' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot('bilan');
  await page.goto('/app/relances');
  await expect(page.getByRole('heading', { name: 'Relance après visite terrain' })).toBeVisible();
  await page.goto('/app/tournees');
  await page.getByRole('button', { name: 'Créer une tournée' }).click();
  await page.getByRole('button', { name: 'Organiser la journée', exact: true }).click();
  await expect(page.getByLabel('Adresse de départ', { exact: true })).toHaveValue(
    '788 avenue Victor Hugo Apt',
  );
});
test('MVP commercial depuis un mobile puis sur ordinateur', async ({ page }) => {
  test.skip(process.env.PZ_TEST_LAUNCH !== 'true', 'Recette dédiée au profil de lancement');
  test.setTimeout(80000);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/tarifs');
  await expect(page.getByRole('heading', { name: 'Starter', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Business', exact: true })).toHaveCount(0);
  const fixture = await registerFixture(page);
  await signIn(page, fixture.email);
  await expect(page.getByRole('link', { name: 'Nouvelle recherche' })).toBeVisible();
  await page.getByRole('button', { name: 'Ouvrir le menu de navigation' }).click();
  const nav = page.getByRole('navigation', { name: 'Navigation client' });
  await expect(nav.getByRole('link', { name: 'Exports', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Mes prospects' })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Rechercher', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Ajouter une commune' }).fill('Apt');
  await page.getByRole('button', { name: /^Apt · 84003/ }).click();
  await page.getByRole('button', { name: 'Lancer la recherche' }).click();
  await expect(page.getByRole('heading', { name: 'Résultats d’entreprises' })).toBeVisible({
    timeout: 20000,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page
    .getByRole('searchbox', { name: 'Recherche dans les résultats' })
    .fill('Atelier Démo Apt');
  await expect(page.getByText('1 établissements après filtrage')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  page.once('dialog', (dialog) => dialog.accept());
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter CSV', exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/);
  await page.goto('/app/historique');
  await expect(page.getByRole('heading', { name: 'Historique des recherches' })).toBeVisible();
  await expect(page.getByRole('link', { name: /établissements/ })).toBeVisible();
});
