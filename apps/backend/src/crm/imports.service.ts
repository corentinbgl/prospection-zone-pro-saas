import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  HttpException,
} from '@nestjs/common';
import type { BusinessResult, CrmBatch } from '@prospection/shared';
import type { EntityManager } from 'typeorm';
import { BusinessProvider } from '../search/data-providers/enterprises.provider.js';
import { ProviderError } from '../search/data-providers/provider-http.js';
import {
  PublicDirectory,
  publicResultColumns,
  publiclyAvailable,
} from '../search/public-directory.js';
import { normalizeCriteria } from '../search/search-criteria.js';
import { providerPageKey } from '../search/search-pagination.js';
import { type Actor, CrmStore, publicJoins, restricted } from './crm-store.js';
import type { ImportCommitDto, ImportFileDto, ImportResolveDto, ImportRowDto } from './crm.dto.js';
import { importFile } from './import-file.js';
import { clean, Prospects } from './prospects.service.js';

const normalized = (value: string | null | undefined) =>
  value
    ?.normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim() ?? '';
@Injectable()
export class CrmImports {
  constructor(
    private readonly store: CrmStore,
    private readonly prospects: Prospects,
    private readonly business: BusinessProvider,
    private readonly directory: PublicDirectory,
  ) {}
  async preview(input: ImportFileDto) {
    const [headers, ...rows] = await importFile(input.name, input.file);
    if (!headers?.length || !rows.length)
      throw new BadRequestException('Ajoutez un en-tête et au moins une ligne de données.');
    return { headers, rows };
  }
  async resolve(actor: Actor, input: ImportResolveDto, propagateProviderErrors = false) {
    if (!input.siret && !input.siren && !clean(input.name))
      throw new BadRequestException('Renseignez le SIRET, le SIREN ou le nom.');
    let matches: BusinessResult[];
    let restrictedBySource = false;
    const existing = input.siret ? await this.directory.detail(input.siret) : null;
    if (existing) matches = [existing];
    else {
      const criteria = normalizeCriteria({
        mode: 'company',
        query: input.siret ?? input.siren ?? input.name!,
        activeCompanies: true,
      });
      const url = this.business.url(criteria, {}, 1);
      try {
        const key = providerPageKey(url, criteria);
        const saved = await this.directory.cached(key);
        let sirets = saved?.usable ? saved.sirets : null;
        if (!sirets) {
          const page = await this.business.fetchPage(url);
          restrictedBySource =
            input.siret !== undefined &&
            (page.excludedEstablishments.includes(input.siret) ||
              page.excludedCompanies.includes(input.siret.slice(0, 9)));
          sirets = await this.store.write(actor, (tx) => this.directory.save(tx, page, key));
        }
        matches = await this.store.database.query<BusinessResult[]>(
          `SELECT ${publicResultColumns},null::float8 AS "distanceKm"
            FROM establishments e JOIN companies c USING(siren)
            WHERE e.siret=ANY($1::text[]) AND ${publiclyAvailable} ORDER BY e.siret`,
          [sirets],
        );
      } catch (error) {
        if (error instanceof ProviderError && propagateProviderErrors) throw error;
        if (error instanceof ProviderError && error.retryAt)
          throw new HttpException('Le fournisseur ralentit les appels. Réessayez plus tard.', 429);
        if (error instanceof ProviderError)
          throw new BadGatewayException('Le fournisseur officiel est temporairement indisponible.');
        throw error;
      }
    }
    const candidates = matches.filter(({ company, establishment }) =>
      input.siret
        ? establishment.siret === input.siret
        : (!input.siren || company.siren === input.siren) &&
          (!input.postcode || establishment.postcode === input.postcode),
    );
    const exact = candidates.filter(
      ({ company, establishment }) =>
        input.siret ||
        ((normalized(company.name) === normalized(input.name) ||
          normalized(company.tradeName) === normalized(input.name)) &&
          !!normalized(establishment.address) &&
          normalized(establishment.address) === normalized(input.address) &&
          (!input.town || normalized(establishment.communeName) === normalized(input.town))),
    );
    return {
      resolved: exact.length === 1 ? exact[0].establishment.siret : null,
      restricted: restrictedBySource,
      candidates: candidates.slice(0, 40).map(({ company, establishment }) => ({
        siret: establishment.siret,
        name: company.name,
        address: establishment.address,
        town: establishment.communeName,
      })),
    };
  }
  async commit(actor: Actor, input: ImportCommitDto) {
    if (input.mode === 'UPDATE' && !input.confirmation)
      throw new BadRequestException('Confirmez la mise à jour des champs commerciaux.');
    return this.store.write(actor, async (tx) => {
      const [old] = await tx.query<{ user_id: string; report: CrmBatch }[]>(
        'SELECT user_id,report FROM crm_import_receipts WHERE organization_id=$1 AND id=$2',
        [actor.org, input.requestId],
      );
      if (old) {
        if (old.user_id !== actor.user)
          throw new ConflictException('Identifiant d’import déjà utilisé.');
        return old.report;
      }
      const report = await this.apply(tx, actor, input.rows, input.mode);
      await this.store.usage(tx, actor, 'IMPORT_DONE', input.requestId);
      await tx.query(
        'INSERT INTO crm_import_receipts(organization_id,id,user_id,report) VALUES($1,$2,$3,$4)',
        [actor.org, input.requestId, actor.user, JSON.stringify(report)],
      );
      return report;
    });
  }
  async apply(
    tx: EntityManager,
    actor: Actor,
    input: ImportRowDto[],
    mode: ImportCommitDto['mode'],
    listId: string | null = null,
  ): Promise<CrmBatch> {
    const rows = new Map<string, ImportRowDto>();
    for (const row of input) {
      const previous = rows.get(row.siret);
      rows.set(
        row.siret,
        previous
          ? {
              ...row,
              contact: previous.contact ?? row.contact,
              phone: previous.phone ?? row.phone,
              email: previous.email ?? row.email,
              note: previous.note ?? row.note,
              status: previous.status ?? row.status,
            }
          : row,
      );
    }
    const ids = [...rows.keys()];
    const existing = await tx.query<{ siret: string }[]>(
      'SELECT siret FROM prospects WHERE organization_id=$1 AND siret=ANY($2::text[])',
      [actor.org, ids],
    );
    const oldIds = new Set(existing.map((row) => row.siret));
    const report = await this.prospects.insert(tx, actor, ids, 'IMPORT', listId);
    const targets = await tx.query<
      { id: string; siret: string; status: import('@prospection/shared').ProspectStatus }[]
    >(
      `SELECT p.id,p.siret,p.status FROM prospects p ${publicJoins}
        WHERE p.organization_id=$1 AND p.siret=ANY($2::text[]) AND ${publiclyAvailable}
        AND p.archived_at IS NULL AND p.status<>'DO_NOT_CONTACT'
        AND NOT ${restricted('ALL')}`,
      [actor.org, ids],
    );
    report.excluded += input.length - rows.size;
    if (rows.size < input.length)
      report.errors.push('Les lignes répétant un même SIRET ont été consolidées.');
    const lookup = await this.store.blockLookup(
      tx,
      actor.org,
      targets.map((target) => target.siret),
    );
    for (const target of targets) {
      const row = rows.get(target.siret);
      if (!row || (oldIds.has(target.siret) && mode === 'IGNORE')) continue;
      const opposition = lookup(target.siret, row);
      if (!oldIds.has(target.siret) || mode === 'UPDATE') {
        if (row.status)
          await this.store.status(tx, actor, { ...target, available: true }, row.status);
      }
      if (row.note?.trim()) {
        const added = await tx.query<unknown[]>(
          `INSERT INTO prospect_notes(organization_id,prospect_id,author_id,content)
             SELECT $1,$2,$3,$4 WHERE NOT $5::boolean OR NOT EXISTS(
               SELECT 1 FROM prospect_notes WHERE organization_id=$1 AND prospect_id=$2)
             RETURNING id`,
          [actor.org, target.id, actor.user, row.note.trim(), mode === 'FILL'],
        );
        if (added.length) await this.store.activity(tx, actor, target.id, 'NOTE_ADDED');
      }
      if (row.contact || row.phone || row.email) {
        const [current] = await tx.query<
          {
            id: string;
            firstName: string | null;
            lastName: string | null;
            jobTitle: string | null;
            phone: string | null;
            email: string | null;
            source: string;
            verifiedOn: string | null;
            status: 'ACTIVE' | 'WRONG_NUMBER' | 'INACTIVE';
          }[]
        >(
          `SELECT id,first_name AS "firstName",last_name AS "lastName",job_title AS "jobTitle",phone,email,source,verified_on AS "verifiedOn",status FROM prospect_contacts
            WHERE organization_id=$1 AND prospect_id=$2 AND is_primary`,
          [actor.org, target.id],
        );
        const update = mode === 'UPDATE';
        const phone =
          (!opposition.phone && (update || !current?.phone) && row.phone) || current?.phone || null;
        const email =
          (!opposition.email && (update || !current?.email) && row.email) || current?.email || null;
        const lastName =
          ((update || (!current?.firstName && !current?.lastName)) && row.contact) ||
          current?.lastName ||
          null;
        if (
          (lastName || current?.firstName || phone || email) &&
          (!current ||
            phone !== current.phone ||
            email !== current.email ||
            lastName !== current.lastName)
        ) {
          await this.prospects.saveContact(
            tx,
            actor,
            target.id,
            {
              ...current,
              lastName,
              phone,
              email,
              primary: true,
              source: current?.source ?? 'Fichier importé',
              verifiedOn:
                current && phone === current.phone && email === current.email
                  ? current.verifiedOn
                  : null,
              status: phone === current?.phone ? current?.status : 'ACTIVE',
            },
            current?.id,
          );
        }
      }
    }
    return report;
  }
}
