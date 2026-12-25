import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { CrmModule } from '../crm/crm.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { SearchModule } from '../search/search.module.js';
import { OsrmProvider } from './osrm.provider.js';
import { RouteCandidates } from './route-candidates.js';
import { RouteField } from './route-field.js';
import { RouteJobs } from './route-jobs.js';
import { RoutePlanning } from './route-planning.js';
import { RouteStore } from './route-store.js';
import { RouteAdminController, RoutesController } from './routes.controller.js';
import { RoutesService } from './routes.service.js';
import { ROUTING_PROVIDER } from './route-optimizer.js';

@Module({
  imports: [IdentityModule, SearchModule, CrmModule, BillingCoreModule],
  controllers: [RoutesController, RouteAdminController],
  providers: [
    RouteStore,
    RouteCandidates,
    OsrmProvider,
    { provide: ROUTING_PROVIDER, useExisting: OsrmProvider },
    RoutePlanning,
    RouteJobs,
    RouteField,
    RoutesService,
  ],
})
export class RoutesModule {}
