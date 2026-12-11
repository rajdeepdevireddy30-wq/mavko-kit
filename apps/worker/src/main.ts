import { config, log } from '@kit/core';
import { openDatabase } from '@kit/db';
import { startWorker } from './worker.ts';

const cfg = config();
if (!cfg.DATABASE_URL) {
  log('error', 'The separate worker needs a real Postgres DATABASE_URL. With the built-in database, keep WORKER_INLINE=true and run only the API.');
  process.exit(1);
}
const database = await openDatabase();
const w = startWorker(database);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { w.stop(); await database.close(); process.exit(0); });
