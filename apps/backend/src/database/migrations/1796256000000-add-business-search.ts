import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBusinessSearch1796256000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE companies (
        siren varchar(9) PRIMARY KEY CHECK (siren ~ '^[0-9]{9}$'),
        profile jsonb NOT NULL,
        created_on date,
        diffusion char(1) NOT NULL DEFAULT 'O' CHECK (diffusion = 'O'),
        source varchar(60) NOT NULL,
        updated_at timestamptz NOT NULL,
        valid_until timestamptz NOT NULL
      );
      CREATE INDEX companies_created_on_idx ON companies(created_on);
      CREATE INDEX companies_valid_until_idx ON companies(valid_until);
      CREATE TABLE establishments (
        siret varchar(14) PRIMARY KEY CHECK (siret ~ '^[0-9]{14}$'),
        siren varchar(9) NOT NULL REFERENCES companies(siren) ON DELETE CASCADE,
        profile jsonb NOT NULL,
        commune_code varchar(5),
        department varchar(3),
        location geometry(Point,4326),
        diffusion char(1) NOT NULL DEFAULT 'O' CHECK (diffusion = 'O'),
        updated_at timestamptz NOT NULL,
        valid_until timestamptz NOT NULL,
        CHECK (left(siret, 9) = siren)
      );
      CREATE INDEX establishments_siren_idx ON establishments(siren);
      CREATE INDEX establishments_commune_idx ON establishments(commune_code);
      CREATE INDEX establishments_department_idx ON establishments(department);
      CREATE INDEX establishments_location_idx ON establishments USING gist (location);
      CREATE INDEX establishments_geography_idx ON establishments USING gist ((location::geography));
      CREATE INDEX establishments_valid_until_idx ON establishments(valid_until);
      CREATE TABLE company_officers (
        siren varchar(9) NOT NULL REFERENCES companies(siren) ON DELETE CASCADE,
        position integer NOT NULL,
        first_name varchar(150),
        last_name varchar(200) NOT NULL,
        role varchar(200),
        source varchar(60) NOT NULL,
        updated_at timestamptz NOT NULL,
        PRIMARY KEY (siren,position)
      );
      CREATE TABLE search_jobs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        criteria jsonb NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'QUEUED' CHECK
          (status IN ('QUEUED','RUNNING','RATE_LIMITED','PAUSED','COMPLETED','PARTIAL','CANCELLED','FAILED')),
        zone geometry(Geometry,4326),
        radius_meters integer,
        scope_index integer NOT NULL DEFAULT 0,
        next_page integer NOT NULL DEFAULT 1,
        pages_remaining integer,
        pages_fetched integer NOT NULL DEFAULT 0,
        api_calls integer NOT NULL DEFAULT 0,
        cache_hits integer NOT NULL DEFAULT 0,
        duplicates integer NOT NULL DEFAULT 0,
        skipped integer NOT NULL DEFAULT 0,
        ungeolocated integer NOT NULL DEFAULT 0,
        communes_processed integer NOT NULL DEFAULT 0,
        failures integer NOT NULL DEFAULT 0,
        resume_allowed boolean NOT NULL DEFAULT true,
        partial_reasons text[] NOT NULL DEFAULT '{}',
        error text,
        lease_token uuid,
        lease_until timestamptz,
        next_run_at timestamptz NOT NULL DEFAULT now(),
        served_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz
      );
      CREATE INDEX search_jobs_history_idx ON search_jobs(organization_id,created_at DESC,id);
      CREATE INDEX search_jobs_user_idx ON search_jobs(user_id);
      CREATE INDEX search_jobs_queue_idx ON search_jobs(next_run_at,served_at)
        WHERE status IN ('QUEUED','RUNNING','RATE_LIMITED');
      CREATE TABLE search_results (
        job_id uuid NOT NULL REFERENCES search_jobs(id) ON DELETE CASCADE,
        siret varchar(14) NOT NULL REFERENCES establishments(siret) ON DELETE CASCADE,
        distance_km double precision,
        discovered_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(job_id,siret)
      );
      CREATE INDEX search_results_establishment_idx ON search_results(siret);
      CREATE TABLE provider_cache (
        cache_key char(64) PRIMARY KEY,
        sirets text[] NOT NULL,
        page_info jsonb NOT NULL,
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX provider_cache_expiry_idx ON provider_cache(expires_at);
      CREATE INDEX provider_cache_sirets_idx ON provider_cache USING gin(sirets);
      CREATE TABLE search_usage_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        job_id uuid REFERENCES search_jobs(id) ON DELETE SET NULL,
        event varchar(32) NOT NULL CHECK (event IN ('SEARCH_STARTED','ESTABLISHMENT_VIEWED','EXPORT_GENERATED')),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX search_usage_org_time_idx ON search_usage_events(organization_id,created_at DESC);
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE search_usage_events, provider_cache, search_results, search_jobs, company_officers, establishments, companies',
    );
  }
}
