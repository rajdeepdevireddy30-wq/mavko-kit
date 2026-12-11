// WhatsApp through Meta's official Cloud API.
// Rules built in (India): signed webhooks only; STOP blocks a person everywhere, for good;
// free text only within 24 hours of their last message, templates outside it;
// nothing is really sent unless WHATSAPP_LIVE_SEND=on (otherwise "dry_run").
// Baileys (WhatsApp Web) is NOT included: it breaks WhatsApp's terms and numbers get banned.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config, log, newId, maskPhone } from '@kit/core';
import { schema, sql, eq, and, type Database } from '@kit/db';

const GRAPH = process.env.WHATSAPP_GRAPH_VERSION ?? 'v24.0';
export const WINDOW_HOURS = 24;

/** Check Meta's X-Hub-Signature-256 header against the raw request body. */
export function verifySignature(rawBody: string, header: string | null | undefined, appSecret: string): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(header.slice(7), 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export type Inbound =
  | { kind: 'message'; id: string; from: string; name?: string; text: string; type: string; at: Date }
  | { kind: 'status'; id: string; status: string; to: string; at: Date; error?: string };

/** Turn Meta's nested webhook JSON into a flat list of messages and delivery updates. */
export function parseWebhook(payload: any): Inbound[] {
  const out: Inbound[] = [];
  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const v = change?.value ?? {};
      const names = new Map<string, string>((v.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages ?? []) {
        const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title
          ?? m.interactive?.list_reply?.title ?? (m.type ? `[${m.type}]` : '');
        out.push({ kind: 'message', id: m.id, from: normalizePhone(m.from), name: names.get(m.from), text, type: m.type, at: new Date(Number(m.timestamp) * 1000) });
      }
      for (const s of v.statuses ?? []) {
        out.push({ kind: 'status', id: s.id, status: s.status, to: normalizePhone(s.recipient_id), at: new Date(Number(s.timestamp) * 1000), error: s.errors?.[0]?.title });
      }
    }
  }
  return out;
}

/** Digits only, with country code. A bare 10-digit Indian mobile gets 91 in front. */
export function normalizePhone(p: string): string {
  const d = String(p ?? '').replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d;
}

const STOP = /^\s*(stop|unsubscribe|cancel|end|quit|band karo|बंद|रोको)\s*[.!]*\s*$/i;
const START = /^\s*(start|subscribe|resume|shuru|शुरू)\s*[.!]*\s*$/i;
export function consentKeyword(text: string): 'stop' | 'start' | null {
  if (STOP.test(text)) return 'stop';
  if (START.test(text)) return 'start';
  return null;
}

export const withinWindow = (lastInboundAt: Date | null | undefined, now = new Date()) =>
  !!lastInboundAt && now.getTime() - new Date(lastInboundAt).getTime() < WINDOW_HOURS * 3600_000;

export const CONSENT_NOTICE = (app: string) =>
  `Hi! You're chatting with ${app}. We use your messages only to help with your request. Reply STOP anytime to stop messages.`;

export type SendResult = { status: 'sent' | 'dry_run' | 'blocked' | 'failed'; providerId?: string; reason?: string };

/** Send a free-text message. Refuses if the person said STOP or the 24-hour window is closed. */
export async function sendText(contact: { phone: string; consent: string; lastInboundAt: Date | null }, body: string): Promise<SendResult> {
  if (contact.consent === 'opted_out') return { status: 'blocked', reason: 'person said STOP' };
  if (!withinWindow(contact.lastInboundAt)) return { status: 'blocked', reason: 'outside the 24-hour window: use an approved template' };
  return callGraph(contact.phone, { type: 'text', text: { body, preview_url: false } });
}

/** Send an approved template (needed outside the 24-hour window). Still blocked after STOP. */
export async function sendTemplate(contact: { phone: string; consent: string }, name: string, lang = 'en', params: string[] = []): Promise<SendResult> {
  if (contact.consent === 'opted_out') return { status: 'blocked', reason: 'person said STOP' };
  return callGraph(contact.phone, {
    type: 'template',
    template: { name, language: { code: lang }, components: params.length ? [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: t })) }] : [] },
  });
}

async function callGraph(to: string, message: Record<string, unknown>): Promise<SendResult> {
  const cfg = config();
  if (cfg.WHATSAPP_LIVE_SEND !== 'on' || !cfg.WHATSAPP_TOKEN || !cfg.WHATSAPP_PHONE_NUMBER_ID) {
    log('info', 'whatsapp dry run', { to: maskPhone(to), type: message.type });
    return { status: 'dry_run', providerId: `dry_${newId()}` };
  }
  const res = await fetch(`https://graph.facebook.com/${GRAPH}/${cfg.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...message }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    log('warn', 'whatsapp send failed', { to: maskPhone(to), code: json?.error?.code, msg: json?.error?.message });
    return { status: 'failed', reason: json?.error?.message ?? `HTTP ${res.status}` };
  }
  return { status: 'sent', providerId: json?.messages?.[0]?.id };
}

/**
 * Save one incoming message: contact, consent, conversation and message row.
 * Safe to run twice for the same WhatsApp message id (returns isNew=false).
 */
export async function recordInbound(database: Database, m: Extract<Inbound, { kind: 'message' }>) {
  const { db } = database;
  const cfg = config();
  const existing = await db.select({ id: schema.messages.id }).from(schema.messages).where(eq(schema.messages.providerId, m.id));
  if (existing.length) return { isNew: false as const };

  let [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.phone, m.from));
  const firstTime = !contact;
  if (!contact) {
    [contact] = await db.insert(schema.contacts).values({ id: newId('ct'), phone: m.from, name: m.name ?? null }).returning();
  }
  const keyword = consentKeyword(m.text);
  const patch: Partial<typeof schema.contacts.$inferInsert> = { lastInboundAt: m.at };
  if (m.name && !contact!.name) patch.name = m.name;
  if (keyword === 'stop') Object.assign(patch, { consent: 'opted_out', consentAt: m.at });
  // Messaging us first counts as opting in to replies about their own request.
  if (keyword === 'start' || (contact!.consent === 'unknown' && keyword !== 'stop')) Object.assign(patch, { consent: 'opted_in', consentAt: m.at });
  [contact] = await db.update(schema.contacts).set(patch).where(eq(schema.contacts.id, contact!.id)).returning();
  if (keyword || firstTime) {
    await db.insert(schema.consentLog).values({
      id: newId('cl'), contactId: contact!.id, channel: 'whatsapp',
      action: keyword === 'stop' ? 'opt_out' : 'opt_in', detail: keyword ? `said ${keyword.toUpperCase()}` : 'messaged first',
    });
  }

  let [conv] = await db.select().from(schema.conversations)
    .where(and(eq(schema.conversations.contactId, contact!.id), eq(schema.conversations.channel, 'whatsapp')));
  if (!conv) [conv] = await db.insert(schema.conversations).values({ id: newId('cv'), contactId: contact!.id }).returning();
  const [msg] = await db.insert(schema.messages).values({
    id: newId('msg'), conversationId: conv!.id, direction: 'in', author: 'contact', body: m.text,
    status: 'received', providerId: m.id, meta: { type: m.type }, createdAt: m.at,
  }).returning();
  await database.query(sql`UPDATE conversations SET unread = unread + 1, last_message_at = ${m.at.toISOString()}, status = 'open' WHERE id = ${conv!.id}`);
  log('info', 'whatsapp inbound saved', { from: maskPhone(m.from), app: cfg.APP_NAME });
  return { isNew: true as const, contact: contact!, conversation: conv!, message: msg!, keyword, firstTime };
}

/** Update a sent message with Meta's delivery status (sent, delivered, read, failed). */
export async function recordStatus(database: Database, s: Extract<Inbound, { kind: 'status' }>) {
  const order = ['queued', 'sent', 'delivered', 'read'];
  const [row] = await database.db.select().from(schema.messages).where(eq(schema.messages.providerId, s.id));
  if (!row) return false;
  const next = s.status === 'failed' ? 'failed' : s.status;
  if (next !== 'failed' && order.indexOf(next) <= order.indexOf(row.status)) return false; // never go backwards
  await database.db.update(schema.messages).set({ status: next, meta: { ...row.meta, ...(s.error ? { error: s.error } : {}) } })
    .where(eq(schema.messages.id, row.id));
  return true;
}

/** Send a reply into a conversation and store it. author = bot or team. */
export async function reply(database: Database, conversationId: string, body: string, author: 'bot' | 'team' | 'system', authorUserId?: string) {
  const { db } = database;
  const [conv] = await db.select().from(schema.conversations).where(eq(schema.conversations.id, conversationId));
  if (!conv) throw new Error('conversation not found');
  const [contact] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, conv.contactId));
  if (!contact || contact.deletedAt) throw new Error('contact not found');
  const result = await sendText(contact, body);
  const [msg] = await db.insert(schema.messages).values({
    id: newId('msg'), conversationId, direction: 'out', author, authorUserId: authorUserId ?? null, body,
    status: result.status === 'sent' ? 'sent' : result.status === 'dry_run' ? 'dry_run' : 'failed',
    providerId: result.providerId ?? null, meta: result.reason ? { reason: result.reason } : {},
  }).returning();
  await database.query(sql`UPDATE conversations SET last_message_at = now() WHERE id = ${conversationId}`);
  return { result, message: msg! };
}
