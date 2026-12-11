// The always-on worker: takes saved webhook events from the queue and handles them.
// Run it as its own process on a normal server (never serverless): `npm run worker`.
import { log, maskPhone, config } from '@kit/core';
import { claim, complete, fail, requeueStuck, schema, eq, desc, type Database, type QueuedEvent } from '@kit/db';
import { recordInbound, recordStatus, reply, CONSENT_NOTICE, type Inbound } from '@kit/whatsapp';
import { recordPaymentEvent } from '@kit/payments';
import { alert } from '@kit/ops';
import { onInboundMessage } from './handlers.ts';

export type Notify = (what: string) => void;

export async function processEvent(database: Database, ev: QueuedEvent, notify: Notify = () => {}) {
  if (ev.source === 'whatsapp' && ev.type === 'message') {
    const m = ev.payload as Extract<Inbound, { kind: 'message' }>;
    const saved = await recordInbound(database, { ...m, at: new Date(m.at) });
    if (!saved.isNew) return;
    notify('inbox');
    if (saved.keyword === 'stop') return; // never reply after STOP
    if (saved.firstTime) await reply(database, saved.conversation.id, CONSENT_NOTICE(config().APP_NAME), 'system');
    if (!saved.conversation.botEnabled || saved.keyword) return;
    const recent = await database.db.select().from(schema.messages)
      .where(eq(schema.messages.conversationId, saved.conversation.id)).orderBy(desc(schema.messages.createdAt)).limit(12);
    const history = recent.reverse().filter((r) => r.id !== saved.message.id && r.author !== 'system')
      .map((r) => ({ role: r.direction === 'in' ? 'user' as const : 'assistant' as const, content: r.body }));
    const text = await onInboundMessage({ database, conversationId: saved.conversation.id, contactName: saved.contact.name, text: m.text, history });
    if (text) { await reply(database, saved.conversation.id, text, 'bot'); notify('inbox'); }
    return;
  }
  if (ev.source === 'whatsapp' && ev.type === 'status') {
    const s = ev.payload as Extract<Inbound, { kind: 'status' }>;
    if (await recordStatus(database, { ...s, at: new Date(s.at) })) notify('inbox');
    return;
  }
  if (ev.source === 'razorpay') {
    await recordPaymentEvent(database, ev.payload);
    notify('payments');
    return;
  }
  log('warn', 'no handler for event', { source: ev.source, type: ev.type });
}

/** Run one pass over the queue. Returns how many events were handled. */
export async function tick(database: Database, notify?: Notify): Promise<number> {
  const batch = await claim(database, 10);
  for (const ev of batch) {
    try {
      await processEvent(database, ev, notify);
      await complete(database, ev.id);
    } catch (e) {
      const outcome = await fail(database, ev, e);
      log('warn', 'event failed', { id: ev.id, source: ev.source, outcome, error: String(e) });
      if (outcome === 'dead') await alert(`dead:${ev.source}`, `An ${ev.source} event failed 5 times and needs a look (id ${ev.id}).`);
    }
  }
  return batch.length;
}

/** Keep processing until stop() is called. */
export function startWorker(database: Database, opts: { intervalMs?: number; notify?: Notify } = {}) {
  let running = true;
  let timer: NodeJS.Timeout | undefined;
  const loop = async () => {
    if (!running) return;
    try {
      const n = await tick(database, opts.notify);
      timer = setTimeout(loop, n > 0 ? 50 : opts.intervalMs ?? 1000);
    } catch (e) {
      log('error', 'worker loop error', { error: String(e) });
      timer = setTimeout(loop, 5000);
    }
  };
  const stuck = setInterval(() => requeueStuck(database).catch(() => {}), 5 * 60_000);
  void loop();
  log('info', 'worker started', {});
  return { stop: () => { running = false; clearTimeout(timer); clearInterval(stuck); } };
}
export { maskPhone };
