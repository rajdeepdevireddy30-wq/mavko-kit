// The API: answers the dashboard and receives webhooks. Webhooks are checked, saved to the
// queue and answered with 200 straight away; the worker does the real work.
import { EventEmitter } from 'node:events';
import { Hono, type Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { HTTPException } from 'hono/http-exception';
import { config, log, newId, maskPhone, UserError } from '@kit/core';
import { schema, sql, eq, desc, enqueue, type Database } from '@kit/db';
import { currentUser, signupOpen, type Auth, type SessionUser } from '@kit/auth';
import { verifySignature, parseWebhook, normalizePhone, reply } from '@kit/whatsapp';
import { verifyWebhook, createOrder } from '@kit/payments';
import { ask } from '@kit/ai';
import { health, eraseContact } from '@kit/ops';

export const bus = new EventEmitter();
bus.setMaxListeners(200);

type Env = { Variables: { user: SessionUser } };

export function createApp({ database, auth }: { database: Database; auth: Auth }) {
  const cfg = config();
  const { db } = database;
  const app = new Hono<Env>();

  app.onError((err, c) => {
    if (err instanceof UserError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof HTTPException) return err.getResponse();
    log('error', 'request failed', { path: c.req.path, error: String(err) });
    return c.json({ error: 'Something went wrong. It has been logged.' }, 500);
  });

  app.get('/healthz', async (c) => c.json(await health(database)));

  // ---------- Login ----------
  app.get('/api/setup', async (c) => c.json({ appName: cfg.APP_NAME, signupOpen: await signupOpen(database) }));
  app.post('/api/auth/sign-up/email', async (c, next) => {
    if (!(await signupOpen(database))) return c.json({ error: 'Sign-up is closed. Ask the owner to add you.' }, 403);
    return next();
  });
  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));

  // ---------- Webhooks (no login; checked by signature instead) ----------
  app.get('/webhooks/whatsapp', (c) => {
    const ok = c.req.query('hub.mode') === 'subscribe' && !!cfg.WHATSAPP_VERIFY_TOKEN && c.req.query('hub.verify_token') === cfg.WHATSAPP_VERIFY_TOKEN;
    return ok ? c.text(c.req.query('hub.challenge') ?? '') : c.text('forbidden', 403);
  });
  app.post('/webhooks/whatsapp', async (c) => {
    const raw = await c.req.text();
    if (!cfg.WHATSAPP_APP_SECRET) return c.text('WHATSAPP_APP_SECRET not set', 503);
    if (!verifySignature(raw, c.req.header('x-hub-signature-256'), cfg.WHATSAPP_APP_SECRET)) return c.text('bad signature', 401);
    for (const item of parseWebhook(JSON.parse(raw))) {
      const externalId = item.kind === 'message' ? item.id : `${item.id}:${item.status}`;
      await enqueue(database, { source: 'whatsapp', externalId, type: item.kind, payload: item });
    }
    return c.text('ok');
  });
  app.post('/webhooks/razorpay', async (c) => {
    const raw = await c.req.text();
    if (!cfg.RAZORPAY_WEBHOOK_SECRET) return c.text('RAZORPAY_WEBHOOK_SECRET not set', 503);
    if (!verifyWebhook(raw, c.req.header('x-razorpay-signature'), cfg.RAZORPAY_WEBHOOK_SECRET)) return c.text('bad signature', 401);
    const ev = JSON.parse(raw);
    const externalId = c.req.header('x-razorpay-event-id') ?? `${ev.event}:${ev.payload?.payment?.entity?.id ?? newId()}`;
    await enqueue(database, { source: 'razorpay', externalId, type: ev.event, payload: ev });
    return c.text('ok');
  });

  // ---------- Everything below needs a logged-in teammate ----------
  const api = new Hono<Env>();
  api.use('*', async (c, next) => {
    const user = await currentUser(auth, c.req.raw.headers);
    if (!user) return c.json({ error: 'Please log in.' }, 401);
    c.set('user', user);
    await next();
  });
  const requireRole = (c: Context<Env>, ...roles: string[]) => {
    if (!roles.includes(c.get('user').role)) throw new UserError('Only the owner or an admin can do this.', 403);
  };

  api.get('/me', (c) => c.json(c.get('user')));

  api.get('/team', async (c) => c.json(await db.select({ id: schema.user.id, name: schema.user.name, email: schema.user.email, role: schema.user.role }).from(schema.user)));
  api.post('/team', async (c) => {
    requireRole(c, 'owner', 'admin');
    const { name, email, password } = await c.req.json<{ name: string; email: string; password: string }>();
    if (!name || !email || !password || password.length < 10) throw new UserError('Name, email and a 10+ character password are needed.');
    const r = await auth.api.signUpEmail({ body: { name, email, password } });
    await db.insert(schema.auditLog).values({ id: newId('au'), actor: c.get('user').id, action: 'team.add', target: r.user.id });
    return c.json({ id: r.user.id }, 201);
  });

  // Inbox
  api.get('/conversations', async (c) => {
    const rows = await database.query<any>(sql`
      SELECT cv.id, cv.status, cv.unread, cv.bot_enabled AS "botEnabled", cv.last_message_at AS "lastMessageAt",
             ct.id AS "contactId", ct.name, ct.phone, ct.consent,
             (SELECT body FROM messages m WHERE m.conversation_id = cv.id ORDER BY created_at DESC LIMIT 1) AS "lastMessage"
      FROM conversations cv JOIN contacts ct ON ct.id = cv.contact_id
      WHERE ct.deleted_at IS NULL ORDER BY cv.last_message_at DESC NULLS LAST LIMIT 200`);
    return c.json(rows.map((r) => ({ ...r, phone: maskPhone(r.phone) })));
  });
  api.get('/conversations/:id/messages', async (c) => {
    const rows = await db.select().from(schema.messages).where(eq(schema.messages.conversationId, c.req.param('id')))
      .orderBy(desc(schema.messages.createdAt)).limit(500);
    return c.json(rows.reverse());
  });
  api.post('/conversations/:id/reply', async (c) => {
    const { body } = await c.req.json<{ body: string }>();
    if (!body?.trim()) throw new UserError('Message is empty.');
    const out = await reply(database, c.req.param('id'), body.trim(), 'team', c.get('user').id);
    bus.emit('change', 'inbox');
    return c.json(out);
  });
  api.post('/conversations/:id/read', async (c) => {
    await db.update(schema.conversations).set({ unread: 0 }).where(eq(schema.conversations.id, c.req.param('id')));
    return c.json({ ok: true });
  });
  api.patch('/conversations/:id', async (c) => {
    const body = await c.req.json<{ botEnabled?: boolean; status?: 'open' | 'closed' }>();
    const patch: Record<string, unknown> = {};
    if (typeof body.botEnabled === 'boolean') patch.botEnabled = body.botEnabled;
    if (body.status === 'open' || body.status === 'closed') patch.status = body.status;
    await db.update(schema.conversations).set(patch).where(eq(schema.conversations.id, c.req.param('id')));
    bus.emit('change', 'inbox');
    return c.json({ ok: true });
  });

  // Contacts + privacy
  api.post('/contacts/:id/erase', async (c) => {
    requireRole(c, 'owner', 'admin');
    await eraseContact(database, c.req.param('id'), c.get('user').id);
    bus.emit('change', 'inbox');
    return c.json({ ok: true });
  });

  // Team assistant ("Ask")
  api.post('/ask', async (c) => {
    const { question } = await c.req.json<{ question: string }>();
    const r = await ask({ tier: 'smart', system: `You help the ${cfg.APP_NAME} team. Answer briefly and plainly.`, messages: [{ role: 'user', content: question }] });
    if (r.offline) return c.json({ answer: 'Claude is off: add ANTHROPIC_API_KEY to .env.', offline: true });
    return c.json({ answer: r.refused ? 'Claude declined to answer this one.' : r.text, model: r.model });
  });

  // Payments
  api.post('/payments/order', async (c) => {
    requireRole(c, 'owner', 'admin');
    const { amountRupees, receipt } = await c.req.json<{ amountRupees: number; receipt?: string }>();
    return c.json(await createOrder(amountRupees, receipt ?? newId('rcpt')));
  });

  // Live updates for the dashboard (Server-Sent Events)
  api.get('/stream', (c) => streamSSE(c, async (stream) => {
    let alive = true;
    const send = (what: string) => { if (alive) void stream.writeSSE({ event: 'change', data: what }); };
    bus.on('change', send);
    // A separate worker process can't reach this bus, so also check the database every 3 seconds.
    let last = '';
    while (alive) {
      const [v] = await database.query<{ v: string }>(sql`SELECT count(*)::text || ':' || coalesce(max(created_at)::text, '') AS v FROM messages`);
      if (last && v!.v !== last) send('inbox');
      last = v!.v;
      await stream.writeSSE({ event: 'ping', data: '' });
      await stream.sleep(3000);
    }
    stream.onAbort(() => { alive = false; bus.off('change', send); });
  }));

  // Dev only: pretend a WhatsApp message arrived (no Meta account needed).
  if (cfg.NODE_ENV !== 'production') {
    api.post('/dev/simulate-whatsapp', async (c) => {
      const { from, name, text } = await c.req.json<{ from: string; name?: string; text: string }>();
      const id = `sim.${newId()}`;
      await enqueue(database, { source: 'whatsapp', externalId: id, type: 'message', payload: { kind: 'message', id, from: normalizePhone(from), name, text, type: 'text', at: new Date() } });
      return c.json({ ok: true, id });
    });
  }

  app.route('/api', api);
  return app;
}
export type AppType = ReturnType<typeof createApp>;
