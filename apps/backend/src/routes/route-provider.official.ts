import { describe, expect, it, jest } from '@jest/globals';
import type { RouteAddress, RouteInput } from '@prospection/shared';
import { OsrmProvider } from './osrm.provider.js';
import { RouteCandidates } from './route-candidates.js';
import { RoutePlanning } from './route-planning.js';

const test = process.env.PZ_VERIFY_OSRM === 'true' ? it : it.skip;
const places: RouteAddress[] = [
  { label: 'Office de tourisme · 788 avenue Victor Hugo, Apt', lon: 5.385005, lat: 43.880553 },
  { label: 'La Petite École · 384 route d’Apt, Gargas', lon: 5.338926, lat: 43.879983 },
  { label: '62 rue de Cassy, Saignon', lon: 5.428646, lat: 43.864129 },
  { label: '81 avenue Frédéric Mistral, Apt', lon: 5.377086, lat: 43.889843 },
  { label: 'Rendez-vous · 26 place de l’Église, Saignon', lon: 5.429755, lat: 43.862525 },
];
describe('OSRM réel · Apt, Gargas et Saignon', () => {
  test('renvoie des trajets orientés, un tracé, des horaires cohérents et réutilise la matrice', async () => {
    const provider = new OsrmProvider();
    expect(provider.available).toBe(true);
    const day = {
      start: 8 * 3600 + 1800,
      end: 17 * 3600 + 1800,
      first: 0,
      last: 1,
      margin: 180,
      maxVisits: 8,
      lunch: { earliest: 12 * 3600, latest: 12 * 3600, seconds: 3600 },
    };
    const points = [...places.slice(0, 1), ...places];
    const visits = places.slice(1).map((address, i) => ({
      id: 'public-' + i,
      node: i + 2,
      address,
      priority: i === 1 ? 10 : 4,
      seconds: i === 3 ? 1800 : 1200,
      fixed: i === 3 ? 10 * 3600 + 1800 : undefined,
      source: {
        id: 'public-' + i,
        prospectId: 'public-' + i,
        label: address.label,
        street: address.label,
        commune: null,
        lat: address.lat,
        lon: address.lon,
        available: true,
        blocked: false,
        closed: false,
        priority: 4,
        appointmentId: i === 3 ? 'public-appointment' : undefined,
      },
    }));
    const selection = new RouteCandidates(null!, null!, null!);
    jest.spyOn(selection, 'day').mockResolvedValue(day);
    jest.spyOn(selection, 'select').mockResolvedValue({ points, visits, rejected: [] });
    const planning = new RoutePlanning(selection, provider);
    const input = { start: places[0], returns: true, avoidTolls: false } as RouteInput;
    const actor = { org: 'public-apt', user: 'public', role: 'OWNER' } as const;
    const run = () =>
      planning.calculate(
        actor,
        input,
        { allowCredit: false, requestId: 'test' },
        null,
        false,
        async () => undefined,
      );
    const start = performance.now();
    const first = await run();
    const firstMs = Math.round(performance.now() - start);
    const cachedStart = performance.now();
    const cached = await run();
    const cachedMs = Math.round(performance.now() - cachedStart);
    const matrix = await provider.matrix(points, false);
    expect(matrix[2][3]).not.toEqual(matrix[3][2]);
    expect(first.plan.stops.filter((s) => s.prospectId)).toHaveLength(4);
    expect(first.plan.stops.find((s) => s.type === 'APPOINTMENT')?.arrival).toBe(
      new Date((10 * 3600 + 1800) * 1000).toISOString(),
    );
    expect(first.plan.stops.find((s) => s.type === 'BREAK')?.arrival).toBe(
      new Date(12 * 3600 * 1000).toISOString(),
    );
    expect(first.plan.geometry?.length).toBeGreaterThan(5);
    expect(first.plan.reference).not.toBeNull();
    expect(cached.plan.totals).toEqual(first.plan.totals);
    expect([first.calls, cached.calls, cached.cacheHits]).toEqual([2, 1, 1]);
    console.log(
      JSON.stringify({
        candidates: visits.length,
        planned: 4,
        firstMs,
        cachedMs,
        calls: first.calls,
        cachedCalls: cached.calls,
        cacheHits: cached.cacheHits,
        directionSeconds: [matrix[2][3]?.seconds, matrix[3][2]?.seconds],
        optimized: first.plan.totals,
        reference: first.plan.reference,
        finish: first.plan.stops.at(-1)?.arrival.slice(11, 16),
      }),
    );
  }, 20000);
});
