# ORKIVA GRID final deployment handoff

Release date: 2026-09-04

Release revision: R2. This revision adds migration `0002_plans_and_preferences`, durable planner/settings actions, production identity-provider-only recovery states, and fail-closed live payment integration.

Use only the four archives whose names end in `2026-09-04-FINAL.zip`. Older packages were moved to `archive-previous-2026-09-04`.

## 1. Production API

Upload `ORKIVA-GRID-production-api-2026-09-04-FINAL.zip` to the Hostinger Node.js application for `api-digital.orkiva.io`.

- Extract it so `package.json`, `index.js`, and `index.mjs` are directly in the application root.
- Select Node.js 20 or 22.
- Start command: `npm start`.
- Copy the keys from `PRODUCTION-ENVIRONMENT.txt` into Hostinger environment settings.
- Replace every placeholder with its real secret value.
- Configure all four `PAYMENT_PROVIDER_*` values together only after selecting the live provider. Until then, checkout and settlement correctly return `PAYMENT_PROVIDER_NOT_CONFIGURED` instead of claiming money moved.
- `DATABASE_URL` must select database `orkiva_grid` on `orkiva-pg-prod-cus-001`.
- Do not set `ORKIVA_SEED_DEMO=true` and do not use the demo database.
- Do not configure `ORKIVA_DEMO_PASSWORD` in production. The API now fails startup if demo seeding, a demo password, or any persisted `.demo` identity is detected in the production environment.

## 2. Demo API

Upload `ORKIVA-GRID-demo-api-2026-09-04-FINAL.zip` to the Hostinger Node.js application for `api-demo-digital.orkiva.io`.

- Extract it so `package.json`, `index.js`, and `index.mjs` are directly in the application root.
- Select Node.js 20 or 22 and use `npm start`.
- Copy the keys from `DEMO-ENVIRONMENT.txt` into Hostinger environment settings.
- `DATABASE_URL` must select database `orkiva_grid_demo`.
- Set a non-empty `ORKIVA_DEMO_PASSWORD`; do not reuse a production secret.

## 3. Production website

Extract `ORKIVA-GRID-production-web-2026-09-04-FINAL.zip` directly into the document root for `digital.orkiva.io`.

- `index.html` and `.htaccess` must be directly in the document root, not inside another folder.
- Preserve `.htaccess`; it handles deep-link fallback and cache/security headers.

## 4. Demo website

Extract `ORKIVA-GRID-demo-web-2026-09-04-FINAL.zip` directly into the document root for `demo-digital.orkiva.io` and preserve `.htaccess`.

## 5. Restart and verify

Restart both Node.js applications, then purge Hostinger/CDN cache. In the browser, unregister the previous ORKIVA service worker or clear site data once.

The deployment is accepted only when all of these return the expected result:

- `https://api-digital.orkiva.io/api/healthz` -> HTTP 200
- `https://api-digital.orkiva.io/api/readyz` -> HTTP 200 with database and environment checks true
- `https://api-digital.orkiva.io/api/auth/demo-accounts` -> HTTP 404
- `https://api-digital.orkiva.io/api/public/marketplace` -> no demo inventory in an empty production database
- `https://digital.orkiva.io/sign-in/` -> HTTP 200
- `https://api-demo-digital.orkiva.io/api/healthz` -> HTTP 200
- `https://api-demo-digital.orkiva.io/api/readyz` -> HTTP 200 with database and environment checks true
- `https://api-demo-digital.orkiva.io/api/auth/demo-accounts` -> HTTP 200 with 24 accounts
- `https://demo-digital.orkiva.io/sign-in/` -> HTTP 200

## 6. Production administrator activation

`fasih05@hotmail.com` is an invited Entra guest and a member of the `ORKIVA Super Admin` security group. The invitation remains `PendingAcceptance`. Accept the Microsoft invitation and complete MFA registration before testing production sign-in. `fasih31@gmail.com` is not a member of this group.

Do not publish a password or demo credential on the production website. Production authentication is Entra OIDC only.
