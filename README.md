# mavko-kit

MAVKO's starter kit. Every new product starts here instead of from zero.

**What you get on day one:** team login, a live WhatsApp inbox, a Claude bot and "Ask" assistant,
Razorpay payments, email, alerts, backups and India's privacy rules (consent, STOP, erase), all tested.

**What it is not:** a place for product features. Product logic lives in the product
(mainly `apps/worker/src/handlers.ts` and new pages/routes), not in the kit.

> Before building anything: fill in [docs/CHECKLIST.md](docs/CHECKLIST.md). If it fails, don't build.

## Start a new product (5 minutes)

```bash
npm run new-product -- "Clinic Bot" ../clinic-bot
cd ../clinic-bot && git init && npm install
cp .env.example .env        # set AUTH_SECRET (32+ random characters)
npm run dev:api             # API + worker on :4000, built-in database in ./data
npm run dev:web             # dashboard on http://localhost:5173 (second terminal)
```

Open the dashboard, create the owner account (the first sign-up becomes owner, then sign-up closes),
and press **+ Test message** in the Inbox to see a WhatsApp message arrive without a Meta account.

## How it is built

```
apps/
  web/      React dashboard: login, live inbox, Ask, team
  api/      Hono API: dashboard routes + signed webhooks (WhatsApp, Razorpay) -> queue
  worker/   always-on process: handles the queue (messages, statuses, payments, bot replies)
            handlers.ts = the one file each product changes for its bot
packages/   the building blocks, each usable on its own
  core      settings (.env checked at start), logs, ids, phone masking
  db        Postgres tables, migrations, job queue (built-in PGlite or real Postgres)
  auth      Better Auth login, owner/admin/member roles
  whatsapp  Cloud API: signature check, parsing, STOP/START, 24-hour window, dry run
  ai        Claude: fast/smart models, masks phones/emails/Aadhaar/PAN, tool loop, offline mode
  payments  Razorpay: orders, signature checks, count-once ledger
  email     Resend (or log-only)
  ops       health, alerts (once per 30 min), DPDP erase
docs/       CHECKLIST (should we build it?), BLUEPRINT (stack-neutral spec), DECISIONS (why this stack)
```

**Why three parts:** anything that keeps a connection open (WhatsApp, live inbox, background jobs)
must run on an always-on server. The API only saves webhooks and answers 200 fast; the worker does the work.
On a laptop with the built-in database, the worker runs inside the API (`WORKER_INLINE=true`).

## Safety defaults (on unless you change them)

- Nothing is sent on WhatsApp until `WHATSAPP_LIVE_SEND=on`; until then messages are stored as "dry run".
- STOP (also "band karo", "रुको") blocks a person for good. Free text only within 24 hours of their last message.
- Webhooks without a valid signature are refused. The same event twice is stored once.
- Payments, consent history and the audit log are add-only.
- No Claude key = the bot stays quiet and humans answer. Personal details are masked before reaching Claude.

## Commands

| Command | What it does |
|---|---|
| `npm test` | all tests (blocks, API end to end, worker) |
| `npm run typecheck` | type check server and dashboard |
| `npm run build:web` | build the dashboard (the API then serves it) |
| `npm run worker` | separate worker (needs real Postgres) |
| `npm run backup` | save all tables to `backups/` (copy it off the machine) |
| `npm run new-product -- "Name" ../folder` | start a new product |

## Going live (one small server)

1. Server: AWS Lightsail Mumbai 2 GB (~$12/month) or similar, with Docker.
2. `.env` with real keys, `POSTGRES_PASSWORD=... docker compose up -d --build` (Postgres + API + worker).
3. HTTPS in front (Caddy), point Meta's webhook to `https://your-domain/webhooks/whatsapp`
   and Razorpay's to `/webhooks/razorpay`.
4. **Before the first real message:** WhatsApp Business account billed in INR (Meta stops non-INR Indian accounts on 1 Jan 2027),
   a payment method on each number, templates approved, then `WHATSAPP_LIVE_SEND=on`.
5. Nightly `npm run backup` (cron) + copy off the server. Uptime check on `/healthz`.

## Updating the kit inside a product

Products copy the kit once (see `KIT_VERSION`). To take a later fix, copy the changed `packages/*`
folder over and run `npm test`. Keep product changes out of `packages/` so this stays easy.
Versions are pinned on purpose; update on one fixed day a month, never ad hoc.
