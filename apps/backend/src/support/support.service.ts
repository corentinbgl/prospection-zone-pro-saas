import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Ticket, TicketList, TicketSummary } from '@prospection/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { OrganizationsService } from '../identity/organizations.service.js';
import type { SessionContext } from '../identity/session.service.js';
import type { ChangeStatus, CreateTicket, Reply, TicketQuery } from './support.dto.js';

type Actor = { userId: string; organizationId: string | null };
type TicketRow = TicketSummary & { organizationId: string };
const pageSize = 25;
const fields = `t.id, t.number, t.subject, t.status, t.version, t.updated_at AS "updatedAt"`;
const adminFields = `, o.name AS organization, u.email AS requester`;
const adminJoins = `JOIN organizations o ON o.id=t.organization_id JOIN users u ON u.id=t.requester_id`;
const scope = `($1::uuid IS NULL OR (t.organization_id=$1 AND t.requester_id=$2))`;

@Injectable()
export class SupportService {
  constructor(
    private readonly database: DataSource,
    private readonly organizations: OrganizationsService,
  ) {}

  async customer(session: SessionContext) {
    const org = (await this.organizations.context(session)).activeOrganization;
    if (!org) throw new ForbiddenException('Sélectionnez une organisation.');
    return { userId: session.user.id, organizationId: org.id };
  }

  async list(actor: Actor, query: TicketQuery): Promise<TicketList> {
    const admin = actor.organizationId === null;
    const items = await this.database.query<TicketSummary[]>(
      `SELECT ${fields} ${admin ? adminFields : ''} FROM support_tickets t
       ${admin ? adminJoins : ''}
       WHERE ${scope} AND ($3::text IS NULL OR t.status=$3)
       ORDER BY t.updated_at DESC, t.id DESC LIMIT $4 OFFSET $5`,
      [
        actor.organizationId,
        actor.userId,
        query.status ?? null,
        pageSize + 1,
        (query.page - 1) * pageSize,
      ],
    );
    return { items: items.slice(0, pageSize), hasMore: items.length > pageSize };
  }

  private async find(tx: EntityManager, actor: Actor, id: string, lock = false) {
    const admin = actor.organizationId === null;
    const [ticket] = await tx.query<TicketRow[]>(
      `SELECT ${fields}, t.organization_id AS "organizationId" ${admin ? adminFields : ''}
       FROM support_tickets t ${admin ? adminJoins : ''}
       WHERE ${scope} AND t.id=$3 ${lock ? 'FOR UPDATE OF t' : ''}`,
      [actor.organizationId, actor.userId, id],
    );
    if (!ticket) throw new NotFoundException('Ticket introuvable.');
    return ticket;
  }

  private async thread(tx: EntityManager, actor: Actor, id: string): Promise<Ticket> {
    const { organizationId, ...ticket } = await this.find(tx, actor, id);
    const messages = await tx.query<Ticket['messages']>(
      `SELECT id, body, from_support AS "fromSupport", created_at AS "createdAt"
       FROM support_messages WHERE organization_id=$1 AND ticket_id=$2 ORDER BY created_at, id`,
      [organizationId, id],
    );
    return { ...ticket, messages };
  }

  get(actor: Actor, id: string) {
    return this.database.transaction('REPEATABLE READ', (tx) => this.thread(tx, actor, id));
  }

  private async insertMessage(
    tx: EntityManager,
    actor: Actor,
    org: string,
    id: string,
    body: string,
  ) {
    await tx.query(
      `INSERT INTO support_messages(organization_id, ticket_id, author_id, from_support, body)
       VALUES ($1,$2,$3,$4,$5)`,
      [org, id, actor.userId, actor.organizationId === null, body],
    );
  }

  create(actor: Actor, input: CreateTicket) {
    const org = actor.organizationId;
    if (!org) throw new ForbiddenException('Sélectionnez une organisation.');
    return this.database.transaction(async (tx) => {
      const [ticket] = await tx.query<{ id: string }[]>(
        `INSERT INTO support_tickets(organization_id, requester_id, subject, updated_by)
         VALUES ($1,$2,$3,$2) RETURNING id`,
        [org, actor.userId, input.subject],
      );
      await this.insertMessage(tx, actor, org, ticket.id, input.body);
      return this.thread(tx, actor, ticket.id);
    });
  }

  update(actor: Actor, id: string, input: Reply | ChangeStatus) {
    return this.database.transaction(async (tx) => {
      const ticket = await this.find(tx, actor, id, true);
      if (ticket.version !== input.version)
        throw new ConflictException('Le ticket a changé. Actualisez-le avant de continuer.');
      if ('body' in input) {
        if (ticket.status === 'CLOSED')
          throw new ConflictException('Rouvrez le ticket pour répondre.');
        await this.insertMessage(tx, actor, ticket.organizationId, id, input.body);
      } else if (input.status === 'OPEN' && ticket.status !== 'CLOSED') {
        throw new ConflictException('Seul un ticket fermé peut être rouvert.');
      }
      const status =
        'status' in input ? input.status : actor.organizationId === null ? 'ANSWERED' : 'OPEN';
      await tx.query(
        `UPDATE support_tickets SET status=$3, updated_by=$4, updated_at=clock_timestamp(), version=version+1
         WHERE organization_id=$1 AND id=$2`,
        [ticket.organizationId, id, status, actor.userId],
      );
      return this.thread(tx, actor, id);
    });
  }
}
