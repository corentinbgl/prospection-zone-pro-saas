import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export function testEnvironment() {
  const values = parseEnv(
    readFileSync(new URL('../../../../infra/docker/test.env', import.meta.url), 'utf8'),
  );
  if (
    values.POSTGRES_HOST !== '127.0.0.1' ||
    values.POSTGRES_PORT !== '55433' ||
    values.POSTGRES_DB !== 'prospection_zone_pro_test' ||
    values.POSTGRES_USER !== 'prospection_test' ||
    values.NODE_ENV !== 'test' ||
    values.MAILPIT_SMTP_PORT !== '11025' ||
    values.MAILPIT_HTTP_PORT !== '18025' ||
    values.API_PORT !== '13000' ||
    values.APP_ORIGIN !== 'http://127.0.0.1:14200'
  ) {
    throw new Error('La configuration doit cibler exclusivement la pile Docker de test.');
  }
  return {
    values,
    apiPort: Number(values.API_PORT),
    appOrigin: values.APP_ORIGIN,
    mailpitOrigin: `http://127.0.0.1:${values.MAILPIT_HTTP_PORT}`,
  };
}
