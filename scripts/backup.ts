// Nightly backup: copies every table to a dated JSON file in ./backups (works with both
// the built-in database and real Postgres). For big Postgres databases prefer pg_dump.
// Keep a copy OFF this machine (e.g. upload the file to S3/Drive) - a backup on the same disk is not a backup.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, sql } from '@kit/db';

const d = await openDatabase();
const tables = (await d.query<{ table_name: string }>(sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`)).map((t) => t.table_name);
const out: Record<string, unknown[]> = {};
for (const t of tables) out[t] = t === 'session' || t === 'verification' ? [] : await d.query(sql.raw(`SELECT * FROM "${t}"`));
mkdirSync('backups', { recursive: true });
const file = join('backups', `backup-${new Date().toISOString().slice(0, 10)}.json`);
writeFileSync(file, JSON.stringify(out));
await d.close();
console.log(`Saved ${tables.length} tables to ${file} (login sessions skipped on purpose).`);
