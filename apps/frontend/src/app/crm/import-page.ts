import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type {
  CrmImportJob,
  CrmList,
  ImportAnalysis,
  ImportField,
  ImportIssue,
} from '@prospection/shared';
import { CrmActions } from './crm-api';

const columns: Record<ImportField, string> = {
  name: 'Nom de l’entreprise',
  siret: 'SIRET',
  siren: 'SIREN',
  address: 'Adresse',
  town: 'Ville',
  postcode: 'Code postal',
  officer: 'Dirigeant',
  contact: 'Contact',
  phone: 'Téléphone',
  email: 'E-mail',
  note: 'Notes',
  status: 'Statut commercial',
};
type Destination = 'NEW' | 'EXISTING' | 'NONE';

@Component({
  selector: 'pz-crm-import',
  imports: [FormsModule, RouterLink],
  styleUrl: './crm.scss',
  templateUrl: './import-page.html',
})
export class ImportPage extends CrmActions {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly fields = Object.entries(columns) as [ImportField, string][];
  protected readonly lists = signal<CrmList[]>([]);
  protected readonly analysis = signal<ImportAnalysis | null>(null);
  protected readonly job = signal<CrmImportJob | null>(null);
  protected readonly running = computed(() =>
    ['QUEUED', 'RUNNING'].includes(this.job()?.status ?? ''),
  );
  protected readonly problems = computed(
    () => this.job()?.issues.filter((issue) => !issue.excluded && !issue.ignored) ?? [],
  );
  protected readonly progress = computed(() => {
    const job = this.job();
    return job?.total ? Math.floor((job.processed * 100) / job.total) : 0;
  });
  protected readonly filename = signal('');
  protected readonly review = signal<ImportIssue | null>(null);
  protected destination: Destination = 'NEW';
  protected listId = '';
  protected listName = '';
  protected problemPage = 0;
  protected editing: ImportIssue['values'] = {};
  private mapping: Record<string, number> = {};
  private file: { name: string; file: string } | null = null;
  private request = crypto.randomUUID();
  private alive = true;
  private polling = false;
  private timer?: ReturnType<typeof setTimeout>;
  private initializedOrg?: string;

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => {
      this.alive = false;
      clearTimeout(this.timer);
    });
    effect(() => {
      const org = this.api.org();
      if (!org || !this.api.canManage() || org === this.initializedOrg) return;
      this.initializedOrg = org;
      void this.load(org);
    });
  }

  private load(org: string) {
    return this.run(async () => {
      const id = this.route.snapshot.queryParamMap.get('import');
      const [lists, job] = await Promise.all([
        this.api.lists(),
        this.api.get<CrmImportJob | null>(id ? 'import/jobs/' + id : 'import/jobs/latest'),
      ]);
      if (!this.alive || this.api.org() !== org) return;
      this.lists.set(lists);
      this.job.set(job);
      this.poll();
    });
  }

  protected upload(event: Event) {
    const element = event.target as HTMLInputElement;
    const file = element.files?.[0];
    element.value = '';
    if (file) void this.accept(file);
  }
  protected drop(event: DragEvent) {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file && this.api.canManage() && !this.running()) void this.accept(file);
  }
  private accept(file: File) {
    return this.run(async () => {
      this.reset();
      if (file.size > 2_000_000) throw new Error('Choisis un fichier de 2 Mo maximum.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Lecture impossible.'));
        reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
        reader.readAsDataURL(file);
      });
      this.file = { name: file.name, file: base64 };
      this.filename.set(file.name);
      const base =
        file.name
          .replace(/\.[^.]+$/, '')
          .trim()
          .slice(0, 100) || 'Prospects importés';
      const names = new Set(this.lists().map((list) => list.name.toLowerCase()));
      let name = base;
      for (let i = 2; names.has(name.toLowerCase()); i++) {
        const suffix = ' (' + i + ')';
        name = base.slice(0, 100 - suffix.length) + suffix;
      }
      this.listName = name;
      await this.analyze();
    });
  }
  private async analyze() {
    if (!this.file) return;
    this.analysis.set(
      await this.api.post<ImportAnalysis>('import/analyze', {
        ...this.file,
        mapping: this.mapping,
      }),
    );
  }
  protected mapField(field: ImportField, value: number) {
    this.mapping[field] = value;
    return this.run(() => this.analyze());
  }
  protected start() {
    return this.run(async () => {
      if (!this.file || !this.analysis()) return;
      const job = await this.api.post<CrmImportJob>('import/jobs', {
        ...this.file,
        mapping: this.mapping,
        destination: this.destination,
        listName: this.destination === 'NEW' ? this.listName.trim() : undefined,
        listId: this.destination === 'EXISTING' ? this.listId : undefined,
        requestId: this.request,
      });
      this.job.set(job);
      this.file = null;
      this.analysis.set(null);
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { import: job.id },
        replaceUrl: true,
      });
      this.poll();
    });
  }
  private poll() {
    if (!this.alive || !this.running() || this.polling) return;
    const job = this.job();
    const org = this.api.org();
    this.polling = true;
    this.timer = setTimeout(async () => {
      try {
        const fresh = await this.api.get<CrmImportJob>('import/jobs/' + job?.id);
        if (this.alive && this.api.org() === org) {
          this.job.set(fresh);
          this.issue.set('');
        }
      } catch {
        if (this.alive && this.api.org() === org)
          this.issue.set('Actualisation momentanément indisponible. Nouvelle tentative en cours.');
      } finally {
        this.polling = false;
        if (this.api.org() === org) this.poll();
      }
    }, 850);
  }
  protected reset() {
    this.job.set(null);
    this.analysis.set(null);
    this.filename.set('');
    this.review.set(null);
    this.problemPage = 0;
    this.file = null;
    this.mapping = {};
    this.destination = 'NEW';
    this.listId = '';
    this.request = crypto.randomUUID();
    if (this.route.snapshot.queryParamMap.has('import'))
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }
  protected inspect(issue: ImportIssue) {
    this.review.set(issue);
    this.editing = { ...issue.values };
  }
  protected correct() {
    return this.run(async () => {
      const job = this.job();
      const row = this.review();
      if (!job || !row) return;
      const { siret, contact, phone, email, note, status } = this.editing;
      const updated = await this.api.post<CrmImportJob>('import/jobs/' + job.id + '/correct', {
        line: row.line,
        siret: siret?.replace(/\s/g, ''),
        contact,
        phone,
        email,
        note,
        status,
      });
      this.job.set(updated);
      this.review.set(null);
      this.problemPage = 0;
    });
  }
  protected ignore(lines?: number[]) {
    return this.run(async () => {
      const job = this.job();
      if (!job) return;
      this.job.set(
        await this.api.post<CrmImportJob>('import/jobs/' + job.id + '/dismiss', { lines }),
      );
      this.review.set(null);
      this.problemPage = 0;
    });
  }
  protected resume() {
    return this.run(async () => {
      const current = this.job();
      if (!current) return;
      this.job.set(await this.api.post<CrmImportJob>('import/jobs/' + current.id + '/resume'));
      this.poll();
    });
  }
  protected download(job: CrmImportJob) {
    const cell = (value: string) => {
      const safe = /^[\t\r\n]|^\s*[=+\-@＝＋－＠]/u.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const rows = [
      ['Ligne', 'Entreprise', 'SIRET', 'Motif'],
      ...job.issues.map((row) => [
        String(row.line),
        row.values.name ?? '',
        row.values.siret ?? '',
        row.ignored ? 'Ignorée. ' + row.reason : row.reason,
      ]),
    ];
    const file = new Blob(['\uFEFF', rows.map((row) => row.map(cell).join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lignes-non-importees.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}
