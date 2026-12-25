import { Injectable, type OnModuleDestroy, type OnModuleInit, Logger } from '@nestjs/common';
import type { CrmDashboard, CrmNotification } from '@prospection/shared';
import { type Actor, CrmStore } from './crm-store.js';
import { Calendar } from './calendar.service.js';
import { Prospects } from './prospects.service.js';

@Injectable()
export class CrmOverview implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private pending?: Promise<unknown>;
  private readonly logger = new Logger(CrmOverview.name);
  constructor(
    private readonly store: CrmStore,
    private readonly calendar: Calendar,
    private readonly prospects: Prospects,
  ) {}
  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      if (!this.pending)
        this.pending = this.tick()
          .catch(() => this.logger.warn('Vérification des notifications indisponible.'))
          .finally(() => {
            this.pending = undefined;
          });
    }, 60000).unref();
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.pending;
  }
  get db() {
    return this.store.database.manager;
  }
  async dashboard(actor: Actor) {
    type Figures = Omit<CrmDashboard, 'appointments' | 'reminders' | 'recent'>;
    const [[figures], appointments, reminders, recent] = await Promise.all([
      this.db.query<Figures[]>(
        `WITH bounds AS (SELECT date_trunc('day',now() AT TIME ZONE 'Europe/Paris') AS today,
        date_trunc('week',now() AT TIME ZONE 'Europe/Paris') AS week)
        SELECT
         (SELECT count(*)::int FROM prospects WHERE organization_id=$1 AND archived_at IS NULL) AS active,
         (SELECT count(*)::int FROM prospects WHERE organization_id=$1 AND status IN ('NEW','TO_CONTACT','NO_ANSWER','FOLLOW_UP')) AS "toContact",
         (SELECT count(*)::int FROM calls WHERE organization_id=$1 AND called_at>=today AT TIME ZONE 'Europe/Paris') AS "callsToday",
         (SELECT count(*)::int FROM calls WHERE organization_id=$1 AND called_at>=week AT TIME ZONE 'Europe/Paris') AS "callsWeek",
         (SELECT count(*)::int FROM appointments WHERE organization_id=$1 AND status<>'CANCELLED'
           AND starts_at>=today AT TIME ZONE 'Europe/Paris' AND starts_at<(today+interval '1 day') AT TIME ZONE 'Europe/Paris') AS "appointmentsToday",
         (SELECT count(*)::int FROM reminders WHERE organization_id=$1 AND status='OPEN' AND due_at<now()) AS overdue,
         (SELECT count(*)::int FROM opportunities WHERE organization_id=$1 AND status NOT IN ('WON','LOST')) AS "opportunitiesOpen",
         (SELECT count(*)::int FROM prospects WHERE organization_id=$1 AND status='WON') AS won,
         (SELECT coalesce(sum(final_amount),0)::float8 FROM opportunities WHERE organization_id=$1 AND status='WON') AS "wonAmount" FROM bounds`,
        [actor.org],
      ),
      this.calendar.appointments(actor, undefined, undefined, true),
      this.calendar.reminders(actor, undefined, true),
      this.prospects.activity(actor),
    ]);
    return {
      ...figures,
      appointments: appointments.slice(0, 8),
      reminders: reminders.slice(0, 10),
      recent: recent.slice(0, 12),
    };
  }
  async tick(actor?: Actor) {
    await this.db.query(
      `INSERT INTO notifications(organization_id,user_id,kind,resource_id,occurrence,title,target)
     SELECT q.* FROM (
        SELECT r.organization_id,r.assignee_id AS user_id,
          CASE WHEN r.due_at<now() THEN 'REMINDER_LATE' ELSE 'REMINDER_DUE' END AS kind,
          r.id AS resource_id,r.due_at AS occurrence,r.title,'/app/relances?relance='||r.id AS target
        FROM reminders r WHERE r.status='OPEN' AND r.due_at<=now()+interval '30 minutes'
        UNION ALL
        SELECT a.organization_id,a.assignee_id,'APPOINTMENT',a.id,a.starts_at,a.title,'/app/calendrier?rendezvous='||a.id
        FROM appointments a WHERE a.status='SCHEDULED' AND a.starts_at BETWEEN now() AND now()+interval '1 hour'
     ) q WHERE ($1::uuid IS NULL OR q.organization_id=$1) AND ($2::uuid IS NULL OR q.user_id=$2)
       AND EXISTS(SELECT 1 FROM organization_members m JOIN organizations o ON o.id=m.organization_id
         WHERE m.organization_id=q.organization_id AND m.user_id=q.user_id AND m.status='ACTIVE' AND o.status='ACTIVE')
     ON CONFLICT DO NOTHING`,
      [actor?.org ?? null, actor?.user ?? null],
    );
  }
  async inbox(actor: Actor) {
    await this.tick(actor);
    const [[count], rows] = await Promise.all([
      this.db.query<{ unread: number }[]>(
        'SELECT count(*)::int AS unread FROM notifications WHERE organization_id=$1 AND user_id=$2 AND read_at IS NULL',
        [actor.org, actor.user],
      ),
      this.db.query<CrmNotification[]>(
        `SELECT id,kind,title,target,created_at AS "createdAt",read_at AS "readAt"
        FROM notifications WHERE organization_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 50`,
        [actor.org, actor.user],
      ),
    ]);
    return { unread: count.unread, rows };
  }
  async read(actor: Actor, id?: string) {
    await this.db.query(
      'UPDATE notifications SET read_at=now() WHERE organization_id=$1 AND user_id=$2 AND read_at IS NULL AND ($3::uuid IS NULL OR id=$3)',
      [actor.org, actor.user, id ?? null],
    );
    return this.inbox(actor);
  }
}
