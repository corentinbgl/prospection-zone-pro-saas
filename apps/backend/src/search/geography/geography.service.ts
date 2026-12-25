import { Injectable, BadGatewayException, BadRequestException } from '@nestjs/common';
import type { AddressSuggestion, Commune, SearchReferences } from '@prospection/shared';
import { code, geoPoint, record, text } from '../data-providers/normalize-business.js';
import { ProviderHttp } from '../data-providers/provider-http.js';
import { communeCodePattern, departmentCodePattern, workforceOptions } from '../search.dto.js';
import { nafRev2 } from '../naf-rev2.js';

const geoBase = 'https://geo.api.gouv.fr';
const ignBase = 'https://data.geopf.fr';
const defaultTile =
  ignBase +
  '/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image%2Fpng&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
const sectionLabels = [
  'Agriculture, sylviculture et pêche',
  'Industries extractives',
  'Industrie manufacturière',
  'Électricité, gaz et air conditionné',
  'Eau, assainissement et déchets',
  'Construction',
  'Commerce et réparation',
  'Transports et entreposage',
  'Hébergement et restauration',
  'Information et communication',
  'Activités financières et assurance',
  'Activités immobilières',
  'Activités spécialisées, scientifiques et techniques',
  'Services administratifs et soutien',
  'Administration publique',
  'Enseignement',
  'Santé humaine et action sociale',
  'Arts, spectacles et loisirs',
  'Autres services',
  'Activités des ménages',
  'Activités extra-territoriales',
];
interface GeocodingResult extends AddressSuggestion {
  precision: string | null;
  score: number;
  communeCode: string | null;
}

@Injectable()
export class GeographyService {
  private departments: { values: SearchReferences['departments']; until: number } | null = null;
  private readonly lookupCache = new Map<string, { values: Commune[]; until: number }>();
  constructor(private readonly http: ProviderHttp) {}

  async communes(query: string): Promise<Commune[]> {
    const value = query.trim();
    if (value.length < 2) throw new BadRequestException('Saisissez au moins deux caractères.');
    const key = value.toLocaleLowerCase('fr');
    const cached = this.lookupCache.get(key);
    if (cached && cached.until > Date.now()) return cached.values;
    const url = new URL('/communes', geoBase);
    url.searchParams.set(/^\d{5}$/.test(value) ? 'codePostal' : 'nom', value);
    url.searchParams.set('fields', 'code,nom,codeDepartement,codesPostaux');
    url.searchParams.set('limit', '15');
    try {
      const byCode = communeCodePattern.test(value.toUpperCase())
        ? this.http.get(
            'geo',
            new URL(
              '/communes/' + value.toUpperCase() + '?fields=code,nom,codeDepartement,codesPostaux',
              geoBase,
            ),
            30000,
          )
        : Promise.resolve({ data: null });
      const [exact, list] = await Promise.allSettled([byCode, this.http.get('geo', url, 200_000)]);
      const data =
        list.status === 'fulfilled' && Array.isArray(list.value.data)
          ? (list.value.data as unknown[])
          : [];
      const match = exact.status === 'fulfilled' && exact.value.data ? [exact.value.data] : [];
      if (list.status === 'rejected' && !match.length) throw list.reason;
      if (list.status === 'fulfilled' && !Array.isArray(list.value.data) && !match.length) {
        throw new Error('Invalid response');
      }
      const found = [...match, ...data].slice(0, 16).flatMap((raw: unknown) => {
        const item = record(raw);
        const id = code(item?.code, communeCodePattern);
        const name = text(item?.nom);
        if (!id || !name) return [];
        const postcodes = Array.isArray(item?.codesPostaux)
          ? item.codesPostaux.flatMap((postcode: unknown) => code(postcode, /^\d{5}$/) ?? [])
          : [];
        return [
          {
            code: id,
            name,
            department: code(item?.codeDepartement, departmentCodePattern),
            postcodes,
          },
        ];
      });
      const values = [...new Map(found.map((item) => [item.code, item])).values()];
      if (this.lookupCache.size >= 300)
        this.lookupCache.delete(this.lookupCache.keys().next().value ?? '');
      this.lookupCache.set(key, { values, until: Date.now() + 3600000 });
      return values;
    } catch {
      throw new BadGatewayException('Le référentiel des communes est temporairement indisponible.');
    }
  }

  async references(): Promise<SearchReferences> {
    if (!this.departments || this.departments.until < Date.now()) {
      try {
        const { data } = await this.http.get(
          'geo',
          new URL('/departements?fields=code,nom', geoBase),
          120_000,
        );
        if (!Array.isArray(data)) throw new Error('Invalid response');
        const values = data.flatMap((raw: unknown) => {
          const item = record(raw);
          const id = code(item?.code, departmentCodePattern);
          const name = text(item?.nom);
          return id && name ? [{ code: id, name }] : [];
        });
        if (values.length < 90) throw new Error('Invalid response');
        this.departments = { values, until: Date.now() + 86400000 };
      } catch {
        if (!this.departments) this.departments = { values: [], until: Date.now() + 15000 };
      }
    }
    const url = process.env.SEARCH_TILE_URL ?? (process.env.NODE_ENV === 'test' ? '' : defaultTile);
    const tiles =
      url.startsWith('https://') && ['{z}', '{x}', '{y}'].every((item) => url.includes(item))
        ? {
            url,
            attribution: process.env.SEARCH_TILE_ATTRIBUTION ?? '© IGN – Géoplateforme, Plan IGN',
          }
        : null;
    return {
      departments: this.departments.values,
      sections: sectionLabels.map((label, index) => ({
        code: String.fromCharCode(65 + index),
        label,
      })),
      naf: Object.entries(nafRev2).map(([code, label]) => ({ code, label })),
      workforce: [...workforceOptions],
      tiles,
    };
  }

  async addresses(query: string): Promise<AddressSuggestion[]> {
    if (query.trim().length < 4)
      throw new BadRequestException('Saisissez au moins quatre caractères.');
    try {
      return (await this.locate(query, null)).values.map(({ label, lat, lon }) => ({
        label,
        lat,
        lon,
      }));
    } catch {
      throw new BadGatewayException('Le géocodage est temporairement indisponible.');
    }
  }

  async routeAddresses(query: string) {
    try {
      return (await this.locate(query, null)).values.filter(
        (item) => item.precision === 'housenumber' && item.score >= 0.75,
      );
    } catch {
      throw new BadGatewayException(
        'Le géocodage est temporairement indisponible. Saisissez des coordonnées vérifiées.',
      );
    }
  }

  async preciseAddress(
    query: string,
    commune: string,
  ): Promise<{ point: AddressSuggestion | null; calls: number }> {
    const { values, calls } = await this.locate(query, commune);
    const [first, second] = values;
    const number = query.match(/^\s*(\d+\w*)\b/)?.[1]?.toLowerCase();
    const eligible =
      first?.precision === 'housenumber' &&
      first.communeCode === commune &&
      first.score >= 0.84 &&
      Boolean(number) &&
      first.label.match(/^(\d+\w*)\b/)?.[1]?.toLowerCase() === number &&
      (!second || first.score - second.score >= 0.04);
    return {
      point: eligible ? { label: first.label, lat: first.lat, lon: first.lon } : null,
      calls,
    };
  }

  private async locate(
    query: string,
    commune: string | null,
  ): Promise<{ values: GeocodingResult[]; calls: number }> {
    const url = new URL('/geocodage/search', ignBase);
    url.searchParams.set('q', query.trim());
    url.searchParams.set('limit', commune ? '2' : '6');
    url.searchParams.set('index', 'address');
    if (commune) url.searchParams.set('citycode', commune);
    const { data, calls } = await this.http.get('ign', url, 150_000);
    const features = record(data)?.features;
    if (!Array.isArray(features)) throw new Error('Invalid response');
    const values = features.slice(0, 6).flatMap((raw: unknown) => {
      const entry = record(raw);
      const properties = record(entry?.properties);
      const geometry = record(entry?.geometry);
      const coords = geometry?.coordinates;
      if (geometry?.type !== 'Point' || !Array.isArray(coords)) return [];
      const point = geoPoint(coords[1], coords[0]);
      const label = text(properties?.label, 400);
      if (!point || !label) return [];
      return [
        {
          ...point,
          label,
          precision: text(properties?.type),
          score: typeof properties?.score === 'number' ? properties.score : 0,
          communeCode: code(properties?.citycode, communeCodePattern),
        },
      ];
    });
    return { values, calls };
  }
}
