import { describe, expect, it, jest } from '@jest/globals';
import { osrmOrigin, OsrmProvider } from './osrm.provider.js';
describe('Adaptateur OSRM', () => {
  it('refuse les hôtes distants et limite les chemins calculés à l’origine locale', () => {
    expect(osrmOrigin('https://router.project-osrm.org')).toBeNull();
    expect(osrmOrigin('http://127.0.0.1:5000/path')).toBeNull();
    expect(osrmOrigin('http://127.0.0.1:5000')?.origin).toBe('http://127.0.0.1:5000');
  });
  it('réessaie une réponse 429 avec Retry-After et conserve les axes sans trajet', async () => {
    const initial = process.env.ROUTING_OSRM_URL;
    process.env.ROUTING_OSRM_URL = 'http://127.0.0.1:5000';
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '0' } }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'Ok',
            distances: [
              [0, 100],
              [null, 0],
            ],
            durations: [
              [0, 12],
              [null, 0],
            ],
          }),
        ),
      );
    try {
      const provider = new OsrmProvider();
      const matrix = await provider.matrix(
        [
          { lon: 5.385, lat: 43.88 },
          { lon: 5.39, lat: 43.88 },
        ],
        false,
      );
      expect(matrix[0][1]).toEqual({ meters: 100, seconds: 12 });
      expect(matrix[1][0]).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[0][0])).toContain('annotations=duration%2Cdistance');
    } finally {
      fetchMock.mockRestore();
      if (initial === undefined) delete process.env.ROUTING_OSRM_URL;
      else process.env.ROUTING_OSRM_URL = initial;
    }
  });
});
