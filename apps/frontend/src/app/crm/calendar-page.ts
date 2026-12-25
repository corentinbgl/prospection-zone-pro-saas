import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { CrmAppointment, CrmReminder, RouteSummary } from '@prospection/shared';
import { firstValueFrom } from 'rxjs';
import { BillingApi } from '../billing/billing-api';
import { CrmActions, type EventFeed, localInput } from './crm-api';
import { EventEditor } from './event-editor';

type View = 'day' | 'week' | 'month' | 'list';
function addDays(date: Date, days: number) {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}
function monday(date: Date) {
  return addDays(date, -((date.getDay() + 6) % 7));
}
const dayKey = (date: Date) => localInput(date).slice(0, 10);

@Component({
  selector: 'pz-crm-calendar',
  imports: [DatePipe, NgTemplateOutlet, FormsModule, RouterLink, EventEditor],
  styleUrl: './crm.scss',
  templateUrl: './calendar-page.html',
})
export class CalendarPage extends CrmActions {
  private readonly routeHttp = inject(HttpClient);
  private readonly billing = inject(BillingApi);
  protected readonly fieldRoutes = signal<RouteSummary[]>([]);
  private readonly route = inject(ActivatedRoute);
  protected readonly remindersOnly = this.route.snapshot.data['reminders'] === true;
  protected readonly activeDate = signal(dayKey(new Date()));
  protected readonly mode = signal<View>('week');
  protected readonly feed = signal<EventFeed>({ appointments: [], reminders: [] });
  protected readonly editor = signal<'appointment' | 'reminder' | null>(null);
  protected readonly entry = signal<CrmAppointment | CrmReminder | undefined>(undefined);
  protected readonly prospect = signal<string | null>(
    this.route.snapshot.queryParamMap.get('prospect'),
  );
  protected readonly grouped = computed(() => {
    const now = new Date(),
      today = dayKey(now),
      tomorrow = dayKey(addDays(now, 1)),
      end = dayKey(addDays(monday(now), 7));
    const labels = ['En retard', 'Aujourd’hui', 'Demain', 'Cette semaine', 'À venir', 'Terminées'];
    const groups = labels.map((label) => ({ label, rows: [] as CrmReminder[] }));
    for (const row of this.feed().reminders) {
      if (row.status !== 'OPEN') {
        groups[5].rows.push(row);
        continue;
      }
      const date = dayKey(new Date(row.dueAt));
      const index =
        Date.parse(row.dueAt) < now.getTime()
          ? 0
          : date === today
            ? 1
            : date === tomorrow
              ? 2
              : date < end
                ? 3
                : 4;
      groups[index].rows.push(row);
    }
    return groups;
  });
  protected readonly days = computed(() => {
    const { from, to } = this.bounds();
    const days: { date: Date; key: string }[] = [];
    for (let day = from; day < to; day = addDays(day, 1))
      days.push({ date: day, key: dayKey(day) });
    return days;
  });
  constructor() {
    super();
    if (this.prospect()) this.editor.set(this.remindersOnly ? 'reminder' : 'appointment');
    void this.reload();
  }
  private bounds() {
    const date = new Date(this.activeDate() + 'T00:00:00');
    switch (this.mode()) {
      case 'day':
        return { from: date, to: addDays(date, 1) };
      case 'week':
        return { from: monday(date), to: addDays(monday(date), 7) };
      case 'month': {
        const from = monday(new Date(date.getFullYear(), date.getMonth(), 1));
        return { from, to: addDays(from, 42) };
      }
      default:
        return { from: date, to: addDays(date, 30) };
    }
  }
  protected reload() {
    return this.run(async () => {
      if (this.remindersOnly)
        this.feed.set({
          appointments: [],
          reminders: await this.api.get<CrmReminder[]>('reminders'),
        });
      else {
        const { from, to } = this.bounds();
        this.feed.set(
          await this.api.get<EventFeed>('calendar', {
            from: from.toISOString(),
            to: to.toISOString(),
          }),
        );
        if (this.billing.permits('ROUTES')) {
          this.fieldRoutes.set(
            await firstValueFrom(this.routeHttp.get<RouteSummary[]>('/api/routes')).catch(() => []),
          );
        }
      }
      const hint = this.route.snapshot.queryParamMap.get(
        this.remindersOnly ? 'relance' : 'rendezvous',
      );
      if (hint && !this.entry() && this.api.canEdit()) {
        const match = (this.remindersOnly ? this.feed().reminders : this.feed().appointments).find(
          (row) => row.id === hint,
        );
        if (match) this.open(this.remindersOnly ? 'reminder' : 'appointment', match);
      }
    });
  }
  protected view(mode: View) {
    this.mode.set(mode);
    void this.reload();
  }
  protected dates(date: string) {
    if (date) {
      this.activeDate.set(date);
      void this.reload();
    }
  }
  protected step(direction: number) {
    const date = new Date(this.activeDate() + 'T00:00:00');
    if (this.mode() === 'month') {
      date.setDate(1);
      date.setMonth(date.getMonth() + direction);
    } else
      date.setDate(
        date.getDate() + direction * (this.mode() === 'week' ? 7 : this.mode() === 'list' ? 30 : 1),
      );
    this.dates(dayKey(date));
  }
  protected open(kind: 'appointment' | 'reminder', row?: CrmAppointment | CrmReminder) {
    this.entry.set(row);
    this.prospect.set(row?.prospectId ?? null);
    this.editor.set(kind);
  }
  protected close() {
    this.editor.set(null);
    this.entry.set(undefined);
  }
  protected saved() {
    this.close();
    return this.reload();
  }
  protected appointmentDay(row: CrmAppointment, key: string) {
    return (
      dayKey(new Date(row.startsAt)) <= key && dayKey(new Date(Date.parse(row.endsAt) - 1)) >= key
    );
  }
  protected reminderDay(row: CrmReminder, key: string) {
    return dayKey(new Date(row.dueAt)) === key;
  }
  protected hasEvents(key: string) {
    return (
      this.feed().appointments.some((a) => this.appointmentDay(a, key)) ||
      this.feed().reminders.some((r) => this.reminderDay(r, key)) ||
      this.routesFor(key).length > 0
    );
  }
  protected routesFor(key: string) {
    return this.fieldRoutes().filter(
      (row) => row.date === key && ['PLANNED', 'ACTIVE', 'PAUSED', 'FINISHED'].includes(row.status),
    );
  }
  protected async complete(row: CrmReminder, status: 'DONE' | 'CANCELLED') {
    if (status === 'CANCELLED' && !window.confirm('Annuler cette relance ?')) return;
    await this.run(async () => {
      const route = row.prospectId
        ? 'prospects/' + row.prospectId + '/reminders/' + row.id
        : 'tasks/' + row.id;
      await this.api.patch(route, {
        contactId: row.contactId,
        assigneeId: row.assigneeId,
        title: row.title,
        description: row.description,
        dueAt: row.dueAt,
        kind: row.kind,
        priority: row.priority,
        status,
      });
      this.feed.set({
        appointments: [],
        reminders: await this.api.get<CrmReminder[]>('reminders'),
      });
      this.info.set(status === 'DONE' ? 'Relance terminée.' : 'Relance annulée.');
    });
  }
  protected map(address: string, name: 'waze' | 'maps') {
    return (
      (name === 'waze'
        ? 'https://www.waze.com/ul?navigate=yes&q='
        : 'https://www.google.com/maps/search/?api=1&query=') + encodeURIComponent(address)
    );
  }
}
