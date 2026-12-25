import { KeyValuePipe } from '@angular/common';
import { Component, computed, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type {
  CrmAppointment,
  CrmOpportunity,
  CrmPage,
  CrmReminder,
  Prospect,
} from '@prospection/shared';
import { CrmActions, localInput, localInstant, type References } from './crm-api';

type Kind = 'appointment' | 'reminder' | 'opportunity';
type RecordEdit = CrmAppointment | CrmReminder | CrmOpportunity;
const routes = { appointment: 'appointments', reminder: 'reminders', opportunity: 'opportunities' };
@Component({
  selector: 'pz-crm-editor',
  imports: [FormsModule, KeyValuePipe],
  styleUrl: './crm.scss',
  template: ` <section class="surface crm-panel">
    <h2>
      {{ entry() ? 'Modifier' : 'Créer' }}
      {{
        kind() === 'appointment'
          ? 'un rendez-vous'
          : kind() === 'reminder'
            ? 'une relance'
            : 'une opportunité'
      }}
    </h2>
    @if (issue()) {
      <p class="crm-error" role="alert">{{ issue() }}</p>
    }
    <form (ngSubmit)="save()">
      @if (!prospectId() && !entry()) {
        <div class="crm-actions">
          <label class="crm-field"
            >Rechercher un prospect<input name="lookup" type="search" [(ngModel)]="lookup"
          /></label>
          <button type="button" class="button secondary" (click)="search()">Chercher</button>
        </div>
        <label class="crm-field"
          >Prospect<select
            name="selected"
            [ngModel]="selected"
            (ngModelChange)="chooseProspect($event)"
          >
            <option value="">Choisir un prospect</option>
            @for (row of matches(); track row.id) {
              <option [value]="row.id">{{ row.name ?? row.siret }}</option>
            }
          </select></label
        >
      }
      <div class="crm-fields">
        <label
          >Intitulé ou motif<input name="title" [(ngModel)]="draft.title" maxlength="140" required
        /></label>
        @if (kind() !== 'opportunity') {
          <label
            >Précisions<input name="description" [(ngModel)]="draft.description" maxlength="1000"
          /></label>
        }
        @if (contacts().length && kind() !== 'opportunity') {
          <label
            >Contact<select name="contact" [(ngModel)]="draft.contactId">
              <option value="">Sans contact</option>
              @for (c of contacts(); track c.id) {
                <option [value]="c.id">{{ c.label }}</option>
              }
            </select></label
          >
        }
        <label
          >Responsable<select name="assignee" [(ngModel)]="draft.assigneeId">
            <option value="">Mon compte</option>
            @for (member of members(); track member.id) {
              <option [value]="member.id">{{ member.name }}</option>
            }
          </select></label
        >
        @if (kind() === 'appointment') {
          <label
            >Début<input type="datetime-local" name="from" [(ngModel)]="draft.startsAt" required
          /></label>
          <label
            >Fin facultative<input type="datetime-local" name="end" [(ngModel)]="draft.endsAt"
          /></label>
          <label
            >Type<select name="type" [(ngModel)]="draft.type">
              <option value="MEETING">Rendez-vous</option>
              <option value="VISIT">Visite</option>
            </select></label
          >
          <label>Adresse<input name="address" [(ngModel)]="draft.address" maxlength="300" /></label>
          @if (entry()) {
            <label
              >Statut<select name="status" [(ngModel)]="draft.status">
                <option value="SCHEDULED">Planifié</option>
                <option value="DONE">Réalisé</option>
                <option value="NO_SHOW">Non honoré</option>
                <option value="CANCELLED">Annulé</option>
              </select></label
            >
          }
          <label class="check"
            ><input type="checkbox" name="overlap" [(ngModel)]="acceptOverlap" /> Autoriser un
            chevauchement</label
          >
        }
        @if (kind() === 'reminder') {
          <label
            >Échéance<input type="datetime-local" name="due" [(ngModel)]="draft.dueAt" required
          /></label>
          <label
            >Type<select name="type" [(ngModel)]="draft.kind">
              <option value="TASK">Tâche commerciale</option>
              <option value="PHONE">Rappel téléphonique</option>
              <option value="EMAIL">Relance email</option>
            </select></label
          >
          <label
            >Priorité<select name="priority" [(ngModel)]="draft.priority">
              <option value="LOW">Basse</option>
              <option value="NORMAL">Normale</option>
              <option value="HIGH">Haute</option>
            </select></label
          >
          @if (entry()) {
            <label
              >Statut<select name="status" [(ngModel)]="draft.status">
                <option value="OPEN">À faire</option>
                <option value="DONE">Terminée</option>
                <option value="CANCELLED">Annulée</option>
              </select></label
            >
          }
        }
        @if (kind() === 'opportunity') {
          <label
            >Produit ou service<input name="product" [(ngModel)]="draft.product" maxlength="180"
          /></label>
          <label
            >Montant estimé (€)<input
              type="number"
              step=".01"
              min="0"
              name="estimate"
              [(ngModel)]="estimate"
          /></label>
          <label
            >Montant final (€)<input
              type="number"
              step=".01"
              min="0"
              name="amount"
              [(ngModel)]="amount"
          /></label>
          <label
            >Date estimée de signature<input
              type="date"
              name="expected"
              [(ngModel)]="draft.expectedOn"
          /></label>
          <label
            >Date réelle de signature<input type="date" name="signed" [(ngModel)]="draft.signedOn"
          /></label>
          <label
            >Étape<select name="status" [(ngModel)]="draft.status">
              @for (status of reference()?.opportunityLabels | keyvalue; track status.key) {
                <option [value]="status.key">{{ status.value }}</option>
              }
            </select></label
          >
          <label
            >Motif de perte<input name="loss" [(ngModel)]="draft.lossReason" maxlength="500"
          /></label>
        }
        @if (kind() !== 'reminder') {
          <label
            >Notes<textarea name="notes" [(ngModel)]="draft.notes" maxlength="4000"></textarea>
          </label>
        }
      </div>
      <div class="crm-actions">
        <button class="button primary" [disabled]="pending()">Enregistrer</button
        ><button class="button secondary" type="button" (click)="closed.emit()">Fermer</button>
      </div>
    </form>
  </section>`,
})
export class EventEditor extends CrmActions {
  readonly kind = input.required<Kind>();
  readonly prospectId = input<string | null>(null);
  readonly contactOptions = input<{ id: string; label: string }[]>([]);
  readonly entry = input<RecordEdit>();
  readonly address = input<string | null>(null);
  readonly openedDate = input<string | null>(null);
  readonly initialTitle = input('');
  readonly saved = output<{ id: string }>();
  readonly closed = output<void>();
  protected readonly reference = signal<References | null>(null);
  protected readonly matches = signal<Prospect[]>([]);
  protected readonly members = signal<{ id: string; name: string }[]>([]);
  private readonly inferredContacts = signal<{ id: string; label: string }[]>([]);
  protected readonly contacts = computed(() =>
    this.contactOptions().length ? this.contactOptions() : this.inferredContacts(),
  );
  protected selected = '';
  protected lookup = '';
  protected draft: Record<string, string> = {};
  protected acceptOverlap = false;
  protected estimate: number | null = null;
  protected amount: number | null = null;
  constructor() {
    super();
    effect(() => {
      const row = this.entry();
      const type = this.kind();
      const base = localInput(new Date(Date.now() + 3600000));
      const defaultDate = this.openedDate();
      const startsAt = defaultDate ? defaultDate + 'T09:00' : base;
      this.draft = {
        title: row?.title ?? this.initialTitle(),
        startsAt,
        endsAt: '',
        type: 'MEETING',
        priority: 'NORMAL',
        kind: 'TASK',
        dueAt: startsAt,
        address: this.address() ?? '',
        status: type === 'opportunity' ? 'DETECTED' : type === 'appointment' ? 'SCHEDULED' : 'OPEN',
      };
      this.estimate = null;
      this.amount = null;
      this.acceptOverlap = false;
      if (row) {
        for (const [key, value] of Object.entries(row))
          if (typeof value === 'string') this.draft[key] = value;
        if ('startsAt' in row) {
          this.draft['startsAt'] = localInput(row.startsAt);
          this.draft['endsAt'] = localInput(row.endsAt);
        }
        if ('dueAt' in row) this.draft['dueAt'] = localInput(row.dueAt);
        if ('estimate' in row) {
          this.estimate = row.estimate === null ? null : row.estimate / 100;
          this.amount = row.finalAmount === null ? null : row.finalAmount / 100;
        }
      }
    });
    effect(() => {
      const id = this.entry()?.prospectId ?? this.prospectId();
      const given = this.contactOptions();
      this.inferredContacts.set([]);
      if (id && !given.length) void this.loadProspect(id);
    });
    void this.run(async () => {
      const [ref, members] = await Promise.all([
        this.api.references(),
        this.api.get<{ id: string; name: string }[]>('responsibles'),
      ]);
      this.reference.set(ref);
      this.members.set(members);
    });
  }
  protected search() {
    return this.run(async () =>
      this.matches.set(
        (await this.api.get<CrmPage>('prospects', { q: this.lookup, size: 15 })).rows,
      ),
    );
  }
  protected chooseProspect(id: string) {
    this.selected = id;
    this.draft['contactId'] = '';
    this.draft['address'] = '';
    this.inferredContacts.set([]);
    if (id) void this.loadProspect(id);
  }
  private async loadProspect(id: string) {
    const org = this.api.org();
    try {
      const row = await this.api.detail(id);
      if (
        org !== this.api.org() ||
        id !== (this.entry()?.prospectId ?? this.prospectId() ?? this.selected)
      )
        return;
      this.inferredContacts.set(
        row.contacts.map((c) => ({
          id: c.id,
          label:
            [c.firstName, c.lastName].filter(Boolean).join(' ') || c.phone || c.email || 'Contact',
        })),
      );
      if (!this.draft['address']) this.draft['address'] = row.prospect.address ?? '';
    } catch {
      /* The save operation still validates all selected resources. */
    }
  }
  protected save() {
    return this.run(async () => {
      const row = this.entry(),
        kind = this.kind(),
        prospect = row?.prospectId ?? this.prospectId() ?? (this.selected || null);
      if (!prospect && kind !== 'reminder') throw new Error('Choisis un prospect.');
      const d = this.draft;
      const basic = {
        title: d['title'],
        assigneeId: d['assigneeId'] || undefined,
        description: d['description'] || null,
        contactId: d['contactId'] || undefined,
        status: d['status'],
      };
      const body =
        kind === 'appointment'
          ? {
              ...basic,
              startsAt: localInstant(d['startsAt']),
              endsAt: d['endsAt'] ? localInstant(d['endsAt']) : undefined,
              type: d['type'],
              address: d['address'] || null,
              notes: d['notes'] || null,
              acceptOverlap: this.acceptOverlap,
            }
          : kind === 'reminder'
            ? {
                ...basic,
                dueAt: localInstant(d['dueAt']),
                kind: d['kind'],
                priority: d['priority'],
              }
            : {
                title: d['title'],
                assigneeId: basic.assigneeId,
                product: d['product'] || null,
                status: d['status'],
                expectedOn: d['expectedOn'] || null,
                signedOn: d['signedOn'] || null,
                estimate: this.estimate === null ? undefined : Math.round(this.estimate * 100),
                finalAmount: this.amount === null ? undefined : Math.round(this.amount * 100),
                lossReason: d['lossReason'] || null,
                notes: d['notes'] || null,
              };
      const path = prospect ? 'prospects/' + prospect + '/' + routes[kind] : 'tasks';
      const saved = row
        ? await this.api.patch<{ id: string }>(path + '/' + row.id, body)
        : await this.api.post<{ id: string }>(path, body);
      this.saved.emit(saved);
    });
  }
}
