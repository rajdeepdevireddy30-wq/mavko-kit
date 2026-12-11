// One database handle for the whole app.
// No DATABASE_URL -> built-in Postgres (PGlite) saved in DATA_DIR: zero setup on a laptop.
// DATABASE_URL set -> real Postgres (Supabase, RDS, Docker). Same tables, same code.
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql, type SQL } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import { config, log } from '@kit/core';
import * as schema from './schema.ts';

export type DB = ReturnType<typeof drizzlePglite<typeof schema>>;
export interface Database {
  db: DB;
  kind: 'pglite' | 'postgres';
  /** Run raw SQL that returns rows, the same way on both engines. */
  query<T = Record<string, unknown>>(q: SQL): Promise<T[]>;
  close(): Promise<void>;
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function openDatabase(opts: { url?: string; dataDir?: string; migrate?: boolean } = {}): Promise<Database> {
  const cfg = config();
  const url = opts.url ?? cfg.DATABASE_URL;
  let database: Database;
  let execMany: (text: string) => Promise<unknown>;

  if (url) {
    const client = postgres(url, { max: 10, prepare: false, onnotice: () => {} });
    const db = drizzlePostgres({ client, schema }) as unknown as DB;
    execMany = (text) => client.unsafe(text);
    database = {
      db, kind: 'postgres',
      query: async (q) => (await db.execute(q)) as unknown as never[],
      close: () => client.end(),
    };
  } else {
    const dir = opts.dataDir ?? join(cfg.DATA_DIR, 'pglite');
    if (dir !== 'memory://') mkdirSync(dir, { recursive: true });
    const client = new PGlite(dir);
    const db = drizzlePglite({ client, schema });
    execMany = (text) => client.exec(text);
    database = {
      db, kind: 'pglite',
      query: async (q) => ((await db.execute(q)) as unknown as { rows: never[] }).rows,
      close: () => client.close(),
    };
  }
  if (opts.migrate !== false) await migrate(database, execMany);
  return database;
}

/** Apply every migrations/*.sql file not applied yet, in name order. */
async function migrate(database: Database, execMany: (text: string) => Promise<unknown>) {
  await execMany('CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());');
  const done = new Set((await database.query<{ name: string }>(sql`SELECT name FROM _migrations`)).map((r) => r.name));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue;
    await execMany(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    await database.query(sql`INSERT INTO _migrations (name) VALUES (${file})`);
    log('info', 'migration applied', { file });
  }
}
