import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type {
  AddressSuggestion,
  BusinessResult,
  Commune,
  GeoPoint,
  SearchCriteria,
  SearchJob,
  SearchMode,
  SearchPage,
  SearchReferences,
} from '@prospection/shared';
import { firstValueFrom, timer } from 'rxjs';
import { AuthService } from '../auth.service';
import { BillingApi } from '../billing/billing-api';
import { BusinessMap } from './business-map';
import { SearchCrm } from '../crm/search-crm';
import {
  type AdvancedColumn,
  advancedColumns,
  officerLabel,
  type ResultFilters,
  type SearchAction,
  SearchApi,
  searchError,
  workforceLabel,
} from './search-api';

const running = ['QUEUED', 'RUNNING', 'RATE_LIMITED'];
const defaults = (mode: SearchMode): SearchCriteria => ({
  mode,
  activeCompanies: true,
  openEstablishments: true,
  workforce: 'all',
  establishmentKind: 'all',
  radiusKm: 5,
});
const criteriaLabels: Record<string, string> = {
  query: 'Entreprise',
  communes: 'Codes INSEE',
  department: 'Département',
  section: 'Secteur',
  naf: 'NAF',
  workforce: 'Effectif',
  legalForm: 'Forme juridique',
  activeCompanies: 'Unités légales actives',
  openEstablishments: 'Établissements ouverts',
  establishmentKind: 'Type',
  companyFrom: 'Entreprise créée à partir du',
  companyTo: 'Entreprise créée jusqu’au',
  establishmentFrom: 'Établissement créé à partir du',
  establishmentTo: 'Établissement créé jusqu’au',
  radiusKm: 'Rayon (km)',
  center: 'Centre latitude et longitude',
  polygon: 'Sommets',
};

@Component({
  selector: 'pz-business-search',
  imports: [
    FormsModule,
    DatePipe,
    DecimalPipe,
    NgTemplateOutlet,
    RouterLink,
    BusinessMap,
    SearchCrm,
  ],
  templateUrl: './search-page.html',
  styleUrl: './search-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BusinessSearchPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(SearchApi);
  private readonly auth = inject(AuthService);
  protected readonly billing = inject(BillingApi);
  private readonly destroy = inject(DestroyRef);
  protected readonly mapFirst = this.route.snapshot.data['map'] === true;
  protected draft = defaults(
    this.mapFirst ? 'radius' : this.billing.permits('ADVANCED_SEARCH') ? 'company' : 'communes',
  );
  protected readonly activeOrg = this.auth.current;
  protected readonly modes = [
    { value: 'company', label: 'Entreprise ou identifiant' },
    { value: 'communes', label: 'Communes' },
    { value: 'department', label: 'Département' },
    { value: 'radius', label: 'Rayon' },
    { value: 'polygon', label: 'Polygone' },
  ];
  protected readonly statuses: Record<SearchJob['status'], string> = {
    QUEUED: 'En attente',
    RUNNING: 'En cours',
    RATE_LIMITED: 'Ralentissement du fournisseur',
    PAUSED: 'En pause',
    COMPLETED: 'Terminée',
    PARTIAL: 'Résultats partiels',
    CANCELLED: 'Annulée',
    FAILED: 'Échec',
  };
  protected readonly job = signal<SearchJob | null>(null);
  protected readonly history = signal<SearchJob[]>([]);
  protected readonly references = signal<SearchReferences | null>(null);
  protected readonly results = signal<SearchPage | null>(null);
  protected readonly issue = signal('');
  protected readonly lookupIssue = signal('');
  protected readonly notice = signal('');
  protected readonly submitting = signal(false);
  protected readonly changing = signal(false);
  protected readonly exporting = signal(false);
  protected readonly suggestions = signal<Commune[]>([]);
  protected readonly addressSuggestions = signal<AddressSuggestion[]>([]);
  protected readonly focus = signal<string | null>(null);
  protected communes: Commune[] = [];
  protected communeText = '';
  protected addressText = '';
  protected nafText = '';
  protected pageNumber = 1;
  protected filters: ResultFilters = { q: '', recent: 'false', sort: 'name', direction: 'asc' };
  protected readonly selected = signal(new Set<string>());
  protected readonly allFiltered = signal(false);
  protected readonly columns = advancedColumns;
  protected readonly enabled = signal(new Set<AdvancedColumn>());
  protected readonly workforceLabel = workforceLabel;
  protected readonly officerLabel = officerLabel;
  private organization?: string;
  private original = this.route.snapshot.queryParamMap.get('recherche');
  private run = 0;
  private resultVersion = 0;
  private lookupVersion = 0;
  private polling = false;
  private lookupTimer?: ReturnType<typeof setTimeout>;
  private filterTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.destroy.onDestroy(() => {
      clearTimeout(this.lookupTimer);
      clearTimeout(this.filterTimer);
      this.organization = undefined;
      this.run++;
    });
    effect(() => {
      const org = this.activeOrg()?.activeOrganization?.id;
      if (org === this.organization) return;
      this.organization = org;
      this.run++;
      this.lookupVersion++;
      this.draft = defaults(
        this.mapFirst ? 'radius' : this.billing.permits('ADVANCED_SEARCH') ? 'company' : 'communes',
      );
      this.communeText = '';
      this.communes = [];
      this.addressText = '';
      this.nafText = '';
      this.suggestions.set([]);
      this.addressSuggestions.set([]);
      this.job.set(null);
      this.results.set(null);
      this.history.set([]);
      this.issue.set('');
      this.notice.set('');
      this.submitting.set(false);
      this.changing.set(false);
      this.exporting.set(false);
      this.clearSelection();
      if (!org) return;
      void this.refreshHistory();
      const id = this.original;
      this.original = null;
      if (id && /^[0-9a-f-]{36}$/i.test(id)) void this.open(id);
      else if (this.route.snapshot.queryParamMap.has('recherche')) this.recordUrl(null);
      this.api
        .references()
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (value) => this.references.set(value),
          error: () => this.issue.set('Les référentiels sont temporairement indisponibles.'),
        });
    });
    timer(1000, 1500)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        const job = this.job();
        if (job && this.isRunning(job) && !this.polling) void this.poll(job);
      });
  }

  protected isRunning(job: SearchJob) {
    return running.includes(job.status);
  }

  protected providerState(job: SearchJob) {
    if (job.status === 'RATE_LIMITED') return 'Débit réduit';
    if (job.error) return 'Incident signalé';
    if (job.status === 'RUNNING') return 'Interrogation en cours';
    if (job.cacheHits && job.cacheHits === job.pagesFetched) return 'Pages servies depuis le cache';
    return job.pagesFetched ? 'Dernière réponse reçue' : 'Aucun appel enregistré';
  }

  protected modeChanged(mode: SearchMode) {
    if (mode !== 'communes' && !this.billing.permits('ADVANCED_SEARCH')) return;
    this.lookupVersion++;
    this.suggestions.set([]);
    this.addressSuggestions.set([]);
    this.draft = { ...this.draft, mode };
    this.issue.set('');
  }

  protected lookup(value: string, type: 'commune' | 'address') {
    const version = ++this.lookupVersion;
    clearTimeout(this.lookupTimer);
    this.lookupIssue.set('');
    const target = type === 'commune' ? this.suggestions : this.addressSuggestions;
    target.set([]);
    if (value.trim().length < (type === 'commune' ? 2 : 4)) return;
    this.lookupTimer = setTimeout(async () => {
      try {
        if (type === 'commune') {
          const values = await firstValueFrom(this.api.communes(value));
          if (version === this.lookupVersion) this.suggestions.set(values);
        } else {
          const values = await firstValueFrom(this.api.addresses(value));
          if (version === this.lookupVersion) this.addressSuggestions.set(values);
        }
      } catch (error) {
        if (version === this.lookupVersion)
          this.lookupIssue.set(searchError(error, 'Autocomplétion indisponible.'));
      }
    }, 300);
  }

  protected addCommune(commune: Commune) {
    if (!this.billing.permits('ADVANCED_SEARCH')) this.communes = [];
    if (!this.communes.some((item) => item.code === commune.code) && this.communes.length < 12) {
      this.communes = [...this.communes, commune];
    }
    this.communeText = '';
    this.suggestions.set([]);
  }
  protected deleteCommune(id: string) {
    this.communes = this.communes.filter((c) => c.code !== id);
  }
  protected addNaf(select: HTMLSelectElement) {
    const values = this.nafText
      .toUpperCase()
      .split(/[,;\s]+/)
      .filter(Boolean);
    if (select.value && values.length < 12 && !values.includes(select.value))
      this.nafText = [...values, select.value].join(', ');
    select.value = '';
  }
  protected chooseAddress(value: AddressSuggestion) {
    this.addressText = value.label;
    this.draft = { ...this.draft, center: { lat: value.lat, lon: value.lon } };
    this.addressSuggestions.set([]);
  }
  protected choosePoint(point: GeoPoint) {
    if (this.draft.mode === 'radius') {
      this.addressText = '';
      this.draft = { ...this.draft, center: point };
    }
    if (this.draft.mode === 'polygon' && (this.draft.polygon?.length ?? 0) < 40) {
      this.draft = { ...this.draft, polygon: [...(this.draft.polygon ?? []), point] };
    }
  }
  protected moveVertex({ index, point }: { index: number; point: GeoPoint }) {
    this.draft = {
      ...this.draft,
      polygon: this.draft.polygon?.map((v, i) => (i === index ? point : v)),
    };
  }
  protected removeVertex(all = false) {
    this.draft = { ...this.draft, polygon: all ? undefined : this.draft.polygon?.slice(0, -1) };
  }

  protected async start() {
    if (this.submitting() || !this.organization) return;
    this.issue.set('');
    this.notice.set('');
    const criteria: SearchCriteria = {
      ...this.draft,
      query: this.draft.mode === 'company' ? this.draft.query?.trim() : undefined,
      department: this.draft.department || undefined,
      communes: this.communes.length ? this.communes.map((c) => c.code) : undefined,
      center: this.draft.mode === 'radius' ? this.draft.center : undefined,
      radiusKm: this.draft.mode === 'radius' ? this.draft.radiusKm : undefined,
      polygon: this.draft.mode === 'polygon' ? this.draft.polygon : undefined,
      naf: this.nafText
        ? [
            ...new Set(
              this.nafText
                .toUpperCase()
                .split(/[,;\s]+/)
                .filter(Boolean)
                .map((code) => code.replace(/^(\d{2})(\d{2}[A-Z])$/, '$1.$2')),
            ),
          ]
        : undefined,
      section: this.draft.section || undefined,
      legalForm: this.draft.legalForm || undefined,
      companyFrom: this.draft.companyFrom || undefined,
      companyTo: this.draft.companyTo || undefined,
      establishmentFrom: this.draft.establishmentFrom || undefined,
      establishmentTo: this.draft.establishmentTo || undefined,
    };
    if (
      (criteria.mode === 'company' && !criteria.query) ||
      (criteria.mode === 'communes' && !criteria.communes?.length) ||
      (criteria.mode === 'department' && !criteria.department) ||
      (criteria.mode === 'radius' && !criteria.center) ||
      (criteria.mode === 'polygon' && (criteria.polygon?.length ?? 0) < 3)
    ) {
      this.issue.set('Renseignez le lieu ou le nom demandé pour ce mode de recherche.');
      return;
    }
    const org = this.organization;
    this.submitting.set(true);
    try {
      const job = await firstValueFrom(this.api.start(criteria));
      if (this.organization === org) {
        this.show(job);
        void this.refreshHistory();
      }
    } catch (error) {
      if (this.organization === org)
        this.issue.set(searchError(error, 'La recherche n’a pas pu être lancée.'));
    } finally {
      if (this.organization === org) this.submitting.set(false);
    }
  }

  private show(job: SearchJob) {
    this.run++;
    this.job.set(job);
    this.results.set(null);
    this.pageNumber = 1;
    this.filters = { q: '', recent: 'false', sort: 'name', direction: 'asc' };
    this.focus.set(null);
    this.clearSelection();
    this.recordUrl(job.id);
    void this.loadResults();
  }

  private recordUrl(id: string | null) {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { recherche: id },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
  protected async open(id: string) {
    const version = ++this.run;
    try {
      const job = await firstValueFrom(this.api.job(id));
      if (version === this.run) {
        this.issue.set('');
        this.show(job);
      }
    } catch (error) {
      if (version === this.run)
        this.issue.set(searchError(error, 'Impossible de retrouver cette recherche.'));
    }
  }
  private async refreshHistory() {
    const org = this.organization;
    try {
      const values = await firstValueFrom(this.api.history());
      if (org === this.organization) this.history.set(values);
    } catch (error) {
      if (org === this.organization) this.issue.set(searchError(error, 'Historique indisponible.'));
    }
  }
  private lastProgressRefresh = 0;

  private async poll(previous: SearchJob) {
    const version = this.run;
    this.polling = true;
    try {
      const job = await firstValueFrom(this.api.job(previous.id));
      if (version !== this.run) return;
      this.job.set(job);
      // Les longues recherches doivent respecter le quota de consultation des résultats.
      const sectorRefresh = job.strategyVersion === 3 && this.isRunning(job);
      if (sectorRefresh && Date.now() - this.lastProgressRefresh >= 20_000) {
        this.lastProgressRefresh = Date.now();
        void this.loadResults();
      } else if (
        !sectorRefresh &&
        (job.pagesFetched !== previous.pagesFetched ||
          job.status !== previous.status ||
          job.establishments !== previous.establishments)
      ) {
        void this.loadResults();
      }
      if (!this.isRunning(job)) void this.refreshHistory();
    } catch (error) {
      if (version === this.run)
        this.issue.set(searchError(error, 'Avancement temporairement indisponible.'));
    } finally {
      this.polling = false;
    }
  }

  protected async change(action: SearchAction) {
    const current = this.job();
    if (!current || this.changing()) return;
    const version = ++this.run;
    this.changing.set(true);
    try {
      const job = await firstValueFrom(this.api.action(current.id, action));
      if (version === this.run) {
        this.job.set(job);
        void this.refreshHistory();
      }
    } catch (error) {
      if (version === this.run) this.issue.set(searchError(error, 'Action indisponible.'));
    } finally {
      this.changing.set(false);
    }
  }

  protected refreshFiltered(delayed = false, reset = true) {
    this.pageNumber = 1;
    if (reset) this.clearSelection();
    clearTimeout(this.filterTimer);
    this.resultVersion++;
    if (delayed) this.filterTimer = setTimeout(() => void this.loadResults(), 300);
    else void this.loadResults();
  }

  protected async refreshData() {
    const current = this.job();
    const org = this.organization;
    if (!current || !org || this.changing()) return;
    const version = this.run;
    this.changing.set(true);
    this.issue.set('');
    try {
      const job = await firstValueFrom(this.api.refresh(current.id));
      if (org === this.organization && version === this.run) {
        this.show(job);
        void this.refreshHistory();
      }
    } catch (error) {
      if (org === this.organization && version === this.run) {
        this.issue.set(
          searchError(error, 'Impossible d’actualiser les données de cette recherche.'),
        );
      }
    } finally {
      if (org === this.organization) this.changing.set(false);
    }
  }
  protected goToPage(page: number) {
    this.pageNumber = page;
    void this.loadResults();
  }

  private async loadResults() {
    const current = this.job();
    if (!current) return;
    const version = this.run;
    const request = ++this.resultVersion;
    try {
      const values = await firstValueFrom(
        this.api.results(current.id, this.pageNumber, this.filters),
      );
      if (version !== this.run || request !== this.resultVersion) return;
      const last = Math.max(1, Math.ceil(values.total / values.pageSize));
      if (this.pageNumber > last) {
        this.goToPage(last);
        return;
      }
      this.results.set(values);
    } catch (error) {
      if (version === this.run && request === this.resultVersion)
        this.issue.set(searchError(error, 'Résultats temporairement indisponibles.'));
    }
  }

  protected criteriaSummary(job: SearchJob) {
    return Object.entries(job.criteria).flatMap(([key, value]) => {
      if (key === 'mode' || value === undefined || value === null || !criteriaLabels[key])
        return [];
      const shown =
        typeof value === 'boolean'
          ? value
            ? 'Oui'
            : 'Non'
          : key === 'polygon' && Array.isArray(value)
            ? String(value.length)
            : key === 'center'
              ? [job.criteria.center?.lat, job.criteria.center?.lon].join(', ')
              : key === 'workforce'
                ? (this.references()?.workforce.find((w) => w.code === value)?.label ??
                  String(value))
                : String(value);
      return [{ label: criteriaLabels[key], value: shown }];
    });
  }
  protected elapsed(job: SearchJob) {
    const seconds = Math.max(
      0,
      Math.floor(
        ((job.finishedAt ? Date.parse(job.finishedAt) : Date.now()) - Date.parse(job.createdAt)) /
          1000,
      ),
    );
    return Math.floor(seconds / 60) + ' min ' + (seconds % 60) + ' s';
  }
  protected modeLabel(mode: SearchMode) {
    return this.modes.find((m) => m.value === mode)?.label ?? mode;
  }
  protected clearSelection() {
    this.selected.set(new Set());
    this.allFiltered.set(false);
  }
  protected chooseAll() {
    this.selected.set(new Set());
    this.allFiltered.set(true);
  }
  protected toggle(row: BusinessResult, enabled: boolean) {
    this.modifySelection([row], enabled);
  }

  protected crmSelection() {
    return [...this.selected()];
  }
  protected togglePage(enabled: boolean) {
    this.modifySelection(this.results()?.rows ?? [], enabled);
  }
  private modifySelection(rows: BusinessResult[], enabled: boolean) {
    this.selected.update((previous) => {
      const values = new Set(previous);
      for (const row of rows) {
        if (enabled) values.add(row.establishment.siret);
        else values.delete(row.establishment.siret);
      }
      return values;
    });
  }
  protected checkedPage(rows: BusinessResult[]) {
    return (
      !!rows.length &&
      (this.allFiltered() || rows.every((row) => this.selected().has(row.establishment.siret)))
    );
  }
  protected selectColumn(key: AdvancedColumn, enable: boolean) {
    this.enabled.update((old) => {
      const next = new Set(old);
      if (enable) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  protected async download(format: 'xlsx' | 'csv', advanced = false, selection = false) {
    const current = this.job();
    if (!current || this.exporting()) return;
    const org = this.organization;
    this.exporting.set(true);
    this.issue.set('');
    try {
      const ids = selection && !this.allFiltered() ? [...this.selected()] : undefined;
      const filters = { ...this.filters };
      const fullCsv = format === 'csv' && !advanced && this.billing.permits('ADVANCED_SEARCH');
      const columns = advancedColumns
        .map(([column]) => column)
        .filter((column) => fullCsv || (advanced && this.enabled().has(column)));
      if (this.billing.account()?.modules.some((m) => m.audience)) {
        const quote = await firstValueFrom(this.api.quote(current.id, filters, columns, ids));
        if (this.organization !== org || this.job()?.id !== current.id) return;
        if (!quote.rows) {
          this.issue.set('Aucun établissement éligible à l’export.');
          return;
        }
        const insufficient = quote.quotas.find(
          (q) => q.remaining !== null && q.requested > q.remaining,
        );
        if (insufficient) {
          this.issue.set(
            'Quota atteint. Limitez la sélection avant d’exporter. Il reste ' +
              insufficient.remaining +
              (insufficient.code === 'EXPORT_MONTH' ? ' ligne(s) exportable(s).' : ' crédit(s).'),
          );
          return;
        }
        if (
          !window.confirm(
            `Télécharger ${quote.rows} ligne(s) avec ${quote.newCredits} nouveau(x) crédit(s) mensuel(s) ?`,
          )
        )
          return;
      }
      const file = await firstValueFrom(this.api.export(current.id, format, filters, columns, ids));
      if (this.organization !== org) return;
      const url = URL.createObjectURL(file);
      const el = document.createElement('a');
      el.href = url;
      el.download = 'prospection-' + current.id + '.' + format;
      el.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (error) {
      if (this.organization === org)
        this.issue.set(searchError(error, 'Impossible de générer le fichier.'));
    } finally {
      if (this.organization === org) this.exporting.set(false);
    }
  }
  protected resetCriteriaFilters() {
    const reset = defaults(this.draft.mode);
    this.draft = {
      ...this.draft,
      section: undefined,
      naf: undefined,
      legalForm: undefined,
      workforce: reset.workforce,
      activeCompanies: reset.activeCompanies,
      openEstablishments: reset.openEstablishments,
      establishmentKind: reset.establishmentKind,
      companyFrom: undefined,
      companyTo: undefined,
      establishmentFrom: undefined,
      establishmentTo: undefined,
    };
    this.nafText = '';
  }

  protected marker(siret: string) {
    this.focus.set(siret);
    const row = document.getElementById('row-' + siret);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }
  protected async copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      this.notice.set('Copié dans le presse-papiers.');
    } catch {
      this.notice.set('Copie indisponible dans ce navigateur.');
    }
  }
}
