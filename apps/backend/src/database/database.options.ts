import type { DataSourceOptions } from 'typeorm';
import { identityEntities } from '../identity/identity.entities.js';
import { searchEntities } from '../search/search.entities.js';
import { crmEntities } from '../crm/crm.entities.js';
import { EnablePostgis1796083200000 } from './migrations/1796083200000-enable-postgis.js';
import { CreateIdentity1796169600000 } from './migrations/1796169600000-create-identity.js';
import { AddBusinessSearch1796256000000 } from './migrations/1796256000000-add-business-search.js';
import { ImproveSearchPagination1796342400000 } from './migrations/1796342400000-improve-search-pagination.js';
import { CreateCrm1796428800000 } from './migrations/1796428800000-create-crm.js';
import { AddCrmImportJobs1796515200000 } from './migrations/1796515200000-add-crm-import-jobs.js';
import { TrackImportRetries1796515200001 } from './migrations/1796515200001-track-import-retries.js';
import { AddBilling1796601600000 } from './migrations/1796601600000-add-billing.js';
import { billingEntities } from '../billing/billing.entities.js';
import { AddRoutes1796688000000 } from './migrations/1796688000000-add-routes.js';
import { PreserveLaunchSubscriptions1797984000000 } from './migrations/1797984000000-preserve-launch-subscriptions.js';
import { routeEntities } from '../routes/route.entities.js';
import { AddSupport1798070400000 } from './migrations/1798070400000-add-support.js';
import { CommuneRefresh1798156800000 } from './migrations/1798156800000-commune-refresh.js';

function connection(env: NodeJS.ProcessEnv) {
  if (env.NEON_DATABASE_URL) {
    const url = URL.canParse(env.NEON_DATABASE_URL) ? new URL(env.NEON_DATABASE_URL) : null;
    if (
      env.NODE_ENV !== 'production' ||
      !url ||
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname.endsWith('.neon.tech') ||
      !url.username ||
      !url.password ||
      !url.pathname.slice(1)
    ) {
      throw new Error('Connexion Neon de préproduction invalide.');
    }
    // Keep driver TLS settings authoritative even if the copied URL contains sslmode.
    url.search = '';
    url.hash = '';
    return {
      url: url.href,
      ssl: { rejectUnauthorized: true },
      migrationsRun: true,
      connectTimeoutMS: 15000,
      extra: { enableChannelBinding: true, query_timeout: 15000, statement_timeout: 15000 },
    };
  }
  const password = env.POSTGRES_PASSWORD;
  const port = Number(env.POSTGRES_PORT ?? '5433');

  if (!password || password === 'replace-with-local-password') {
    throw new Error('Renseignez POSTGRES_PASSWORD dans le fichier .env ou dans l’environnement.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('POSTGRES_PORT doit être un entier compris entre 1 et 65535.');
  }

  return {
    host: env.POSTGRES_HOST ?? '127.0.0.1',
    port,
    username: env.POSTGRES_USER ?? 'prospection',
    password,
    database: env.POSTGRES_DB ?? 'prospection_zone_pro',
    migrationsRun: false,
    connectTimeoutMS: 3000,
    extra: { query_timeout: 3000, statement_timeout: 3000 },
  };
}

export function databaseOptions(env: NodeJS.ProcessEnv = process.env): DataSourceOptions {
  return {
    type: 'postgres',
    ...connection(env),
    synchronize: false,
    installExtensions: false,
    entities: [
      ...identityEntities,
      ...searchEntities,
      ...crmEntities,
      ...billingEntities,
      ...routeEntities,
    ],
    migrations: [
      EnablePostgis1796083200000,
      CreateIdentity1796169600000,
      AddBusinessSearch1796256000000,
      ImproveSearchPagination1796342400000,
      CreateCrm1796428800000,
      AddCrmImportJobs1796515200000,
      TrackImportRetries1796515200001,
      AddBilling1796601600000,
      AddRoutes1796688000000,
      PreserveLaunchSubscriptions1797984000000,
      AddSupport1798070400000,
      CommuneRefresh1798156800000,
    ],
  };
}
