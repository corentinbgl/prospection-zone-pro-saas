import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createApplication } from '../application.js';
import { testEnvironment } from './test-environment.js';
import { installRoutingFixture } from './routing-fixture.js';

export async function createTestApplication(realRouting = false): Promise<INestApplication> {
  const settings = testEnvironment();
  Object.assign(process.env, settings.values);
  process.env.ROUTING_OSRM_URL = realRouting ? 'http://127.0.0.1:5000' : 'http://127.0.0.1:15555';
  const app = await createApplication();
  if (!realRouting) installRoutingFixture(app);
  try {
    const database = app.get(DataSource);
    const [target] = await database.query<{ database: string; user: string }[]>(
      'SELECT current_database() AS database, current_user AS "user"',
    );
    if (
      target.database !== settings.values.POSTGRES_DB ||
      target.user !== settings.values.POSTGRES_USER
    ) {
      throw new Error('La connexion PostgreSQL ne cible pas la base de test.');
    }
    await database.runMigrations();
    // Both test suites run serially against this disposable stack.
    await database.query('DELETE FROM auth_rate_limits');
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}
