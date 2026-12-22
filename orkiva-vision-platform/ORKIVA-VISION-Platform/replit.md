# ORKIVA VISION

A marketplace for digital and printed outdoor screens in the UAE, Saudi Arabia and Qatar: brands
find and book screens, screen owners list them and get paid, and government reviewers approve ads
and permits.

This file is a short developer reference. The full technical document is
[docs/TECHNICAL.md](docs/TECHNICAL.md).

## Run and check

- `pnpm install`, then `pnpm run typecheck:libs` to build the shared libraries.
- API: `cd artifacts/api-server && pnpm run dev`. Without `DATABASE_URL` it keeps data in memory.
- Website: `cd artifacts/orkiva-vision && pnpm run dev`.
- Server tests: `cd artifacts/api-server && pnpm test`.
- Security checks: `node scripts/verify-orkiva-security.mjs`.
- Every screen text has Arabic: `node scripts/check-arabic-keys.mjs`.

## Where things live

- `artifacts/api-server`: the API (Express 5, TypeScript). Marketplace logic is in
  `src/marketplace`, approvals and screen players in `src/governance`, sign-in in `src/auth`.
- `artifacts/orkiva-vision`: the website (React, Vite). Arabic texts are in `src/lib/app-ar`.
- `lib/db`: the shared PostgreSQL connection.
- `deploy`: environment files and the on-premises Docker set-up.
- `docs`: technical document, user manuals, audits and the
  [operations runbook](docs/deploy/RUNBOOK.md).
