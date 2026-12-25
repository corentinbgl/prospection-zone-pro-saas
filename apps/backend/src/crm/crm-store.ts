import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type {
  BillingFeature,
  Channel,
  OrganizationRole,
  ProspectStatus,
} from '@prospection/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { canonicalPhone } from './crm-rules.js';
import { OrganizationsService } from '../identity/organizations.service.js';
import type { SessionContext } from '../identity/session.service.js';
import { Entitlements } from '../billing/entitlements.service.js';

export interface Actor {
  org: string;
  user: string;
  role: OrganizationRole;
}
export interface ProspectKey {
  id: string;
  siret: string;
  status: ProspectStatus;
  available: boolean;
}
export interface ContactKey {
  id: string;
  phone: string | null;
  email: string | null;
  status: string;
}
export const publicJoins = `LEFT JOIN establishments e ON e.siret=p.siret AND e.diffusion='O' AND e.valid_until>now()
 LEFT JOIN companies c ON c.siren=e.siren AND c.diffusion='O' AND c.valid_until>now()`;
export const displayName = "CASE WHEN c.siren IS NOT NULL THEN c.profile->>'name' END";
export const restricted = (
  channel: Channel,
) => `EXISTS(SELECT 1 FROM suppression_lists s WHERE s.organization_id=p.organization_id
  AND s.siret=p.siret AND s.fingerprint='' AND s.revoked_at IS NULL AND s.channel IN ('ALL','${channel}'))`;

@Injectable()
export class CrmStore {
  constructor(
    readonly database: DataSource,
    private readonly organizations: OrganizationsService,
    readonly entitlements: Entitlements,
  ) {}
  async authorize(
    session: SessionContext,
    operation: 'read' | 'write' | 'manage' = 'read',
    feature: BillingFeature = 'CRM',
  ): Promise<Actor> {
    const { activeOrganization: org } = await this.organizations.context(session);
    if (
      !org ||
      (operation !== 'read' && org.role === 'VIEWER') ||
      (operation === 'manage' && org.role === 'SALES')
    ) {
      throw new ForbiddenException(
        'Cette opération requiert des droits sur l’organisation active.',
      );
    }
    const access = await this.entitlements.authorize(org.id, 'CRM');
    this.entitlements.require(access, feature);
    return { org: org.id, user: session.user.id, role: org.role };
  }
  write<T>(actor: Actor, operation: (tx: EntityManager) => Promise<T>) {
    return this.database.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 50))', [actor.org]);
      const [member] = await tx.query<{ role: OrganizationRole }[]>(
        `SELECT m.role FROM organization_members m JOIN organizations o ON o.id=m.organization_id
        WHERE m.organization_id=$1 AND m.user_id=$2 AND m.status='ACTIVE' AND o.status='ACTIVE'`,
        [actor.org, actor.user],
      );
      if (!member || member.role !== actor.role || member.role === 'VIEWER')
        throw new ForbiddenException('Droits commerciaux modifiés.');
      await this.entitlements.lock(tx, actor.org);
      await this.entitlements.authorize(actor.org, 'CRM', tx);
      return operation(tx);
    });
  }
  async prospect(tx: EntityManager, org: string, id: string): Promise<ProspectKey> {
    const [row] = await tx.query<ProspectKey[]>(
      `SELECT p.id,p.siret,p.status,c.siren IS NOT NULL AS available
      FROM prospects p ${publicJoins} WHERE p.organization_id=$1 AND p.id=$2`,
      [org, id],
    );
    if (!row) throw new NotFoundException('Prospect introuvable.');
    return row;
  }
  async contact(tx: EntityManager, org: string, prospect: string, id: string): Promise<ContactKey> {
    const [row] = await tx.query<ContactKey[]>(
      'SELECT id,phone,email,status FROM prospect_contacts WHERE organization_id=$1 AND prospect_id=$2 AND id=$3',
      [org, prospect, id],
    );
    if (!row) throw new NotFoundException('Contact introuvable.');
    return row;
  }
  async member(tx: EntityManager, org: string, id: string | null) {
    if (!id) return;
    const [row] = await tx.query(
      "SELECT 1 FROM organization_members WHERE organization_id=$1 AND user_id=$2 AND status='ACTIVE' AND role<>'VIEWER'",
      [org, id],
    );
    if (!row) throw new BadRequestException('Responsable indisponible dans cette organisation.');
  }
  async list(tx: EntityManager, org: string, id: string) {
    const [row] = await tx.query(
      'SELECT 1 FROM prospect_lists WHERE organization_id=$1 AND id=$2',
      [org, id],
    );
    if (!row) throw new NotFoundException('Liste introuvable.');
  }
  async activity(
    tx: EntityManager,
    actor: Actor,
    prospect: string | null,
    kind: string,
    details: Record<string, string> = {},
  ) {
    await tx.query(
      'INSERT INTO activities(organization_id,prospect_id,author_id,kind,details) VALUES($1,$2,$3,$4,$5)',
      [actor.org, prospect, actor.user, kind, JSON.stringify(details)],
    );
  }
  async usage(tx: EntityManager, actor: Actor, event: string, key: string) {
    await tx.query(
      'INSERT INTO crm_usage_events(organization_id,user_id,event,event_key) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [actor.org, actor.user, event, key],
    );
  }
  async status(tx: EntityManager, actor: Actor, prospect: ProspectKey, status: ProspectStatus) {
    if (prospect.status === status) return;
    if (prospect.status === 'DO_NOT_CONTACT' && status !== 'ARCHIVED')
      throw new ConflictException(
        'Corrigez explicitement l’opposition avant de changer ce statut.',
      );
    if (prospect.status === 'ARCHIVED' && status !== 'DO_NOT_CONTACT') {
      const current = await this.blocks(tx, actor.org, prospect.siret);
      if (current.phone && current.email)
        throw new ConflictException(
          'Corrigez explicitement l’opposition avant de réactiver le prospect.',
        );
    }
    await tx.query(
      `UPDATE prospects SET status=$3,archived_at=CASE WHEN $3='ARCHIVED' THEN coalesce(archived_at,now()) END,updated_at=now()
      WHERE organization_id=$1 AND id=$2`,
      [actor.org, prospect.id, status],
    );
    await this.activity(tx, actor, prospect.id, 'STATUS', { from: prospect.status, to: status });
  }
  async verifyContactAllowed(
    tx: EntityManager,
    actor: Actor,
    prospect: ProspectKey,
    channel: 'PHONE' | 'EMAIL',
    contact?: ContactKey,
  ) {
    const blocks = await this.blocks(tx, actor.org, prospect.siret, contact);
    if (
      !prospect.available ||
      ['DO_NOT_CONTACT', 'ARCHIVED'].includes(prospect.status) ||
      (channel === 'PHONE' ? blocks.phone || contact?.status === 'WRONG_NUMBER' : blocks.email) ||
      contact?.status === 'INACTIVE'
    ) {
      throw new ConflictException('Prospection indisponible pour ce canal ou ce prospect.');
    }
  }
  async blocks(
    tx: EntityManager,
    org: string,
    siret: string,
    contact?: { phone: string | null; email: string | null },
  ) {
    const lookup = await this.blockLookup(tx, org, [siret]);
    return lookup(siret, contact);
  }
  async blockLookup(tx: EntityManager, org: string, sirets: string[]) {
    const [secret, rows] = await Promise.all([
      this.secret(tx, org, false),
      tx.query<{ siret: string; channel: Channel; fingerprint: string }[]>(
        `SELECT siret,channel,fingerprint FROM suppression_lists
        WHERE organization_id=$1 AND siret=ANY($2::text[]) AND revoked_at IS NULL`,
        [org, sirets],
      ),
    ]);
    const entries = new Set(rows.map((row) => [row.siret, row.channel, row.fingerprint].join('|')));
    return (siret: string, contact?: { phone?: string | null; email?: string | null }) => {
      const all = entries.has(siret + '|ALL|');
      const blocked = (channel: 'PHONE' | 'EMAIL', value: string | null | undefined) => {
        const key = siret + '|' + channel + '|';
        const fingerprint = this.fingerprint(secret, channel, value);
        return all || entries.has(key) || (!!fingerprint && entries.has(key + fingerprint));
      };
      return { phone: blocked('PHONE', contact?.phone), email: blocked('EMAIL', contact?.email) };
    };
  }
  async suppress(
    tx: EntityManager,
    actor: Actor,
    prospect: ProspectKey,
    channel: Channel,
    reason: string,
    contactId?: string | null,
  ) {
    const cause = reason.trim();
    if (!cause) throw new BadRequestException('Renseignez le motif.');
    const contact = contactId ? await this.contact(tx, actor.org, prospect.id, contactId) : null;
    const secret = contact ? await this.secret(tx, actor.org, true) : undefined;
    const targets = contact
      ? (channel === 'ALL'
          ? (['PHONE', 'EMAIL'] as const)
          : [channel as 'PHONE' | 'EMAIL']
        ).flatMap((ch) => {
          const fp = this.fingerprint(secret, ch, ch === 'PHONE' ? contact.phone : contact.email);
          return fp ? [{ ch, fp }] : [];
        })
      : [{ ch: channel, fp: '' }];
    if (!targets.length)
      throw new BadRequestException('Ce contact ne possède aucune coordonnée pour ce canal.');
    for (const { ch, fp } of targets) {
      const result = await tx.query<{ id: string }[]>(
        `INSERT INTO suppression_lists(organization_id,siret,channel,fingerprint,reason,created_by)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
        [actor.org, prospect.siret, ch, fp, cause, actor.user],
      );
      if (!result.length) continue;
      await tx.query(
        `WITH stopped AS (UPDATE reminders SET status='CANCELLED' WHERE organization_id=$1 AND prospect_id=$2 AND status='OPEN'
       AND kind IN ('PHONE','EMAIL') AND ($3='ALL' OR kind=$3) AND ($4::uuid IS NULL OR contact_id=$4) RETURNING id)
       DELETE FROM notifications WHERE organization_id=$1 AND resource_id IN (SELECT id FROM stopped) AND read_at IS NULL
       AND kind IN ('REMINDER_DUE','REMINDER_LATE')`,
        [actor.org, prospect.id, ch, contactId ?? null],
      );
      await this.activity(tx, actor, prospect.id, 'SUPPRESSION', { channel: ch });
    }
    if (!contact && channel === 'ALL' && prospect.status !== 'ARCHIVED')
      await this.status(tx, actor, prospect, 'DO_NOT_CONTACT');
    await this.syncNext(tx, actor.org, prospect.id);
  }
  async undoSuppression(actor: Actor, prospectId: string, id: string, reason: string) {
    return this.write(actor, async (tx) => {
      const prospect = await this.prospect(tx, actor.org, prospectId);
      if (!reason.trim()) throw new BadRequestException('Renseignez le motif de correction.');
      const [row] = await tx.query(
        `WITH changed AS (UPDATE suppression_lists SET revoked_at=now(),revoked_by=$4,correction=$5
        WHERE id=$1 AND organization_id=$2 AND siret=$3 AND revoked_at IS NULL RETURNING id) SELECT id FROM changed`,
        [id, actor.org, prospect.siret, actor.user, reason.trim()],
      );
      if (!row) throw new NotFoundException('Opposition introuvable.');
      const current = await this.blocks(tx, actor.org, prospect.siret);
      if (prospect.status === 'DO_NOT_CONTACT' && !(current.phone && current.email)) {
        await tx.query(
          "UPDATE prospects SET status='TO_CONTACT',updated_at=now() WHERE organization_id=$1 AND id=$2",
          [actor.org, prospect.id],
        );
        await this.activity(tx, actor, prospect.id, 'STATUS', {
          from: prospect.status,
          to: 'TO_CONTACT',
        });
      }
      await this.activity(tx, actor, prospect.id, 'SUPPRESSION_CORRECTED');
      return { id };
    });
  }
  async syncNext(tx: EntityManager, org: string, prospect: string) {
    await tx.query(
      `UPDATE prospects SET next_action=(SELECT min(due) FROM (
      SELECT due_at AS due FROM reminders WHERE organization_id=$1 AND prospect_id=$2 AND status='OPEN'
      UNION ALL SELECT starts_at FROM appointments WHERE organization_id=$1 AND prospect_id=$2 AND status='SCHEDULED'
    ) events),updated_at=now() WHERE organization_id=$1 AND id=$2`,
      [org, prospect],
    );
  }
  private async secret(tx: EntityManager, org: string, create: boolean) {
    if (create)
      await tx.query(
        'INSERT INTO crm_suppression_keys(organization_id) VALUES($1) ON CONFLICT DO NOTHING',
        [org],
      );
    const [row] = await tx.query<{ secret: string }[]>(
      'SELECT secret FROM crm_suppression_keys WHERE organization_id=$1',
      [org],
    );
    return row?.secret;
  }
  private fingerprint(
    secret: string | undefined,
    channel: 'PHONE' | 'EMAIL',
    value: string | null | undefined,
  ) {
    if (!secret || !value) return null;
    const canonical = channel === 'PHONE' ? canonicalPhone(value) : value.trim().toLowerCase();
    return createHmac('sha256', secret)
      .update(channel + '|' + canonical)
      .digest('hex');
  }
}
