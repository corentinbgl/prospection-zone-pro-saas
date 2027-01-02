import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { BusinessProvider, EnterprisesProvider } from './data-providers/enterprises.provider.js';
import { ProviderHttp } from './data-providers/provider-http.js';
import { CommuneRefresh } from './commune-refresh.js';
import { GeographyService } from './geography/geography.service.js';
import { PublicDirectory } from './public-directory.js';
import { SearchController } from './search.controller.js';
import { SearchExport } from './search-export.service.js';
import { SearchJobs } from './search-jobs.service.js';
import { SearchPolicy } from './search-policy.js';
import { SearchResults } from './search-results.service.js';
import { SearchWorker } from './search-worker.js';

@Module({
  exports: [BusinessProvider, PublicDirectory, SearchResults, GeographyService],
  imports: [IdentityModule, BillingCoreModule],
  controllers: [SearchController],
  providers: [
    ProviderHttp,
    { provide: BusinessProvider, useClass: EnterprisesProvider },
    GeographyService,
    PublicDirectory,
    CommuneRefresh,
    SearchJobs,
    SearchPolicy,
    SearchResults,
    SearchWorker,
    SearchExport,
  ],
})
export class SearchModule {}
