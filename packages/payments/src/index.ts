// Razorpay payments. Money rules: verify every signature, store each event once,
// never update a payment row (a refund is a new row), amounts in paise (integers).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config, newId, UserError } from '@kit/core';
import { schema, type Database } from '@kit/db';

const safeEqualHex = (a: string, b: string) => {
  const x = Buffer.from(a, 'hex'); const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};
const hmac = (secret: string, data: string) => createHmac('sha256', secret).update(data).digest('hex');

/** Webhook check: X-Razorpay-Signature = HMAC-SHA256(raw body, webhook secret). */
export function verifyWebhook(rawBody: string, signature: string | null | undefined, secret: string) {
  return !!signature && safeEqualHex(signature, hmac(secret, rawBody));
}
/** Checkout check: signature = HMAC-SHA256("order_id|payment_id", key secret). */
export function verifyCheckout(orderId: string, paymentId: string, signature: string, keySecret: string) {
  return safeEqualHex(signature, hmac(keySecret, `${orderId}|${paymentId}`));
}

/** Create an order to open Razorpay Checkout. Amount in rupees is converted to paise. */
export async function createOrder(amountRupees: number, receipt: string, notes: Record<string, string> = {}) {
  const cfg = config();
  if (!cfg.RAZORPAY_KEY_ID || !cfg.RAZORPAY_KEY_SECRET) throw new UserError('Payments are not set up (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).', 503);
  const amount = Math.round(amountRupees * 100);
  if (!Number.isInteger(amount) || amount < 100) throw new UserError('Amount must be at least ₹1.');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${cfg.RAZORPAY_KEY_ID}:${cfg.RAZORPAY_KEY_SECRET}`).toString('base64'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount, currency: 'INR', receipt, notes }),
  });
  const json: any = await res.json();
  if (!res.ok) throw new Error(json?.error?.description ?? `Razorpay HTTP ${res.status}`);
  return { orderId: json.id as string, amountPaise: amount, keyId: cfg.RAZORPAY_KEY_ID };
}

/** Store a payment event from a webhook. Same payment + same status twice = one row. */
export async function recordPaymentEvent(database: Database, event: any) {
  const p = event?.payload?.payment?.entity ?? event?.payload?.refund?.entity;
  if (!p) return null;
  const status = event.event === 'refund.processed' ? 'refunded' : p.status;
  const rows = await database.db.insert(schema.payments).values({
    id: newId('pay'), provider: 'razorpay', providerPaymentId: p.payment_id ?? p.id, orderId: p.order_id ?? null,
    status, amountPaise: p.amount, currency: p.currency ?? 'INR', contactId: p.notes?.contact_id ?? null, raw: event,
  }).onConflictDoNothing().returning();
  return rows[0] ?? null;
}
