import { describe, expect, it, jest } from '@jest/globals';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

describe('GET /api/health', () => {
  it('renvoie le statut disponible après une requête PostgreSQL réussie', async () => {
    const query = jest
      .fn<(sql: string) => Promise<unknown>>()
      .mockResolvedValue([{ '?column?': 1 }]);
    const controller = new HealthController(new HealthService({ query }));

    await expect(controller.getHealth()).resolves.toEqual({ status: 'ok', database: 'up' });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('renvoie une erreur 503 avec un message public si PostgreSQL est indisponible', async () => {
    const query = jest
      .fn<(sql: string) => Promise<unknown>>()
      .mockRejectedValue(new Error('connection refused'));
    const controller = new HealthController(new HealthService({ query }));

    await expect(controller.getHealth()).rejects.toMatchObject({
      status: 503,
      response: { status: 'unavailable', database: 'down' },
    });
  });
});
