// Shared basics: settings from the environment, logging, ids and errors.
// Every other block imports from here, so a product only fills in .env.
import { z } from 'zod';
import { randomUUID } from 'node:crypto';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('MAVKO product'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),
  PORT: z.coerce.number().default(4000),
  TZ: z.string().default('Asia/Kolkata'),
  // Empty DATABASE_URL = built-in Postgres (PGlite) stored in DATA_DIR. Set it for real Postgres/Supabase.
  DATABASE_URL: z.string().optional(),
  DATA_DIR: z.string().default('./data'),
  AUTH_SECRET: z.string().min(32, 'use 32+ random characters').optional(),
  // Blocks below are all optional: a block with no keys runs in safe "dry run" mode.
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_LIVE_SEND: z.enum(['on', 'off']).default('off'),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL_SMART: z.string().default('claude-opus-5-5'),
  AI_MODEL_FAST: z.string().default('claude-haiku-5-5'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('MAVKO <hello@example.com>'),
  ALERT_EMAIL: z.string().optional(),
  ALERT_WEBHOOK_URL: z.string().url().optional(),
  WORKER_INLINE: z.enum(['true', 'false']).default('true'),
});
export type Config = z.infer<typeof Env>;

let cached: Config | undefined;
/** Read and check settings once. Throws a readable error if a value is wrong. */
export function config(overrides: Partial<Record<keyof Config, string>> = {}): Config {
  if (cached && Object.keys(overrides).length === 0) return cached;
  const raw = Object.fromEntries(
    Object.entries({ ...process.env, ...overrides }).filter(([, v]) => v !== undefined && v !== ''),
  );
  const parsed = Env.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Settings problem in .env:\n${lines}`);
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.AUTH_SECRET) {
    throw new Error('AUTH_SECRET must be set in production (32+ random characters).');
  }
  if (Object.keys(overrides).length === 0) cached = parsed.data;
  return parsed.data;
}
export function resetConfigForTests() { cached = undefined; }

type Level = 'debug' | 'info' | 'warn' | 'error';
/** One-line JSON logs, easy to search. Never pass secrets or full phone numbers. */
export function log(level: Level, msg: string, data: Record<string, unknown> = {}) {
  if (level === 'debug' && process.env.LOG_DEBUG !== '1') return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...data });
  (level === 'error' || level === 'warn' ? console.error : console.log)(line);
}

export const newId = (prefix = '') => (prefix ? `${prefix}_` : '') + randomUUID().replace(/-/g, '').slice(0, 20);

/** Errors that are safe to show the user. Anything else becomes "Something went wrong". */
export class UserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Mask a phone number for logs and screens: +91 98•••••210 */
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.length < 6) return '•••';
  return `+${d.slice(0, d.length - 10 || 2)} ${d.slice(-10, -8)}•••••${d.slice(-3)}`;
}
