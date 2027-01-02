import { createApplication } from './application.js';

const origin = process.env.RENDER_EXTERNAL_URL;
const key = process.env.PILOT_ACCESS_KEY;
const port = Number(process.env.PORT ?? 10000);
if (
  process.env.NODE_ENV !== 'production' ||
  !origin ||
  !key ||
  key.length < 32 ||
  !process.env.NEON_DATABASE_URL ||
  !process.env.BREVO_API_KEY ||
  !process.env.BREVO_SENDER ||
  process.env.BILLING_MODE !== 'local' ||
  process.env.STRIPE_ENABLED !== 'false' ||
  process.env.ROUTING_OSRM_URL ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
) {
  throw new Error('Configuration de préproduction incomplète ou incompatible.');
}
process.env.APP_ORIGIN = origin;
process.env.APP_PUBLIC_URL = origin;
process.env.SEARCH_BACKGROUND_COMMUNES ??= '84007,13027';
const app = await createApplication({ key });
app.enableShutdownHooks();
await app.listen(port, '0.0.0.0');
