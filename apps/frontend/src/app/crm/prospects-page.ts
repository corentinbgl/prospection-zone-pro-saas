import { DatePipe, KeyValuePipe } from '@angular/common';
import { CdkDrag, CdkDropList, CdkDropListGroup, type CdkDragDrop } from '@angular/cdk/drag-drop';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { CrmDashboard, CrmList, CrmPage, Prospect, ProspectStatus } from '@prospection/shared';
import { CrmActions, type References, priorityLabels } from './crm-api';
import { BillingApi } from '../billing/billing-api';

@Component({
  selector: 'pz-crm-prospects',
  imports: [
    DatePipe,
    KeyValuePipe,
    FormsModule,
    RouterLink,
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
  ],
  styleUrl: './crm.scss',
  templateUrl: './prospects-page.html',
})
export class ProspectsPage extends CrmActions {
  protected readonly billing = inject(BillingApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly reference = signal<References | null>(null);
  protected readonly result = signal<CrmPage | null>(null);
  protected readonly lists = signal<CrmList[]>([]);
  protected readonly overview = signal<CrmDashboard | null>(null);
  protected readonly columns = signal<Record<string, CrmPage>>({});
  protected readonly selected = signal<string[]>([]);
  protected readonly priorities = priorityLabels;
  protected readonly priorityKeys = ['LOW', 'NORMAL', 'HIGH'] as const;
  protected mode: 'table' | 'pipeline' = 'table';
  protected filters: Record<string, string> = {};
  protected page = 1;
  protected targetStatus = 'TO_CONTACT';
  protected listId = '';
  protected advanced = false;
  protected includeNotes = false;

  constructor() {
    super();
    const list = this.route.snapshot.queryParamMap.get('liste');
    if (list) this.filters['listId'] = list;
    void this.run(async () => {
      const [reference, lists, overview] = await Promise.all([
        this.api.references(),
        this.api.lists(),
        this.api.get<CrmDashboard>('dashboard'),
      ]);
      this.reference.set(reference);
      this.lists.set(lists);
      this.overview.set(overview);
      await this.load();
    });
  }
  protected params() {
    return Object.fromEntries(Object.entries(this.filters).filter(([, v]) => v));
  }
  private async load() {
    this.result.set(
      await this.api.get<CrmPage>('prospects', { ...this.params(), page: this.page }),
    );
    if (this.mode === 'pipeline') {
      const entries = await Promise.all(
        (this.reference()?.pipeline ?? []).map(
          async (status) =>
            [
              status,
              await this.api.get<CrmPage>('prospects', {
                ...this.params(),
                status,
                pipeline: 'true',
                archived: 'false',
                size: 10,
              }),
            ] as const,
        ),
      );
      this.columns.set(Object.fromEntries(entries));
    }
  }
  protected apply() {
    this.page = 1;
    this.selected.set([]);
    void this.run(() => this.load());
  }
  protected goto(page: number) {
    this.page = page;
    void this.run(() => this.load());
  }
  protected view(mode: 'table' | 'pipeline') {
    this.mode = mode;
    this.apply();
  }
  protected toggle(id: string, enabled: boolean) {
    this.selected.update((rows) =>
      enabled ? [...new Set([...rows, id])] : rows.filter((value) => value !== id),
    );
  }
  protected togglePage(enabled: boolean) {
    for (const row of this.result()?.rows ?? []) this.toggle(row.id, enabled);
  }
  protected async bulk(action: string) {
    await this.run(async () => {
      const result = await this.api.post<{ count: number }>('prospects/batch', {
        ids: this.selected(),
        action,
        status: this.targetStatus,
        listId: this.listId || undefined,
      });
      this.info.set(result.count + ' prospects traités.');
      this.selected.set([]);
      await this.load();
    });
  }
  protected async stage(event: CdkDragDrop<Prospect[]>, status: ProspectStatus) {
    const row = event.item.data as Prospect;
    if (event.previousContainer === event.container) return;
    await this.move(row, status);
  }
  protected async move(row: Prospect, status: ProspectStatus) {
    await this.run(async () => {
      await this.api.patch('prospects/' + row.id, { status });
      await this.load();
    });
  }
  protected async more(status: ProspectStatus) {
    const existing = this.columns()[status];
    if (!existing) return;
    await this.run(async () => {
      const next = await this.api.get<CrmPage>('prospects', {
        ...this.params(),
        status,
        pipeline: 'true',
        archived: 'false',
        size: 10,
        page: existing.page + 1,
      });
      this.columns.update((value) => ({
        ...value,
        [status]: { ...next, rows: [...existing.rows, ...next.rows] },
      }));
    });
  }
  protected export(format: 'xlsx' | 'csv') {
    return this.run(() =>
      this.api.file(format, {
        ids: this.selected(),
        listId: this.filters['listId'] || undefined,
        advanced: this.advanced,
        notes: this.includeNotes,
      }),
    );
  }
  protected phone() {
    void this.router.navigate(['/app/phoning'], {
      queryParams: { selections: this.selected().join(',') },
    });
  }
}
