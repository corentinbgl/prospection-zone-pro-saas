import { Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import type { BusinessResult } from '@prospection/shared';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { publicResultColumns, publiclyAvailable } from '../search/public-directory.js';
import { simpleBusinessColumns, streamSpreadsheet } from '../search/search-export.service.js';
import { type Actor, CrmStore, publicJoins } from './crm-store.js';
import type { CrmExportDto } from './crm.dto.js';
import { prospectLabels } from './crm-rules.js';
import { Usage } from '../billing/usage.service.js';

@Injectable()
export class CrmExports {
  constructor(
    private readonly store: CrmStore,
    private readonly consumption: Usage,
  ) {}
  async export(actor: Actor, input: CrmExportDto, format: string, response: Response) {
    const db = this.store.database.manager;
    if (input.listId) await this.store.list(db, actor.org, input.listId);
    const requested = [...new Set(input.ids ?? [])];
    if (requested.length) {
      const [count] = await db.query<{ total: number }[]>(
        'SELECT count(*)::int AS total FROM prospects WHERE organization_id=$1 AND id=ANY($2::uuid[])',
        [actor.org, requested],
      );
      if (count.total !== requested.length)
        throw new NotFoundException('Un prospect est introuvable.');
    }
    const ids = await db.query<{ id: string }[]>(
      `SELECT p.id FROM prospects p ${publicJoins} WHERE p.organization_id=$1 AND ${publiclyAvailable}
      AND (cardinality($2::uuid[])=0 AND p.archived_at IS NULL OR p.id=ANY($2::uuid[]))
      AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM prospect_list_members m WHERE m.organization_id=$1 AND m.list_id=$3 AND m.prospect_id=p.id))
      ORDER BY p.siret LIMIT 2001`,
      [actor.org, requested, input.listId ?? null],
    );
    if (ids.length > 2000)
      throw new PayloadTooLargeException('Filtrez l’export à 2 000 lignes ou moins.');
    const labels = simpleBusinessColumns.map((column) => column.label);
    if (input.advanced)
      labels.push(
        'Statut commercial',
        'Listes',
        'Téléphone professionnel',
        'Email professionnel',
        'Contact principal',
        'Dernier contact',
        'Prochaine relance',
        'Prochain rendez-vous',
      );
    if (input.notes) labels.push('Notes commerciales');
    const key = randomUUID();
    await streamSpreadsheet(
      format,
      'crm-' + key,
      labels,
      this.rows(
        actor,
        input,
        ids.map((row) => row.id),
        response,
      ),
      response,
      (sirets) =>
        this.store.write(actor, (tx) =>
          this.consumption.acquire(tx, actor.org, actor.user, sirets, 'EXPORT', key),
        ),
    );
    if (response.writableFinished) await this.store.usage(db, actor, 'EXPORT_DONE', key);
  }
  private async *rows(actor: Actor, input: CrmExportDto, ids: string[], response: Response) {
    const db = this.store.database.manager;
    for (let i = 0; i < ids.length && !response.destroyed; i += 100) {
      const rows = await db.query<
        (BusinessResult & {
          status: keyof typeof prospectLabels;
          lists: string | null;
          phone: string | null;
          email: string | null;
          contact: string | null;
          contactStatus: string | null;
          lastContact: Date | null;
          nextReminder: Date | null;
          nextAppointment: Date | null;
          notes: string | null;
        })[]
      >(
        `SELECT ${publicResultColumns}, NULL::float8 AS "distanceKm",p.status,
         p.last_contact AS "lastContact",pc.phone,pc.email,pc.status AS "contactStatus",nullif(concat_ws(' ',pc.first_name,pc.last_name),'') AS contact,
         (SELECT string_agg(l.name,', ' ORDER BY l.name) FROM prospect_list_members m JOIN prospect_lists l ON l.organization_id=m.organization_id AND l.id=m.list_id
          WHERE m.organization_id=$1 AND m.prospect_id=p.id) AS lists,
         (SELECT min(due_at) FROM reminders r WHERE r.organization_id=$1 AND r.prospect_id=p.id AND r.status='OPEN') AS "nextReminder",
         (SELECT min(starts_at) FROM appointments a WHERE a.organization_id=$1 AND a.prospect_id=p.id AND a.status='SCHEDULED') AS "nextAppointment",
         CASE WHEN $3 THEN (SELECT left(string_agg(content,E'\\n' ORDER BY created_at),32000) FROM prospect_notes WHERE organization_id=$1 AND prospect_id=p.id) END AS notes
         FROM prospects p ${publicJoins} LEFT JOIN prospect_contacts pc ON pc.organization_id=p.organization_id AND pc.prospect_id=p.id AND pc.is_primary
         WHERE p.organization_id=$1 AND p.id=ANY($2::uuid[]) AND ${publiclyAvailable} ORDER BY p.siret`,
        [actor.org, ids.slice(i, i + 100), input.notes ?? false],
      );
      const lookup = input.advanced
        ? await this.store.blockLookup(
            db,
            actor.org,
            rows.map((row) => row.establishment.siret),
          )
        : null;
      for (const row of rows) {
        const values = simpleBusinessColumns.map((column) => column.value(row));
        if (lookup) {
          const blocks = lookup(row.establishment.siret, row);
          values.push(
            prospectLabels[row.status],
            row.lists ?? '',
            blocks.phone || row.contactStatus !== 'ACTIVE' ? '' : (row.phone ?? ''),
            blocks.email || row.contactStatus === 'INACTIVE' ? '' : (row.email ?? ''),
            row.contact ?? '',
            row.lastContact?.toISOString() ?? '',
            row.nextReminder?.toISOString() ?? '',
            row.nextAppointment?.toISOString() ?? '',
          );
        }
        if (input.notes) values.push(row.notes ?? '');
        yield { siret: row.establishment.siret, values };
      }
    }
  }
}
