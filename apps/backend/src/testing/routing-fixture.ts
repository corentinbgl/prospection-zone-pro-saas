import type { INestApplication } from '@nestjs/common';
import type { RoutePoint } from '@prospection/shared';
import { OsrmProvider } from '../routes/osrm.provider.js';

// This deterministic road matrix exists only in the isolated test harness.
export function installRoutingFixture(app: INestApplication) {
  const adapter = app.get(OsrmProvider);
  adapter.matrix = async (points) =>
    points.map((a, i) =>
      points.map((b, j) => {
        if (i === j) return { meters: 0, seconds: 0 };
        const meters =
          Math.round((Math.abs(a.lat - b.lat) + Math.abs(a.lon - b.lon)) * 91_000) + i * 17 + j * 9;
        return { meters, seconds: Math.ceil(meters / 12) + i };
      }),
    );
  adapter.geometry = async (points: RoutePoint[]) => points;
}
