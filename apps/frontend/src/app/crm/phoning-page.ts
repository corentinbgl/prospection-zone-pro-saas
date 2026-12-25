import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { CallOutcome, CrmList, CrmSession } from '@prospection/shared';
import {
  CrmActions,
  type CrmRecord,
  type References,
  type SessionPreview,
  localInstant,
  localInput,
} from './crm-api';

type Summary = Pick<CrmSession, 'id' | 'status' | 'startedAt' | 'listIds' | 'total' | 'pending'>;
type Choice = 'RESPONSE' | Exclude<CallOutcome, 'ANSWERED' | 'INTERESTED' | 'EXISTING_CUSTOMER'>;

@Component({
  selector: 'pz-crm-phoning',
  imports: [DatePipe, FormsModule, RouterLink],
  styleUrl: './crm.scss',
  templateUrl: './phoning-page.html',
})
export class PhoningPage extends CrmActions {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly lists = signal<CrmList[]>([]);
  protected readonly sessions = signal<Summary[]>([]);
  protected readonly refs = signal<References | null>(null);
  protected readonly state = signal<CrmSession | null>(null);
  protected readonly record = signal<CrmRecord | null>(null);
  protected readonly viewed = signal<CrmRecord | null>(null);
  protected readonly preview = signal<SessionPreview | null>(null);
  protected readonly selectedList = signal('');
  protected readonly list = computed(() =>
    this.lists().find((item) => item.id === this.selectedList()),
  );
  protected readonly resumable = computed(() =>
    this.sessions().find(
      (item) =>
        item.status !== 'FINISHED' &&
        item.listIds.length === 1 &&
        item.listIds[0] === this.selectedList(),
    ),
  );
  protected readonly allowed = computed(() => {
    const p = this.record()?.prospect;
    return (
      !!p?.publicAvailable &&
      !p.phoneBlocked &&
      p.status !== 'DO_NOT_CONTACT' &&
      p.status !== 'ARCHIVED'
    );
  });
  protected readonly contacts = computed(
    () =>
      this.record()?.contacts.filter((item) => item.status !== 'INACTIVE' && !item.phoneBlocked) ??
      [],
  );
  protected readonly officers = computed(() =>
    this.record()
      ?.business?.officers.map((officer) =>
        [officer.firstName, officer.lastName].filter(Boolean).join(' '),
      )
      .filter(Boolean)
      .join(', '),
  );
  protected readonly choices: { value: Choice; label: string }[] = [
    { value: 'RESPONSE', label: 'Répondu / Intéressé' },
    { value: 'NO_ANSWER', label: 'Pas de réponse' },
    { value: 'CALL_BACK', label: 'À rappeler' },
    { value: 'DECLINED', label: 'Refus' },
    { value: 'APPOINTMENT', label: 'Rendez-vous pris' },
    { value: 'WRONG_NUMBER', label: 'Numéro incorrect ou introuvable' },
    { value: 'DO_NOT_CONTACT', label: 'Ne plus contacter' },
  ];
  protected readonly statusChoices = ['NEW', 'TO_CONTACT', 'NO_ANSWER', 'FOLLOW_UP'] as const;
  protected readonly sessionLabels = {
    ACTIVE: 'En cours',
    PAUSED: 'En pause',
    FINISHED: 'Terminée',
  };
  protected ids: string[] = [];
  protected selectedStatuses: string[] = [];
  protected includeWithoutPhone = true;
  protected includeTreated = false;
  protected q = '';
  protected selectedContact = '';
  protected editingPhone = false;
  protected phone = '';
  protected choice: Choice | null = null;
  protected answered: 'ANSWERED' | 'INTERESTED' | 'EXISTING_CUSTOMER' = 'ANSWERED';
  protected called = false;
  protected note = '';
  protected nextDue = '';
  protected meetingTitle = '';
  protected meetingFrom = '';
  protected meetingMinutes = 30;
  protected address = '';
  protected overlap = false;
  protected confirmOpposition = false;
  protected oppositionChannel = 'ALL';
  protected contactOnly = false;
  private request = crypto.randomUUID();
  private startRequest = crypto.randomUUID();

  constructor() {
    super();
    const params = this.route.snapshot.queryParamMap;
    this.ids = (params.get('selections') ?? '')
      .split(',')
      .filter((id) => /^[\da-f-]{36}$/i.test(id));
    this.selectedList.set(params.get('liste') ?? '');
    void this.run(async () => {
      const [lists, refs, sessions] = await Promise.all([
        this.api.lists(),
        this.api.references(),
        this.api.get<Summary[]>('phoning'),
      ]);
      this.lists.set(lists);
      this.refs.set(refs);
      this.sessions.set(sessions);
      const session = params.get('session');
      if (session) await this.show(await this.api.get<CrmSession>('phoning/' + session));
    });
  }

  protected choose(id: string) {
    this.selectedList.set(id);
    this.ids = [];
    this.preview.set(null);
    this.startRequest = crypto.randomUUID();
  }

  protected visibleLists() {
    const query = this.q.trim().toLowerCase();
    return this.lists().filter(
      (item) => item.id === this.selectedList() || item.name.toLowerCase().includes(query),
    );
  }

  private form() {
    return {
      ids: this.ids,
      listIds: this.selectedList() ? [this.selectedList()] : [],
      statuses: this.selectedStatuses.length
        ? this.selectedStatuses
        : this.selectedList() && !this.includeTreated
          ? [...this.statusChoices]
          : [],
      includeWithoutPhone: this.includeWithoutPhone,
    };
  }
  protected prepare() {
    return this.run(async () =>
      this.preview.set(await this.api.post<SessionPreview>('phoning/preview', this.form())),
    );
  }
  protected start(restart = false) {
    return this.run(async () => {
      const state = await this.api.post<CrmSession>('phoning', {
        ...this.form(),
        restart,
        requestId: this.startRequest,
      });
      await this.enter(state.status === 'PAUSED' ? await this.resume(state.id) : state);
    });
  }
  protected open(id: string, resume = false) {
    return this.run(async () => {
      await this.enter(
        resume ? await this.resume(id) : await this.api.get<CrmSession>('phoning/' + id),
      );
    });
  }
  private resume(id: string) {
    return this.api.post<CrmSession>('phoning/' + id + '/state', { action: 'RESUME' });
  }
  private async enter(state: CrmSession) {
    await this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { session: state.id },
      replaceUrl: true,
    });
    await this.show(state);
  }
  private async show(state: CrmSession) {
    this.state.set(state);
    this.viewed.set(null);
    this.record.set(null);
    this.choice = null;
    this.answered = 'ANSWERED';
    this.called = false;
    this.note = '';
    this.request = crypto.randomUUID();
    this.nextDue = '';
    this.confirmOpposition = false;
    this.contactOnly = false;
    this.oppositionChannel = 'ALL';
    this.overlap = false;
    if (state.current && state.status === 'ACTIVE') {
      const record = await this.api.detail(state.current.prospectId);
      this.record.set(record);
      const contacts = this.contacts();
      this.pickContact(
        contacts.find((item) => item.phone && item.status === 'ACTIVE')?.id ??
          contacts.find((item) => item.primary)?.id ??
          contacts[0]?.id ??
          '',
      );
      this.meetingTitle = 'Rendez-vous commercial';
      this.address = record.prospect.address ?? '';
      this.meetingFrom = localInput(new Date(Date.now() + 3600000));
      this.meetingMinutes = this.refs()?.appointmentMinutes ?? 30;
    }
  }

  protected change(action: string, itemId = this.state()?.current?.itemId) {
    return this.run(async () => {
      const state = this.state();
      if (!state) return;
      await this.show(
        await this.api.post<CrmSession>('phoning/' + state.id + '/state', { action, itemId }),
      );
    });
  }
  protected returnToLists() {
    return this.run(async () => {
      this.sessions.set(await this.api.get<Summary[]>('phoning'));
      const id = this.state()?.listIds[0] ?? this.selectedList();
      await this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { liste: id || undefined },
        replaceUrl: true,
      });
      if (id) this.selectedList.set(id);
      this.state.set(null);
      this.record.set(null);
      this.viewed.set(null);
      this.startRequest = crypto.randomUUID();
    });
  }
  protected history(prospect: string) {
    return this.run(async () => this.viewed.set(await this.api.detail(prospect)));
  }
  protected sessionName(state: Pick<CrmSession, 'listIds'>) {
    return state.listIds
      .map((id) => this.lists().find((list) => list.id === id)?.name)
      .filter(Boolean)
      .join(', ');
  }

  protected pickContact(id: string) {
    this.selectedContact = id;
    const contact = this.contacts().find((item) => item.id === id);
    this.phone = contact?.phone ?? '';
    this.editingPhone = !this.selectedPhone();
    this.called = false;
  }
  protected selectedPhone() {
    const contact = this.contacts().find((item) => item.id === this.selectedContact);
    return contact?.status === 'ACTIVE' ? contact.phone : null;
  }
  protected contactName() {
    const contact = this.contacts().find((item) => item.id === this.selectedContact);
    return [contact?.firstName, contact?.lastName].filter(Boolean).join(' ');
  }
  protected outcomeLabel(outcome: string) {
    const labels = this.refs()?.callLabels;
    return labels && Object.hasOwn(labels, outcome) ? labels[outcome as CallOutcome] : outcome;
  }
  protected savePhone() {
    return this.run(async () => {
      const state = this.state();
      if (!state?.current) return;
      const saved = await this.api.patch<{ id: string }>('phoning/' + state.id + '/phone', {
        itemId: state.current.itemId,
        contactId: this.selectedContact || undefined,
        phone: this.phone.trim(),
      });
      this.record.set(await this.api.detail(state.current.prospectId));
      this.pickContact(saved.id);
      this.info.set('Téléphone enregistré.');
    });
  }
  protected searchAddress(name: string | null, town: string | null) {
    return (
      'https://www.google.com/search?q=' +
      encodeURIComponent([name, town].filter(Boolean).join(' '))
    );
  }
  protected copy(siret: string) {
    return this.run(async () => {
      await navigator.clipboard.writeText(siret);
      this.info.set('SIRET copié.');
    });
  }
  protected chooseResult(value: Choice) {
    this.choice = value;
    if (value === 'CALL_BACK' && !this.nextDue)
      this.nextDue = localInput(new Date(Date.now() + 86400000));
  }
  protected canSubmit() {
    if (!this.choice || this.pending() || !this.allowed()) return false;
    if (this.choice === 'WRONG_NUMBER' && !this.called) return true;
    if (!this.selectedPhone()) return false;
    if (this.choice === 'CALL_BACK') return !!this.nextDue;
    if (this.choice === 'APPOINTMENT')
      return !!this.meetingFrom && !!this.meetingTitle.trim() && this.meetingMinutes > 0;
    return this.choice !== 'DO_NOT_CONTACT' || this.confirmOpposition;
  }
  protected submit() {
    return this.run(async () => {
      const state = this.state();
      if (!state?.current || !this.choice) return;
      const outcome = this.choice === 'RESPONSE' ? this.answered : this.choice;
      const from = outcome === 'APPOINTMENT' ? localInstant(this.meetingFrom) : undefined;
      const noCall = outcome === 'WRONG_NUMBER' && !this.called;
      const body = {
        itemId: state.current.itemId,
        requestId: this.request,
        contactId: noCall ? undefined : this.selectedContact || undefined,
        noCall,
        contactOnly: this.contactOnly,
        note: this.note,
        outcome,
        nextDue:
          this.nextDue && ['NO_ANSWER', 'CALL_BACK'].includes(outcome)
            ? localInstant(this.nextDue)
            : undefined,
        channel: outcome === 'DO_NOT_CONTACT' ? this.oppositionChannel : undefined,
        confirmOpposition: this.confirmOpposition,
        appointment: from
          ? {
              title: this.meetingTitle,
              startsAt: from,
              endsAt: new Date(Date.parse(from) + this.meetingMinutes * 60000).toISOString(),
              address: this.address,
              notes: this.note,
              acceptOverlap: this.overlap,
            }
          : undefined,
      };
      const saved = await this.api.post<{ session: CrmSession }>(
        'phoning/' + state.id + '/calls',
        body,
      );
      await this.show(saved.session);
      this.info.set('Résultat enregistré.');
    });
  }
}
