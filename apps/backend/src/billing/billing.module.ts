import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { GlobalRoleGuard } from '../identity/access.js';
import { BillingCoreModule } from './billing-core.module.js';
import {
  BillingAdminController,
  BillingController,
  PublicBillingController,
  StripeWebhookController,
} from './billing.controller.js';
import { BillingAdmin } from './admin-billing.service.js';
import { BillingAccounts } from './billing-account.service.js';
import { StripeCheckout } from './stripe-checkout.js';
import { StripeGateway } from './stripe-gateway.js';
import { StripeLock } from './stripe-lock.js';
import { StripeReconciliation } from './stripe-reconciliation.js';
import { StripeCatalog } from './stripe-catalog.js';
@Module({
  imports: [IdentityModule, BillingCoreModule],
  controllers: [
    BillingAdminController,
    BillingController,
    PublicBillingController,
    StripeWebhookController,
  ],
  providers: [
    GlobalRoleGuard,
    BillingAdmin,
    BillingAccounts,
    StripeCheckout,
    StripeGateway,
    StripeLock,
    StripeReconciliation,
    StripeCatalog,
  ],
})
export class BillingModule {}
