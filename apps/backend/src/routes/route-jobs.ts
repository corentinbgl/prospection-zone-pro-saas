import {
  ConflictException,
  HttpException,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { RouteInput, RouteJob, RoutePlan } from '@prospection/shared';
import { Entitlements } from '../billing/entitlements.service.js';
import { Usage } from '../billing/usage.service.js';
import { CrmStore, type Actor } from '../crm/crm-store.js';
import type { RouteCalculateDto } from './route.dto.js';
import { includedRecalculations, RoutePlanning } from './route-planning.js';
import { RouteStore, type RouteRow } from './route-store.js';

interface Job extends RouteJob {
  org: string;
  route: string;
  user: string;
  input: RouteCalculateDto;
  version: number;
  attempts: number;
}
const fields = `id,status,progress,message,organization_id AS org,route_id AS route,user_id AS "user",
parameters AS input,requested_version AS version,attempts`;
function substantial(previous: RouteInput, current: RouteInput) {
  const sameLists =
    JSON.stringify([...previous.listIds].sort()) === JSON.stringify([...current.listIds].sort());
  const added = current.prospectIds.filter((id) => !previous.prospectIds.includes(id)).length;
  const removed = previous.prospectIds.filter((id) => !current.prospectIds.includes(id)).length;
  return (
    previous.date !== current.date ||
    !sameLists ||
    added + removed > Math.max(3, previous.prospectIds.length / 2) ||
    Math.abs(previous.start.lat - current.start.lat) > 0.2 ||
    Math.abs(previous.start.lon - current.start.lon) > 0.2
  );
}

@Injectable()
export class RouteJobs implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private closed = false;
  constructor(
    private readonly routes: RouteStore,
    private readonly crm: CrmStore,
    private readonly rights: Entitlements,
    private readonly usage: Usage,
    private readonly planning: RoutePlanning,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => this.kick(), 750);
    this.timer.unref();
  }
  async onModuleDestroy() {
    this.closed = true;
    clearInterval(this.timer);
    await this.running;
  }
  private kick() {
    if (!this.running && !this.closed)
      this.running = this.process()
        .catch(() => undefined)
        .finally(() => {
          this.running = undefined;
        });
  }
  async queue(actor: Actor, id: string, input: RouteCalculateDto) {
    const job = await this.crm.write(actor, async (tx) => {
      const row = await this.routes.row(tx, actor, id, true);
      const [old] = await tx.query<RouteJob[]>(
        `SELECT id,status,progress,message FROM route_jobs
        WHERE organization_id=$1 AND route_id=$2 AND request_id=$3`,
        [actor.org, id, input.requestId],
      );
      if (old) return old;
      if (!['DRAFT', 'PLANNED', 'ACTIVE', 'PAUSED'].includes(row.status))
        throw new ConflictException('Cette tournée est clôturée.');
      await this.routes.running(tx, actor, id);
      const [{ queued }] = await tx.query<{ queued: number }[]>(
        "SELECT count(*)::int AS queued FROM route_jobs WHERE organization_id=$1 AND status IN ('QUEUED','RUNNING')",
        [actor.org],
      );
      if (queued >= 3)
        throw new ConflictException('Attendez la fin d’un calcul de votre organisation.');
      const access = await this.rights.authorize(actor.org, 'ROUTES', tx);
      const charged = await this.charge(tx, actor, row, input.allowCredit);
      if (charged)
        this.usage.check(await this.usage.view(tx, actor.org, access, 'ROUTES_MONTH'), 1);
      const [result] = await tx.query<RouteJob[]>(
        `INSERT INTO route_jobs(organization_id,route_id,user_id,request_id,parameters,requested_version)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id,status,progress,message`,
        [actor.org, id, actor.user, input.requestId, JSON.stringify(input), row.version],
      );
      return result;
    });
    this.kick();
    return job;
  }
  private async charge(
    tx: RouteStore['db']['manager'],
    actor: Actor,
    row: RouteRow,
    allow: boolean,
    next?: RoutePlan,
  ) {
    if (row.version === 0) return true;
    const [first] = await tx.query<{ input: RouteInput; plan: RoutePlan }[]>(
      `SELECT v.input,v.plan FROM route_versions v
     WHERE organization_id=$1 AND route_id=$2 AND version=1`,
      [actor.org, row.id],
    );
    const charged =
      row.recalculations >= includedRecalculations() ||
      !first ||
      substantial(first.input, row.input) ||
      (!!next && this.replacedVisits(first.plan, next));
    if (charged && !allow)
      throw new ConflictException({
        code: 'ROUTE_CREDIT_CONFIRMATION',
        message: 'Ce recalcul utilisera un crédit de tournée. Confirmez avant de continuer.',
      });
    return charged;
  }
  private replacedVisits(original: RoutePlan, next: RoutePlan) {
    const existing = new Set(original.stops.flatMap((s) => (s.prospectId ? [s.prospectId] : [])));
    const upcoming = new Set(next.stops.flatMap((s) => (s.prospectId ? [s.prospectId] : [])));
    const overlap = [...existing].filter((id) => upcoming.has(id)).length;
    return (
      (upcoming.size > 0 && overlap === 0) ||
      upcoming.size - overlap > Math.max(3, existing.size / 2)
    );
  }
  private async process() {
    await this.routes.db.query(`WITH abandoned AS (
        SELECT id FROM route_jobs WHERE status='RUNNING' AND started_at<now()-interval '3 minutes' LIMIT 20
      ) UPDATE route_jobs SET status=CASE WHEN attempts<3 THEN 'QUEUED' ELSE 'FAILED' END,
      message=CASE WHEN attempts>=3 THEN 'Calcul interrompu. Relancez-le depuis le brouillon.' ELSE NULL END,
      ended_at=CASE WHEN attempts>=3 THEN now() END,progress=0 WHERE id IN (SELECT id FROM abandoned)`);
    const [job] = await this.routes.db.query<Job[]>(`WITH next AS (
        SELECT id FROM route_jobs WHERE status='QUEUED' ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1
      ), claimed AS (
        UPDATE route_jobs j SET status='RUNNING',progress=10,attempts=attempts+1,started_at=now()
        FROM next WHERE j.id=next.id RETURNING j.*
      ) SELECT ${fields} FROM claimed`);
    if (!job) return;
    try {
      const [member] = await this.routes.db.query<{ role: Actor['role'] }[]>(
        `SELECT m.role FROM organization_members m JOIN users u ON u.id=m.user_id
         WHERE m.organization_id=$1 AND m.user_id=$2 AND m.status='ACTIVE' AND u.status='ACTIVE' AND m.role<>'VIEWER'`,
        [job.org, job.user],
      );
      if (!member) throw new ConflictException('Collaborateur indisponible.');
      const actor: Actor = { org: job.org, user: job.user, role: member.role };
      const row = await this.routes.row(this.routes.db.manager, actor, job.route);
      await this.rights.authorize(actor.org, 'ROUTES');
      const result = await this.planning.calculate(
        actor,
        row.input,
        job.input,
        row.plan,
        ['ACTIVE', 'PAUSED'].includes(row.status),
        async (value) => {
          const [current] = await this.routes.db.query<{ status: string }[]>(
            `SELECT status FROM route_jobs WHERE id=$1 AND attempts=$2`,
            [job.id, job.attempts],
          );
          if (current?.status !== 'RUNNING') throw new ConflictException('Calcul annulé.');
          await this.routes.db.query(
            `UPDATE route_jobs SET progress=$2 WHERE id=$1 AND status='RUNNING' AND attempts=$3`,
            [job.id, value, job.attempts],
          );
        },
      );
      await this.crm.write(actor, async (tx) => {
        const current = await this.routes.row(tx, actor, job.route, true);
        const [claim] = await tx.query<{ status: string }[]>(
          `SELECT status FROM route_jobs WHERE id=$1 AND attempts=$2 FOR UPDATE`,
          [job.id, job.attempts],
        );
        if (claim?.status !== 'RUNNING') return;
        if (current.version !== job.version)
          throw new ConflictException('La tournée a changé pendant le calcul.');
        const charge = await this.charge(tx, actor, current, job.input.allowCredit, result.plan);
        if (charge) await this.usage.route(tx, actor.org, actor.user, job.id, current.id);
        else await this.rights.authorize(actor.org, 'ROUTES', tx);
        const version = current.version + 1;
        const plan = JSON.stringify(result.plan);
        await tx.query(
          `UPDATE routes SET plan=$3,version=$4,calculated_at=now(),updated_at=now(),
          recalculations=recalculations+CASE WHEN version>0 THEN 1 ELSE 0 END,
          status=CASE WHEN status='DRAFT' THEN 'PLANNED' ELSE status END WHERE organization_id=$1 AND id=$2`,
          [actor.org, current.id, plan, version],
        );
        await tx.query(
          `INSERT INTO route_versions(organization_id,route_id,version,input,plan) VALUES($1,$2,$3,$4,$5)`,
          [actor.org, current.id, version, JSON.stringify(current.input), plan],
        );
        await tx.query('DELETE FROM route_stops WHERE organization_id=$1 AND route_id=$2', [
          actor.org,
          current.id,
        ]);
        await tx.query(
          `INSERT INTO route_stops(organization_id,route_id,stop_id,position,payload,prospect_id,appointment_id)
          SELECT $1,$2,payload->>'id',position,payload,
          (SELECT id FROM prospects WHERE organization_id=$1 AND id=(payload->>'prospectId')::uuid),
          (payload->>'appointmentId')::uuid FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS s(payload,position)`,
          [actor.org, current.id, JSON.stringify(result.plan.stops)],
        );
        await tx.query(
          `UPDATE route_jobs SET status='DONE',progress=100,ended_at=now(),provider_calls=$2,cache_hits=$3 WHERE id=$1`,
          [job.id, result.calls, result.cacheHits],
        );
      });
    } catch (error) {
      const response = error instanceof HttpException ? error.getResponse() : null;
      const message =
        typeof response === 'string'
          ? response
          : response && 'message' in response && typeof response.message === 'string'
            ? response.message
            : 'Le calcul n’a pas abouti. Modifiez le brouillon ou réessayez.';
      await this.routes.db.query(
        `UPDATE route_jobs SET status='FAILED',message=$2,ended_at=now() WHERE id=$1 AND status='RUNNING' AND attempts=$3`,
        [job.id, message.slice(0, 400), job.attempts],
      );
    }
  }
}
