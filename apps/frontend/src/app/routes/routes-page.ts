import { DatePipe, DecimalPipe, Location } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  routeVisitLabels,
  type BusinessResult,
  type CrmList,
  type Prospect,
  type RouteAddress,
  type RouteDay,
  type RouteDetail,
  type RouteInput,
  type RouteStop,
  type RouteSummary,
  type RouteVisitOutcome,
} from '@prospection/shared';
import { BillingApi } from '../billing/billing-api';
import { CrmApi } from '../crm/crm-api';
import { EventEditor } from '../crm/event-editor';
import { RouteMap } from './route-map';

const localDate = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
const blank = (): RouteInput => ({
  name: '',
  date: localDate(),
  start: { label: '', lat: 0, lon: 0 },
  returns: true,
  startTime: '08:30',
  endTime: '17:30',
  visitMinutes: 20,
  breakStart: '12:00',
  breakLatest: '12:00',
  breakMinutes: 60,
  marginMinutes: 3,
  timezone: 'Europe/Paris',
  listIds: [],
  prospectIds: [],
  appointmentIds: [],
  exclusions: [],
  overrides: [],
  maxVisits: 18,
  avoidTolls: false,
});
const labels: Record<RouteSummary['status'], string> = {
  DRAFT: 'Brouillon',
  PLANNED: 'Planifiée',
  ACTIVE: 'En cours',
  PAUSED: 'En pause',
  FINISHED: 'Terminée',
  CANCELLED: 'Annulée',
  ARCHIVED: 'Archivée',
};
interface Appointment {
  id: string;
  title: string;
  start: string;
  end: string;
  address: string | null;
}
interface FieldContext {
  contact: { firstName?: string; lastName?: string; phone?: string } | null;
  notes: { content: string }[];
  business: BusinessResult | null;
}
type AddressTarget = 'start' | 'end' | 'resume' | 'correction';
type Editor = 'appointment' | 'opportunity';

@Component({
  selector: 'pz-routes',
  imports: [FormsModule, RouterLink, DatePipe, DecimalPipe, RouteMap, EventEditor],
  templateUrl: './routes-page.html',
  styleUrl: './routes-page.scss',
})
export class RoutesPage implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  readonly billing = inject(BillingApi);
  private readonly crm = inject(CrmApi);
  protected readonly labels = labels;
  protected readonly outcomes = Object.entries(routeVisitLabels) as [RouteVisitOutcome, string][];
  protected readonly issue = signal('');
  protected readonly info = signal('');
  protected readonly busy = signal(false);
  protected readonly detail = signal<RouteDetail | null>(null);
  protected readonly rows = signal<RouteSummary[]>([]);
  protected readonly mode = signal<'list' | 'edit' | 'detail' | 'field'>('list');
  protected readonly lists = signal<CrmList[]>([]);
  protected readonly prospects = signal<Prospect[]>([]);
  protected readonly appointments = signal<Appointment[]>([]);
  protected readonly options = signal({ avoidTolls: false, candidateLimit: 30 });
  protected readonly field = signal<FieldContext | null>(null);
  protected readonly suggestions = signal<
    (RouteAddress & { precision?: string; score?: number })[]
  >([]);
  protected readonly showRejected = signal(false);
  protected readonly editor = signal<{ kind: Editor; prospectId: string; stopId: string } | null>(
    null,
  );
  protected readonly next = computed(() =>
    this.detail()?.plan?.stops.find((s) => s.prospectId && s.address && !s.status),
  );
  protected readonly quota = computed(() =>
    this.billing.account()?.usage.find((q) => q.code === 'ROUTES_MONTH'),
  );
  protected readonly visitOrder = signal<RouteStop[]>([]);
  protected readonly today = localDate();
  protected readonly categories = [
    { key: 'today', label: 'Prévues aujourd’hui' },
    { key: 'next', label: 'Tournées à venir' },
    { key: 'active', label: 'En cours' },
    { key: 'history', label: 'Historique' },
    { key: 'draft', label: 'Brouillons' },
  ] as const;
  protected input = blank();
  protected section = 1;
  protected addressTarget: AddressTarget = 'start';
  protected addressQuery = '';
  protected prospectQuery = '';
  protected saveAsPreferences = true;
  protected outcome: RouteVisitOutcome = 'VISITED';
  protected note = '';
  protected reminderAt = '';
  protected opposition = false;
  protected allowCredit = false;
  protected exportNotes = false;
  protected delayMinutes = 0;
  protected resumeFrom: RouteAddress | null = null;
  protected correctionId = '';
  private preferences: RouteDay | null = null;
  private polling?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  async ngOnInit() {
    await this.run(async () => {
      await Promise.all([
        this.reload(),
        this.billing.load(),
        this.get<{ avoidTolls: boolean; candidateLimit: number }>('/options').then((o) =>
          this.options.set(o),
        ),
      ]);
      const params = this.route.snapshot.queryParamMap;
      const id = params.get('id');
      if (id) await this.open(id, params.get('terrain') === '1' ? 'field' : 'detail');
      else if (params.has('liste') || params.has('prospect'))
        await this.create(params.get('liste'), params.getAll('prospect'));
    });
  }
  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.polling);
  }
  private get<T>(path = '') {
    return firstValueFrom(this.http.get<T>('/api/routes' + path));
  }
  private send<T>(method: 'POST' | 'PUT' | 'PATCH', path: string, body: object) {
    return firstValueFrom(this.http.request<T>(method, '/api/routes' + path, { body }));
  }
  private async run(task: () => Promise<void>) {
    this.busy.set(true);
    this.issue.set('');
    try {
      await task();
    } catch (error) {
      const message =
        error instanceof HttpErrorResponse
          ? error.error?.message
          : error instanceof Error
            ? error.message
            : null;
      this.issue.set(
        typeof message === 'string'
          ? message
          : Array.isArray(message)
            ? message.join(' · ')
            : 'Cette opération n’a pas abouti. Réessayez.',
      );
    } finally {
      this.busy.set(false);
    }
  }
  private async reload() {
    this.rows.set(await this.get<RouteSummary[]>());
  }
  protected category(key: string) {
    return this.rows().filter((row) =>
      key === 'draft'
        ? row.status === 'DRAFT'
        : key === 'active'
          ? ['ACTIVE', 'PAUSED'].includes(row.status)
          : key === 'today'
            ? row.status === 'PLANNED' && row.date === this.today
            : key === 'next'
              ? row.status === 'PLANNED' && row.date > this.today
              : ['FINISHED', 'CANCELLED', 'ARCHIVED'].includes(row.status) ||
                (row.status === 'PLANNED' && row.date < this.today),
    );
  }
  protected back() {
    this.location.replaceState('/app/tournees');
    this.mode.set('list');
    this.detail.set(null);
    this.editor.set(null);
    void this.run(() => this.reload());
  }
  private async selections() {
    this.lists.set(await this.crm.lists());
    await this.loadAppointments();
  }
  protected async create(list?: string | null, prospects: string[] = []) {
    this.detail.set(null);
    this.section = 1;
    this.allowCredit = false;
    this.resumeFrom = null;
    this.input = blank();
    if (list) this.input.listIds = [list];
    this.input.prospectIds = prospects.slice(0, 100);
    await this.run(async () => {
      this.preferences = await this.get<RouteDay | null>('/preferences');
      if (this.preferences) this.input = { ...this.input, ...this.preferences };
      await this.selections();
      if (prospects.length) {
        const rows = await Promise.all(
          this.input.prospectIds.slice(0, 20).map((id) => this.crm.detail(id)),
        );
        this.prospects.set(rows.map((r) => r.prospect));
      }
      const selected = this.lists().find((l) => l.id === list);
      if (selected) this.input.name = selected.name;
      this.mode.set('edit');
    });
  }
  protected async open(id: string, mode: 'detail' | 'field' = 'detail') {
    await this.run(async () => {
      await this.refresh(id);
      this.editor.set(null);
      this.mode.set(mode);
      this.location.replaceState(
        '/app/tournees',
        'id=' + id + (mode === 'field' ? '&terrain=1' : ''),
      );
      if (mode === 'field') await this.fieldContext();
    });
  }
  private async refresh(id: string, resetOrder = true) {
    const row = await this.get<RouteDetail>('/' + id);
    this.detail.set(row);
    if (resetOrder)
      this.visitOrder.set(row.plan?.stops.filter((s) => s.prospectId && !s.status) ?? []);
    this.watch(row);
  }
  private watch(row: RouteDetail) {
    clearTimeout(this.polling);
    if (!this.destroyed && row.job && ['QUEUED', 'RUNNING'].includes(row.job.status))
      this.polling = setTimeout(
        () =>
          void this.run(async () => {
            if (this.detail()?.id !== row.id) return;
            await this.refresh(row.id);
            if (this.detail()?.job?.status === 'DONE') await this.billing.load(true);
          }),
        800,
      );
  }
  protected async edit() {
    const row = this.detail();
    if (!row) return;
    this.input = structuredClone(row.input);
    this.section = 1;
    this.mode.set('edit');
    this.allowCredit = false;
    await this.run(() => this.selections());
  }
  protected isWorking(row: RouteDetail) {
    return row.job?.status === 'QUEUED' || row.job?.status === 'RUNNING';
  }
  protected async loadAppointments() {
    if (!this.input.date) return;
    this.appointments.set(
      await this.get<Appointment[]>(
        '/appointments?' + new HttpParams().set('date', this.input.date).toString(),
      ),
    );
    this.input.appointmentIds = this.input.appointmentIds.filter((id) =>
      this.appointments().some((a) => a.id === id),
    );
  }
  protected changeDate() {
    void this.run(() => this.loadAppointments());
  }
  protected toggle(kind: 'listIds' | 'prospectIds' | 'appointmentIds', id: string) {
    const items = this.input[kind];
    this.input[kind] = items.includes(id) ? items.filter((item) => item !== id) : [...items, id];
  }
  protected count() {
    return (
      this.input.prospectIds.length +
      this.lists()
        .filter((l) => this.input.listIds.includes(l.id))
        .reduce((n, l) => n + l.size, 0)
    );
  }
  protected async findProspects() {
    await this.run(async () => {
      const page = await this.crm.get<{ rows: Prospect[] }>('prospects', { q: this.prospectQuery });
      this.prospects.set(page.rows);
    });
  }
  protected async findAddress(target: AddressTarget, query: string) {
    this.addressTarget = target;
    this.suggestions.set([]);
    await this.run(async () =>
      this.suggestions.set(await this.send('POST', '/addresses', { q: query })),
    );
  }
  protected chooseAddress(value: RouteAddress) {
    const address = { label: value.label, lat: value.lat, lon: value.lon };
    if (this.addressTarget === 'resume') this.resumeFrom = address;
    else if (this.addressTarget === 'correction') this.correct(address);
    else this.input[this.addressTarget] = address;
    this.suggestions.set([]);
  }
  protected ensureEnd() {
    if (!this.input.returns) this.input.end ??= { label: '', lat: 0, lon: 0 };
  }
  protected updateOverride(
    id: string,
    patch: { minutes?: number; locked?: boolean; address?: RouteAddress },
  ) {
    const previous = this.input.overrides.find((o) => o.id === id);
    this.input.overrides = [
      ...this.input.overrides.filter((o) => o.id !== id),
      { ...previous, id, ...patch },
    ];
  }
  protected correct(address: RouteAddress) {
    const row = this.detail();
    if (!row || !this.correctionId) return;
    this.input = structuredClone(row.input);
    this.updateOverride(this.correctionId, { address });
    void this.run(async () => {
      await this.send('PATCH', '/' + row.id, this.input);
      await this.refresh(row.id);
      this.correctionId = '';
      this.info.set('Adresse corrigée. Recalculez la tournée.');
    });
  }
  protected async calculate(order?: string[]) {
    await this.run(async () => {
      let row = this.detail();
      if (this.mode() === 'edit') {
        if (
          !this.input.start.label ||
          (!this.input.start.lat && !this.input.start.lon) ||
          (!this.input.returns &&
            (!this.input.end?.label || (!this.input.end.lat && !this.input.end.lon)))
        )
          throw Error('Choisissez une adresse précise ou saisissez ses coordonnées vérifiées.');
        if (row) await this.send('PATCH', '/' + row.id, this.input);
        else {
          const saved = await this.send<{ id: string }>('POST', '', this.input);
          row = await this.get<RouteDetail>('/' + saved.id);
          this.detail.set(row);
        }
        if (this.saveAsPreferences) {
          const {
            start,
            end,
            returns,
            startTime,
            endTime,
            visitMinutes,
            breakStart,
            breakLatest,
            breakMinutes,
            marginMinutes,
            timezone,
          } = this.input;
          await this.send('PUT', '/preferences', {
            start,
            end,
            returns,
            startTime,
            endTime,
            visitMinutes,
            breakStart,
            breakLatest,
            breakMinutes,
            marginMinutes,
            timezone,
          });
        }
      }
      if (!row) return;
      await this.send('POST', '/' + row.id + '/calculate', {
        requestId: crypto.randomUUID(),
        allowCredit: this.allowCredit,
        order,
        delayMinutes: this.delayMinutes,
        resumeFrom: this.resumeFrom ?? undefined,
      });
      await this.refresh(row.id);
      this.mode.set('detail');
      this.location.replaceState('/app/tournees', 'id=' + row.id);
      this.allowCredit = false;
    });
  }
  protected move(index: number, by: number) {
    const rows = [...this.visitOrder()];
    if (!rows[index + by] || rows[index].fixed || rows[index + by].fixed) return;
    [rows[index], rows[index + by]] = [rows[index + by], rows[index]];
    this.visitOrder.set(rows);
  }
  protected overrideStop(stop: RouteStop, minutes: number) {
    const row = this.detail();
    if (!row || stop.fixed) return;
    this.input = structuredClone(row.input);
    this.updateOverride(stop.id, { minutes });
    void this.run(async () => {
      await this.send('PATCH', '/' + row.id, this.input);
      await this.refresh(row.id, false);
    });
  }
  protected lockStop(stop: RouteStop, locked: boolean) {
    const row = this.detail();
    if (!row || stop.fixed) return;
    this.input = structuredClone(row.input);
    this.updateOverride(stop.id, { locked });
    void this.run(async () => {
      await this.send('PATCH', '/' + row.id, this.input);
      await this.refresh(row.id, false);
    });
  }
  protected removeStop(stop: RouteStop) {
    const row = this.detail();
    if (!row || stop.fixed) return;
    this.input = structuredClone(row.input);
    this.input.exclusions = [...new Set([...this.input.exclusions, stop.id])];
    void this.run(async () => {
      await this.send('PATCH', '/' + row.id, this.input);
      await this.refresh(row.id, false);
      this.visitOrder.set(this.visitOrder().filter((s) => s.id !== stop.id));
    });
  }
  protected async action(action: string, id = this.detail()?.id) {
    if (!id) return;
    await this.run(async () => {
      const { id: next } = await this.send<{ id: string }>('POST', '/' + id + '/state', { action });
      if (action === 'duplicate') {
        await this.refresh(next);
        await this.edit();
        return;
      }
      if (['archive', 'cancel'].includes(action)) {
        this.back();
        return;
      }
      await this.refresh(next);
      if (['start', 'resume'].includes(action)) {
        this.mode.set('field');
        this.location.replaceState('/app/tournees', 'id=' + next + '&terrain=1');
        await this.fieldContext();
      }
      if (action === 'finish') {
        this.mode.set('detail');
        this.location.replaceState('/app/tournees', 'id=' + next);
      }
    });
  }
  private async fieldContext() {
    const row = this.detail();
    const stop = this.next();
    this.field.set(null);
    if (row && stop)
      this.field.set(await this.get<FieldContext>('/' + row.id + '/visits/' + stop.id));
  }
  protected navigation(stop: RouteStop, provider: 'waze' | 'google') {
    const target = stop.address;
    if (!target) return '';
    const point = target.lat + ',' + target.lon;
    return provider === 'waze'
      ? 'https://waze.com/ul?ll=' + encodeURIComponent(point) + '&navigate=yes'
      : 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(point);
  }
  protected async record() {
    const row = this.detail(),
      stop = this.next();
    if (!row || !stop?.prospectId) return;
    await this.run(async () => {
      const outcome = this.outcome;
      await this.send('POST', '/' + row.id + '/visits/' + stop.id, {
        outcome,
        note: this.note,
        reminderAt: this.reminderAt || undefined,
        confirmOpposition: this.opposition,
      });
      this.info.set('Résultat enregistré dans le CRM.');
      this.note = '';
      this.reminderAt = '';
      this.opposition = false;
      this.outcome = 'VISITED';
      if (outcome === 'INTERESTED' || outcome === 'APPOINTMENT')
        this.editor.set({
          kind: outcome === 'INTERESTED' ? 'opportunity' : 'appointment',
          prospectId: stop.prospectId!,
          stopId: stop.id,
        });
      await this.refresh(row.id);
      await this.fieldContext();
    });
  }
  protected visitCounts() {
    return this.detail()?.plan?.stops.filter((s) => s.outcome === 'INTERESTED').length ?? 0;
  }
  protected countLinks(field: 'reminderId' | 'linkedAppointmentId' | 'opportunityId') {
    return this.detail()?.plan?.stops.filter((s) => s[field]).length ?? 0;
  }
  protected async linkSaved(item: { id: string }) {
    const form = this.editor(),
      row = this.detail();
    if (!form || !row) return;
    this.editor.set(null);
    await this.run(async () => {
      await this.send('POST', '/' + row.id + '/visits/' + form.stopId + '/link', {
        kind: form.kind,
        id: item.id,
      });
      await this.refresh(row.id);
    });
  }
  protected actualMinutes(row: RouteDetail) {
    return row.startedAt && row.finishedAt
      ? Math.round((Date.parse(row.finishedAt) - Date.parse(row.startedAt)) / 60000)
      : null;
  }
  protected orderIds() {
    return this.visitOrder().map((s) => s.id);
  }
  protected duration(stop: RouteStop) {
    return Math.round((Date.parse(stop.departure) - Date.parse(stop.arrival)) / 60000);
  }
  protected locked(row: RouteDetail, stop: RouteStop) {
    return row.input.overrides.some((o) => o.id === stop.id && o.locked);
  }
  protected print() {
    window.print();
  }
}
