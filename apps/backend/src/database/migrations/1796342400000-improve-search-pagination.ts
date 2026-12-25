import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ImproveSearchPagination1796342400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`
      ALTER TABLE search_jobs
        ADD COLUMN branch_page integer NOT NULL DEFAULT 1,
        ADD COLUMN branch_signatures text[] NOT NULL DEFAULT '{}',
        ADD COLUMN scope_pages integer,
        ADD COLUMN batch_steps integer NOT NULL DEFAULT 0,
        ADD COLUMN provider_totals jsonb NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN diagnostics jsonb NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN refresh_requested boolean NOT NULL DEFAULT false,
        ADD COLUMN strategy_version smallint NOT NULL DEFAULT 1;
      ALTER TABLE search_jobs ALTER COLUMN strategy_version SET DEFAULT 2;
      UPDATE search_jobs SET status='PARTIAL', pages_remaining=NULL, resume_allowed=false,
        lease_token=NULL, lease_until=NULL, finished_at=COALESCE(finished_at,now()),
        partial_reasons=array_append(partial_reasons,'Recherche antérieure à la pagination étendue. Actualisez les données pour la relancer.')
        WHERE status IN ('QUEUED','RUNNING','RATE_LIMITED','PAUSED','PARTIAL');
      DELETE FROM provider_cache WHERE NOT (page_info ? 'strategy');
    `);
  }
  async down(queryRunner: QueryRunner) {
    await queryRunner.query(`
      ALTER TABLE search_jobs DROP COLUMN branch_page, DROP COLUMN branch_signatures, DROP COLUMN scope_pages,
        DROP COLUMN batch_steps, DROP COLUMN provider_totals, DROP COLUMN diagnostics,
        DROP COLUMN refresh_requested, DROP COLUMN strategy_version;
    `);
  }
}
