import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { BillingInvoice } from '@prospection/shared';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import type { Response } from 'express';
import { OrganizationsService } from '../identity/organizations.service.js';
import type { SessionContext } from '../identity/session.service.js';
import { auditBilling } from './billing-audit.js';
import { Entitlements } from './entitlements.service.js';
import { StripeGateway } from './stripe-gateway.js';
import { stripeId } from './stripe-checkout.js';
import { Usage } from './usage.service.js';

const recoveryTables = [
  { table: 'prospects', keys: ['id'] },
  { table: 'prospect_lists', keys: ['id'] },
  { table: 'prospect_list_members', keys: ['list_id', 'prospect_id'] },
  { table: 'prospect_contacts', keys: ['id'] },
  { table: 'prospect_notes', keys: ['id'] },
  { table: 'activities', keys: ['id'] },
  { table: 'calls', keys: ['id'] },
  { table: 'appointments', keys: ['id'] },
  { table: 'reminders', keys: ['id'] },
  { table: 'opportunities', keys: ['id'] },
];
const invoiceFields = `id,number,status,amount,currency,issued_at AS "issuedAt",paid,refunded`;

@Injectable()
export class BillingAccounts {
  constructor(
    private readonly rights: Entitlements,
    private readonly organizations: OrganizationsService,
    private readonly usage: Usage,
    private readonly gateway: StripeGateway,
  ) {}
  async organization(session: SessionContext, owner = false) {
    const { activeOrganization } = await this.organizations.context(session);
    if (!activeOrganization || (owner && activeOrganization.role !== 'OWNER'))
      throw new ForbiddenException(
        'Cette opération est réservée au propriétaire de l’organisation active.',
      );
    return activeOrganization;
  }
  async account(session: SessionContext) {
    const org = await this.organization(session);
    return this.rights.database.transaction('REPEATABLE READ', async (tx) => {
      const access = await this.rights.effective(tx, org.id),
        s = access.subscription;
      return {
        organizationId: org.id,
        plan: access.plan,
        features: access.features,
        modules: access.modules.filter((module) => module.visible !== false),
        source: access.source,
        status: access.status,
        owner: org.role === 'OWNER',
        stripeConfigured: this.gateway.configured,
        linkedToStripe: !!s.stripeCustomer,
        period: access.source === 'STRIPE' ? s.interval : null,
        amount: access.source === 'STRIPE' ? s.amount : 0,
        startsAt: access.grantStart ?? s.startsAt,
        endsAt: access.grantEnd ?? s.endsAt ?? (s.cancelScheduled ? s.periodEnd : null),
        nextBillingAt: s.source === 'STRIPE' && !s.cancelScheduled ? s.periodEnd : null,
        cancelScheduled: s.cancelScheduled,
        recovery: s.recovery,
        usage: await this.usage.snapshot(tx, org.id, access),
      };
    });
  }
  invoices(org: string) {
    return this.rights.database.query<BillingInvoice[]>(
      `SELECT ${invoiceFields} FROM billing_invoices WHERE organization_id=$1 ORDER BY issued_at DESC LIMIT 100`,
      [org],
    );
  }
  async invoice(org: string, id: string) {
    const [existing] = await this.rights.database.query<BillingInvoice[]>(
      `SELECT ${invoiceFields} FROM billing_invoices
      WHERE organization_id=$1 AND id=$2`,
      [org, id],
    );
    if (!existing) throw new NotFoundException('Facture introuvable.');
    const s = await this.rights.subscription(this.rights.database.manager, org);
    const remote = await this.gateway.client().invoices.retrieve(id);
    if (
      !s.stripeCustomer ||
      remote.livemode ||
      stripeId(remote.customer) !== s.stripeCustomer ||
      !remote.hosted_invoice_url
    )
      throw new NotFoundException('Facture indisponible.');
    return this.gateway.redirect(remote.hosted_invoice_url, 'invoice.stripe.com');
  }
  async recovery(org: string, user: string, response: Response) {
    const access = await this.rights.effective(this.rights.database.manager, org);
    if (!access.subscription.recovery)
      throw new NotFoundException('Aucune donnée commerciale à récupérer.');
    await auditBilling(this.rights.database.manager, org, user, 'DATA_RECOVERY', null);
    response.type('application/x-ndjson');
    response.attachment('donnees-commerciales.ndjson');
    const database = this.rights.database;
    async function* rows() {
      for (const { table, keys } of recoveryTables) {
        let after: string[] = [];
        const fields = keys.join(',');
        const parameters = keys.map((_, index) => '$' + (index + 2) + '::uuid').join(',');
        while (!response.destroyed) {
          const fieldsQuery = after.length ? `AND (${fields})>(${parameters})` : '';
          const batch = await database.query<Record<string, unknown>[]>(
            `SELECT to_jsonb(data_row)-ARRAY['organization_id','request_id','no_call_request_id'] AS data,
            ${fields} FROM ${table} AS data_row WHERE organization_id=$1 ${fieldsQuery} ORDER BY ${fields} LIMIT 100`,
            [org, ...after],
          );
          for (const row of batch)
            yield JSON.stringify({ collection: table, data: row.data }) + '\n';
          if (batch.length < 100) break;
          after = keys.map((key) => String(batch.at(-1)?.[key]));
        }
      }
    }
    await pipeline(Readable.from(rows()), response);
  }
}
