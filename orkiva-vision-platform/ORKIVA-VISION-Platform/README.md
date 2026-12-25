# ORKIVA VISION

A marketplace for digital and printed outdoor screens in the UAE, Saudi Arabia and Qatar: brands
find and book screens, screen owners list them and get paid, and government reviewers approve ads
and permits. The live site is https://vision.orkiva.io, hosted on Render.

This file is a short developer reference. The full technical document is
[docs/TECHNICAL.md](docs/TECHNICAL.md), and [CHANGELOG.md](CHANGELOG.md) lists what changed.

## Run and check

- `pnpm install`, then `pnpm run typecheck:libs` to build the shared libraries.
- API: `cd artifacts/api-server && pnpm run dev`. It listens on port 5000. Without `DATABASE_URL` it keeps data in memory.
- Website: `cd artifacts/orkiva-vision && pnpm run dev`. It opens on port 5173 and forwards `/api` to port 5000.
- Server tests: `cd artifacts/api-server && pnpm test`.
- Security checks: `node scripts/verify-orkiva-security.mjs`.
- Every screen text has Arabic: `node scripts/check-arabic-keys.mjs`.

## Where things live

- `artifacts/api-server`: the API (Express 5, TypeScript). Marketplace logic is in
  `src/marketplace`, approvals and screen players in `src/governance`, sign-in in `src/auth`.
- `artifacts/orkiva-vision`: the website and the signed-in app (React, Vite). Arabic texts are in
  `src/lib/app-ar` and `src/lib/site-ar.json`; the guides are in `src/lib/guides.json` and `guides.ar.json`.
- `artifacts/mockup-sandbox`: a local page for previewing single components. It isn't deployed.
- `lib/db`: the PostgreSQL connection, schema and migrations.
- `deploy`: the Render set-up (`test-site`), the self-serve demo (`sandbox`), the on-premises Docker
  set-up (`onprem`) and environment templates.
- `docs`: [all documents](docs/README.md), with the technical document, user manuals, audits and the
  [operations runbook](docs/deploy/RUNBOOK.md).
