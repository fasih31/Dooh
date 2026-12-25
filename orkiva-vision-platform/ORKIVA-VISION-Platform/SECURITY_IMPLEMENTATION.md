# ORKIVA VISION security implementation and production boundary

Security is enforced at the API and data boundary; the interface reflects authority but is not trusted to grant it. This document describes the controls in the code and the remaining production commissioning work. The set-up, configuration and deployment are in [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Controls implemented in the code

### Identity, session and authorization

- HMAC-signed bearer sessions require a non-placeholder `ORKIVA_SESSION_SECRET` of at least 32 bytes in production. Startup fails closed when the secret or trusted HTTPS origin allowlist is invalid.
- Demo accounts, demo login and demo registration exist only in the reference (demo) build. In production people sign up with an email address they confirm and a password, or use organization sign-on where it is set up. Government and ORKIVA staff accounts are by invitation only.
- Government and ORKIVA staff confirm every sign-in with a code, by email or from an authenticator app; anyone else can turn this on.
- Sessions have a 2-hour absolute lifetime and a 45-minute idle timeout. Active-session registration enables revocation; a perspective change revokes the old token and rotates the session identifier.
- Every request revalidates the active perspective against server-side assignments. A client cannot manufacture a portal, role or organization by editing browser state.
- Organization Administration is a separate portal from ORKIVA Platform Administration.
- Access profiles support one or many perspectives per person. Profile changes are organization scoped, audited and protected against removal of the last owner.
- Combining approval and finance authority produces a separation-of-duty warning. Production policy may make that combination a hard denial for regulated tenants.
- Bearer tokens live in `sessionStorage`, not a persistent browser database, and the service worker never stores authenticated API responses.

### API and transaction integrity

- Read and mutation rate limits emit standard limit, remaining, reset and retry headers. Login uses independent per-account and per-IP failure buckets, with account identifiers hashed in memory. All process-local maps and reference business collections have hard entry caps.
- State-changing requests require JSON and requests identified by the browser as cross-site are rejected.
- Every ScreenOS and GRID business `POST` requires a scoped idempotency key. Reuse with different input is rejected; safe replay returns the original result, and both shared clients generate keys automatically.
- API bodies are limited to 1 MB by default, 256 KB for screen players, 12 MB for routes that take an ad or permit file, and 24 MB for the two AI routes that read a picture. Persisted reference text fields, recipient lists, budgets and collection sizes have tighter domain-specific bounds; schema failures return a generic 400 response. API responses use `no-store` and `nosniff` protections.
- Organization and role checks are repeated inside mutation routes. Missing resource-scope metadata denies access rather than inheriting a default tenant. Workflow approval, publisher-floor and AI-policy gates fail closed.
- Sensitive state transitions emit actor, request, organization and target identifiers to the audit/log path.

### Browser, PWA and transport posture

- The static-host policy defines a restrictive Content Security Policy, frame denial, strict referrer policy, limited permissions, opener/resource isolation and immutable caching only for fingerprinted assets.
- The API emits equivalent defense-in-depth headers and adds HSTS when running in production behind HTTPS.
- CORS uses an explicit production allowlist. Local loopback origins are accepted only outside production.
- The PWA caches an explicit public-shell allowlist and fingerprinted `/assets/` files only; query variants and API responses are excluded. Navigations use network-first behavior; offline authority and live inventory are explicitly unavailable until reconnection.
- Public pages use local/system fonts and an optimized local hero asset, avoiding unnecessary font and stock-image requests to third parties.
- Geolocation is processed on the device to recenter the map and is not sent to the ORKIVA API by that action.

### Governed AI

- Planning and creative generation use one AI policy preflight. It normalizes Unicode, rejects invisible control characters and prompt manipulation, and blocks contact, Emirates ID, payment-card, private-key, JWT and API-key material. Prompts are not persisted or logged.
- The output exposes confidence, source freshness, assumptions, risk, an alternative and the active policy version.
- AI may draft and recommend. It cannot approve, reserve inventory, spend, activate media, release settlement or alter policy.
- By default every AI feature runs on the built-in engine and nothing is sent to an outside service. An outside model is used only when an operator sets `ORKIVA_AI_PROVIDER=anthropic` and an API key (`src/ai/gateway.ts`); answers are still checked by the platform, and the rules above still apply.

## Automated local evidence

- `pnpm run verify:orkiva-security` checks 40 static security contracts.
- `pnpm run verify:orkiva-live-security` exercises live controls against a running demo API, including session rotation/revocation, tenant scoping, owner lockout, cross-site denial, independent login throttling, persisted-input bounds, planning/creative AI prompt, obfuscation and sensitive-data defenses, logout clearing and idempotent replay.
- `pnpm run verify:orkiva-production-security` exercises fail-closed production probes: weak secret, missing origins, HSTS, trusted/untrusted CORS, hidden demo catalogue, disabled demo login and disabled self-registration.
- GitHub runs the static checks, the server tests, `pnpm audit` and a scan for committed passwords on every pull request (`.github/workflows/checks.yml`).
- `pnpm run verify:orkiva-release` adds the page and role-journey verifiers to the security verifier. Those two were written for the first release's pages and need updating before they can be used again.

These are local regression controls. They are not a penetration test, compliance certification or provider security assessment.

## Production commissioning gates

Before a public or customer deployment:

1. Keep reference authentication disabled and connect the commissioned identity provider; do not add a production override that re-enables demo credentials.
2. Where an organization needs it, integrate an enterprise IdP with MFA, OIDC/SAML, SCIM lifecycle, recovery and step-up authentication for financial and administrative actions.
3. Sessions, bookings, money actions and workflow state are kept in PostgreSQL. Give that database encryption, backups, a tested restore and high availability. Rate limits are kept in each API process, so more than one process needs a shared store or a limit at the edge.
4. Store secrets and signing keys in a managed KMS/secret manager; define rotation, revocation and emergency procedures.
5. Terminate TLS at a managed edge, enforce the supplied headers at the CDN, deploy a WAF/DDoS layer and restrict origins to the commissioned domains.
6. Send immutable audit/security events to a monitored SIEM with alerting, retention, clock synchronization and incident-response runbooks.
7. Commission payment, bank, CMS/edge, mapping, measurement and advertising-exchange providers with restricted credentials and webhook signature verification.
8. Complete SAST, dependency/SBOM review, secret scanning, DAST, threat modeling, independent penetration testing, privacy/legal review and accessibility/device acceptance.
9. Define data residency, deletion, consent, subprocessor, breach-notification and regulated-market obligations with counsel.
10. Validate publisher contracts, permits, inventory claims, evidence methodology and production AI model/prompt evaluations before enabling external traffic.

## Configuration contract

The main settings. The full list, with a note on each, is `.env.production.example`.

| Variable                 | Scope               | Requirement                                                                                           |
| ------------------------ | ------------------- | ----------------------------------------------------------------------------------------------------- |
| `ORKIVA_SESSION_SECRET`  | API                 | Required in production; at least 32 bytes, high entropy and no placeholder terms                      |
| `ORKIVA_APPROVAL_SIGNING_KEY` | API | Required in production; Ed25519 private key (PEM or base64 PEM) that signs ad approvals. Startup fails without a valid key |
| `ORKIVA_ALLOWED_ORIGINS` | API                 | Required comma-separated HTTPS origins; wildcards, paths, credentials and loopback hosts are rejected |
| `SCREENOS_STATE_PATH`    | API reference build | Optional local state file for the reference build; production uses `DATABASE_URL`                   |
| `LOG_LEVEL`              | API                 | Structured logger threshold                                                                           |
| `PUBLIC_SITE_URL`        | Website build       | Canonical public origin used by generated robots and sitemap files                                    |
| `VITE_MAP_STYLE_URL`     | Website build       | Optional. Unset, maps use our own land-and-sea base map with no outside requests. Set it to a contracted or on-prem MapLibre style; the build adds its host to the CSP |
| `BASE_PATH`              | Website build       | Optional hosting base path                                                                            |

Google Maps is not enabled by pretending that a key exists. If selected, commission a billing account, restrict the browser key by domain and API, apply quotas, and update the CSP.
