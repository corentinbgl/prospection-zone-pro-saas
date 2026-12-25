import { createTestApplication } from './test-application.js';
import { testEnvironment } from './test-environment.js';
import { SearchWorker } from '../search/search-worker.js';
import { installSearchFixture } from './search-fixtures.js';

const app = await createTestApplication(process.env.PZ_VERIFY_OSRM === 'true');
if (process.env.PZ_TEST_LAUNCH === 'true') process.env.BILLING_TEST_LEGACY = 'false';
installSearchFixture(app);
const worker = app.get(SearchWorker);
const poll = setInterval(() => {
  void worker.step().catch(() => undefined);
}, 200);
poll.unref();
app.enableShutdownHooks();
await app.listen(testEnvironment().apiPort, '127.0.0.1');
