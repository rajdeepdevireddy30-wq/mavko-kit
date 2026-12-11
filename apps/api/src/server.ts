import { existsSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { config, log } from '@kit/core';
import { openDatabase } from '@kit/db';
import { createAuth } from '@kit/auth';
import { startWorker } from '@kit/worker';
import { createApp, bus } from './app.ts';

process.env.TZ ??= 'Asia/Kolkata';
const cfg = config();
const database = await openDatabase();
const auth = createAuth(database);
const app = createApp({ database, auth });

// In production the API also serves the built dashboard (one address, no CORS).
const webDist = new URL('../../web/dist', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
if (existsSync(webDist)) {
  app.use('/*', serveStatic({ root: webDist }));
  app.get('*', serveStatic({ path: `${webDist}/index.html` }));
}

// With the built-in database there is one process, so the worker runs inside the API.
const worker = cfg.WORKER_INLINE === 'true' ? startWorker(database, { notify: (w) => bus.emit('change', w) }) : null;

const server = serve({ fetch: app.fetch, port: cfg.PORT }, (i) => log('info', 'api listening', { port: i.port, db: database.kind, workerInline: !!worker }));
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { worker?.stop(); server.close(); await database.close(); process.exit(0); });
