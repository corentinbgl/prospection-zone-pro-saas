import { Module } from '@nestjs/common';
import { Catalog } from './catalog.service.js';
import { Entitlements } from './entitlements.service.js';
import { Usage } from './usage.service.js';

@Module({
  providers: [Catalog, Entitlements, Usage],
  exports: [Catalog, Entitlements, Usage],
})
export class BillingCoreModule {}
