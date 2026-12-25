import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentSession, GlobalAccess, GlobalRoleGuard, SessionGuard } from '../identity/access.js';
import { ApiMutation, ApiPrivate } from '../identity/api-models.js';
import { SignedWebhook } from '../identity/security.js';
import type { SessionContext } from '../identity/session.service.js';
import { allowedAdminSection, allowedPlanCode } from './billing.params.js';
import {
  AccountChange,
  AdminQuery,
  CancelChange,
  CheckoutChoice,
  ConfirmChange,
  GrantCredit,
  GrantOffer,
  LaunchModulesDto,
  OfferChoice,
  PromotionChange,
  PromotionDraft,
  PublishVersion,
  Reason,
} from './billing.dto.js';
import { BillingAccounts } from './billing-account.service.js';
import { BillingAdmin } from './admin-billing.service.js';
import { Catalog } from './catalog.service.js';
import { StripeCheckout } from './stripe-checkout.js';
import { StripeCatalog } from './stripe-catalog.js';
import { StripeGateway, stripeVersion } from './stripe-gateway.js';
import { StripeReconciliation } from './stripe-reconciliation.js';
import { futureSeat } from './modules.js';
const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Offres publiques')
@Controller('billing/catalog')
export class PublicBillingController {
  constructor(private readonly catalog: Catalog) {}
  @Get()
  @ApiOperation({ summary: 'Consulter les offres publiques et la disponibilité des modules' })
  list() {
    return this.catalog.published();
  }
}

@ApiTags('Abonnement')
@ApiPrivate()
@UseGuards(SessionGuard)
@Controller('billing')
export class BillingController {
  constructor(
    private readonly accounts: BillingAccounts,
    private readonly checkout: StripeCheckout,
  ) {}
  @Get('account') account(@CurrentSession() session: SessionContext) {
    return this.accounts.account(session);
  }
  @Get('usage') async usage(@CurrentSession() session: SessionContext) {
    return (await this.accounts.account(session)).usage;
  }
  @Get('entitlements') async entitlements(@CurrentSession() session: SessionContext) {
    const { features, modules, plan } = await this.accounts.account(session);
    return { features, modules, plan: plan.code };
  }
  @Post('checkout')
  @ApiMutation(true)
  async start(@CurrentSession() session: SessionContext, @Body() input: CheckoutChoice) {
    const org = await this.accounts.organization(session, true);
    return this.checkout.start(org.id, session.user.id, input);
  }
  @Post('portal')
  @ApiMutation()
  async portal(@CurrentSession() session: SessionContext) {
    return this.checkout.portal((await this.accounts.organization(session, true)).id);
  }
  @Get('invoices')
  async invoices(@CurrentSession() session: SessionContext) {
    return this.accounts.invoices((await this.accounts.organization(session, true)).id);
  }
  @Get('invoices/:id')
  async invoice(@CurrentSession() session: SessionContext, @Param('id') id: string) {
    if (!/^in_[A-Za-z0-9]{1,250}$/.test(id))
      throw new BadRequestException('Identifiant de facture invalide.');
    return this.accounts.invoice((await this.accounts.organization(session, true)).id, id);
  }
  @Post('change/quote')
  @ApiMutation()
  async quote(@CurrentSession() session: SessionContext, @Body() input: OfferChoice) {
    return this.checkout.quote((await this.accounts.organization(session, true)).id, input);
  }
  @Post('change/confirm')
  @ApiMutation()
  async change(@CurrentSession() session: SessionContext, @Body() input: ConfirmChange) {
    return this.checkout.confirm(
      (await this.accounts.organization(session, true)).id,
      session.user.id,
      input.quoteId,
    );
  }
  @Post('cancel')
  @ApiMutation()
  async cancel(@CurrentSession() session: SessionContext, @Body() input: CancelChange) {
    return this.checkout.cancel(
      (await this.accounts.organization(session, true)).id,
      session.user.id,
      input,
    );
  }
  @Post('recovery')
  @ApiMutation()
  async recovery(@CurrentSession() session: SessionContext, @Res() response: Response) {
    await this.accounts.recovery(
      (await this.accounts.organization(session, true)).id,
      session.user.id,
      response,
    );
  }
}

@ApiTags('Webhook Stripe de test')
@Controller('billing/stripe/webhook')
export class StripeWebhookController {
  constructor(
    private readonly gateway: StripeGateway,
    private readonly reconcile: StripeReconciliation,
  ) {}
  @Post()
  @HttpCode(200)
  @SignedWebhook(true)
  @ApiOperation({
    summary: 'Vérifier la signature du corps brut et enregistrer une notification Stripe',
  })
  async receive(@Req() request: Request, @Headers('stripe-signature') signature?: string) {
    const event = this.gateway.verify(request.body as Buffer, signature);
    await this.reconcile.enqueue(event);
    return { received: true };
  }
}

@ApiTags('Administration de la facturation')
@ApiPrivate()
@UseGuards(SessionGuard, GlobalRoleGuard)
@GlobalAccess('SUPER_ADMIN')
@Controller('admin/billing')
export class BillingAdminController {
  constructor(
    private readonly admin: BillingAdmin,
    private readonly gateway: StripeGateway,
    private readonly stripe: StripeCatalog,
    private readonly reconcile: StripeReconciliation,
  ) {}
  @Get('dashboard') summary() {
    return this.admin.summary();
  }
  @Get('launch-modules') launchModules() {
    return this.admin.launchSettings();
  }
  @Patch('launch-modules')
  @ApiMutation()
  publishModules(@CurrentSession() session: SessionContext, @Body() input: LaunchModulesDto) {
    return this.admin.setLaunchModules(session.user.id, null, input.features);
  }
  @Patch('launch-modules/:id')
  @ApiMutation()
  pilotModules(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: LaunchModulesDto,
  ) {
    return this.admin.setLaunchModules(session.user.id, id, input.features);
  }
  @Get('data/:section')
  async list(@Param('section') section: string, @Query() query: AdminQuery) {
    const result = await this.admin.list(allowedAdminSection(section), query);
    return {
      ...result,
      mode: 'TEST',
      stripeConfigured: this.gateway.configured,
      apiVersion: stripeVersion,
      ...(section === 'configuration' ? { futureSeat } : {}),
    };
  }
  @Patch('users/:id')
  @ApiMutation()
  user(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: AccountChange,
  ) {
    return this.admin.account(session.user.id, id, input, 'user');
  }
  @Patch('organizations/:id')
  @ApiMutation()
  organization(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: AccountChange,
  ) {
    return this.admin.account(session.user.id, id, input, 'organization');
  }
  @Post('plans/:code/versions')
  @ApiMutation()
  publish(
    @CurrentSession() session: SessionContext,
    @Param('code') code: string,
    @Body() input: PublishVersion,
  ) {
    return this.admin.publish(session.user.id, allowedPlanCode(code), input);
  }
  @Post('grants/offers')
  @ApiMutation()
  grant(@CurrentSession() session: SessionContext, @Body() input: GrantOffer) {
    return this.admin.grantOffer(session.user.id, input);
  }
  @Post('grants/credits')
  @ApiMutation()
  credits(@CurrentSession() session: SessionContext, @Body() input: GrantCredit) {
    return this.admin.grantCredit(session.user.id, input);
  }
  @Post('grants/:id/revoke')
  @ApiMutation()
  revoke(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: Reason,
  ) {
    return this.admin.revoke(session.user.id, id, input.reason);
  }
  @Post('promotions')
  @ApiMutation()
  promotion(@CurrentSession() session: SessionContext, @Body() input: PromotionDraft) {
    return this.admin.promotion(session.user.id, input);
  }
  @Patch('promotions/:id')
  @ApiMutation()
  activate(
    @CurrentSession() session: SessionContext,
    @Param('id', uuid) id: string,
    @Body() input: PromotionChange,
  ) {
    return this.admin.activatePromotion(session.user.id, id, input.active, input.reason);
  }
  @Post('promotions/:id/sync')
  @ApiMutation()
  syncPromotion(@Param('id', uuid) id: string) {
    return this.stripe.syncPromotion(id);
  }
  @Post('organizations/:id/reconcile')
  @ApiMutation()
  reconcileOrganization(@CurrentSession() session: SessionContext, @Param('id', uuid) id: string) {
    return this.reconcile.sync(id, session.user.id);
  }
}
