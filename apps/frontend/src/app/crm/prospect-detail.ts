import { DatePipe, KeyValuePipe, CurrencyPipe } from '@angular/common';
import { BillingApi } from '../billing/billing-api';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type {
  CrmAppointment,
  CrmContact,
  CrmList,
  CrmOpportunity,
  CrmReminder,
  ProspectStatus,
} from '@prospection/shared';
import {
  CrmActions,
  type CrmRecord,
  type References,
  localInput,
  localInstant,
  priorityLabels,
  channelLabels,
} from './crm-api';
import { EventEditor } from './event-editor';

@Component({
  selector: 'pz-prospect-detail',
  imports: [DatePipe, KeyValuePipe, CurrencyPipe, FormsModule, RouterLink, EventEditor],
  styleUrl: './crm.scss',
  templateUrl: './prospect-detail.html',
})
export class ProspectDetail extends CrmActions {
  protected readonly billing = inject(BillingApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly record = signal<CrmRecord | null>(null);
  protected readonly reference = signal<References | null>(null);
  protected readonly lists = signal<CrmList[]>([]);
  protected readonly editor = signal<'appointment' | 'reminder' | 'opportunity' | null>(null);
  protected readonly entry = signal<CrmAppointment | CrmReminder | CrmOpportunity | undefined>(
    undefined,
  );
  protected readonly editorTitle = signal('');
  protected readonly members = signal<{ id: string; name: string }[]>([]);
  protected readonly contacts = computed(
    () =>
      this.record()?.contacts.map((c) => ({
        id: c.id,
        label:
          [c.firstName, c.lastName].filter(Boolean).join(' ') || c.phone || c.email || 'Contact',
      })) ?? [],
  );
  protected readonly channels = channelLabels;
  protected readonly priorities = priorityLabels;
  protected status: ProspectStatus = 'NEW';
  protected priority = 'NORMAL';
  protected responsible = '';
  protected next = '';
  protected list = '';
  protected noteText = '';
  protected noteId = '';
  protected contactId = '';
  protected contactOpen = false;
  protected contact = this.emptyContact();
  protected suppressionContact = '';
  protected channel = 'ALL';
  protected reason = '';
  constructor() {
    super();
    void this.run(async () => {
      const [ref, lists, members] = await Promise.all([
        this.api.references(),
        this.api.lists(),
        this.api.get<{ id: string; name: string }[]>('responsibles'),
      ]);
      this.reference.set(ref);
      this.lists.set(lists);
      this.members.set(members);
      await this.load();
    });
  }
  private async load() {
    const row = await this.api.detail(this.id);
    this.record.set(row);
    this.status = row.prospect.status;
    this.priority = row.prospect.priority;
    this.responsible = row.prospect.assigneeId ?? '';
    this.next = row.prospect.nextAction ? localInput(row.prospect.nextAction) : '';
  }
  protected update() {
    return this.run(async () => {
      await this.api.patch('prospects/' + this.id, {
        status: this.status === 'DO_NOT_CONTACT' ? undefined : this.status,
        priority: this.priority,
        assigneeId: this.api.canAssign() ? this.responsible || null : undefined,
        nextAction: this.next ? localInstant(this.next) : null,
      });
      await this.load();
      this.info.set('Prospect mis à jour.');
    });
  }
  protected membership(action: 'ADD' | 'REMOVE', list: string) {
    return this.run(async () => {
      await this.api.post('prospects/batch', { ids: [this.id], action, listId: list });
      await this.load();
    });
  }
  private emptyContact() {
    return {
      firstName: '',
      lastName: '',
      jobTitle: '',
      phone: '',
      email: '',
      primary: false,
      source: '',
      verifiedOn: '',
      status: 'ACTIVE',
    };
  }
  protected openContact(row?: CrmContact) {
    this.contactId = row?.id ?? '';
    this.contactOpen = true;
    this.contact = row
      ? {
          firstName: row.firstName ?? '',
          lastName: row.lastName ?? '',
          jobTitle: row.jobTitle ?? '',
          phone: row.phone ?? '',
          email: row.email ?? '',
          primary: row.primary,
          source: row.source,
          verifiedOn: row.verifiedOn ?? '',
          status: row.status,
        }
      : this.emptyContact();
  }
  protected saveContact() {
    return this.run(async () => {
      const input = {
        ...this.contact,
        phone: this.contact.phone || null,
        email: this.contact.email || null,
        verifiedOn: this.contact.verifiedOn || null,
      };
      const base = 'prospects/' + this.id + '/contacts';
      if (this.contactId) await this.api.patch(base + '/' + this.contactId, input);
      else await this.api.post(base, input);
      this.contactOpen = false;
      await this.load();
    });
  }
  protected saveNote() {
    return this.run(async () => {
      const path = 'prospects/' + this.id + '/notes';
      if (this.noteId) await this.api.patch(path + '/' + this.noteId, { content: this.noteText });
      else await this.api.post(path, { content: this.noteText });
      this.noteId = '';
      this.noteText = '';
      await this.load();
    });
  }
  protected removeNote(id: string) {
    if (!window.confirm('Supprimer cette note ?')) return;
    return this.run(async () => {
      await this.api.delete('prospects/' + this.id + '/notes/' + id);
      await this.load();
    });
  }
  protected editEvent(
    type: 'appointment' | 'reminder' | 'opportunity',
    row?: CrmAppointment | CrmReminder | CrmOpportunity,
    title = '',
  ) {
    this.entry.set(row);
    this.editorTitle.set(title);
    this.editor.set(type);
  }
  protected eventSaved() {
    this.editor.set(null);
    this.entry.set(undefined);
    return this.run(() => this.load());
  }
  protected oppose() {
    if (!window.confirm('Enregistrer cette opposition à la prospection ?')) return;
    return this.run(async () => {
      await this.api.post('prospects/' + this.id + '/suppression', {
        channel: this.channel,
        contactId: this.suppressionContact || undefined,
        reason: this.reason,
      });
      this.reason = '';
      await this.load();
    });
  }
  protected correct(id: string) {
    const reason = window.prompt('Motif de la correction auditée');
    if (!reason) return;
    return this.run(async () => {
      await this.api.post('prospects/' + this.id + '/suppression/' + id + '/correct', { reason });
      await this.load();
    });
  }
  protected erase() {
    const reason = window.prompt(
      'Les données commerciales seront supprimées. Les oppositions seront conservées. Indique le motif.',
    );
    if (!reason) return;
    return this.run(async () => {
      await this.api.post('prospects/' + this.id + '/erase', { reason });
      await this.router.navigate(['/app/prospects']);
    });
  }
  protected async copy(value: string) {
    await this.run(async () => {
      await navigator.clipboard.writeText(value);
      this.info.set('Coordonnée copiée.');
    });
  }
  protected location(address: string, destination: 'waze' | 'maps') {
    return (
      (destination === 'waze'
        ? 'https://www.waze.com/ul?navigate=yes&q='
        : 'https://www.google.com/maps/search/?api=1&query=') + encodeURIComponent(address)
    );
  }
}
