import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRoutes1796688000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
CREATE TABLE route_preferences (
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 settings jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,user_id)
);
CREATE TABLE routes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 creator_id uuid REFERENCES users(id) ON DELETE SET NULL,
 assignee_id uuid REFERENCES users(id) ON DELETE SET NULL,
 name varchar(120) NOT NULL, route_date date NOT NULL,
 source_list uuid, input jsonb NOT NULL, plan jsonb, version int NOT NULL DEFAULT 0,
 recalculations int NOT NULL DEFAULT 0, calculated_at timestamptz, started_at timestamptz, finished_at timestamptz,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PLANNED','ACTIVE','PAUSED','FINISHED','CANCELLED','ARCHIVED')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,source_list) REFERENCES prospect_lists(organization_id,id) ON DELETE SET NULL(source_list)
);
CREATE INDEX routes_scope_idx ON routes(organization_id,assignee_id,route_date DESC);
CREATE TABLE route_stops (
 organization_id uuid NOT NULL, route_id uuid NOT NULL,
 stop_id text NOT NULL, position int NOT NULL, payload jsonb NOT NULL, prospect_id uuid, appointment_id uuid,
 PRIMARY KEY(organization_id,route_id,stop_id),
 FOREIGN KEY(organization_id,route_id) REFERENCES routes(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE SET NULL(prospect_id)
);
CREATE TABLE route_versions (
 organization_id uuid NOT NULL, route_id uuid NOT NULL, version int NOT NULL,
 input jsonb NOT NULL, plan jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,route_id,version),
 FOREIGN KEY(organization_id,route_id) REFERENCES routes(organization_id,id) ON DELETE CASCADE
);
CREATE TABLE route_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL, route_id uuid NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL, parameters jsonb NOT NULL, requested_version int NOT NULL,
 status text NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED','RUNNING','DONE','FAILED','CANCELLED')),
 progress int NOT NULL DEFAULT 0, message varchar(400), attempts int NOT NULL DEFAULT 0,
 provider_calls int NOT NULL DEFAULT 0, cache_hits int NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, ended_at timestamptz,
 UNIQUE(organization_id,route_id,request_id),
 FOREIGN KEY(organization_id,route_id) REFERENCES routes(organization_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX route_active_job_idx ON route_jobs(organization_id,route_id) WHERE status IN ('QUEUED','RUNNING');
CREATE INDEX route_jobs_work_idx ON route_jobs(status,created_at);
`);
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE route_jobs,route_versions,route_stops,routes,route_preferences');
  }
}
