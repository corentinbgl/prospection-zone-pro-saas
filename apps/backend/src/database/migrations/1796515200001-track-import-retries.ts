import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TrackImportRetries1796515200001 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(
      'ALTER TABLE crm_import_jobs ADD COLUMN attempts int NOT NULL DEFAULT 0',
    );
  }
  async down(queryRunner: QueryRunner) {
    await queryRunner.query('ALTER TABLE crm_import_jobs DROP COLUMN attempts');
  }
}
