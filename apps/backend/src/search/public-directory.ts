import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { BusinessResult, SearchCriteria } from '@prospection/shared';
import { matchesCriteria } from './search-criteria.js';
import {
  BUSINESS_SOURCE,
  type PageInfo,
  type ProviderPage,
} from './data-providers/normalize-business.js';
import { boundedInt } from './data-providers/provider-http.js';
import { strategy } from './search-pagination.js';

export const publicResultColumns = `
  c.profile AS company,
  e.profile AS establishment,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('firstName',o.first_name,'lastName',o.last_name,'role',o.role) ORDER BY o.position)
    FROM company_officers o WHERE o.siren=c.siren
  ),'[]'::jsonb) AS officers,
  c.source,
  greatest(c.updated_at,e.updated_at) AS "updatedAt"
`;
export const publiclyAvailable = `c.diffusion='O' AND e.diffusion='O' AND c.valid_until > now() AND e.valid_until > now()`;

@Injectable()
export class PublicDirectory {
  readonly freshnessHours = boundedInt(process.env.SEARCH_FRESHNESS_HOURS, 24, 72);
  readonly cacheMinutes = boundedInt(process.env.SEARCH_CACHE_MINUTES, 30, 240);

  constructor(private readonly database: DataSource) {}

  async cached(key: string) {
    const [row] = await this.database.query<
      { sirets: string[]; info: PageInfo; usable: boolean; expired: boolean }[]
    >(
      `SELECT p.sirets,p.page_info AS info,p.expires_at<=now() AS expired,
        p.expires_at>now() AND p.page_info->>'strategy'=$2 AND cardinality(p.sirets) = (
         SELECT count(*) FROM establishments e JOIN companies c USING(siren)
         WHERE e.siret=ANY(p.sirets) AND ${publiclyAvailable}
       ) AS usable FROM provider_cache p WHERE p.cache_key=$1`,
      [key, String(strategy)],
    );
    return row ?? null;
  }

  async save(manager: EntityManager, page: ProviderPage, key: string): Promise<string[]> {
    const invalidated = new Set(page.excludedEstablishments);
    if (page.excludedCompanies.length) {
      const current = await manager.query<{ siret: string }[]>(
        'SELECT siret FROM establishments WHERE siren=ANY($1::text[])',
        [page.excludedCompanies],
      );
      for (const { siret } of current) invalidated.add(siret);
      await manager.query('DELETE FROM companies WHERE siren=ANY($1::text[])', [
        page.excludedCompanies,
      ]);
    }
    if (invalidated.size) {
      const keys = [...invalidated];
      await manager.query('DELETE FROM establishments WHERE siret=ANY($1::text[])', [keys]);
      await manager.query('DELETE FROM provider_cache WHERE sirets && $1::text[]', [keys]);
    }

    const companyRows = page.records.map(({ company }) => ({
      siren: company.siren,
      profile: company,
      created_on: company.createdOn,
    }));
    if (companyRows.length) {
      await manager.query(
        `INSERT INTO companies (siren,profile,created_on,source,updated_at,valid_until)
         SELECT siren,profile,created_on,$2,now(),now()+make_interval(hours=>$3)
         FROM jsonb_to_recordset($1::jsonb) AS x(siren text,profile jsonb,created_on date)
         ON CONFLICT(siren) DO UPDATE SET profile=excluded.profile,created_on=excluded.created_on,
           source=excluded.source,updated_at=excluded.updated_at,valid_until=excluded.valid_until`,
        [JSON.stringify(companyRows), BUSINESS_SOURCE, this.freshnessHours],
      );
      const sirens = companyRows.map(({ siren }) => siren);
      await manager.query('DELETE FROM company_officers WHERE siren=ANY($1::text[])', [sirens]);
      const officers = page.records.flatMap(({ company, officers }) =>
        officers.map((officer, position) => ({
          siren: company.siren,
          position,
          first_name: officer.firstName,
          last_name: officer.lastName,
          role: officer.role,
        })),
      );
      if (officers.length) {
        await manager.query(
          `INSERT INTO company_officers (siren,position,first_name,last_name,role,source,updated_at)
           SELECT siren,position,first_name,last_name,role,$2,now()
           FROM jsonb_to_recordset($1::jsonb) AS x(siren text,position int,first_name text,last_name text,role text)`,
          [JSON.stringify(officers), BUSINESS_SOURCE],
        );
      }
    }

    const establishments = page.records.flatMap(({ establishments }) =>
      establishments.map((entry) => ({
        siret: entry.siret,
        siren: entry.siren,
        profile: entry,
        commune_code: entry.communeCode,
        department: entry.department,
        lat: entry.point?.lat,
        lon: entry.point?.lon,
      })),
    );
    if (establishments.length) {
      await manager.query(
        `INSERT INTO establishments (siret,siren,profile,commune_code,department,location,updated_at,valid_until)
         SELECT siret,siren,profile,commune_code,department,
           CASE WHEN lat IS NOT NULL AND lon IS NOT NULL THEN ST_SetSRID(ST_MakePoint(lon,lat),4326) END,
           now(),now()+make_interval(hours=>$2)
         FROM jsonb_to_recordset($1::jsonb) AS x(siret text,siren text,profile jsonb,commune_code text,department text,lat float8,lon float8)
         ON CONFLICT(siret) DO UPDATE SET profile=excluded.profile,commune_code=excluded.commune_code,
           department=excluded.department,location=excluded.location,updated_at=excluded.updated_at,valid_until=excluded.valid_until`,
        [JSON.stringify(establishments), this.freshnessHours],
      );
    }
    const ids = establishments.map(({ siret }) => siret);
    if (ids.length) {
      const previous = await manager.query<
        (BusinessResult & { jobId: string; criteria: SearchCriteria })[]
      >(
        `SELECT j.id AS "jobId",j.criteria,c.profile AS company,e.profile AS establishment
         FROM search_results r JOIN search_jobs j ON j.id=r.job_id
         JOIN establishments e USING(siret) JOIN companies c USING(siren)
         WHERE e.siret=ANY($1::text[]) AND j.criteria->>'mode'='communes'`,
        [ids],
      );
      const noLongerMatching = previous.filter(
        ({ criteria, company, establishment }) =>
          !matchesCriteria(criteria, company, establishment),
      );
      if (noLongerMatching.length) {
        await manager.query(
          `DELETE FROM search_results r USING unnest($1::uuid[],$2::text[]) AS invalid(job_id,siret)
           WHERE r.job_id=invalid.job_id AND r.siret=invalid.siret`,
          [
            noLongerMatching.map((row) => row.jobId),
            noLongerMatching.map((row) => row.establishment.siret),
          ],
        );
      }
    }
    await manager.query(
      `INSERT INTO provider_cache(cache_key,sirets,page_info,expires_at)
       VALUES($1,$2,$3,now()+make_interval(mins=>$4))
       ON CONFLICT(cache_key) DO UPDATE SET sirets=excluded.sirets,page_info=excluded.page_info,expires_at=excluded.expires_at`,
      [key, ids, JSON.stringify({ ...page.info, strategy }), this.cacheMinutes],
    );
    return ids;
  }

  async detail(identifier: string, organization?: string): Promise<BusinessResult | null> {
    const field = identifier.length === 9 ? 'c.siren' : 'e.siret';
    const [result] = await this.database.query<BusinessResult[]>(
      `SELECT ${publicResultColumns},null::float8 AS "distanceKm"
       FROM establishments e JOIN companies c USING(siren)
       WHERE ${publiclyAvailable} AND ${field}=$1
       AND ($2::uuid IS NULL OR NOT EXISTS(SELECT 1 FROM suppression_lists b WHERE b.organization_id=$2
         AND b.siret=e.siret AND b.channel='ALL' AND b.fingerprint='' AND b.revoked_at IS NULL))
       ORDER BY (e.profile->>'headquarters')::boolean DESC NULLS LAST,e.siret LIMIT 1`,
      [identifier, organization ?? null],
    );
    return result ?? null;
  }

  async sweep(): Promise<void> {
    await this.database.query(
      'DELETE FROM provider_cache WHERE cache_key IN (SELECT cache_key FROM provider_cache WHERE expires_at<=now() ORDER BY expires_at LIMIT 300)',
    );
    await this.database.query(`DELETE FROM establishments WHERE siret IN
      (SELECT siret FROM establishments WHERE valid_until<now()-interval '7 days' ORDER BY valid_until LIMIT 200)`);
    await this.database.query(`DELETE FROM companies WHERE siren IN
      (SELECT siren FROM companies WHERE valid_until<now()-interval '7 days' ORDER BY valid_until LIMIT 100)`);
  }
}
