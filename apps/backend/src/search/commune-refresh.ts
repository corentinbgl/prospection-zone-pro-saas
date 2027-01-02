import { Injectable } from '@nestjs/common';
import type { PublicCompany, PublicEstablishment, SearchCriteria } from '@prospection/shared';
import { DataSource, type EntityManager } from 'typeorm';
import {
  countsUnder20,
  matchesCriteria,
  normalizeCriteria,
  splitByActivity,
} from './search-criteria.js';
import { publiclyAvailable, PublicDirectory } from './public-directory.js';

const pilotCommunes = ['84007', '13027'];

@Injectable()
export class CommuneRefresh {
  readonly communes: string[];
  private readonly interval: number;
  private nextCheck = 0;

  constructor(
    private readonly database: DataSource,
    private readonly directory: PublicDirectory,
  ) {
    const defaults = ['test', 'production'].includes(process.env.NODE_ENV ?? '')
      ? ''
      : pilotCommunes.join(',');
    const configured = (process.env.SEARCH_BACKGROUND_COMMUNES ?? defaults)
      .split(',')
      .map((code) => code.trim());
    this.communes = pilotCommunes.filter((code) => configured.includes(code));
    this.interval = Math.min(12, Math.max(1, Math.floor(this.directory.freshnessHours / 2)));
  }

  async schedule(): Promise<void> {
    if (!this.communes.length || Date.now() < this.nextCheck) return;
    for (const commune of this.communes) {
      const criteria = normalizeCriteria({ mode: 'communes', communes: [commune] });
      await this.database.query(
        `INSERT INTO search_jobs(background_commune,criteria,strategy_version,refresh_requested)
         SELECT $1::varchar,$2::jsonb,3,true
         WHERE NOT EXISTS (
           SELECT 1 FROM search_jobs WHERE background_commune=$1 AND (
             status IN ('QUEUED','RUNNING','RATE_LIMITED') OR
             finished_at > now() - make_interval(hours => CASE WHEN status='COMPLETED' THEN $3::int ELSE 1 END)
           )
         ) ON CONFLICT DO NOTHING`,
        [commune, JSON.stringify(criteria), this.interval],
      );
    }
    this.nextCheck = Date.now() + 60_000;
  }

  async seed(tx: EntityManager, id: string, org: string, criteria: SearchCriteria): Promise<void> {
    const communes = criteria.communes;
    if (
      criteria.mode !== 'communes' ||
      !communes?.length ||
      !criteria.activeCompanies ||
      !criteria.openEstablishments ||
      !communes.every((code) => this.communes.includes(code))
    )
      return;
    const snapshots = await tx.query<{ id: string; finished: Date }[]>(
      `SELECT DISTINCT ON (j.background_commune) j.id,j.finished_at AS finished
       FROM search_jobs j WHERE j.background_commune=ANY($1::text[]) AND j.status='COMPLETED'
         AND j.finished_at > now() - make_interval(hours => $2)
         AND j.created_at > now() - make_interval(hours => $3)
         AND NOT EXISTS (
           SELECT 1 FROM search_results r JOIN establishments e USING(siret) JOIN companies c USING(siren)
           WHERE r.job_id=j.id AND NOT (${publiclyAvailable})
         )
       ORDER BY j.background_commune,j.finished_at DESC`,
      [communes, this.interval, this.directory.freshnessHours],
    );
    const complete = snapshots.length === communes.length;
    const candidates = `FROM establishments e JOIN companies c USING(siren)
       WHERE e.commune_code=ANY($1::text[]) AND ${publiclyAvailable}
         AND (NOT $2::boolean OR EXISTS (
           SELECT 1 FROM search_results r WHERE r.siret=e.siret AND r.job_id=ANY($3::uuid[])
         ))
         AND NOT EXISTS (SELECT 1 FROM suppression_lists b WHERE b.organization_id=$4
           AND b.siret=e.siret AND b.channel='ALL' AND b.fingerprint='' AND b.revoked_at IS NULL)`;
    const parameters = [communes, complete, snapshots.map((s) => s.id), org];
    if (
      splitByActivity(criteria) &&
      !criteria.department &&
      !criteria.legalForm &&
      !criteria.companyFrom &&
      !criteria.companyTo &&
      !criteria.establishmentFrom &&
      !criteria.establishmentTo &&
      criteria.establishmentKind === 'all'
    ) {
      // Éviter de transférer et décoder des milliers de fiches par client pour le filtre courant.
      await tx.query(
        `INSERT INTO search_results(job_id,siret,provisional)
         SELECT $5,e.siret,NOT $2::boolean ${candidates}
         AND c.profile->>'status'='A' AND e.profile->>'status'='A'
         AND e.profile->>'workforce'=ANY($6::text[]) ON CONFLICT DO NOTHING`,
        [...parameters, id, countsUnder20],
      );
    } else {
      const rows = await tx.query<{ company: PublicCompany; establishment: PublicEstablishment }[]>(
        `SELECT c.profile AS company,e.profile AS establishment ${candidates}`,
        parameters,
      );
      const ids = rows
        .filter(({ company, establishment }) => matchesCriteria(criteria, company, establishment))
        .map(({ establishment }) => establishment.siret);
      if (ids.length) {
        await tx.query(
          `INSERT INTO search_results(job_id,siret,provisional)
           SELECT $1,unnest($2::text[]),$3 ON CONFLICT DO NOTHING`,
          [id, ids, !complete],
        );
      }
    }
    if (complete) {
      const oldest = new Date(Math.min(...snapshots.map((s) => s.finished.getTime())));
      await tx.query(
        `UPDATE search_jobs SET status='COMPLETED',snapshot_at=$2,finished_at=now(),
         communes_processed=$3,resume_allowed=false,pages_remaining=0 WHERE id=$1`,
        [id, oldest, communes.length],
      );
    }
  }

  async publish(tx: EntityManager, id: string, commune: string): Promise<void> {
    // Une absence ne vaut retrait qu’après un parcours complet et sans incident de la commune.
    await tx.query(
      `UPDATE establishments e SET valid_until=now()
       FROM search_jobs j WHERE j.id=$1 AND e.commune_code=$2
        AND e.updated_at<j.created_at AND e.valid_until>now()
        AND NOT EXISTS (SELECT 1 FROM search_results r WHERE r.job_id=j.id AND r.siret=e.siret)`,
      [id, commune],
    );
    await tx.query(
      `DELETE FROM search_jobs WHERE background_commune=$1 AND id<>$2
       AND status IN ('COMPLETED','FAILED','PARTIAL','PAUSED','CANCELLED')`,
      [commune, id],
    );
  }
}
