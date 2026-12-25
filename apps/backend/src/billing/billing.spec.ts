import { describe, expect, it } from '@jest/globals';
import { anchoredMonth } from './periods.js';
import { commercialModules } from './modules.js';
import { StripeGateway } from './stripe-gateway.js';

describe('Périodes de consommation', () => {
  it('borne les cycles de fin de mois sans décaler leur ancre', () => {
    const anchor = new Date('2028-01-31T12:23:44Z');
    expect(anchoredMonth(anchor, new Date('2028-02-29T12:23:43Z')).start.toISOString()).toBe(
      '2028-01-31T12:23:44.000Z',
    );
    expect(anchoredMonth(anchor, new Date('2028-03-20T14:00:00Z')).end?.toISOString()).toBe(
      '2028-03-31T12:23:44.000Z',
    );
    expect(anchoredMonth(anchor, new Date('2029-03-01T00:00:00Z')).start.toISOString()).toBe(
      '2029-02-28T12:23:44.000Z',
    );
  });
  it('contrôle le passage à l’année suivante indépendamment de la période contractuelle', () => {
    const anchor = new Date('2026-03-15T11:00:00Z');
    const window = anchoredMonth(anchor, new Date('2027-01-01T11:00:00Z'));
    expect(window.start.toISOString()).toBe('2026-12-15T11:00:00.000Z');
    expect(window.end?.toISOString()).toBe('2027-01-15T11:00:00.000Z');
  });
});
describe('Configuration commerciale', () => {
  it('distingue les modules livrés des fonctions futures', () => {
    expect(commercialModules().find((module) => module.code === 'PHONING')?.state).toBe(
      'AVAILABLE',
    );
    expect(commercialModules().find((module) => module.code === 'AI')?.state).toBe('FUTURE');
  });
  it('refuse la production et valide une signature de test sur les octets reçus', () => {
    const names = [
      'STRIPE_SECRET_KEY',
      'STRIPE_WEBHOOK_SECRET',
      'STRIPE_ENABLED',
      'BILLING_MODE',
    ] as const;
    const original = Object.fromEntries(names.map((name) => [name, process.env[name]]));
    try {
      process.env.BILLING_MODE = 'test';
      process.env.STRIPE_SECRET_KEY = ['sk', 'live', 'fixture'].join('_');
      expect(() => new StripeGateway()).toThrow('test');
      process.env.STRIPE_ENABLED = 'true';
      process.env.STRIPE_SECRET_KEY = ['sk', 'test', 'FixtureOnly'].join('_');
      const secret = ['whsec', 'FixtureOnly'].join('_');
      process.env.STRIPE_WEBHOOK_SECRET = secret;
      const gateway = new StripeGateway();
      const raw = Buffer.from(
        JSON.stringify({
          id: 'evt_fixture',
          type: 'invoice.paid',
          livemode: false,
          data: { object: {} },
        }),
      );
      const header = gateway
        .client()
        .webhooks.generateTestHeaderString({ payload: raw.toString(), secret });
      expect(gateway.verify(raw, header).id).toBe('evt_fixture');
      expect(() => gateway.verify(Buffer.concat([raw, Buffer.from(' ')]), header)).toThrow(
        'Signature Stripe invalide.',
      );
      const live = Buffer.from(raw.toString().replace('false', 'true'));
      const liveHeader = gateway
        .client()
        .webhooks.generateTestHeaderString({ payload: live.toString(), secret });
      expect(() => gateway.verify(live, liveHeader)).toThrow('production');
    } finally {
      for (const name of names) {
        const value = original[name];
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});
