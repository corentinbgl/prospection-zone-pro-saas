import type { DataSourceOptions } from 'typeorm';
import { EnablePostgis1796083200000 } from './migrations/1796083200000-enable-postgis.js';

export function databaseOptions(env: NodeJS.ProcessEnv = process.env): DataSourceOptions {
  const password = env.POSTGRES_PASSWORD;
  const port = Number(env.POSTGRES_PORT ?? '5432');

  if (!password || password === 'replace-with-local-password') {
    throw new Error('Renseignez POSTGRES_PASSWORD dans le fichier .env ou dans l’environnement.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('POSTGRES_PORT doit être un entier compris entre 1 et 65535.');
  }

  return {
    type: 'postgres',
    host: env.POSTGRES_HOST ?? '127.0.0.1',
    port,
    username: env.POSTGRES_USER ?? 'prospection',
    password,
    database: env.POSTGRES_DB ?? 'prospection_zone_pro',
    synchronize: false,
    migrationsRun: false,
    installExtensions: false,
    migrations: [EnablePostgis1796083200000],
    connectTimeoutMS: 3000,
    extra: { query_timeout: 3000, statement_timeout: 3000 },
  };
}
