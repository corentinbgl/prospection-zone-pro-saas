import { createApplication } from './application.js';

const port = Number(process.env.API_PORT ?? '3000');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('API_PORT invalide.');
const app = await createApplication();
app.enableShutdownHooks();
await app.listen(port, '127.0.0.1');
