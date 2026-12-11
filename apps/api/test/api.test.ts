import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
process.env.WHATSAPP_APP_SECRET = 'test-app-secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test-rzp-secret';
process.env.AUTH_SECRET = 'test-secret-0123456789-abcdefghijklmnop';
const { resetConfigForTests } = await import('@kit/core');
resetConfigForTests();
const { openDatabase, schema } = await import('@kit/db');
const { createAuth } = await import('@kit/auth');
const { tick } = await import('@kit/worker');
const { createApp } = await import('../src/app.ts');

const database = await openDatabase({ dataDir: 'memory://' });
const app = createApp({ database, auth: createAuth(database) });
const base = 'http://localhost:4000';
const json = (body: unknown, cookie = '') => ({ method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = (r: Response) => r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

let owner = '';
test('first sign-up becomes owner, then sign-up closes', async () => {
  assert.equal((await (await app.request(`${base}/api/setup`)).json()).signupOpen, true);
  const r = await app.request(`${base}/api/auth/sign-up/email`, json({ name: 'Brij', email: 'owner@example.com', password: 'a-long-password' }));
  assert.equal(r.status, 200, await r.clone().text());
  owner = cookieOf(r);
  const me = await (await app.request(`${base}/api/me`, { headers: { Cookie: owner } })).json();
  assert.equal(me.role, 'owner');
  const again = await app.request(`${base}/api/auth/sign-up/email`, json({ name: 'X', email: 'x@example.com', password: 'a-long-password' }));
  assert.equal(again.status, 403);
  const add = await app.request(`${base}/api/team`, json({ name: 'Raj', email: 'raj@example.com', password: 'another-long-one' }, owner));
  assert.equal(add.status, 201);
  const login = await app.request(`${base}/api/auth/sign-in/email`, json({ email: 'raj@example.com', password: 'another-long-one' }));
  assert.equal(login.status, 200);
  const raj = cookieOf(login);
  assert.equal((await (await app.request(`${base}/api/me`, { headers: { Cookie: raj } })).json()).role, 'member');
  const forbidden = await app.request(`${base}/api/team`, json({ name: 'Y', email: 'y@example.com', password: 'another-long-one' }, raj));
  assert.equal(forbidden.status, 403, 'members cannot add people');
});

test('logged-out calls are refused', async () => {
  assert.equal((await app.request(`${base}/api/conversations`)).status, 401);
});

test('signed WhatsApp webhook -> queue -> worker -> inbox -> team reply (dry run)', async () => {
  const body = JSON.stringify({ entry: [{ changes: [{ value: {
    contacts: [{ wa_id: '919812345678', profile: { name: 'Asha' } }],
    messages: [{ id: 'wamid.X1', from: '919812345678', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: '2 BHK under 4 Cr?' } }],
  } }] }] });
  const bad = await app.request(`${base}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=00' } });
  assert.equal(bad.status, 401);
  const sig = 'sha256=' + createHmac('sha256', 'test-app-secret').update(body).digest('hex');
  for (let i = 0; i < 2; i++) {
    const ok = await app.request(`${base}/webhooks/whatsapp`, { method: 'POST', body, headers: { 'x-hub-signature-256': sig } });
    assert.equal(ok.status, 200);
  }
  assert.equal(await tick(database), 1, 'same webhook twice = one job');
  const convs = await (await app.request(`${base}/api/conversations`, { headers: { Cookie: owner } })).json();
  assert.equal(convs.length, 1);
  assert.equal(convs[0].name, 'Asha');
  assert.doesNotMatch(convs[0].phone, /9812345678/, 'phone is masked');
  const msgs = await (await app.request(`${base}/api/conversations/${convs[0].id}/messages`, { headers: { Cookie: owner } })).json();
  assert.deepEqual(msgs.map((m: any) => m.author), ['contact', 'system'], 'message + consent notice');
  const r = await app.request(`${base}/api/conversations/${convs[0].id}/reply`, json({ body: 'Sharing 3 options now' }, owner));
  assert.equal((await r.json()).result.status, 'dry_run');
});

test('Razorpay webhook is checked and stored once', async () => {
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_9', order_id: 'order_9', status: 'captured', amount: 99900, currency: 'INR', notes: {} } } } });
  const sig = createHmac('sha256', 'test-rzp-secret').update(body).digest('hex');
  for (let i = 0; i < 2; i++) {
    const r = await app.request(`${base}/webhooks/razorpay`, { method: 'POST', body, headers: { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'evt_9' } });
    assert.equal(r.status, 200);
  }
  await tick(database);
  assert.equal((await database.db.select().from(schema.payments)).length, 1);
  await database.close();
});
