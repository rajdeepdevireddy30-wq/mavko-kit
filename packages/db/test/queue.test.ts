import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, enqueue, claim, complete, fail, queueStats } from '../src/index.ts';

test('events are stored once, claimed once, retried, then dead', async () => {
  const d = await openDatabase({ dataDir: 'memory://' });
  assert.equal(await enqueue(d, { source: 'whatsapp', externalId: 'wamid.1', type: 'message', payload: { a: 1 } }), true);
  assert.equal(await enqueue(d, { source: 'whatsapp', externalId: 'wamid.1', type: 'message', payload: { a: 1 } }), false, 'same id twice = one row');
  const first = await claim(d);
  assert.equal(first.length, 1);
  assert.deepEqual(first[0]!.payload, { a: 1 });
  assert.equal((await claim(d)).length, 0, 'already claimed');
  assert.equal(await fail(d, first[0]!, new Error('boom')), 'retry');
  assert.equal((await claim(d)).length, 0, 'retry waits 30s');
  assert.equal(await fail(d, { ...first[0]!, attempts: 5 }, 'still broken'), 'dead');
  await enqueue(d, { source: 'job', externalId: 'k2', type: 'x', payload: {} });
  const [ev] = await claim(d);
  await complete(d, ev!.id);
  const stats = Object.fromEntries((await queueStats(d)).map((r) => [r.status, r.n]));
  assert.deepEqual(stats, { dead: 1, done: 1 });
  await d.close();
});
