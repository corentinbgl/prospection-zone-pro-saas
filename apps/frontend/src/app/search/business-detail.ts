import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { BusinessResult, SearchReferences } from '@prospection/shared';
import { catchError, combineLatest, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../auth.service';
import { BusinessMap } from './business-map';
import { SearchApi, searchError, workforceLabel } from './search-api';

@Component({
  selector: 'pz-business-detail',
  imports: [RouterLink, DatePipe, BusinessMap],
  templateUrl: './business-detail.html',
  styleUrl: './search-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BusinessDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(SearchApi);
  protected readonly research = this.route.snapshot.queryParamMap.get('recherche');
  protected readonly result = signal<BusinessResult | null>(null);
  protected readonly tiles = signal<SearchReferences['tiles']>(null);
  protected readonly issue = signal('');
  protected readonly notice = signal('');
  protected readonly workforceLabel = workforceLabel;

  constructor() {
    const org = toObservable(inject(AuthService).current).pipe(
      map((state) => state?.activeOrganization?.id),
      distinctUntilChanged(),
    );
    combineLatest([this.route.paramMap, org])
      .pipe(
        tap(() => {
          this.result.set(null);
          this.issue.set('');
        }),
        switchMap(([params, organization]) =>
          organization
            ? this.api.detail(params.get('identifier') ?? '').pipe(
                catchError((error: unknown) => {
                  this.issue.set(searchError(error, 'Fiche indisponible.'));
                  return of(null);
                }),
              )
            : of(null),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.result.set(result));
    this.api
      .references()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (value) => this.tiles.set(value.tiles),
        error: () => undefined,
      });
  }

  protected external(row: BusinessResult, destination: 'waze' | 'maps') {
    const query = encodeURIComponent(row.establishment.address ?? '');
    return destination === 'waze'
      ? 'https://www.waze.com/ul?navigate=yes&q=' + query
      : 'https://www.google.com/maps/search/?api=1&query=' + query;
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
