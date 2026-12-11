import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, schema, eq } from '@kit/db';
import { parseWebhook, recordInbound } from '@kit/whatsapp';
import { eraseContact, health } from '../src/index.ts';

test('erase wipes personal data but keeps the consent trail', async () => {
  const d = await openDatabase({ dataDir: 'memory://' });
  const [m] = parseWebhook({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '919800000001', profile: { name: 'Ravi' } }], messages: [{ id: 'w9', from: '919800000001', timestamp: '1765500000', type: 'text', text: { body: 'my flat is 1202, call 9800000001' } }] } }] }] });
  const r = await recordInbound(d, m as any);
  assert.ok(r.isNew);
  assert.equal(await eraseContact(d, r.contact.id, 'user_owner'), true);
  const [c] = await d.db.select().from(schema.contacts).where(eq(schema.contacts.id, r.contact.id));
  assert.equal(c!.name, null);
  assert.match(c!.phone, /^erased_/);
  const msgs = await d.db.select().from(schema.messages);
  assert.ok(msgs.every((x) => x.body === '[erased]'));
  const trail = await d.db.select().from(schema.consentLog).where(eq(schema.consentLog.contactId, r.contact.id));
  assert.ok(trail.some((t) => t.action === 'erased'));
  assert.equal((await health(d)).ok, true);
  await d.close();
});
