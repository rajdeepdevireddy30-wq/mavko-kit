# Why this stack (12 Dec 2026)

Full research with sources: `mavko/reports/Starter kit stack for MAVKO.md`.

**Chosen: TypeScript everywhere** - Hono (API), React + Vite (dashboard), Postgres with Drizzle,
Better Auth (login), one repo with web / API / worker.

- WhatsApp and Claude both pull to Node: WhatsApp Web libraries are Node-only, and Claude's newest
  features arrive in the TypeScript SDK first. One language for two people.
- Hono feels like Express (HAVN's code carries over) and ranked top for developer satisfaction (State of JS 2025).

**Not chosen, and when to look again**

| Option | Why not now | Look again when |
|---|---|---|
| Laravel 13 (PHP) | WhatsApp Web still needs a Node service; no mature Razorpay billing; two languages | We hire PHP developers, or a client insists on Laravel |
| Laravel Rust | Beta since 1 Dec 2026, v0.3.0, already broke APIs; no admin, no Rust Claude SDK | It reaches 1.0 and has 3 months of stable releases |
| Loco / Cot (Rust) | Few production users; no official Claude, Razorpay or Meta Rust SDKs; slower to build screens | A single service needs very high throughput or low memory (e.g. 1,000+ webhooks/sec) - build just that service in Rust behind the same queue |
| AdonisJS 7 | Strong runner-up; queue package still below 1.0, smaller community | Assembling Hono pieces feels slow after 2 products |
| Next.js + Supabase | Fine for simple single apps; serverless breaks long-lived connections | A product has no WhatsApp/worker needs |

**Library versions are pinned** (package.json). Watch: Drizzle 1.0 (still RC), Better Auth 2.x, Hono 5.x.
