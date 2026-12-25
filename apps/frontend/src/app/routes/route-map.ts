import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  effect,
  inject,
  input,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { RoutePlan, SearchReferences } from '@prospection/shared';
import * as L from 'leaflet';

@Component({
  selector: 'pz-route-map',
  template: '<div #host class="route-map" aria-label="Carte de la tournée"></div>',
  styles: [
    `
      .route-map {
        height: clamp(270px, 48vh, 530px);
        width: 100%;
        isolation: isolate;
        overflow: hidden;
        position: relative;
        border-radius: 0.9rem;
        max-width: 100%;
        background: var(--surface-2, #edf2f4);
      }
    `,
  ],
})
export class RouteMap implements AfterViewInit, OnDestroy {
  readonly plan = input.required<RoutePlan>();
  readonly includeRejected = input(false);
  @ViewChild('host', { static: true }) private host!: ElementRef<HTMLDivElement>;
  private map?: L.Map;
  private layer?: L.LayerGroup;
  private observer?: ResizeObserver;
  private readonly http = inject(HttpClient);
  private tiles = this.http.get<SearchReferences>('/api/search/references').subscribe({
    next: ({ tiles }) => {
      if (!this.map || !tiles) return;
      const label = document.createElement('span');
      label.textContent = tiles.attribution;
      L.tileLayer(tiles.url, { attribution: label.innerHTML, maxZoom: 18 }).addTo(this.map);
    },
    error: () => undefined,
  });
  constructor() {
    effect(() => this.draw(this.plan(), this.includeRejected()));
  }
  ngAfterViewInit() {
    this.map = L.map(this.host.nativeElement, { scrollWheelZoom: false }).setView([43.88, 5.4], 12);
    this.layer = L.layerGroup().addTo(this.map);
    this.map.attributionControl.addAttribution('Données routières © OpenStreetMap contributors');
    this.observer = new ResizeObserver(() => this.map?.invalidateSize({ pan: false }));
    this.observer.observe(this.host.nativeElement);
    this.draw(this.plan(), this.includeRejected());
  }
  private draw(plan: RoutePlan, extras: boolean) {
    if (!this.map || !this.layer) return;
    const layer = this.layer;
    layer.clearLayers();
    const bounds = L.latLngBounds([]);
    if (plan.geometry?.length)
      bounds.extend(
        L.polyline(
          plan.geometry.map((p) => [p.lat, p.lon]),
          { color: '#097984', weight: 5 },
        )
          .addTo(layer)
          .getBounds(),
      );
    let ordinal = 0;
    for (const stop of plan.stops) {
      if (!stop.address) continue;
      const point = L.latLng(stop.address.lat, stop.address.lon);
      bounds.extend(point);
      const text = stop.type === 'START' ? 'D' : stop.type === 'END' ? 'A' : String(++ordinal);
      const badge = document.createElement('span');
      badge.textContent = text;
      Object.assign(badge.style, {
        display: 'grid',
        placeItems: 'center',
        height: '24px',
        width: '24px',
        borderRadius: '50%',
        border: '2px solid white',
        background: stop.type === 'APPOINTMENT' ? '#794391' : '#0a6470',
        color: 'white',
        fontWeight: 'bold',
      });
      const tooltip = document.createElement('span');
      tooltip.textContent = stop.label;
      L.marker(point, {
        icon: L.divIcon({ html: badge, className: '', iconSize: [24, 24] }),
        alt: stop.label,
      })
        .bindTooltip(tooltip)
        .addTo(layer);
    }
    if (extras)
      for (const rejected of plan.rejected) {
        if (!rejected.address) continue;
        const label = document.createElement('span');
        label.textContent = rejected.label + ' · ' + rejected.reason;
        L.circleMarker([rejected.address.lat, rejected.address.lon], {
          radius: 5,
          color: '#945337',
        })
          .bindTooltip(label)
          .addTo(layer);
      }
    if (bounds.isValid())
      this.map.fitBounds(bounds, { padding: [22, 22], maxZoom: 14, animate: false });
  }
  ngOnDestroy() {
    this.tiles.unsubscribe();
    this.observer?.disconnect();
    this.map?.remove();
  }
}
