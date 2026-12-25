import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  RouteDetail,
  RouteInput,
  RouteJob,
  RoutePlan,
  RouteStatus,
  RouteSummary,
} from '@prospection/shared';
import { DataSource, type EntityManager } from 'typeorm';
import { restricted, type Actor } from '../crm/crm-store.js';
import { includedRecalculations } from './route-planning.js';

export interface RouteRow {
  id: string;
  name: string;
  date: string;
  status: RouteStatus;
  input: RouteInput;
  plan: RoutePlan | null;
  version: number;
  recalculations: number;
  startedAt: Date | null;
  finishedAt: Date | null;
}
const fields = `id,name,route_date::text AS date,status,input,plan,version,recalculations,
started_at AS "startedAt",finished_at AS "finishedAt"`;

@Injectable()
export class RouteStore {
  constructor(readonly db: DataSource) {}
  async row(tx: EntityManager, actor: Actor, id: string, lock = false) {
    const [row] = await tx.query<RouteRow[]>(
      `SELECT ${fields} FROM routes WHERE organization_id=$1 AND assignee_id=$2 AND id=$3 ` +
        (lock ? 'FOR UPDATE' : ''),
      [actor.org, actor.user, id],
    );
    if (!row) throw new NotFoundException('Tournée introuvable.');
    return row;
  }
  list(actor: Actor) {
    return this.db
      .query<RouteRow[]>(
        `SELECT ${fields} FROM routes WHERE organization_id=$1 AND assignee_id=$2
      ORDER BY route_date DESC,created_at DESC LIMIT 250`,
        [actor.org, actor.user],
      )
      .then((rows) => rows.map((row) => this.summary(row)));
  }
  summary(row: RouteRow): RouteSummary {
    const visits = row.plan?.stops.filter((s) => s.prospectId) ?? [];
    return {
      id: row.id,
      name: row.name,
      date: row.date,
      status: row.status,
      version: row.version,
      planned: visits.length,
      done: visits.filter((s) => s.status === 'DONE').length,
      postponed: visits.filter((s) => s.status === 'POSTPONED').length,
      meters: row.plan?.totals.meters ?? null,
      driveSeconds: row.plan?.totals.driveSeconds ?? null,
    };
  }
  async running(tx: EntityManager, actor: Actor, id: string) {
    const [job] = await tx.query(
      `SELECT 1 FROM route_jobs WHERE organization_id=$1 AND route_id=$2 AND status IN ('QUEUED','RUNNING')`,
      [actor.org, id],
    );
    if (job) throw new ConflictException('Un calcul est en cours.');
  }
  async insert(tx: EntityManager, actor: Actor, input: RouteInput) {
    const [{ id }] = await tx.query<{ id: string }[]>(
      `INSERT INTO routes(organization_id,creator_id,assignee_id,name,route_date,source_list,input)
      VALUES($1,$2,$2,$3,$4,$5,$6) RETURNING id`,
      [
        actor.org,
        actor.user,
        input.name.trim(),
        input.date,
        input.listIds[0] ?? null,
        JSON.stringify(input),
      ],
    );
    return { id };
  }
  async detail(actor: Actor, id: string): Promise<RouteDetail> {
    const row = await this.row(this.db.manager, actor, id);
    const [job] = await this.db.query<RouteJob[]>(
      `SELECT id,status,progress,message FROM route_jobs
     WHERE organization_id=$1 AND route_id=$2 ORDER BY created_at DESC LIMIT 1`,
      [actor.org, id],
    );
    const plan = row.plan;
    if (plan) {
      const prospectIds = [
        ...new Set([
          ...plan.stops.flatMap((s) => (s.prospectId ? [s.prospectId] : [])),
          ...plan.rejected.map((r) => r.id),
        ]),
      ];
      const available = await this.db.query<{ id: string }[]>(
        `SELECT p.id FROM prospects p
        JOIN establishments e ON e.siret=p.siret AND e.diffusion='O' AND e.valid_until>now()
        JOIN companies c ON c.siren=e.siren AND c.diffusion='O' AND c.valid_until>now()
        WHERE p.organization_id=$1 AND p.id=ANY($2::uuid[]) AND p.status NOT IN ('DO_NOT_CONTACT','ARCHIVED') AND NOT ${restricted('ALL')}`,
        [actor.org, prospectIds],
      );
      const allowed = new Set(available.map((p) => p.id));
      for (const stop of plan.stops) {
        if (stop.prospectId && !allowed.has(stop.prospectId)) {
          stop.label = 'Prospect indisponible';
          stop.address = undefined;
          plan.geometry = null;
          if (!stop.status) {
            plan.rejected.push({
              id: stop.id,
              label: stop.label,
              reason: 'Opposition, retrait ou données publiques indisponibles',
            });
          }
        }
      }
      plan.rejected = plan.rejected.map((reject) =>
        reject.address
          ? { ...reject, address: allowed.has(reject.id) ? reject.address : undefined }
          : reject,
      );
    }
    return {
      ...this.summary(row),
      startedAt: row.startedAt?.toISOString() ?? null,
      finishedAt: row.finishedAt?.toISOString() ?? null,
      input: row.input,
      plan,
      recalculations: row.recalculations,
      includedRecalculations: includedRecalculations(),
      job: job ?? null,
    };
  }
}
