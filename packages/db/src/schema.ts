// Database tables shared by every product. Rules:
// - Add, never overwrite: consent_log, payments and audit_log are insert-only.
// - Count once: events and payments have unique keys on the provider's id.
// - New tables or columns go in a NEW migration file; never edit an old one.
import { pgTable, text, timestamp, boolean, integer, jsonb, uniqueIndex, index } from 'drizzle-orm/pg-core';

const now = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

// --- Login (Better Auth core tables) ---
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  role: text('role').notNull().default('member'), // owner | admin | member
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
});
export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// --- People we talk to (buyers, leads, customers) ---
export const contacts = pgTable('contacts', {
  id: text('id').primaryKey(),
  phone: text('phone').notNull().unique(), // digits only, with country code: 919812345678
  name: text('name'),
  consent: text('consent').notNull().default('unknown'), // unknown | opted_in | opted_out
  consentAt: timestamp('consent_at', { withTimezone: true }),
  lastInboundAt: timestamp('last_inbound_at', { withTimezone: true }), // drives the 24-hour WhatsApp window
  tags: jsonb('tags').$type<string[]>().notNull().default([]),
  deletedAt: timestamp('deleted_at', { withTimezone: true }), // DPDP erase: personal fields wiped, row kept
  createdAt: now('created_at'),
});
export const consentLog = pgTable('consent_log', {
  id: text('id').primaryKey(),
  contactId: text('contact_id').notNull(),
  action: text('action').notNull(), // notice_sent | opt_in | opt_out | erase_request | erased
  channel: text('channel').notNull(),
  detail: text('detail'),
  at: now('at'),
}, (t) => [index('consent_log_contact').on(t.contactId)]);

// --- Inbox ---
export const conversations = pgTable('conversations', {
  id: text('id').primaryKey(),
  contactId: text('contact_id').notNull().references(() => contacts.id),
  channel: text('channel').notNull().default('whatsapp'),
  status: text('status').notNull().default('open'), // open | closed
  assignedUserId: text('assigned_user_id'),
  botEnabled: boolean('bot_enabled').notNull().default(true),
  unread: integer('unread').notNull().default(0),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  createdAt: now('created_at'),
}, (t) => [uniqueIndex('conversations_contact_channel').on(t.contactId, t.channel)]);
export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  conversationId: text('conversation_id').notNull().references(() => conversations.id),
  direction: text('direction').notNull(), // in | out
  author: text('author').notNull(), // contact | bot | team | system
  authorUserId: text('author_user_id'),
  body: text('body').notNull(),
  status: text('status').notNull(), // received | draft | queued | sent | delivered | read | failed | dry_run
  providerId: text('provider_id'), // WhatsApp message id, for counting once and status updates
  meta: jsonb('meta').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: now('created_at'),
}, (t) => [uniqueIndex('messages_provider_id').on(t.providerId), index('messages_conversation').on(t.conversationId, t.createdAt)]);

// --- Incoming webhooks and background jobs (one table = a simple Postgres queue) ---
export const events = pgTable('events', {
  id: text('id').primaryKey(),
  source: text('source').notNull(), // whatsapp | razorpay | job
  externalId: text('external_id').notNull(), // provider's event id; job key for jobs
  type: text('type').notNull(),
  payload: jsonb('payload').$type<unknown>().notNull(),
  status: text('status').notNull().default('pending'), // pending | processing | done | dead
  attempts: integer('attempts').notNull().default(0),
  runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
  lastError: text('last_error'),
  createdAt: now('created_at'),
  processedAt: timestamp('processed_at', { withTimezone: true }),
}, (t) => [uniqueIndex('events_source_external').on(t.source, t.externalId), index('events_pending').on(t.status, t.runAfter)]);

// --- Money (insert-only; a refund is a new row) ---
export const payments = pgTable('payments', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(), // razorpay
  providerPaymentId: text('provider_payment_id').notNull(),
  orderId: text('order_id'),
  status: text('status').notNull(), // authorized | captured | failed | refunded
  amountPaise: integer('amount_paise').notNull(),
  currency: text('currency').notNull().default('INR'),
  contactId: text('contact_id'),
  raw: jsonb('raw').$type<unknown>().notNull(),
  createdAt: now('created_at'),
}, (t) => [uniqueIndex('payments_once').on(t.provider, t.providerPaymentId, t.status)]);

// --- Who changed what (insert-only) ---
export const auditLog = pgTable('audit_log', {
  id: text('id').primaryKey(),
  actor: text('actor').notNull(), // user id, "bot", "system"
  action: text('action').notNull(),
  target: text('target'),
  before: jsonb('before'),
  after: jsonb('after'),
  at: now('at'),
});
