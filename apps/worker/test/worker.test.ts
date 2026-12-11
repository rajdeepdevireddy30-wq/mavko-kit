import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, enqueue, schema } from '@kit/db';
import { tick } from '../src/worker.ts';

const msg = (id: string, text: string) => ({ kind: 'message', id, from: '919811111111', name: 'Meera', text, type: 'text', at: new Date().toISOString() });

test('first message gets the consent notice; after STOP nothing is sent', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const d = await openDatabase({ dataDir: 'memory://' });
  await enqueue(d, { source: 'whatsapp', externalId: 'a', type: 'message', payload: msg('a', 'hello') });
  await tick(d);
  await enqueue(d, { source: 'whatsapp', externalId: 'b', type: 'message', payload: msg('b', 'STOP') });
  await enqueue(d, { source: 'whatsapp', externalId: 'c', type: 'message', payload: msg('c', 'are you there?') });
  await tick(d);
  const rows = await d.db.select().from(schema.messages);
  const out = rows.filter((r) => r.direction === 'out');
  assert.equal(out.length, 1, 'only the first-time notice; no bot reply without a Claude key, nothing after STOP');
  assert.equal(out[0]!.author, 'system');
  await d.close();
});

test('a broken event is retried, not lost', async () => {
  const d = await openDatabase({ dataDir: 'memory://' });
  await enqueue(d, { source: 'whatsapp', externalId: 'bad', type: 'message', payload: { kind: 'message' } });
  await tick(d);
  const [ev] = await d.db.select().from(schema.events);
  assert.equal(ev!.status, 'pending');
  assert.equal(ev!.attempts, 1);
  assert.ok(ev!.lastError);
  await d.close();
});
