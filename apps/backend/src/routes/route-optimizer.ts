import type { RoutePoint, RouteTotals } from '@prospection/shared';

export interface RoadLeg {
  meters: number;
  seconds: number;
}
export type RoadMatrix = (RoadLeg | null)[][];
export interface Visit {
  id: string;
  node: number;
  seconds: number;
  priority: number;
  fixed?: number;
  locked?: boolean;
}
export interface ScheduleInput {
  start: number;
  end: number;
  first: number;
  last: number;
  margin: number;
  maxVisits: number;
  lunch: { earliest: number; latest: number; seconds: number } | null;
}
export interface Slot {
  id: string;
  kind: 'visit' | 'break' | 'end';
  node: number;
  arrival: number;
  departure: number;
  leg: RoadLeg;
}
export interface Schedule {
  slots: Slot[];
  totals: RouteTotals;
  finish: number;
}
export interface RoutingProvider {
  readonly name: string;
  readonly available: boolean;
  readonly maxPoints: number;
  matrix(points: RoutePoint[], avoidTolls: boolean): Promise<RoadMatrix>;
  geometry(points: RoutePoint[], avoidTolls: boolean): Promise<RoutePoint[]>;
}
export const ROUTING_PROVIDER = Symbol('RoutingProvider');

const zero = { meters: 0, seconds: 0 };
function schedule(
  order: Visit[],
  matrix: RoadMatrix,
  day: ScheduleInput,
  pauseIndex: number,
): Schedule | null {
  let clock = day.start,
    previous = day.first;
  const slots: Slot[] = [];
  const totals: RouteTotals = {
    meters: 0,
    driveSeconds: 0,
    visitSeconds: 0,
    breakSeconds: 0,
    waitSeconds: 0,
    marginSeconds: 0,
  };
  for (let i = 0; i <= order.length; i++) {
    if (day.lunch && i === pauseIndex) {
      const start = Math.max(clock, day.lunch.earliest);
      if (start > day.lunch.latest) return null;
      totals.waitSeconds += start - clock;
      clock = start + day.lunch.seconds;
      totals.breakSeconds += day.lunch.seconds;
      slots.push({
        id: 'break',
        kind: 'break',
        node: previous,
        arrival: start,
        departure: clock,
        leg: zero,
      });
    }
    const visit = order[i];
    const node = visit?.node ?? day.last;
    const leg = node === previous ? zero : matrix[previous]?.[node];
    if (!leg) return null;
    totals.meters += leg.meters;
    totals.driveSeconds += leg.seconds;
    const margin = visit ? day.margin : 0;
    totals.marginSeconds += margin;
    const earliest = clock + Math.ceil(leg.seconds) + margin;
    if (visit?.fixed !== undefined && earliest > visit.fixed) return null;
    const arrival = visit?.fixed ?? earliest;
    totals.waitSeconds += arrival - earliest;
    const seconds = visit?.seconds ?? 0;
    totals.visitSeconds += seconds;
    clock = arrival + seconds;
    if (clock > day.end) return null;
    slots.push({
      id: visit?.id ?? 'end',
      kind: visit ? 'visit' : 'end',
      node,
      arrival,
      departure: clock,
      leg,
    });
    previous = node;
  }
  return { slots, totals, finish: clock };
}

export function fitRoute(order: Visit[], matrix: RoadMatrix, day: ScheduleInput): Schedule | null {
  let best: Schedule | null = null;
  for (let pause = 0; pause <= (day.lunch ? order.length : 0); pause++) {
    const plan = schedule(order, matrix, day, pause);
    if (
      plan &&
      (!best ||
        plan.finish < best.finish ||
        (plan.finish === best.finish && plan.totals.waitSeconds < best.totals.waitSeconds))
    )
      best = plan;
  }
  return best;
}

export function optimizeDay(
  candidates: Visit[],
  matrix: RoadMatrix,
  day: ScheduleInput,
  manualOrder?: string[],
) {
  const fixed = candidates
    .filter((v) => v.fixed !== undefined)
    .sort((a, b) => a.fixed! - b.fixed! || a.id.localeCompare(b.id));
  const options = candidates.filter((v) => v.fixed === undefined);
  let order = fixed;
  let plan = fitRoute(order, matrix, day);
  if (manualOrder) {
    const positions = new Map(manualOrder.map((id, i) => [id, i]));
    order = candidates
      .filter((v) => v.fixed !== undefined || v.locked || positions.has(v.id))
      .sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity));
    const withinCapacity = order.length <= Math.max(day.maxVisits, fixed.length);
    return { plan: withinCapacity ? fitRoute(order, matrix, day) : null, order, reference: null };
  }
  if (!plan) return { plan: null, order, reference: null };
  const remaining = [...options].sort(
    (a, b) =>
      Number(!!b.locked) - Number(!!a.locked) ||
      b.priority - a.priority ||
      a.id.localeCompare(b.id),
  );
  for (const visit of remaining) {
    if (order.length >= Math.max(day.maxVisits, fixed.length)) {
      if (visit.locked) return { plan: null, order, reference: null };
      break;
    }
    let selected: { order: Visit[]; plan: Schedule } | undefined;
    for (let i = 0; i <= order.length; i++) {
      const changed = [...order.slice(0, i), visit, ...order.slice(i)];
      const candidate = fitRoute(changed, matrix, day);
      if (
        candidate &&
        (!selected ||
          candidate.totals.driveSeconds < selected.plan.totals.driveSeconds ||
          (candidate.totals.driveSeconds === selected.plan.totals.driveSeconds &&
            candidate.finish < selected.plan.finish))
      ) {
        selected = { order: changed, plan: candidate };
      }
    }
    if (selected) {
      order = selected.order;
      plan = selected.plan;
    } else if (visit.locked) return { plan: null, order, reference: null };
  }
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        if (order.slice(i, j + 1).some((v) => v.fixed !== undefined || v.locked)) break;
        const revised = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1),
        ];
        const candidate = fitRoute(revised, matrix, day);
        if (candidate && candidate.totals.driveSeconds < plan.totals.driveSeconds) {
          order = revised;
          plan = candidate;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  const slots = new Set(order.map((v) => v.id));
  const baseline = [...fixed];
  for (const visit of options.filter((v) => slots.has(v.id))) {
    let inserted = false;
    for (let i = baseline.length; i >= 0; i--) {
      const next = [...baseline.slice(0, i), visit, ...baseline.slice(i)];
      if (fitRoute(next, matrix, day)) {
        baseline.splice(i, 0, visit);
        inserted = true;
        break;
      }
    }
    if (!inserted) return { plan, order, reference: null };
  }
  const totals = fitRoute(baseline, matrix, day)?.totals;
  return {
    plan,
    order,
    reference: totals ? { meters: totals.meters, driveSeconds: totals.driveSeconds } : null,
  };
}
