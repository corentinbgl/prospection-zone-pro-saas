import { describe, expect, it } from '@jest/globals';
import {
  fitRoute,
  optimizeDay,
  type RoadMatrix,
  type ScheduleInput,
  type Visit,
} from './route-optimizer.js';
const matrix: RoadMatrix = [
  [
    { meters: 0, seconds: 0 },
    { meters: 400, seconds: 60 },
    { meters: 120, seconds: 30 },
    { meters: 260, seconds: 42 },
    { meters: 800, seconds: 400 },
  ],
  [
    { meters: 400, seconds: 60 },
    { meters: 0, seconds: 0 },
    { meters: 350, seconds: 62 },
    { meters: 340, seconds: 62 },
    { meters: 400, seconds: 90 },
  ],
  [
    { meters: 900, seconds: 240 },
    { meters: 220, seconds: 42 },
    { meters: 0, seconds: 0 },
    { meters: 260, seconds: 41 },
    { meters: 900, seconds: 250 },
  ],
  [
    { meters: 500, seconds: 120 },
    { meters: 400, seconds: 65 },
    { meters: 900, seconds: 220 },
    { meters: 0, seconds: 0 },
    null,
  ],
  [
    { meters: 600, seconds: 100 },
    { meters: 700, seconds: 150 },
    { meters: 300, seconds: 88 },
    { meters: 300, seconds: 90 },
    { meters: 0, seconds: 0 },
  ],
];
const day: ScheduleInput = {
  start: 0,
  end: 320,
  first: 0,
  last: 1,
  margin: 10,
  maxVisits: 4,
  lunch: { earliest: 155, latest: 155, seconds: 40 },
};
const visits: Visit[] = [
  { id: 'a', node: 2, seconds: 30, priority: 3 },
  { id: 'r', node: 3, seconds: 30, priority: 4, fixed: 125 },
  { id: 'missing', node: 4, seconds: 500, priority: 1 },
];
describe('Planification routière', () => {
  it('garde le rendez-vous fixe, la pause et la fin, et écarte une visite impossible sur matrice orientée', () => {
    const result = optimizeDay(visits, matrix, day);
    expect(result.order.map((x) => x.id)).toEqual(['a', 'r']);
    expect(result.plan?.slots.map((x) => [x.id, x.arrival, x.departure])).toEqual([
      ['a', 40, 70],
      ['r', 125, 155],
      ['break', 155, 195],
      ['end', 260, 260],
    ]);
    expect(result.plan?.totals).toMatchObject({
      meters: 780,
      driveSeconds: 136,
      visitSeconds: 60,
      breakSeconds: 40,
      marginSeconds: 20,
      waitSeconds: 4,
    });
  });
  it('classe les résultats par ordre stable et conserve les frais de retour même sans candidat', () => {
    const input = { ...day, lunch: null, last: 0, end: 430 };
    expect(optimizeDay(visits, matrix, input)).toEqual(optimizeDay(visits, matrix, input));
    expect(fitRoute([visits[0]], matrix, input)?.totals.meters).toBe(1020);
  });
  it('refuse deux rendez-vous incompatibles et un lien de matrice indisponible', () => {
    expect(
      optimizeDay(
        [visits[1], { id: 'x', node: 2, seconds: 60, priority: 3, fixed: 120 }],
        matrix,
        day,
      ).plan,
    ).toBeNull();
    expect(fitRoute([visits[1], visits[2]], matrix, { ...day, lunch: null, end: 1500 })).toBeNull();
  });
});
