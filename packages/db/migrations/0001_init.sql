-- 0001: base tables for every MAVKO kit product. Never edit; add 0002_*.sql instead.
CREATE TABLE IF NOT EXISTS "user" (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false, image text, role text NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS session (
  id text PRIMARY KEY, expires_at timestamptz NOT NULL, token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  ip_address text, user_agent text, user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS account (
  id text PRIMARY KEY, account_id text NOT NULL, provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  access_token text, refresh_token text, id_token text,
  access_token_expires_at timestamptz, refresh_token_expires_at timestamptz, scope text, password text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL, expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS contacts (
  id text PRIMARY KEY, phone text NOT NULL UNIQUE, name text,
  consent text NOT NULL DEFAULT 'unknown', consent_at timestamptz, last_inbound_at timestamptz,
  tags jsonb NOT NULL DEFAULT '[]', deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS consent_log (
  id text PRIMARY KEY, contact_id text NOT NULL, action text NOT NULL, channel text NOT NULL,
  detail text, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS consent_log_contact ON consent_log (contact_id);

CREATE TABLE IF NOT EXISTS conversations (
  id text PRIMARY KEY, contact_id text NOT NULL REFERENCES contacts(id),
  channel text NOT NULL DEFAULT 'whatsapp', status text NOT NULL DEFAULT 'open',
  assigned_user_id text, bot_enabled boolean NOT NULL DEFAULT true, unread integer NOT NULL DEFAULT 0,
  last_message_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS conversations_contact_channel ON conversations (contact_id, channel);
CREATE TABLE IF NOT EXISTS messages (
  id text PRIMARY KEY, conversation_id text NOT NULL REFERENCES conversations(id),
  direction text NOT NULL, author text NOT NULL, author_user_id text, body text NOT NULL,
  status text NOT NULL, provider_id text, meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS messages_provider_id ON messages (provider_id);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS events (
  id text PRIMARY KEY, source text NOT NULL, external_id text NOT NULL, type text NOT NULL,
  payload jsonb NOT NULL, status text NOT NULL DEFAULT 'pending', attempts integer NOT NULL DEFAULT 0,
  run_after timestamptz NOT NULL DEFAULT now(), last_error text,
  created_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS events_source_external ON events (source, external_id);
CREATE INDEX IF NOT EXISTS events_pending ON events (status, run_after);

CREATE TABLE IF NOT EXISTS payments (
  id text PRIMARY KEY, provider text NOT NULL, provider_payment_id text NOT NULL, order_id text,
  status text NOT NULL, amount_paise integer NOT NULL, currency text NOT NULL DEFAULT 'INR',
  contact_id text, raw jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS payments_once ON payments (provider, provider_payment_id, status);

CREATE TABLE IF NOT EXISTS audit_log (
  id text PRIMARY KEY, actor text NOT NULL, action text NOT NULL, target text,
  before jsonb, after jsonb, at timestamptz NOT NULL DEFAULT now());
