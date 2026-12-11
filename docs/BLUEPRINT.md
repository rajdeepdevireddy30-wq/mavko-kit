# Blueprint (stack-neutral)

What every MAVKO product must do, whatever language it is written in. If one day a product is
built in Laravel, Rust or anything else, it follows this file, so nothing important is forgotten.
The TypeScript kit is the reference version; its tests show each rule in action.

## 1. Shape: three parts
1. **Web** dashboard for the team.
2. **API**: dashboard routes + webhooks. Webhooks: check signature → save raw event once → answer 200 fast.
3. **Worker**: always-on; processes saved events with retries; never on serverless.

## 2. Tables (Postgres)
| Table | Purpose | Rule |
|---|---|---|
| user, session, account, verification | team login | first user = owner; then invite-only |
| contacts | people we talk to; phone digits with country code | `consent`: unknown / opted_in / opted_out; `last_inbound_at` |
| consent_log | every notice, opt-in, opt-out, erase | insert-only |
| conversations, messages | inbox | message `provider_id` unique (count once); status only moves forward |
| events | webhook inbox + job queue | unique (source, external_id); pending → processing → done / dead; 5 tries with growing gaps |
| payments | money ledger, paise integers | insert-only; unique (provider, payment id, status); refund = new row |
| audit_log | who changed what | insert-only |

Migrations are numbered files; never edit an old one, only add.

## 3. WhatsApp rules
- Official Cloud API only. Unofficial WhatsApp Web libraries (Baileys) only for internal demos.
- Verify `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret).
- A person messaging first = opted in to replies about their request. Send a short notice on first contact.
- STOP-type words (whole message) = opted out everywhere, for good, logged. Never reply after STOP.
- Free text only within 24 hours of their last message; outside it, approved templates only.
- Live sending behind a switch (`WHATSAPP_LIVE_SEND`), default off.
- Account billed in INR (from 1 Jan 2027 Meta stops non-INR Indian accounts); payment method on each number.

## 4. AI rules
- Mask phones, emails, Aadhaar, PAN before sending text to an AI provider (no India data region).
- Cheap model for easy jobs, strong model for final answers. Cache the fixed system prompt.
- No key / refusal = say so; never invent an answer. Tools read or draft; sending money or messages needs a human.
- Keep an eval set (20–50 real cases) and run it before changing a prompt or model.

## 5. Money rules
- Verify every payment signature (webhook: HMAC of raw body; checkout: HMAC of "order|payment").
- Store each event once; amounts in paise; add-only ledger.

## 6. Privacy (India DPDP, duties from ~May 2027)
- Clear notice and purpose on first contact; easy opt-out; consent history kept.
- Erase on request: wipe name, phone and message text; keep consent trail and money records.
- Mask phone numbers in logs and screens. Secrets only in `.env`, never in git.

## 7. Ops
- `/healthz` reports database and queue; uptime monitor on it.
- Alerts (email/webhook) at most once per 30 minutes per problem; dead events always alert.
- Nightly backup, copied off the server. Logs as one-line JSON.
- Pin library versions; update on a fixed monthly day.
