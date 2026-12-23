# ORKIVA VISION production handoff

## Deploy two isolated applications

**Production**

- Web: `digital.orkiva.io`
- API: private service or `api-digital.orkiva.io`
- `NODE_ENV=production`
- `VITE_REFERENCE_AUTH=false`
- `VITE_REFERENCE_SANDBOX=false`
- `ORKIVA_ALLOWED_ORIGINS=https://digital.orkiva.io`

**Demo sandbox**

- Web: `demo-digital.orkiva.io`
- Separate API, database, storage and secrets
- `VITE_REFERENCE_AUTH=true`
- `VITE_REFERENCE_SANDBOX=true`
- Never connect demo to production tenants or providers

## Build and release

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd run typecheck
pnpm.cmd build
pnpm.cmd run verify:orkiva-production-security
pnpm.cmd run verify:orkiva-release
```

Publish only the generated web `dist/public` and API `artifacts/api-server/dist` from the reviewed commit. Record the commit SHA, artifact digest and dependency/SBOM report.

## Required provider controls

1. DNS CNAME and managed TLS for both hostnames.
2. Managed database and object storage with encryption, backups and restore test.
3. Secret manager for session secret, database URL, OIDC client secret, email and maps key.
4. OIDC/SSO with MFA, logout/revocation and admin bootstrap outside the public UI.
5. WAF, rate limiting, CSP/security headers, structured logs and alerting.
6. Restricted maps key/style; do not expose unrestricted keys in the repository.
7. Separate demo credentials and data reset process.

## Smoke tests after deploy

- `GET /api/healthz` and readiness endpoint
- Public `/`, `/marketplace`, `/demo`
- Main sign-in contains no demo credential text
- Protected route denies anonymous access
- Profile switch rotates the server session
- Tenant scope and audit event are present
- Marketplace public response excludes price/CPM/footfall/exact coordinates
- Backup restore and rollback rehearsal are recorded

## Go-live decision

Local build and static/live security checks are release-candidate evidence only. Production approval requires owner sign-off on identity, data, provider, privacy, monitoring and rollback controls.

## Alternative option: Azure database

This records an Azure database that was provisioned as one hosting option. It is not a statement of
where the live service runs: the test-site blueprint (`deploy/test-site/render.yaml`) declares Render's Frankfurt region,
and the production host is decided at go-live. Whatever is chosen, set `DATA_HOSTING_LOCATION` (and
`DATA_HOSTING_LOCATION_AR`) on the API to match it; the Privacy Notice shows that value and nothing else.

- Resource group: `orkiva-prod-centralus-rg`
- PostgreSQL Flexible Server: `orkiva-pg-prod-cus-001`
- Region: Central US
- PostgreSQL: 16
- Tier: Burstable `Standard_B1ms`
- Storage: 32 GB
- Backup retention: 7 days
- Database: `orkiva_grid`
- Host: `orkiva-pg-prod-cus-001.postgres.database.azure.com`
- Public network access: Disabled until the Hostinger API egress IP is confirmed.

The administrator password was rotated after provisioning and is not stored in this repository or chat. Put the rotated credential into the production secret manager only.
