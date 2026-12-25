import { BadRequestException } from '@nestjs/common';
import { isEmail } from 'class-validator';
import type { ImportField, ImportIssue, ImportMapping } from '@prospection/shared';
import type { ImportResolveDto, ImportRowDto } from './crm.dto.js';
import { canonicalPhone, prospectLabels } from './crm-rules.js';

const aliases: Record<ImportField, string[]> = {
  name: [
    'nom de l’entreprise',
    'entreprise',
    'raison sociale',
    'dénomination sociale',
    'société',
    'nom',
  ],
  siret: ['numéro SIRET', 'n° SIRET'],
  siren: ['numéro SIREN', 'n° SIREN'],
  address: ['adresse complète', 'adresse de l’établissement', 'adresse postale', 'adresse'],
  town: ['ville', 'commune', 'localité'],
  postcode: ['code postal', 'CP'],
  officer: [
    'nom du gérant ou dirigeant',
    'nom du gérant',
    'nom du dirigeant',
    'dirigeant',
    'gérant',
  ],
  contact: ['contact principal', 'nom du contact'],
  phone: [
    'téléphone professionnel',
    'téléphone',
    'numéro de téléphone',
    'tél',
    'portable',
    'mobile',
  ],
  email: ['email professionnel', 'e-mail', 'courriel', 'adresse email'],
  note: ['notes commerciales', 'notes', 'commentaire', 'commentaires'],
  status: ['statut commercial'],
};
const fields = Object.keys(aliases) as ImportField[];
const token = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export function detectMapping(
  headers: string[],
  overrides: Record<string, unknown> = {},
): ImportMapping {
  const keys = headers.map(token);
  const mapping: ImportMapping = {};
  for (const field of fields) {
    const index = keys.findIndex((key) =>
      [field, ...aliases[field]].some((alias) => token(alias) === key),
    );
    if (index >= 0) mapping[field] = index;
  }
  for (const [field, column] of Object.entries(overrides)) {
    const match = fields.find((value) => value === field);
    if (
      !match ||
      typeof column !== 'number' ||
      !Number.isInteger(column) ||
      column < -1 ||
      column >= headers.length
    )
      throw new BadRequestException('Une correspondance de colonne est invalide.');
    if (column === -1) delete mapping[match];
    else mapping[match] = column;
  }
  return mapping;
}

export interface MappedRow {
  line: number;
  values: ImportIssue['values'];
}

export function mapRows(rows: string[][], mapping: ImportMapping): MappedRow[] {
  return rows.map((row, i) => {
    const values: ImportIssue['values'] = {};
    for (const field of fields) {
      const position = mapping[field];
      const value = position === undefined ? '' : row[position]?.trim();
      if (value) values[field] = value;
    }
    return { line: i + 2, values };
  });
}

export function rowIdentity(values: MappedRow['values']): ImportResolveDto {
  return {
    siret: values.siret?.replace(/\s/g, ''),
    siren: values.siren?.replace(/\s/g, ''),
    postcode: values.postcode?.replace(/^\d{4}$/, '0$&'),
    name: values.name,
    town: values.town,
    address: values.address,
  };
}

const statusEntries = Object.entries(prospectLabels) as [
  NonNullable<ImportRowDto['status']>,
  string,
][];
function importedStatus(value?: string) {
  const status = statusEntries.find(
    ([key, label]) => value && [token(key), token(label)].includes(token(value)),
  )?.[0];
  return status === 'ARCHIVED' || status === 'DO_NOT_CONTACT' ? undefined : status;
}
const cleanPhone = (value?: string) => value?.replace(/^'(?=\+)/, '');

export function rowProblem(row: MappedRow): string | undefined {
  const { values } = row;
  const identity = rowIdentity(values);
  if (identity.siret && !/^\d{14}$/.test(identity.siret)) return 'SIRET invalide.';
  if (!identity.siret && identity.siren && !/^\d{9}$/.test(identity.siren))
    return 'SIREN invalide.';
  if (!identity.siret && !identity.siren && !identity.name) return 'SIRET, SIREN ou nom manquant.';
  if (
    !identity.siret &&
    ((identity.name?.length ?? 0) > 150 ||
      (identity.address?.length ?? 0) > 300 ||
      (identity.town?.length ?? 0) > 100 ||
      (identity.postcode && !/^\d{5}$/.test(identity.postcode)))
  )
    return 'Identité ou adresse à vérifier.';
  if (
    values.phone &&
    (!/^[+\d][\d .()-]{5,39}$/.test(cleanPhone(values.phone)!) ||
      !/^\+?\d{6,15}$/.test(canonicalPhone(cleanPhone(values.phone)!)))
  )
    return 'Téléphone invalide.';
  if (values.email && (values.email.length > 254 || !isEmail(values.email)))
    return 'Adresse e-mail invalide.';
  if ((values.contact?.length ?? 0) > 100 || (values.note?.length ?? 0) > 4000)
    return 'Contact ou note trop longue.';
  if (values.status && !importedStatus(values.status)) return 'Statut commercial à vérifier.';
  return undefined;
}

export function commercialRow(row: MappedRow, siret: string): ImportRowDto {
  return {
    siret,
    contact: row.values.contact,
    phone: cleanPhone(row.values.phone),
    email: row.values.email,
    note: row.values.note,
    status: importedStatus(row.values.status),
  };
}
