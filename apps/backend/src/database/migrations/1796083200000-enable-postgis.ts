import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EnablePostgis1796083200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS postgis');
  }

  down(): Promise<void> {
    // L’image PostGIS initialise aussi cette extension. Préserver les données spatiales au rollback.
    return Promise.resolve();
  }
}
