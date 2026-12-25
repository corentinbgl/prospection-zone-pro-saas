import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  NgZone,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import type { BusinessResult, GeoPoint, SearchReferences } from '@prospection/shared';
import * as L from 'leaflet';

@Component({
  selector: 'pz-business-map',
  template:
    '<div #surface class="business-map" role="region" aria-label="Carte interactive des établissements"></div>',
  styles: [
    `
      :host {
        display: block;
        min-inline-size: 0;
      }
      .business-map {
        position: relative;
        isolation: isolate;
        overflow: hidden;
        inline-size: 100%;
        block-size: clamp(17rem, 45vh, 30rem);
        background: #eaf0f3;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        z-index: 0;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BusinessMap implements AfterViewInit {
  readonly tiles = input<SearchReferences['tiles']>(null);
  readonly rows = input<BusinessResult[]>([]);
  readonly center = input<GeoPoint>();
  readonly radius = input<number>();
  readonly polygon = input<GeoPoint[]>([]);
  readonly drawing = input<'radius' | 'polygon'>();
  readonly focusId = input<string | null>(null);
  readonly pointChosen = output<GeoPoint>();
  readonly vertexMoved = output<{ index: number; point: GeoPoint }>();
  readonly markerChosen = output<string>();
  private readonly surface = viewChild.required<ElementRef<HTMLDivElement>>('surface');
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);
  private map?: L.Map;
  private tile?: L.TileLayer;
  private layers?: L.LayerGroup;
  private markers = new Map<string, L.CircleMarker>();
  private extent = '';

  constructor() {
    effect(() => this.applyTiles(this.tiles()));
    effect(() =>
      this.render(this.rows(), this.center(), this.radius(), this.polygon(), this.drawing()),
    );
    effect(() => {
      const id = this.focusId();
      const marker = id ? this.markers.get(id) : undefined;
      if (marker) {
        this.map?.panTo(marker.getLatLng());
        marker.openPopup();
      }
    });
  }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => {
      const element = this.surface().nativeElement;
      let frame = 0;
      const resize = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!element.clientWidth || !element.clientHeight) return;
          if (this.map) this.map.invalidateSize({ pan: false, debounceMoveend: true });
          else this.initialize(element);
        });
      });
      resize.observe(element);
      this.destroy.onDestroy(() => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        this.map?.remove();
      });
    });
  }

  private initialize(element: HTMLDivElement) {
    const map = L.map(element, { scrollWheelZoom: false }).setView([46.65, 2.4], 6);
    this.map = map;
    this.layers = L.layerGroup().addTo(map);
    map.on('click', (event: L.LeafletMouseEvent) => {
      if (this.drawing()) this.zone.run(() => this.pointChosen.emit(this.point(event.latlng)));
    });
    this.applyTiles(this.tiles());
    this.render(this.rows(), this.center(), this.radius(), this.polygon(), this.drawing());
  }

  private applyTiles(config: SearchReferences['tiles']) {
    if (!this.map) return;
    this.tile?.remove();
    if (!config) return;
    const label = document.createElement('span');
    label.textContent = config.attribution;
    this.tile = L.tileLayer(config.url, { attribution: label.innerHTML, maxZoom: 18 }).addTo(
      this.map,
    );
  }

  private point(value: L.LatLng): GeoPoint {
    const wrapped = value.wrap();
    return { lat: Number(wrapped.lat.toFixed(6)), lon: Number(wrapped.lng.toFixed(6)) };
  }

  private render(
    rows: BusinessResult[],
    center?: GeoPoint,
    radius?: number,
    polygon: GeoPoint[] = [],
    drawing?: string,
  ) {
    if (!this.map || !this.layers) return;
    this.layers.clearLayers();
    this.markers.clear();
    const bounds = L.latLngBounds([]);
    const pair = (p: GeoPoint): L.LatLngTuple => [p.lat, p.lon];
    if (center && radius) {
      const circle = L.circle(pair(center), {
        radius: radius * 1000,
        color: '#2868ae',
        weight: 2,
      }).addTo(this.layers);
      bounds.extend(circle.getBounds());
    }
    if (polygon.length) {
      const points = polygon.map(pair);
      const outline =
        polygon.length >= 3
          ? L.polygon(points, { color: '#2868ae' })
          : L.polyline(points, { color: '#2868ae' });
      outline.addTo(this.layers);
      bounds.extend(outline.getBounds());
      if (drawing === 'polygon')
        polygon.forEach((value, index) => {
          const handle = L.marker(pair(value), {
            draggable: true,
            title: 'Sommet ' + (index + 1),
            icon: L.divIcon({
              className: 'business-map-handle',
              html: '<span></span>',
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            }),
          });
          handle.on('dragend', () =>
            this.zone.run(() =>
              this.vertexMoved.emit({ index, point: this.point(handle.getLatLng()) }),
            ),
          );
          handle.addTo(this.layers!);
        });
    }
    const groups = new Map<string, { point: GeoPoint; rows: BusinessResult[] }>();
    for (const row of rows) {
      const { point } = row.establishment;
      if (!point) continue;
      const key = point.lat.toFixed(6) + ',' + point.lon.toFixed(6);
      const group = groups.get(key);
      if (group) group.rows.push(row);
      else groups.set(key, { point, rows: [row] });
    }
    for (const { point, rows: group } of groups.values()) {
      const content = document.createElement('div');
      for (const row of group) {
        const { siret, address } = row.establishment;
        const title = document.createElement('strong');
        title.textContent = row.company.name;
        const entry = document.createElement('p');
        if (group.length > 1) {
          const button = document.createElement('button');
          button.type = 'button';
          button.append(title);
          button.addEventListener('click', () =>
            this.zone.run(() => this.markerChosen.emit(siret)),
          );
          entry.append(button);
        } else entry.append(title);
        entry.append(
          document.createElement('br'),
          document.createTextNode(address ?? 'Adresse indisponible'),
        );
        content.append(entry);
      }
      const marker = L.circleMarker(pair(point), {
        radius: group.length > 1 ? 10 : 7,
        color: '#fff',
        fillColor: '#165ab1',
        fillOpacity: 0.95,
        weight: 2,
        bubblingMouseEvents: false,
      });
      marker.bindPopup(content);
      if (group.length === 1)
        marker.on('click', () =>
          this.zone.run(() => this.markerChosen.emit(group[0].establishment.siret)),
        );
      marker.addTo(this.layers);
      for (const row of group) this.markers.set(row.establishment.siret, marker);
      bounds.extend(pair(point));
    }
    const signature = center
      ? JSON.stringify(center)
      : polygon.length
        ? 'polygon'
        : bounds.isValid()
          ? bounds.toBBoxString()
          : '';
    if (bounds.isValid() && signature !== this.extent)
      this.map.fitBounds(bounds, { padding: [22, 22], maxZoom: 13, animate: false });
    this.extent = signature;
    const focused = untracked(this.focusId);
    if (focused && this.markers.has(focused)) this.markers.get(focused)?.openPopup();
  }
}
