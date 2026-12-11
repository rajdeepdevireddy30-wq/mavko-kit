import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { openDatabase, schema, eq } from '@kit/db';
import { verifySignature, parseWebhook, consentKeyword, withinWindow, recordInbound, recordStatus, reply, sendText, normalizePhone } from '../src/index.ts';

const hook = (id: string, text: string, from = '919812345678') => ({
  entry: [{ changes: [{ value: {
    contacts: [{ wa_id: from, profile: { name: 'Asha' } }],
    messages: [{ id, from, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
  } }] }],
});

test('signature check accepts only the real secret', () => {
  const body = JSON.stringify(hook('w1', 'hi'));
  const sig = 'sha256=' + createHmac('sha256', 'shh').update(body).digest('hex');
  assert.equal(verifySignature(body, sig, 'shh'), true);
  assert.equal(verifySignature(body, sig, 'wrong'), false);
  assert.equal(verifySignature(body + ' ', sig, 'shh'), false);
  assert.equal(verifySignature(body, undefined, 'shh'), false);
});

test('webhook parsing, phones, keywords and the 24-hour window', () => {
  const [m] = parseWebhook(hook('w1', '2 BHK under 4 Cr'));
  assert.equal(m!.kind, 'message');
  assert.equal(m!.kind === 'message' && m!.name, 'Asha');
  assert.equal(normalizePhone('98123 45678'), '919812345678');
  assert.equal(consentKeyword('STOP'), 'stop');
  assert.equal(consentKeyword(' stop! '), 'stop');
  assert.equal(consentKeyword('please stop sending flats in andheri'), null, 'only the whole message counts');
  assert.equal(consentKeyword('Start'), 'start');
  assert.equal(withinWindow(new Date(Date.now() - 23 * 3600_000)), true);
  assert.equal(withinWindow(new Date(Date.now() - 25 * 3600_000)), false);
  assert.equal(withinWindow(null), false);
});

test('inbound is saved once; STOP blocks replies; replies are dry-run by default', async () => {
  const d = await openDatabase({ dataDir: 'memory://' });
  const [m1] = parseWebhook(hook('wamid.A', 'Hi, 2 BHK?'));
  const first = await recordInbound(d, m1 as any);
  assert.equal(first.isNew, true);
  assert.equal(first.isNew && first.contact.consent, 'opted_in');
  assert.equal((await recordInbound(d, m1 as any)).isNew, false, 'same WhatsApp id twice = one message');

  const out = await reply(d, first.isNew ? first.conversation.id : '', 'Here are 3 flats', 'bot');
  assert.equal(out.result.status, 'dry_run');
  assert.equal(await recordStatus(d, { kind: 'status', id: out.message.providerId!, status: 'delivered', to: '919812345678', at: new Date() }), true);

  const [stop] = parseWebhook(hook('wamid.B', 'STOP'));
  await recordInbound(d, stop as any);
  const [c] = await d.db.select().from(schema.contacts).where(eq(schema.contacts.phone, '919812345678'));
  assert.equal(c!.consent, 'opted_out');
  assert.equal((await sendText(c!, 'one more flat?')).status, 'blocked');
  const log = await d.db.select().from(schema.consentLog);
  assert.deepEqual(log.map((l) => l.action).sort(), ['opt_in', 'opt_out']);
  await d.close();
});
