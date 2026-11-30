export type HealthResponse =
  { status: 'ok'; database: 'up' } | { status: 'unavailable'; database: 'down' };
