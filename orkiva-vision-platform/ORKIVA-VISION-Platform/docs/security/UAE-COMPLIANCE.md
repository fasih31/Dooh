# ORKIVA VISION and UAE cyber security and data protection rules

Last reviewed: January 2027. This is an engineering map, not legal advice. A UAE lawyer and a
security assessor should review it before launch.

## Which rules apply

| Rule | Who issues it | Does it bind ORKIVA? |
| --- | --- | --- |
| UAE Information Assurance (IA) Regulation, management (M) and technical (T) controls | TDRA, now with the UAE Cyber Security Council (CSC) | Mandatory for government and critical (CII) entities; the accepted baseline for anyone selling to them. ORKIVA serves government reviewers, so we follow it. |
| National Cloud Security Policy | CSC | Binds government and CII. Sets data tiers (baseline, partial sovereign, sovereign). |
| National Encryption Policy | CSC | Encrypt data in transit and at rest; manage keys properly; plan for post-quantum. |
| National Cyber Security Policy for AI | CSC | Govern AI, protect the data a model sees, keep a person in charge of critical decisions, test and monitor. |
| Cyber Incident Response Framework | CSC | Plan, report and recover from incidents. |
| Personal Data Protection Law (PDPL), Federal Decree-Law 45 of 2021 | UAE Data Office (TDRA in the meantime) | Binds ORKIVA for people's data processed in onshore UAE. Implementing regulations are still pending. DIFC and ADGM have their own laws. |

Sources: u.ae pages for the IA Regulation, the National Encryption Policy and the National Cyber
Security Policy for AI; ADGM notice 146 of 2025 on CSC policies; Al Tamimi on data sovereignty;
Chambers Data Protection and Privacy 2026 (UAE chapter).

## What the platform does in code

| Area | IA / CSC / PDPL link | What ORKIVA does | Where |
| --- | --- | --- | --- |
| Passwords | IA access control | scrypt hashing, strength check, never stored or logged in plain text | `api-server/src/auth/passwords.ts`, logger redaction |
| Sign-in protection | IA access control | Lock-out per account and per network address; rate limits | `routes/auth.ts`, `app.ts` |
| Two-step sign-in | IA access control, CSC cloud policy | A code, by email or from an authenticator app, always on for ORKIVA staff, admins and government reviewers; anyone can turn it on in Settings | `auth/accounts.ts` `needsSignInCode`, `auth/totp.ts`, `POST /api/auth/privacy/signin-code` |
| Optional company single sign-on | IA access control | Microsoft Entra ID, or any OpenID Connect server the organisation runs itself (AD FS, Keycloak, UAE PASS) through `OIDC_ISSUER`; RS256 tokens only, issuer and audience checked, MFA required (`ENTRA_REQUIRE_MFA`) | `auth/oidc.ts` |
| On-premises install | CSC cloud policy (sovereign data) | Docker files for the database, API and website; the database has no outside route; maps, email, sign-in, weather and AI can all point at services inside the organisation's network, or be off | `deploy/onprem/`, `docs/deploy/ON-PREMISES.md` |
| Sessions | IA access control | Signed sessions, 45 minutes idle, 2 hours at most, rotated on role switch, all ended on password reset or deletion request, "sign out other devices" | `auth/session.ts`, `POST /api/auth/sessions/sign-out-others` |
| Least privilege | IA access control, PDPL security duty | Each company sees only its own data; roles decide pages and actions; server checks every request | `requireSession`, `requireRoles`, marketplace spaces |
| Security record (logging and monitoring) | IA operations monitoring and incident management, CSC incident framework | Every sign-in, failed try, lock-out, security change and data request is kept in `security_events`, with the network address only as a keyed hash; kept 365 days (`ORKIVA_SECURITY_LOG_DAYS`), then removed; the database refuses earlier changes or deletes; administrators and company owners can read it | `src/security/events.ts`, migrations `0009` and `0029`, `GET /api/security/events` |
| Tamper-evident approvals | IA operations and communications security | Every ad approval is signed with Ed25519 and kept in a ledger screens can check | `governance/` |
| Encryption in transit | National Encryption Policy | HTTPS only with HSTS; database connections use verified TLS by default | `app.ts`, `lib/db` (`DB_SSL`) |
| Web protection | IA operations and communications security | Strict CSP, frame blocking, CORS allow-list, origin check on changes, idempotency keys, body size limits | `app.ts`, `public/_headers` |
| One-time links and codes | IA access control | Stored only as hashes, short lifetimes, attempt limits | `auth/accounts.ts` |
| AI | CSC AI policy, PDPL minimisation | Email addresses and phone numbers removed from briefs before any AI call; AI only suggests, people decide bookings and payments; every AI answer carries a trace | `ai/gateway.ts` |
| PDPL right of access and portability | PDPL access and portability | Download my data as JSON (Settings) | `GET /api/auth/my-data` |
| PDPL right to erasure | PDPL erasure | Delete my account: signs out everywhere and emails the person and ORKIVA admins. A Super Admin can carry it out at once; otherwise it runs by itself after 25 days (`ORKIVA_ERASURE_AFTER_DAYS`), within the 30-day promise | `POST /api/auth/privacy/delete`, `src/privacy` |
| Consent and terms | PDPL lawful processing and consent | Sign-up and invitations need a ticked, never pre-ticked box for the Terms and Privacy Notice; the version and time are recorded and logged. Email offers are a separate, optional box, off by default, that can be turned off any time in Settings. People are asked again when the terms change. | `identities.terms_version`, `identities.marketing_emails` (migration `0010`), `POST /api/auth/privacy/accept-terms`, `POST /api/auth/privacy/marketing` |
| Cookies and tracking | PDPL transparency | No advertising cookies; Google Analytics loads only after Accept, and Decline removes its cookies; sign-in is kept in the browser tab; a cookie notice explains the rest | `/legal/cookies` |
| Supply chain | IA operations security | `pnpm audit` shows no known vulnerable packages (December 2026); new package versions must be a day old before install | `pnpm-workspace.yaml` |
| Transparency | PDPL transparency | Plain Privacy Notice, a security disclosure page, a complaints page and one list of every policy; the company that runs the service is named from settings | `/legal/privacy`, `/legal/security-disclosure`, `/legal/complaints`, `/legal`, `src/privacy/legal-details.ts` |
| Vulnerability reports | IA incident management, CSC incident framework | `/.well-known/security.txt` and a disclosure policy with a 3-working-day reply promise | `public/.well-known/security.txt` |

## What needs a business or legal step

1. **Classify the data** under the CSC cloud policy. ORKIVA likely holds baseline data, but
   government reviewer work may be partial sovereign. Decide this with the government customer.
2. **Host in the UAE** if a customer needs it: move the database and API to a UAE region
   (for example Azure UAE North) and keep the signing and encryption keys in a UAE key vault.
   For sovereign data, install on the government's own servers with `deploy/onprem/`
   (see `docs/deploy/ON-PREMISES.md`).
3. **Turn on encryption at rest** in the hosting account (managed disk and database encryption,
   customer-managed keys where sovereign data is held), and keep secrets in a key vault.
4. **Name a Data Protection Officer** if processing is high-risk, and keep a record of processing.
5. **Run a data protection impact assessment (DPIA)** for the AI planner and audience targeting,
   especially briefs about young people.
6. **Write the incident response plan**: who decides, how to contain, and how to tell the UAE
   Data Office and affected people. Practise it once a year.
7. **Sign data processing agreements** with the hosting, email, payment and AI providers, and
   record the legal basis for any transfer outside the UAE (adequacy or contract safeguards).
8. **Penetration test** by an independent assessor before public launch, then yearly. Dependency
   and secret scanning already run on every pull request (`.github/workflows/checks.yml`).
9. **Have a lawyer finish** the Terms, Privacy Notice, cookie notice and advertiser and owner terms
   (the website pages are plain-language drafts), and confirm whether a free-zone (DIFC or ADGM)
   entity changes which law applies. Three parts added in January 2027 need the same review:
   - the **complaints** steps (`/legal/complaints` and Terms section 15): a reply within 3 working
     days, then a review by a senior member of the team. Agree who does the review;
   - the line on **language versions** (Terms section 16, `/legal` and the Privacy Notice): Arabic
     applies where the law of the screen's country requires it, English otherwise;
   - the **refund** wording (Terms section 5 and the Refund policy): everything back before the
     start, the days not played after it.
10. **Send the security record to a monitored log service** (SIEM) with alerts for repeated
    lock-outs and admin changes.
11. **Agree the security contact** that `security.txt` and the disclosure page point to, and
    staff it.
