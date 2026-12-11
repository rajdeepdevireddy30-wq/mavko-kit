// Keep the lights on: health check, alerts (email and/or a webhook such as Slack/Discord),
// and a privacy "erase" for India's DPDP rules. Backups: scripts/backup.ts.
import { config, log, newId } from '@kit/core';
import { schema, sql, eq, queueStats, type Database } from '@kit/db';

const lastSent = new Map<string, number>();
/** Send an alert at most once per `key` every 30 minutes, so a broken thing doesn't spam you. */
export async function alert(key: string, message: string, send: { email?: (to: string, s: string, t: string) => Promise<unknown> } = {}) {
  const cfg = config();
  const now = Date.now();
  if ((lastSent.get(key) ?? 0) > now - 30 * 60_000) return false;
  lastSent.set(key, now);
  log('error', 'ALERT', { key, message });
  if (cfg.ALERT_WEBHOOK_URL) await fetch(cfg.ALERT_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `[${cfg.APP_NAME}] ${message}`, content: `[${cfg.APP_NAME}] ${message}` }) }).catch(() => {});
  if (cfg.ALERT_EMAIL && send.email) await send.email(cfg.ALERT_EMAIL, `[${cfg.APP_NAME}] alert: ${key}`, message).catch(() => {});
  return true;
}

export async function health(database: Database) {
  const started = Date.now();
  await database.query(sql`SELECT 1`);
  const q = Object.fromEntries((await queueStats(database)).map((r) => [r.status, r.n]));
  return { ok: true, db: database.kind, dbMs: Date.now() - started, queue: q };
}

/**
 * DPDP "right to erase": wipe a person's personal details and message text, keep the
 * consent history (proof we honoured the request) and money records (tax law).
 */
export async function eraseContact(database: Database, contactId: string, actor: string) {
  const { db } = database;
  const [c] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, contactId));
  if (!c) return false;
  await db.update(schema.contacts).set({ phone: `erased_${contactId}`, name: null, tags: [], consent: 'opted_out', deletedAt: new Date() })
    .where(eq(schema.contacts.id, contactId));
  await database.query(sql`UPDATE messages SET body = '[erased]', meta = '{}'::jsonb
    WHERE conversation_id IN (SELECT id FROM conversations WHERE contact_id = ${contactId})`);
  await db.insert(schema.consentLog).values({ id: newId('cl'), contactId, action: 'erased', channel: 'system', detail: `by ${actor}` });
  await db.insert(schema.auditLog).values({ id: newId('au'), actor, action: 'contact.erase', target: contactId });
  return true;
}
