import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CommuneRefresh1798156800000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      ALTER TABLE search_jobs
        ALTER COLUMN organization_id DROP NOT NULL,
        ALTER COLUMN user_id DROP NOT NULL,
        ADD COLUMN background_commune varchar(5),
        ADD COLUMN snapshot_at timestamptz,
        ADD CONSTRAINT search_jobs_owner CHECK (
          (background_commune IS NULL AND organization_id IS NOT NULL AND user_id IS NOT NULL)
          OR (background_commune IS NOT NULL AND organization_id IS NULL AND user_id IS NULL
              AND criteria->>'mode'='communes' AND criteria->'communes'=jsonb_build_array(background_commune))
        );
      CREATE UNIQUE INDEX search_jobs_refresh_active ON search_jobs(background_commune)
        WHERE background_commune IS NOT NULL AND status IN ('QUEUED','RUNNING','RATE_LIMITED');
      CREATE INDEX search_jobs_refresh_history ON search_jobs(background_commune,finished_at DESC)
        WHERE background_commune IS NOT NULL;
      ALTER TABLE search_results ADD COLUMN provisional boolean NOT NULL DEFAULT false;
    `);
  }

  async down(query: QueryRunner) {
    await query.query(`
      DELETE FROM search_jobs WHERE background_commune IS NOT NULL;
      ALTER TABLE search_results DROP COLUMN provisional;
      ALTER TABLE search_jobs DROP CONSTRAINT search_jobs_owner,
        DROP COLUMN background_commune, DROP COLUMN snapshot_at,
        ALTER COLUMN organization_id SET NOT NULL, ALTER COLUMN user_id SET NOT NULL;
    `);
  }
}
