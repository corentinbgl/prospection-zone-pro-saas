import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { RouteInput, RoutePlan, RoutePoint, RouteStop } from '@prospection/shared';
import { createHash } from 'node:crypto';
import type { Actor } from '../crm/crm-store.js';
import { RouteCandidates } from './route-candidates.js';
import {
  optimizeDay,
  ROUTING_PROVIDER,
  type RoadMatrix,
  type RoutingProvider,
} from './route-optimizer.js';
import type { RouteCalculateDto } from './route.dto.js';

export const routeCapacity = () =>
  Math.min(45, Math.max(1, Number(process.env.ROUTING_CANDIDATES) || 30));
export const includedRecalculations = () =>
  Math.min(12, Math.max(0, Number(process.env.ROUTING_INCLUDED_RECALCULATIONS ?? 3) || 0));
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

@Injectable()
export class RoutePlanning {
  private cache = new Map<string, { expires: number; matrix: Promise<RoadMatrix> }>();
  constructor(
    private readonly candidates: RouteCandidates,
    @Inject(ROUTING_PROVIDER) private readonly provider: RoutingProvider,
  ) {}
  private async matrix(org: string, points: RoutePoint[], avoid: boolean) {
    const key = createHash('sha256')
      .update(JSON.stringify([org, this.provider.name, avoid, points.map((p) => [p.lon, p.lat])]))
      .digest('hex');
    const prior = this.cache.get(key);
    if (prior && prior.expires > Date.now())
      return { matrix: await prior.matrix, matrixCalls: 0, cacheHits: 1 };
    if (this.cache.size >= 120) this.cache.delete(this.cache.keys().next().value!);
    const matrix = this.provider.matrix(points, avoid);
    this.cache.set(key, { expires: Date.now() + 15 * 60_000, matrix });
    try {
      return { matrix: await matrix, matrixCalls: 1, cacheHits: 0 };
    } catch (error) {
      this.cache.delete(key);
      throw error;
    }
  }
  async calculate(
    actor: Actor,
    input: RouteInput,
    options: RouteCalculateDto,
    prior: RoutePlan | null,
    active: boolean,
    progress: (value: number) => Promise<void>,
  ): Promise<{ plan: RoutePlan; calls: number; cacheHits: number }> {
    if (!this.provider.available)
      throw new ServiceUnavailableException('Moteur routier local à configurer.');
    const day = await this.candidates.day(input);
    const preserved = (prior?.stops ?? []).filter((s) => s.status);
    const completed = new Set(
      preserved.flatMap((s) => (s.prospectId ? [s.id, s.prospectId] : [s.id])),
    );
    if (active) {
      if (!options.resumeFrom)
        throw new BadRequestException('Choisissez explicitement le point de reprise.');
      day.start = Math.max(
        day.start,
        Math.floor(Date.now() / 1000) + (options.delayMinutes ?? 0) * 60,
      );
      if (day.lunch && day.start > day.lunch.latest) {
        const completedBreak = prior?.stops.some(
          (stop) => stop.type === 'BREAK' && +new Date(stop.departure) <= day.start * 1000,
        );
        if (completedBreak) day.lunch = null;
        else
          throw new BadRequestException(
            'La pause est dépassée. Ajustez la plage de pause avant de recalculer.',
          );
      }
    }
    const start = options.resumeFrom ?? input.start;
    const { visits, points, rejected } = await this.candidates.select(
      actor,
      input,
      start,
      Math.min(routeCapacity(), this.provider.maxPoints - 2),
      completed,
    );
    if (points.length > this.provider.maxPoints)
      throw new BadRequestException('Trop de rendez-vous fixes pour un seul calcul.');
    if (!visits.length)
      throw new BadRequestException(
        'Aucune visite géolocalisée possible. Vérifiez la sélection et les adresses.',
      );
    await progress(40);
    const { matrix, matrixCalls, cacheHits } = await this.matrix(
      actor.org,
      points,
      input.avoidTolls,
    );
    await progress(65);
    const calculated = optimizeDay(visits, matrix, day, options.order);
    if (!calculated.plan)
      throw new BadRequestException(
        'Conflit entre les horaires fixes, la pause, les trajets ou la fin de journée.',
      );
    if (!calculated.order.length)
      throw new BadRequestException('Aucune visite ne tient dans les horaires choisis.');
    const found = new Map(visits.map((v) => [v.id, v]));
    const retained = new Set(calculated.order.map((v) => v.id));
    const stops: RouteStop[] = [
      {
        id: 'start',
        type: 'START',
        label: active ? 'Reprise' : 'Départ',
        address: start,
        arrival: iso(day.start),
        departure: iso(day.start),
        meters: 0,
        driveSeconds: 0,
      },
      ...preserved,
    ];
    for (const slot of calculated.plan.slots) {
      const visit = found.get(slot.id);
      stops.push({
        id: slot.id,
        type: visit
          ? visit.fixed === undefined
            ? 'VISIT'
            : 'APPOINTMENT'
          : slot.kind === 'end'
            ? 'END'
            : 'BREAK',
        prospectId: visit?.source.prospectId,
        appointmentId: visit?.source.appointmentId,
        label: visit?.source.label ?? (slot.kind === 'end' ? 'Arrivée' : 'Pause'),
        address: slot.kind === 'break' ? undefined : points[slot.node],
        fixed: visit?.fixed === undefined ? undefined : iso(visit.fixed),
        arrival: iso(slot.arrival),
        departure: iso(slot.departure),
        meters: slot.leg.meters,
        driveSeconds: slot.leg.seconds,
      });
    }
    for (const visit of visits.filter((v) => !retained.has(v.id))) {
      const unreachable = matrix[0]?.[visit.node] === null || matrix[visit.node]?.[1] === null;
      rejected.push({
        id: visit.id,
        label: visit.source.label,
        address: visit.address,
        reason: unreachable
          ? 'Trajet indisponible'
          : options.order
            ? 'Écarté de l’ordre manuel'
            : 'Journée complète ou contraintes horaires',
      });
    }
    let geometry: RoutePoint[] | null = null;
    try {
      geometry = await this.provider.geometry(
        [points[0], ...calculated.order.map((v) => points[v.node]), points[1]],
        input.avoidTolls,
      );
    } catch {
      /* Le programme reste fondé sur la matrice. La carte ne dessine aucun faux tracé. */
    }
    return {
      plan: {
        stops,
        rejected,
        totals: calculated.plan.totals,
        reference: calculated.reference,
        geometry,
        provider: this.provider.name,
      },
      calls: matrixCalls + 1,
      cacheHits,
    };
  }
}
