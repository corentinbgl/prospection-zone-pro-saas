import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StripeGateway } from './stripe-gateway.js';

@Injectable()
export class StripeCatalog {
  constructor(
    private readonly db: DataSource,
    private readonly gateway: StripeGateway,
  ) {}
  async sync() {
    const stripe = this.gateway.client();
    const rows = await this.db.query<
      {
        planId: string;
        priceId: string;
        product: string | null;
        remote: string | null;
        code: string;
        name: string;
        amount: number;
        period: 'MONTH' | 'YEAR';
      }[]
    >(
      `SELECT p.id AS "planId",p.stripe_product AS product,p.code,p.name,pp.id AS "priceId",pp.stripe_price AS remote,
        pp.amount,pp.interval AS period FROM plans p JOIN plan_versions v ON v.plan_id=p.id
        JOIN plan_prices pp ON pp.version_id=v.id WHERE p.active AND pp.active AND pp.amount>0
        AND v.version=(SELECT max(x.version) FROM plan_versions x WHERE x.plan_id=p.id) ORDER BY p.display_order,pp.interval`,
    );
    const products = new Map<string, string>();
    const result: {
      plan: string;
      period: string;
      product: string;
      price: string;
      created: boolean;
    }[] = [];
    for (const row of rows) {
      let product = products.get(row.planId) ?? row.product;
      if (!product) {
        const productId = 'pz_' + row.planId.replaceAll('-', '');
        const found = await stripe.products.retrieve(productId).catch((error: unknown) => {
          if (
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 'resource_missing'
          )
            return null;
          throw error;
        });
        product =
          found?.id ??
          (
            await stripe.products.create(
              {
                id: productId,
                name: 'Prospection Zone Pro — ' + row.name,
                metadata: { pz_plan: row.code },
              },
              { idempotencyKey: 'pz-product-' + row.planId },
            )
          ).id;
        await this.db.query('UPDATE plans SET stripe_product=$2 WHERE id=$1', [
          row.planId,
          product,
        ]);
      }
      products.set(row.planId, product);
      const lookup = 'pz_' + row.priceId.replaceAll('-', '');
      const existing =
        row.remote ?? (await stripe.prices.list({ lookup_keys: [lookup], limit: 1 })).data[0]?.id;
      const price =
        existing ??
        (
          await stripe.prices.create(
            {
              product,
              unit_amount: row.amount,
              currency: 'eur',
              recurring: { interval: row.period === 'MONTH' ? 'month' : 'year' },
              tax_behavior: 'exclusive',
              lookup_key: lookup,
              metadata: { pz_price: row.priceId },
            },
            { idempotencyKey: 'pz-price-' + row.priceId },
          )
        ).id;
      await this.db.query('UPDATE plan_prices SET stripe_price=$2 WHERE id=$1', [
        row.priceId,
        price,
      ]);
      result.push({ plan: row.code, period: row.period, product, price, created: !existing });
    }
    const [saved] = await this.db.query<{ value: string }[]>(
      "SELECT value FROM billing_settings WHERE key='stripe_portal'",
    );
    if (!saved) {
      const known = (
        await stripe.billingPortal.configurations.list({ active: true, limit: 100 })
      ).data.find((item) => item.metadata?.pz_portal === 'test');
      const portal =
        known ??
        (await stripe.billingPortal.configurations.create(
          {
            metadata: { pz_portal: 'test' },
            features: {
              payment_method_update: { enabled: true },
              invoice_history: { enabled: true },
              subscription_cancel: { enabled: false },
              subscription_update: { enabled: false },
              customer_update: { enabled: true, allowed_updates: ['name', 'address', 'tax_id'] },
            },
            default_return_url: this.gateway.returnUrl,
          },
          { idempotencyKey: 'pz-portal-test' },
        ));
      await this.db.query(
        "INSERT INTO billing_settings(key,value) VALUES('stripe_portal',$1) ON CONFLICT DO NOTHING",
        [portal.id],
      );
    }
    return result;
  }

  async syncPromotion(id: string) {
    const stripe = this.gateway.client();
    const [row] = await this.db.query<
      {
        code: string;
        discount: number;
        months: number;
        maxUses: number;
        expiresAt: Date | null;
        product: string | null;
        remote: string | null;
      }[]
    >(
      `SELECT b.code,b.discount,b.months,b.max_uses AS "maxUses",b.expires_at AS "expiresAt",p.stripe_product AS product,b.stripe_promotion AS remote
       FROM billing_promotions b JOIN plans p ON p.id=b.plan_id WHERE b.id=$1 AND b.active`,
      [id],
    );
    if (!row) throw new NotFoundException('Promotion active introuvable.');
    if (!row.product) throw new BadRequestException('Synchronisez d’abord les tarifs Stripe.');
    if (row.remote) return { code: row.code, linked: true };
    const couponId = 'pz_' + id.replaceAll('-', '');
    const coupon =
      (await stripe.coupons.retrieve(couponId).catch((error: unknown) => {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'resource_missing'
        )
          return null;
        throw error;
      })) ??
      (await stripe.coupons.create(
        {
          id: couponId,
          amount_off: row.discount,
          currency: 'eur',
          duration: 'repeating',
          duration_in_months: row.months,
          applies_to: { products: [row.product] },
          max_redemptions: row.maxUses,
        },
        { idempotencyKey: 'pz-coupon-' + id },
      ));
    const promotions = await stripe.promotionCodes.list({ code: row.code, limit: 100 });
    const known = promotions.data.find(
      (entry) => entry.metadata?.pz_promotion === id && entry.active,
    );
    const promotion =
      known ??
      (await stripe.promotionCodes.create(
        {
          promotion: { type: 'coupon', coupon: coupon.id },
          code: row.code,
          max_redemptions: row.maxUses,
          expires_at: row.expiresAt ? Math.floor(+row.expiresAt / 1000) : undefined,
          metadata: { pz_promotion: id },
        },
        { idempotencyKey: 'pz-promotion-' + id },
      ));
    await this.db.query('UPDATE billing_promotions SET stripe_promotion=$2 WHERE id=$1', [
      id,
      promotion.id,
    ]);
    return { code: row.code, linked: true };
  }
}
