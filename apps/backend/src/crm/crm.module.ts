import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { SearchModule } from '../search/search.module.js';
import { CrmController } from './crm.controller.js';
import { Calendar } from './calendar.service.js';
import { CrmStore } from './crm-store.js';
import { Prospects } from './prospects.service.js';
import { Phoning } from './phoning.service.js';
import { CrmOverview } from './dashboard.service.js';
import { CrmImports } from './imports.service.js';
import { CrmExports } from './exports.service.js';
import { ImportJobs } from './import-jobs.service.js';

@Module({
  exports: [CrmStore, Calendar, Prospects],
  imports: [IdentityModule, SearchModule, BillingCoreModule],
  controllers: [CrmController],
  providers: [
    CrmStore,
    Prospects,
    Calendar,
    Phoning,
    CrmOverview,
    CrmImports,
    ImportJobs,
    CrmExports,
  ],
})
export class CrmModule {}
