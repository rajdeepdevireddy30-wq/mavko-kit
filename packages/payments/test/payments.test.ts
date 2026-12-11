import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { openDatabase, schema } from '@kit/db';
import { verifyWebhook, verifyCheckout, recordPaymentEvent } from '../src/index.ts';

test('Razorpay signatures and count-once payments', async () => {
  const body = JSON.stringify({ event: 'payment.captured' });
  assert.equal(verifyWebhook(body, createHmac('sha256', 'whsec').update(body).digest('hex'), 'whsec'), true);
  assert.equal(verifyWebhook(body, 'deadbeef', 'whsec'), false);
  assert.equal(verifyCheckout('order_1', 'pay_1', createHmac('sha256', 'ks').update('order_1|pay_1').digest('hex'), 'ks'), true);
  assert.equal(verifyCheckout('order_1', 'pay_2', createHmac('sha256', 'ks').update('order_1|pay_1').digest('hex'), 'ks'), false);

  const d = await openDatabase({ dataDir: 'memory://' });
  const ev = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', status: 'captured', amount: 49900, currency: 'INR', notes: {} } } } };
  assert.ok(await recordPaymentEvent(d, ev));
  assert.equal(await recordPaymentEvent(d, ev), null, 'same webhook twice = one row');
  const refund = { event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 49900 } } } };
  assert.ok(await recordPaymentEvent(d, refund), 'a refund is a new row');
  assert.equal((await d.db.select().from(schema.payments)).length, 2);
  await d.close();
});
