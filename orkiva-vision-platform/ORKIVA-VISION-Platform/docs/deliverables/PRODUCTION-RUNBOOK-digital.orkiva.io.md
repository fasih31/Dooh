# Production Runbook â€” digital.orkiva.io

## Preflight
1. Provision hosting and managed runtime; set `PUBLIC_SITE_URL=https://digital.orkiva.io`.
2. Configure DNS CNAME/A record and managed TLS certificate.
3. Set production database/object storage and run migrations with a reviewed backup.
4. Load secrets through a secret manager; rotate all local/demo secrets.
5. Configure OIDC/SSO, MFA policy, email delivery, maps provider restrictions and webhook signing secrets.
6. Enable WAF, rate limits, security headers/CSP, structured logs and alerting.
7. Confirm tenant seed/admin bootstrap through an out-of-band secure process.

## Release
- Build immutable artifact and record digest/SBOM.
- Run typecheck, production security, live authorization, UX/release checks against staging.
- Smoke test `/`, `/marketplace`, `/demo`, `/sign-in`, `/api/healthz`, protected route denial, profile switching and audit events.
- Promote behind a reversible deployment; monitor error rate, latency, auth failures and provider health.

## Rollback
Freeze writes if data integrity is at risk, switch traffic to the last known-good artifact, preserve logs/audit evidence, restore database only under incident authority, and document the decision. Never bypass authorization to recover a release.

## Go-live evidence
Owner sign-off, DNS/TLS evidence, IdP test account, backup/restore result, alert test, incident contacts, privacy review, maps/license confirmation and rollback rehearsal.