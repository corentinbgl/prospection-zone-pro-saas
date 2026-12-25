import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { databaseOptions } from './database/database.options.js';
import { HealthModule } from './health/health.module.js';
import { IdentityModule } from './identity/identity.module.js';
import { SearchModule } from './search/search.module.js';
import { CrmModule } from './crm/crm.module.js';
import { BillingModule } from './billing/billing.module.js';
import { RoutesModule } from './routes/routes.module.js';
import { SupportModule } from './support/support.module.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({ ...databaseOptions(), retryAttempts: 2, retryDelay: 1000 }),
    }),
    HealthModule,
    IdentityModule,
    SearchModule,
    CrmModule,
    BillingModule,
    RoutesModule,
    SupportModule,
  ],
})
export class AppModule {}
