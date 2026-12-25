import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import Stripe from 'stripe';

export const stripeVersion = '2026-11-18.endive' as const;
@Injectable()
export class StripeGateway {
  private readonly sdk: Stripe | null;
  private readonly secret: string;
  readonly returnUrl: string;
  readonly graceDays: number;
  constructor() {
    const key = process.env.STRIPE_SECRET_KEY?.trim() ?? '';
    const mode = process.env.BILLING_MODE?.toLowerCase() ?? 'test';
    if (!['local', 'test'].includes(mode) || (key && !/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key)))
      throw new Error('Stripe est limité à un environnement de test.');
    if (process.env.STRIPE_API_VERSION && process.env.STRIPE_API_VERSION !== stripeVersion)
      throw new Error('La version Stripe doit correspondre au SDK configuré.');
    this.secret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? '';
    const enabled =
      process.env.STRIPE_ENABLED === 'true' &&
      mode === 'test' &&
      !!key &&
      /^whsec_[A-Za-z0-9]+$/.test(this.secret);
    this.sdk = enabled
      ? new Stripe(key, { apiVersion: stripeVersion, maxNetworkRetries: 2, timeout: 7000 })
      : null;
    const url = new URL(
      process.env.APP_PUBLIC_URL || process.env.APP_ORIGIN || 'http://127.0.0.1:4200',
    );
    if (
      (url.protocol !== 'https:' &&
        !(
          url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
        )) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      throw new Error('APP_PUBLIC_URL doit être une origine HTTPS ou une origine locale.');
    this.returnUrl = url.origin + '/app/abonnement';
    const days = Number(process.env.BILLING_GRACE_DAYS ?? 7);
    this.graceDays = Number.isInteger(days) && days >= 0 && days <= 30 ? days : 7;
  }
  get configured() {
    return !!this.sdk;
  }
  client() {
    if (!this.sdk)
      throw new ServiceUnavailableException('Les paiements Stripe de test ne sont pas configurés.');
    return this.sdk;
  }
  verify(raw: Buffer, signature: string | undefined) {
    const client = this.client();
    if (!signature || !Buffer.isBuffer(raw))
      throw new BadRequestException('Signature Stripe manquante.');
    let event: Stripe.Event;
    try {
      event = client.webhooks.constructEvent(raw, signature, this.secret);
    } catch {
      throw new BadRequestException('Signature Stripe invalide.');
    }
    if (event.livemode)
      throw new BadRequestException('Les événements Stripe de production sont refusés.');
    return event;
  }
  redirect(raw: string, host: string) {
    const target = new URL(raw);
    if (
      target.protocol !== 'https:' ||
      target.hostname !== host ||
      target.port ||
      target.username ||
      target.password
    )
      throw new ServiceUnavailableException('Lien Stripe indisponible.');
    return { url: target.href };
  }
}
