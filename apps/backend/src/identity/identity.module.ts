import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { GlobalRoleGuard, OrganizationGuard, SessionGuard } from './access.js';
import {
  AdminController,
  OrganizationsController,
  UsersController,
} from './account.controllers.js';
import { AuthLimits } from './auth-limits.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { EmailService } from './email.service.js';
import { OrganizationsService } from './organizations.service.js';
import { ProfileService } from './profile.service.js';
import { AuthConfig, CsrfGuard } from './security.js';
import { SessionService } from './session.service.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';

@Module({
  imports: [BillingCoreModule],
  exports: [SessionGuard, SessionService, AuthConfig, OrganizationsService],
  controllers: [AuthController, UsersController, OrganizationsController, AdminController],
  providers: [
    AuthConfig,
    AuthLimits,
    AuthService,
    EmailService,
    SessionService,
    OrganizationsService,
    ProfileService,
    SessionGuard,
    OrganizationGuard,
    GlobalRoleGuard,
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class IdentityModule {}
