import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCrm1796428800000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
CREATE TABLE prospects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 siret varchar(14) NOT NULL CHECK(siret ~ '^[0-9]{14}$'), creator_id uuid REFERENCES users(id) ON DELETE SET NULL,
 assignee_id uuid REFERENCES users(id) ON DELETE SET NULL,
 status text NOT NULL DEFAULT 'NEW' CHECK(status IN ('NEW','TO_CONTACT','CONTACTED','NO_ANSWER','FOLLOW_UP','INTERESTED','APPOINTMENT','QUOTE','NEGOTIATION','WON','LOST','DECLINED','DO_NOT_CONTACT','ARCHIVED')),
 priority text NOT NULL DEFAULT 'NORMAL' CHECK(priority IN ('LOW','NORMAL','HIGH')),
 source text NOT NULL CHECK(source IN ('SEARCH','IMPORT')), added_at timestamptz NOT NULL DEFAULT now(),
 last_contact timestamptz, next_action timestamptz, archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,siret), UNIQUE(organization_id,id)
);
CREATE INDEX prospects_status_idx ON prospects(organization_id,status,added_at DESC,id);
CREATE INDEX prospects_responsible_idx ON prospects(organization_id,assignee_id);
CREATE INDEX prospects_next_idx ON prospects(organization_id,next_action);
CREATE TABLE prospect_lists (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name varchar(100) NOT NULL, description varchar(500), color varchar(7), creator_id uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id)
);
CREATE UNIQUE INDEX prospect_lists_name_idx ON prospect_lists(organization_id,lower(name));
CREATE TABLE prospect_list_members (
 organization_id uuid NOT NULL, list_id uuid NOT NULL, prospect_id uuid NOT NULL,
 PRIMARY KEY(organization_id,list_id,prospect_id),
 FOREIGN KEY(organization_id,list_id) REFERENCES prospect_lists(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX prospect_list_members_prospect_idx ON prospect_list_members(organization_id,prospect_id);
CREATE TABLE prospect_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, prospect_id uuid NOT NULL,
 first_name varchar(100), last_name varchar(100), job_title varchar(140), phone varchar(40), email varchar(254),
 is_primary boolean NOT NULL DEFAULT false, source varchar(140) NOT NULL, verified_on date,
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','WRONG_NUMBER','INACTIVE')),
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE,
 UNIQUE(organization_id,prospect_id,id)
);
CREATE UNIQUE INDEX prospect_contacts_primary_idx ON prospect_contacts(organization_id,prospect_id) WHERE is_primary;
CREATE TABLE prospect_notes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, prospect_id uuid NOT NULL,
 author_id uuid REFERENCES users(id) ON DELETE SET NULL, content varchar(8000) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX prospect_notes_scope_idx ON prospect_notes(organization_id,prospect_id,created_at DESC);
CREATE TABLE activities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, prospect_id uuid,
 author_id uuid REFERENCES users(id) ON DELETE SET NULL, kind text NOT NULL, happened_at timestamptz NOT NULL DEFAULT now(),
 details jsonb NOT NULL DEFAULT '{}',
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);
CREATE INDEX activities_scope_idx ON activities(organization_id,prospect_id,happened_at DESC);
CREATE INDEX activities_recent_idx ON activities(organization_id,happened_at DESC);
CREATE TABLE phoning_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, status text NOT NULL DEFAULT 'ACTIVE'
 CHECK(status IN ('ACTIVE','PAUSED','FINISHED')), started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
 without_phone int NOT NULL DEFAULT 0, source_lists uuid[] NOT NULL DEFAULT '{}', UNIQUE(organization_id,id)
);
CREATE INDEX phoning_sessions_owner_idx ON phoning_sessions(organization_id,owner_id,started_at DESC);
CREATE TABLE phoning_session_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, session_id uuid NOT NULL,
 prospect_id uuid NOT NULL, position int NOT NULL, status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','DONE','SKIPPED')),
 outcome text, UNIQUE(organization_id,session_id,prospect_id), UNIQUE(organization_id,session_id,id),
 FOREIGN KEY(organization_id,session_id) REFERENCES phoning_sessions(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX phoning_items_order_idx ON phoning_session_items(organization_id,session_id,status,position);
CREATE TABLE calls (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, prospect_id uuid NOT NULL,
 contact_id uuid, user_id uuid REFERENCES users(id) ON DELETE SET NULL, session_id uuid, item_id uuid, request_id uuid NOT NULL,
 called_at timestamptz NOT NULL DEFAULT now(), outcome text NOT NULL, duration_seconds int, note varchar(4000), next_due_at timestamptz,
 UNIQUE(organization_id,request_id), UNIQUE(organization_id,session_id,item_id),
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,prospect_id,contact_id) REFERENCES prospect_contacts(organization_id,prospect_id,id) ON DELETE SET NULL(contact_id),
 FOREIGN KEY(organization_id,session_id,item_id) REFERENCES phoning_session_items(organization_id,session_id,id) ON DELETE SET NULL(session_id,item_id)
);
CREATE INDEX calls_org_time_idx ON calls(organization_id,called_at DESC);
CREATE TABLE appointments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, prospect_id uuid NOT NULL, contact_id uuid,
 assignee_id uuid REFERENCES users(id) ON DELETE SET NULL, title varchar(140) NOT NULL, description varchar(1000),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at), type text NOT NULL CHECK(type IN ('MEETING','VISIT')),
 status text NOT NULL CHECK(status IN ('SCHEDULED','DONE','NO_SHOW','CANCELLED')), address varchar(300), notes varchar(4000),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,prospect_id,contact_id) REFERENCES prospect_contacts(organization_id,prospect_id,id) ON DELETE SET NULL(contact_id)
);
CREATE INDEX appointments_org_time_idx ON appointments(organization_id,starts_at);
CREATE INDEX appointments_prospect_idx ON appointments(organization_id,prospect_id,starts_at);
CREATE INDEX appointments_owner_idx ON appointments(organization_id,assignee_id,starts_at);
CREATE TABLE reminders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 prospect_id uuid, contact_id uuid, assignee_id uuid REFERENCES users(id) ON DELETE SET NULL, title varchar(140) NOT NULL,
 description varchar(1000), kind text NOT NULL CHECK(kind IN ('PHONE','EMAIL','TASK')), due_at timestamptz NOT NULL,
 priority text NOT NULL CHECK(priority IN ('LOW','NORMAL','HIGH')), status text NOT NULL CHECK(status IN ('OPEN','DONE','CANCELLED')),
 completed_at timestamptz, CHECK(contact_id IS NULL OR prospect_id IS NOT NULL),
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,prospect_id,contact_id) REFERENCES prospect_contacts(organization_id,prospect_id,id) ON DELETE SET NULL(contact_id)
);
CREATE INDEX reminders_org_due_idx ON reminders(organization_id,status,due_at);
CREATE INDEX reminders_prospect_idx ON reminders(organization_id,prospect_id,status,due_at);
CREATE INDEX reminders_owner_idx ON reminders(organization_id,assignee_id,status,due_at);
CREATE TABLE opportunities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, prospect_id uuid NOT NULL,
 assignee_id uuid REFERENCES users(id) ON DELETE SET NULL, title varchar(140) NOT NULL, product varchar(180),
 estimate int CHECK(estimate>=0), currency varchar(3) NOT NULL DEFAULT 'EUR' CHECK(currency='EUR'),
 status text NOT NULL CHECK(status IN ('DETECTED','QUALIFIED','PROPOSAL','QUOTE','NEGOTIATION','WON','LOST')),
 expected_on date, signed_on date, final_amount int CHECK(final_amount>=0), loss_reason varchar(500), notes varchar(4000),
 FOREIGN KEY(organization_id,prospect_id) REFERENCES prospects(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX opportunities_status_idx ON opportunities(organization_id,status,prospect_id);
CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind text NOT NULL, resource_id uuid NOT NULL,
 occurrence timestamptz NOT NULL, title varchar(180) NOT NULL, target varchar(200) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 UNIQUE(organization_id,user_id,kind,resource_id,occurrence)
);
CREATE INDEX notifications_inbox_idx ON notifications(organization_id,user_id,created_at DESC);
CREATE TABLE crm_suppression_keys (
 organization_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE, secret uuid NOT NULL DEFAULT gen_random_uuid()
);
CREATE TABLE suppression_lists (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 siret varchar(14) NOT NULL, channel text NOT NULL CHECK(channel IN ('ALL','PHONE','EMAIL')),
 fingerprint varchar(64) NOT NULL DEFAULT '', reason varchar(500) NOT NULL, created_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
 correction varchar(500)
);
CREATE UNIQUE INDEX suppression_live_idx ON suppression_lists(organization_id,siret,channel,fingerprint) WHERE revoked_at IS NULL;
CREATE TABLE crm_usage_events (
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, event text NOT NULL, event_key uuid NOT NULL,
 user_id uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,event,event_key)
);
CREATE TABLE crm_import_receipts (
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,id uuid NOT NULL,
 user_id uuid REFERENCES users(id) ON DELETE SET NULL,report jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,id)
);
`);
  }
  async down(q: QueryRunner) {
    await q.query(
      'DROP TABLE crm_import_receipts,crm_usage_events,suppression_lists,crm_suppression_keys,notifications,opportunities,reminders,appointments,calls,phoning_session_items,phoning_sessions,activities,prospect_notes,prospect_contacts,prospect_list_members,prospect_lists,prospects',
    );
  }
}
