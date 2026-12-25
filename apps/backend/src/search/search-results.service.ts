import { Injectable, NotFoundException } from '@nestjs/common';
import type { BusinessResult, SearchPage } from '@prospection/shared';
import { DataSource } from 'typeorm';
import { publiclyAvailable, publicResultColumns } from './public-directory.js';
import { twoYearsBefore } from './search-criteria.js';
import type { ResultFilterDto, ResultQueryDto, ResultSort } from './search.dto.js';

const joins = `FROM search_results r JOIN search_jobs j ON j.id=r.job_id
  JOIN establishments e ON e.siret=r.siret JOIN companies c USING(siren)`;
const ordering: Record<ResultSort, string> = {
  name: "lower(c.profile->>'name')",
  date: 'c.created_on',
  distance: 'r.distance_km',
  siret: 'e.siret',
};

function selection(org: string, jobId: string, filters: ResultFilterDto, ids?: string[]) {
  const values: unknown[] = [org, jobId];
  const clauses = [
    'j.organization_id=$1',
    'r.job_id=$2',
    publiclyAvailable,
    `NOT EXISTS(SELECT 1 FROM suppression_lists s WHERE s.organization_id=$1 AND s.siret=e.siret
       AND s.channel='ALL' AND s.fingerprint='' AND s.revoked_at IS NULL)`,
  ];
  const needle = filters.q?.trim();
  if (needle) {
    values.push(needle);
    clauses.push(`strpos(lower(concat_ws(' ',c.profile->>'name',c.profile->>'tradeName',e.profile->>'name',
      e.profile->>'address',e.profile->>'communeName',e.siret,c.siren)),lower($${values.length}))>0`);
  }
  if (filters.recent === 'true') {
    const paris = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    values.push(twoYearsBefore(new Date(paris + 'T00:00:00Z')));
    clauses.push(
      `c.created_on > $${values.length}::date AND c.created_on <= (now() AT TIME ZONE 'Europe/Paris')::date`,
    );
  }
  if (ids !== undefined) {
    values.push(ids);
    clauses.push(`e.siret=ANY($${values.length}::text[])`);
  }
  return { values, where: 'WHERE ' + clauses.join(' AND ') };
}

@Injectable()
export class SearchResults {
  constructor(private readonly database: DataSource) {}

  async requireJob(org: string, id: string): Promise<void> {
    const [job] = await this.database.query<{ id: string }[]>(
      'SELECT id FROM search_jobs WHERE organization_id=$1 AND id=$2',
      [org, id],
    );
    if (!job) throw new NotFoundException('Recherche introuvable.');
  }

  async page(org: string, id: string, query: ResultQueryDto): Promise<SearchPage> {
    await this.requireJob(org, id);
    const { values, where } = selection(org, id, query);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const [total] = await this.database.query<{ total: number }[]>(
      `SELECT count(*)::int AS total ${joins} ${where}`,
      values,
    );
    const name = ordering[query.sort ?? 'name'];
    const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
    const rows = await this.database.query<BusinessResult[]>(
      `SELECT ${publicResultColumns},r.distance_km AS "distanceKm" ${joins} ${where}
       ORDER BY ${name} ${direction} NULLS LAST,e.siret ASC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pageSize, (page - 1) * pageSize],
    );
    return { rows, page, pageSize, total: total?.total ?? 0 };
  }

  async identifiers(
    org: string,
    id: string,
    query: ResultFilterDto,
    limit: number,
    ids?: string[],
    tx = this.database.manager,
  ): Promise<string[]> {
    await this.requireJob(org, id);
    const { values, where } = selection(org, id, query, ids);
    const rows = await tx.query<{ siret: string }[]>(
      `SELECT e.siret ${joins} ${where} ORDER BY e.siret LIMIT $${values.length + 1}`,
      [...values, limit],
    );
    return rows.map(({ siret }) => siret);
  }

  async exportBatch(org: string, id: string, ids: string[]): Promise<BusinessResult[]> {
    const { values, where } = selection(org, id, {}, ids);
    return this.database.query<BusinessResult[]>(
      `SELECT ${publicResultColumns},r.distance_km AS "distanceKm" ${joins} ${where} ORDER BY e.siret`,
      values,
    );
  }
}
