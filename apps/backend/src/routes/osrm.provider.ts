import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { RoutePoint } from '@prospection/shared';
import { setTimeout as delay } from 'node:timers/promises';
import type { RoadMatrix, RoutingProvider } from './route-optimizer.js';

export function osrmOrigin(value = process.env.ROUTING_OSRM_URL): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === '/'
      ? url
      : null;
  } catch {
    return null;
  }
}
const valid = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
@Injectable()
export class OsrmProvider implements RoutingProvider {
  readonly name = 'OSRM';
  readonly maxPoints = 50;
  readonly origin = osrmOrigin();
  readonly available = !!this.origin;
  private queue: Promise<unknown> = Promise.resolve();

  private get(
    service: 'table' | 'route',
    points: RoutePoint[],
    avoidTolls: boolean,
    parameters: Record<string, string>,
  ) {
    if (!this.origin) throw new ServiceUnavailableException('Moteur routier local à configurer.');
    const origin = this.origin;
    const coordinates = points.map((p) => p.lon.toFixed(6) + ',' + p.lat.toFixed(6)).join(';');
    const url = new URL('/' + service + '/v1/driving/' + coordinates, origin);
    url.search = new URLSearchParams({
      ...parameters,
      radiuses: points.map(() => '250').join(';'),
      ...(avoidTolls ? { exclude: 'toll' } : {}),
    }).toString();
    const operation = this.queue.then(async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const result = await fetch(url, { signal: AbortSignal.timeout(7000), redirect: 'error' });
          if (result.ok)
            return (await result.json()) as {
              code?: string;
              distances?: unknown[][];
              durations?: unknown[][];
              routes?: { geometry?: { coordinates?: unknown[][] } }[];
            };
          if (result.status < 500 && result.status !== 429) break;
          const header = result.headers.get('retry-after');
          const requested = header
            ? /^[0-9]+$/.test(header)
              ? Number(header) * 1000
              : Date.parse(header) - Date.now()
            : 250;
          if (attempt === 0 && requested <= 5000) {
            await delay(Math.max(100, requested || 250));
            continue;
          }
          break;
        } catch {
          if (attempt === 0) await delay(250);
        }
      }
      throw new ServiceUnavailableException(
        'Moteur routier indisponible ou zone hors couverture. Réessayez.',
      );
    });
    this.queue = operation.catch(() => undefined);
    return operation;
  }
  async matrix(points: RoutePoint[], avoidTolls: boolean): Promise<RoadMatrix> {
    if (points.length < 2 || points.length > this.maxPoints)
      throw new ServiceUnavailableException('Nombre de points hors capacité routière.');
    const data = await this.get('table', points, avoidTolls, { annotations: 'duration,distance' });
    if (
      data.code !== 'Ok' ||
      data.durations?.length !== points.length ||
      data.distances?.length !== points.length ||
      data.durations.some((row) => row?.length !== points.length) ||
      data.distances.some((row) => row?.length !== points.length)
    )
      throw new ServiceUnavailableException('Matrice routière indisponible.');
    const distances = data.distances;
    return data.durations.map((row, i) =>
      row.map((seconds, j) => {
        const meters = distances[i][j];
        return valid(seconds) && valid(meters) ? { seconds, meters } : null;
      }),
    );
  }
  async geometry(points: RoutePoint[], avoidTolls: boolean): Promise<RoutePoint[]> {
    const data = await this.get('route', points, avoidTolls, {
      overview: 'simplified',
      geometries: 'geojson',
      steps: 'false',
      continue_straight: 'false',
    });
    const coordinates = data.routes?.[0]?.geometry?.coordinates;
    if (data.code !== 'Ok' || !coordinates || coordinates.length < 2)
      throw new ServiceUnavailableException('Tracé routier indisponible.');
    return coordinates.map(([lon, lat]) => {
      if (
        typeof lon !== 'number' ||
        typeof lat !== 'number' ||
        !Number.isFinite(lon) ||
        !Number.isFinite(lat)
      )
        throw new ServiceUnavailableException('Tracé routier invalide.');
      return { lon, lat };
    });
  }
}
