import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSupport1798070400000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE support_tickets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        number integer GENERATED ALWAYS AS IDENTITY UNIQUE,
        organization_id uuid NOT NULL REFERENCES organizations(id),
        requester_id uuid NOT NULL REFERENCES users(id),
        subject varchar(140) NOT NULL CHECK (btrim(subject) <> ''),
        status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ANSWERED','CLOSED')),
        version integer NOT NULL DEFAULT 1,
        updated_by uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (organization_id, id)
      );
      CREATE INDEX support_tickets_customer_idx
        ON support_tickets(organization_id, requester_id, updated_at DESC, id DESC);
      CREATE INDEX support_tickets_admin_idx ON support_tickets(updated_at DESC, id DESC);
      CREATE TABLE support_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        ticket_id uuid NOT NULL,
        author_id uuid NOT NULL REFERENCES users(id),
        from_support boolean NOT NULL,
        body varchar(4000) NOT NULL CHECK (btrim(body) <> ''),
        created_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY (organization_id, ticket_id) REFERENCES support_tickets(organization_id, id)
      );
      CREATE INDEX support_messages_ticket_idx ON support_messages(organization_id, ticket_id, created_at, id);
    `);
  }

  async down(query: QueryRunner) {
    await query.query('DROP TABLE support_messages, support_tickets');
  }
}
