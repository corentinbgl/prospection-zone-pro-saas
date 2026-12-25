import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCrmImportJobs1796515200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.query(`
      ALTER TABLE phoning_sessions ADD COLUMN start_request_id uuid;
      CREATE UNIQUE INDEX phoning_start_request_idx
        ON phoning_sessions(organization_id,owner_id,start_request_id) WHERE start_request_id IS NOT NULL;
      ALTER TABLE phoning_session_items ADD COLUMN no_call_request_id uuid;
      CREATE UNIQUE INDEX phoning_no_call_request_idx
        ON phoning_session_items(organization_id,no_call_request_id) WHERE no_call_request_id IS NOT NULL;
      CREATE TABLE crm_import_jobs (
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        id uuid NOT NULL,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role text NOT NULL CHECK(role IN ('OWNER','MANAGER')),
        name varchar(150) NOT NULL,
        list_id uuid,
        status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED','RUNNING','DONE','FAILED')),
        payload jsonb NOT NULL,
        seen jsonb NOT NULL DEFAULT '[]',
        issues jsonb NOT NULL DEFAULT '[]',
        total int NOT NULL,
        processed int NOT NULL DEFAULT 0,
        created int NOT NULL DEFAULT 0,
        existing int NOT NULL DEFAULT 0,
        linked int NOT NULL DEFAULT 0,
        duplicates int NOT NULL DEFAULT 0,
        excluded int NOT NULL DEFAULT 0,
        lease_until timestamptz NOT NULL DEFAULT now(),
        lease_token uuid,
        error text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (organization_id,id),
        FOREIGN KEY (organization_id,list_id) REFERENCES prospect_lists(organization_id,id) ON DELETE SET NULL(list_id)
      );
      CREATE INDEX crm_import_job_queue_idx ON crm_import_jobs(lease_until,created_at)
        WHERE status IN ('QUEUED','RUNNING');
      CREATE INDEX crm_import_job_history_idx ON crm_import_jobs(organization_id,user_id,created_at DESC);
    `);
  }

  async down(queryRunner: QueryRunner) {
    await queryRunner.query('DROP TABLE crm_import_jobs');
    await queryRunner.query('ALTER TABLE phoning_sessions DROP COLUMN start_request_id');
    await queryRunner.query('ALTER TABLE phoning_session_items DROP COLUMN no_call_request_id');
  }
}
