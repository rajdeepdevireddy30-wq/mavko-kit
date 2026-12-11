// A small job queue inside Postgres (the "events" table). Webhooks are saved here first,
// answered with 200 straight away, then processed by the worker. Safe to run twice:
// the same provider event id is stored only once.
import { sql } from 'drizzle-orm';
import { newId } from '@kit/core';
import type { Database } from './client.ts';

export interface QueuedEvent { id: string; source: string; external_id: string; type: string; payload: unknown; attempts: number }

/** Save an event once. Returns false if this provider event id was already saved. */
export async function enqueue(database: Database, e: { source: string; externalId: string; type: string; payload: unknown; runAfter?: Date }): Promise<boolean> {
  const rows = await database.query<{ id: string }>(sql`
    INSERT INTO events (id, source, external_id, type, payload, run_after)
    VALUES (${newId('evt')}, ${e.source}, ${e.externalId}, ${e.type}, ${JSON.stringify(e.payload)}::jsonb, ${(e.runAfter ?? new Date()).toISOString()})
    ON CONFLICT (source, external_id) DO NOTHING RETURNING id`);
  return rows.length > 0;
}

/** Take up to `limit` due events and mark them processing. Two workers never get the same one. */
export async function claim(database: Database, limit = 10): Promise<QueuedEvent[]> {
  return database.query<QueuedEvent>(sql`
    UPDATE events SET status = 'processing', attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM events WHERE status = 'pending' AND run_after <= now()
      ORDER BY created_at LIMIT ${limit} FOR UPDATE SKIP LOCKED)
    RETURNING id, source, external_id, type, payload, attempts`);
}

export async function complete(database: Database, id: string) {
  await database.query(sql`UPDATE events SET status = 'done', processed_at = now(), last_error = NULL WHERE id = ${id}`);
}

export const MAX_ATTEMPTS = 5;
/** Retry later with growing gaps (30s, 2m, 8m, 32m); after MAX_ATTEMPTS it goes to "dead" for a human. */
export async function fail(database: Database, ev: QueuedEvent, error: unknown): Promise<'retry' | 'dead'> {
  const msg = String(error instanceof Error ? error.message : error).slice(0, 500);
  if (ev.attempts >= MAX_ATTEMPTS) {
    await database.query(sql`UPDATE events SET status = 'dead', last_error = ${msg} WHERE id = ${ev.id}`);
    return 'dead';
  }
  const delaySec = 30 * 4 ** (ev.attempts - 1);
  await database.query(sql`UPDATE events SET status = 'pending', last_error = ${msg},
    run_after = now() + make_interval(secs => ${delaySec}) WHERE id = ${ev.id}`);
  return 'retry';
}

/** Put events stuck in "processing" (worker crashed) back in the queue. */
export async function requeueStuck(database: Database, olderThanMinutes = 10) {
  await database.query(sql`UPDATE events SET status = 'pending'
    WHERE status = 'processing' AND (processed_at IS NULL) AND created_at < now() - make_interval(mins => ${olderThanMinutes})`);
}

export async function queueStats(database: Database) {
  return database.query<{ status: string; n: number }>(sql`SELECT status, count(*)::int AS n FROM events GROUP BY status`);
}
