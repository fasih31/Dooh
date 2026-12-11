# [Project name]

_Replace the heading above with the project's name, and this line with one sentence describing what this app does for users._

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- `pnpm --filter @workspace/api-server test` — unit tests for pricing, Screen Passport, proof-of-play signing, the audit chain and approval messages
- `node scripts/verify-orkiva-growth.mjs` — end-to-end check of venues, AED buying, approval links, proof of play and AI approvals against a running reference server (`ORKIVA_DEMO_API_URL`, `ORKIVA_DEMO_PASSWORD`)
- Growth env: `ORKIVA_POP_SIGNING_KEY` (32+ bytes, required in production; signs proof-of-play receipts), `ORKIVA_POP_KEY_ID`, `ORKIVA_POP_PREVIOUS_KEYS` (`keyId:secret,...` so old receipts still verify after rotation), `ORKIVA_PUBLIC_APP_ORIGIN` and `ORKIVA_PUBLIC_APP_BASE_PATH` (used to build approval links)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- Local venues, AED buying and trust: API in `artifacts/api-server/src/growth/` (service, routes in `src/routes/growth.ts`), tables in `lib/db/migrations/0003_local_venues_buy_trust.sql`, screens in `artifacts/orkiva-grid/src/pages/` (`local-venues`, `easy-buy`, `approve-order`, `proof-center`)
- Approval messages go through the `ApprovalMessenger` hook in `growth/approval-messaging.ts`; the default only records the message in `message_outbox` and sends nothing

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- Money is whole fils (AED x 100). Fees and VAT are computed in `growth/pricing.ts` only.
- `trust_audit_log` is append-only (a trigger blocks UPDATE and DELETE); entries are hash-chained.
- An AI-recommended purchase can be executed only after a person approves it; the refusal is itself audited.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
