import {
  BadRequestException,
  ConflictException,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { BusinessResult } from '@prospection/shared';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { boundedInt } from './data-providers/provider-http.js';
import { type ExportColumn, type ExportDto, workforceOptions } from './search.dto.js';
import { SearchJobs } from './search-jobs.service.js';
import { SearchResults } from './search-results.service.js';
import { Usage } from '../billing/usage.service.js';
import { Entitlements } from '../billing/entitlements.service.js';

type Column = { label: string; value: (row: BusinessResult) => string };
export const simpleBusinessColumns: Column[] = [
  { label: "Nom de l'entreprise", value: ({ company }) => company.name },
  { label: 'Ville', value: ({ establishment }) => establishment.communeName ?? '' },
  {
    label: 'Nom du gérant ou dirigeant',
    value: ({ officers }) =>
      officers.map((o) => [o.firstName, o.lastName].filter(Boolean).join(' ')).join(', '),
  },
  { label: 'SIRET', value: ({ establishment }) => establishment.siret },
  { label: 'Adresse complète', value: ({ establishment }) => establishment.address ?? '' },
];
function workforce(code: string | null): string {
  if (code === 'NN') return '0 salarié · non employeur';
  return workforceOptions.find((o) => o.code === code)?.label ?? code ?? '';
}

const advanced: Record<ExportColumn, Column> = {
  siren: { label: 'SIREN', value: ({ company }) => company.siren },
  tradeName: { label: 'Nom commercial du siège', value: ({ company }) => company.tradeName ?? '' },
  establishmentName: {
    label: 'Enseigne ou nom commercial',
    value: ({ establishment }) => establishment.name ?? '',
  },
  officerFirstNames: {
    label: 'Prénoms des dirigeants',
    value: ({ officers }) => officers.map((o) => o.firstName ?? '').join(' | '),
  },
  officerLastNames: {
    label: 'Noms des dirigeants',
    value: ({ officers }) => officers.map((o) => o.lastName).join(' | '),
  },
  officerRoles: {
    label: 'Fonctions des dirigeants',
    value: ({ officers }) => officers.map((o) => o.role ?? '').join(' | '),
  },
  postcode: { label: 'Code postal', value: ({ establishment }) => establishment.postcode ?? '' },
  communeCode: {
    label: 'Code INSEE commune',
    value: ({ establishment }) => establishment.communeCode ?? '',
  },
  department: {
    label: 'Département',
    value: ({ establishment }) => establishment.department ?? '',
  },
  region: { label: 'Code région', value: ({ establishment }) => establishment.region ?? '' },
  activity: {
    label: 'Activité',
    value: ({ establishment, company }) =>
      establishment.activityLabel ?? company.activityLabel ?? '',
  },
  naf: {
    label: 'Code NAF',
    value: ({ establishment, company }) => establishment.naf ?? company.naf ?? '',
  },
  companyActivity: {
    label: 'Activité de l’entreprise',
    value: ({ company }) => company.activityLabel ?? '',
  },
  companyNaf: { label: 'Code NAF de l’entreprise', value: ({ company }) => company.naf ?? '' },
  createdOn: { label: "Création de l'entreprise", value: ({ company }) => company.createdOn ?? '' },
  establishmentCreatedOn: {
    label: 'Création de l’établissement',
    value: ({ establishment }) => establishment.createdOn ?? '',
  },
  workforce: {
    label: 'Effectif',
    value: ({ establishment }) => workforce(establishment.workforce),
  },
  workforceYear: {
    label: 'Année de l’effectif',
    value: ({ establishment }) => establishment.workforceYear ?? '',
  },
  companyWorkforce: {
    label: 'Effectif de l’entreprise',
    value: ({ company }) => workforce(company.workforce),
  },
  companyWorkforceYear: {
    label: 'Année de l’effectif de l’entreprise',
    value: ({ company }) => company.workforceYear ?? '',
  },
  legalForm: { label: 'Forme juridique', value: ({ company }) => company.legalForm ?? '' },
  status: {
    label: 'Statut',
    value: ({ establishment }) =>
      establishment.status === 'A' ? 'Ouvert' : establishment.status === 'F' ? 'Fermé' : '',
  },
  headquarters: {
    label: 'Siège social',
    value: ({ establishment }) =>
      establishment.headquarters === null ? '' : establishment.headquarters ? 'Oui' : 'Non',
  },
  latitude: {
    label: 'Latitude',
    value: ({ establishment }) => establishment.point?.lat.toString() ?? '',
  },
  longitude: {
    label: 'Longitude',
    value: ({ establishment }) => establishment.point?.lon.toString() ?? '',
  },
  coordinateSource: {
    label: 'Source des coordonnées',
    value: ({ establishment }) => establishment.coordinateSource ?? '',
  },
  distance: {
    label: 'Distance à vol d’oiseau (km)',
    value: ({ distanceKm }) => distanceKm?.toFixed(2) ?? '',
  },
  source: { label: 'Source', value: ({ source }) => source },
  updatedAt: {
    label: 'Actualisation dans Prospection Zone Pro',
    value: ({ updatedAt }) => new Date(updatedAt).toISOString(),
  },
};
export function csvCell(value: string) {
  const clean = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(value) ? "'" + value : value;
  return '"' + clean.replaceAll('"', '""') + '"';
}

export async function streamSpreadsheet(
  format: string,
  filename: string,
  headers: string[],
  rows: AsyncIterable<{ siret: string; values: string[] }>,
  response: Response,
  authorize: (sirets: string[]) => Promise<void>,
) {
  if (format !== 'xlsx' && format !== 'csv')
    throw new BadRequestException('Format d’export invalide.');
  const directory = await mkdtemp(join(tmpdir(), 'pz-export-'));
  const path = join(directory, 'export');
  const identifiers: string[] = [];
  try {
    if (format === 'csv') {
      async function* lines() {
        yield '\uFEFF' + headers.map(csvCell).join(';') + '\r\n';
        for await (const row of rows) {
          identifiers.push(row.siret);
          yield row.values.map(csvCell).join(';') + '\r\n';
        }
      }
      await pipeline(Readable.from(lines()), createWriteStream(path, { mode: 0o600 }));
    } else {
      const file = createWriteStream(path, { mode: 0o600 });
      const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: file });
      const sheet = book.addWorksheet('Établissements');
      sheet.addRow(headers).commit();
      for await (const row of rows) {
        identifiers.push(row.siret);
        sheet.addRow(row.values).commit();
      }
      sheet.commit();
      await book.commit();
    }
    if (response.destroyed) return;
    await authorize(identifiers);
    if (response.destroyed) return;
    response.attachment(filename + '.' + format);
    response.type(
      format === 'csv'
        ? 'text/csv; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    response.setHeader('Cache-Control', 'private, no-store');
    await pipeline(createReadStream(path), response);
  } finally {
    await rm(path, { force: true });
    await rmdir(directory);
  }
}

@Injectable()
export class SearchExport {
  private readonly limit = boundedInt(process.env.SEARCH_EXPORT_LIMIT, 20000, 20000);

  constructor(
    private readonly results: SearchResults,
    private readonly jobs: SearchJobs,
    private readonly entitlements: Entitlements,
    private readonly consumption: Usage,
  ) {}

  async stream(
    org: string,
    user: string,
    id: string,
    format: string,
    filters: ExportDto,
    response: Response,
  ) {
    if (format !== 'xlsx' && format !== 'csv')
      throw new BadRequestException('Format d’export invalide.');
    const identifiers = await this.selection(org, id, filters);
    const columns = [
      ...simpleBusinessColumns,
      ...[...new Set(filters.columns)].map((key) => advanced[key]),
    ];
    const headers = columns.map((c) => c.label);
    await streamSpreadsheet(
      format,
      'prospection-' + id,
      headers,
      this.rows(org, id, identifiers, columns, response),
      response,
      (sirets) =>
        this.entitlements.database.transaction(async (tx) => {
          await this.entitlements.lock(tx, org);
          await this.jobs.requireCriteria(org, (await this.jobs.get(org, id)).criteria, tx);
          const eligible = await this.results.identifiers(org, id, {}, this.limit, sirets, tx);
          if (eligible.length !== sirets.length)
            throw new ConflictException(
              'La disponibilité a changé. Vérifiez la sélection et relancez l’export.',
            );
          await this.consumption.acquire(tx, org, user, sirets, 'EXPORT', randomUUID());
        }),
    );
    if (!response.writableFinished) return;
    await this.jobs.usage(org, user, 'EXPORT_GENERATED', id);
  }
  private async selection(org: string, id: string, filters: ExportDto) {
    const selected = filters.scope === 'selected' ? [...new Set(filters.sirets)] : undefined;
    if (selected?.length === 0)
      throw new BadRequestException('Sélectionnez au moins un établissement.');
    const ids = await this.results.identifiers(org, id, filters, this.limit + 1, selected);
    if (ids.length > this.limit)
      throw new PayloadTooLargeException('Réduisez la sélection avant de générer l’export.');
    return ids;
  }
  async quote(org: string, id: string, filters: ExportDto) {
    const ids = await this.selection(org, id, filters);
    return this.entitlements.database.transaction('REPEATABLE READ', (tx) =>
      this.consumption.quoteExport(tx, org, ids),
    );
  }

  private async *rows(
    org: string,
    id: string,
    identifiers: string[],
    columns: Column[],
    response: Response,
  ) {
    for (let offset = 0; offset < identifiers.length && !response.destroyed; offset += 100) {
      const rows = await this.results.exportBatch(org, id, identifiers.slice(offset, offset + 100));
      for (const row of rows)
        yield { siret: row.establishment.siret, values: columns.map((c) => c.value(row)) };
    }
  }
}
