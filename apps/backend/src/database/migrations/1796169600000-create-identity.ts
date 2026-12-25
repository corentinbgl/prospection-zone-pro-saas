import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIdentity1796169600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(254) NOT NULL UNIQUE CHECK (email = lower(btrim(email))),
        password_hash varchar(180) NOT NULL,
        first_name varchar(100) NOT NULL,
        last_name varchar(100) NOT NULL,
        phone varchar(32),
        status varchar(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
        email_verified_at timestamptz,
        last_login_at timestamptz,
        global_role varchar(16) NOT NULL DEFAULT 'USER' CHECK (global_role IN ('USER', 'SUPER_ADMIN')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE organizations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(150) NOT NULL,
        slug varchar(130) NOT NULL UNIQUE,
        siret varchar(14) CHECK (siret ~ '^[0-9]{14}$'),
        status varchar(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE organization_members (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
        role varchar(16) NOT NULL CHECK (role IN ('OWNER', 'MANAGER', 'SALES', 'VIEWER')),
        status varchar(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
        joined_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id, organization_id)
      );
      CREATE INDEX organization_members_org_status_role_idx ON organization_members (organization_id, status, role);
      CREATE TABLE auth_sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash varchar(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
        active_organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        last_used_at timestamptz NOT NULL,
        revoked_at timestamptz
      );
      CREATE INDEX auth_sessions_user_active_idx ON auth_sessions (user_id, expires_at) WHERE revoked_at IS NULL;
      CREATE INDEX auth_sessions_active_org_idx ON auth_sessions (active_organization_id) WHERE active_organization_id IS NOT NULL;
      CREATE TABLE auth_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose varchar(24) NOT NULL CHECK (purpose IN ('VERIFY_EMAIL', 'RESET_PASSWORD')),
        token_hash varchar(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        used_at timestamptz
      );
      CREATE UNIQUE INDEX auth_tokens_user_open_idx ON auth_tokens (user_id, purpose) WHERE used_at IS NULL;
      CREATE INDEX auth_tokens_user_idx ON auth_tokens (user_id);
      CREATE TABLE audit_logs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        action varchar(32) NOT NULL CHECK (action IN (
          'ACCOUNT_CREATED', 'LOGIN_SUCCEEDED', 'LOGIN_FAILED', 'EMAIL_VERIFIED', 'PASSWORD_RESET',
          'PASSWORD_CHANGED', 'SESSION_REVOKED', 'ROLE_CHANGED', 'ORGANIZATION_UPDATED'
        )),
        actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
        target_id uuid,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, created_at DESC);
      CREATE INDEX audit_logs_org_idx ON audit_logs (organization_id, created_at DESC);
      CREATE TABLE auth_rate_limits (
        bucket varchar(64) PRIMARY KEY,
        hits integer NOT NULL CHECK (hits > 0),
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX auth_rate_limits_expiry_idx ON auth_rate_limits (expires_at);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TABLE auth_rate_limits, audit_logs, auth_tokens, auth_sessions,
        organization_members, organizations, users;
    `);
  }
}
