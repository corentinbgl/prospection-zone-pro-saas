import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { isUUID } from 'class-validator';
import { databaseOptions } from '../database/database.options.js';
import { BillingAdmin } from './admin-billing.service.js';
import { Catalog } from './catalog.service.js';
import { Entitlements } from './entitlements.service.js';
import { StripeCatalog } from './stripe-catalog.js';
import { StripeGateway } from './stripe-gateway.js';
import { StripeLock } from './stripe-lock.js';
import { StripeReconciliation } from './stripe-reconciliation.js';
import { auditBilling } from './billing-audit.js';
import { Usage } from './usage.service.js';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (
    ![
      'catalogue',
      'verifier',
      'organisations',
      'offrir',
      'reconcilier',
      'horloge',
      'avancer',
    ].includes(command)
  )
    throw new Error(
      'Choisissez catalogue, verifier, organisations, offrir, reconcilier, horloge ou avancer.',
    );
  const db = new DataSource(databaseOptions());
  const gateway = new StripeGateway();
  await db.initialize();
  try {
    if (command === 'catalogue') {
      console.table(await new StripeCatalog(db, gateway).sync());
      return;
    }
    if (command === 'verifier') {
      const stripe = gateway.client();
      const balance = await stripe.balance.retrieve();
      if (balance.livemode) throw new Error('La connexion n’est pas en environnement de test.');
      console.log('Connexion Stripe de test confirmée par la lecture du solde.');
      return;
    }
    const [email, org, days] = args;
    const [admin] = await db.query<{ id: string }[]>(
      `SELECT id FROM users WHERE lower(email)=lower($1)
      AND global_role='SUPER_ADMIN' AND status='ACTIVE' AND email_verified_at IS NOT NULL`,
      [email ?? ''],
    );
    if (!admin) throw new Error('Indiquez le courriel d’un super administrateur vérifié.');
    if (command === 'organisations') {
      console.table(
        await db.query("SELECT id,name FROM organizations WHERE status='ACTIVE' ORDER BY name"),
      );
      return;
    }
    if (!isUUID(org, '4')) throw new Error('Choisissez l’UUID de l’organisation.');
    const rights = new Entitlements(db, new Catalog(db));
    if (command === 'horloge' || command === 'avancer') {
      const stripe = gateway.client();
      const lock = new StripeLock(db);
      await lock.run(org, async () => {
        const row = await rights.subscription(db.manager, org);
        if (command === 'avancer') {
          const next = Math.floor(Date.parse(days ?? '') / 1000);
          if (!Number.isFinite(next) || !row.stripeCustomer)
            throw new Error('Indiquez un instant ISO futur et un compte lié à une horloge.');
          const customer = await stripe.customers.retrieve(row.stripeCustomer);
          const clock =
            'test_clock' in customer
              ? typeof customer.test_clock === 'string'
                ? customer.test_clock
                : customer.test_clock?.id
              : null;
          if (!clock || !('livemode' in customer) || customer.livemode)
            throw new Error('Horloge de test introuvable.');
          await stripe.testHelpers.testClocks.advance(clock, { frozen_time: next });
          await auditBilling(db.manager, org, admin.id, 'TEST_CLOCK_ADVANCE', null);
          return;
        }
        if (row.stripeCustomer || row.organizationStatus !== 'ACTIVE')
          throw new Error('Choisissez une organisation active sans client Stripe.');
        const frozen = Math.floor(Date.now() / 1000);
        const clock = await stripe.testHelpers.testClocks.create(
          { frozen_time: frozen, name: 'Pilote ' + org.slice(0, 8) },
          { idempotencyKey: 'pz-clock-' + org + '-' + frozen },
        );
        const customer = await stripe.customers.create(
          { test_clock: clock.id, metadata: { pz_organization: org } },
          { idempotencyKey: 'pz-clock-customer-' + org },
        );
        if (customer.livemode) throw new Error('Compte de production refusé.');
        await db.query('UPDATE subscriptions SET stripe_customer=$2 WHERE organization_id=$1', [
          org,
          customer.id,
        ]);
        await auditBilling(db.manager, org, admin.id, 'TEST_CLOCK_LINKED', null);
      });
      console.log('Opération d’horloge de test transmise.');
      return;
    }
    if (command === 'reconcilier') {
      const result = await new StripeReconciliation(
        rights,
        gateway,
        new StripeLock(db),
        new Usage(rights),
      ).sync(org, admin.id);
      console.log('Statut synchronisé', result.status);
      return;
    }
    const length = Number(days);
    if (!Number.isInteger(length) || length < 1 || length > 365)
      throw new Error('Indiquez une durée de 1 à 365 jours.');
    await new BillingAdmin(db, rights).grantOffer(admin.id, {
      organizationId: org,
      code: 'PRO',
      endsAt: new Date(Date.now() + length * 86_400_000).toISOString(),
      reason: 'Accès pilote local attribué par commande explicite',
    });
    console.log('Accès Pro offert enregistré pour', length, 'jour(s).');
  } finally {
    await db.destroy();
  }
}
try {
  await main();
} catch (error) {
  if (error instanceof Error && Object.getPrototypeOf(error) === Error.prototype)
    console.error(error.message);
  else
    console.error(
      'Commande de facturation interrompue. Vérifiez la configuration ou le statut de l’organisation.',
    );
  process.exitCode = 1;
}
