# ORKIVA VISION - BRD and HFD implementation traceability

Written in August 2026 for the first release. It maps the ScreenOS blueprint to the pages of that time and is kept as a record. Pages, menus and checks have changed since: use [docs/TECHNICAL.md](docs/TECHNICAL.md) and the [user manuals](docs/manuals/README.md) for the product today.

This repository implements the ScreenOS blueprint and Master Screen, State, Flow & UX Catalogue as one reusable, role-aware operating system. It does not model the catalogue as hundreds of unrelated static pages. Shared shell, organization context, permissions, components, policy state, AI state, data state, and responsive behavior compose the experience.

## Implemented product flows

| BRD / catalogue scope | Route or surface | Implemented behavior and states |
| --- | --- | --- |
| W-001-W-060 | Public website | Premium page-specific HFD implementation for home, product, advertiser, agency, publisher, security, Trust Center, pricing, contact, authentication and 404; approved local campaign imagery, purposeful motion, persona paths, reference-scenario proof, route-level metadata, structured data, canonical URLs, robots and generated sitemap |
| A-001-A-033 | Authentication and access | Sign-in, account creation, role-bound demo identities, recovery/SSO/passwordless/error-state catalogue, signed session, logout and protected-route handling |
| G-001, G-003-G-008, G-015, G-017-G-018 | Global application shell | Eleven isolated portal maps, including organization administration separately from ORKIVA platform administration; light/dark theme, LTR/RTL control, Ctrl/Cmd+K role-filtered command palette, scoped tasks and notifications |
| O-001-O-043 | `/onboarding` | Account, organization, market, AI policy, team, review, save-progress, completion, role restriction, KYB-pending state |
| AD-001, AD-005, AD-008, AD-010, AD-017 | `/app/advertiser` | Organization-scoped KPIs, loading/error/empty states, recommendations, activity and health context without cross-tenant fallback data |
| M-001, M-011-M-013, M-021-M-022, M-026, M-029 | `/marketplace` | Search, categories, inventory grid, live MapLibre discovery, four availability signals, accessible list fallback, private device geolocation, empty/delayed fallback, selection and plan basket |
| AP-001, AP-007-AP-018, AP-021-AP-035 | `/assets/:id` | Screen Passport score, ownership/technical context, capabilities, verification, health, evidence and campaign-dependent rank |
| AI-001-AI-048 | `/planner` | API-backed governed planning, injection/contact-data preflight, editable brief, strategy, confidence, inventory allocation, evidence freshness, assumptions, risk, alternative and explicit human approval |
| Mobile command / PWA | `/mobile` | Standalone install target with purpose-built one-handed actions, perspective and live/offline status, install prompt, shortcuts, raster/maskable icons and a service worker that never caches authenticated API responses |
| C-001-C-019 | `/campaigns/new` | Multi-step governed builder, allocation, creative readiness, review confirmation and API-backed draft creation |
| CM-001, CM-009, CM-019-CM-021 | `/campaigns`, `/campaigns/:id` | Search/filter, draft creation, pause/resume, health, delivery and evidence states |
| Creative Studio / CR-001-CR-036 | `/studio` | Creative library, context/language/format matrix, code-native screen preview, governed reference generation, AI pre-check, compliance state and approval handoff |
| Exchange / B-001-B-025 | `/screenos/exchange` | Canonical Deal and Order state, fee composition, reservation, approval and activation blockers |
| Creative, compliance, approvals, checkout, booking, activation and settlement | `/screenos/transactions` | Creative AI pre-check, advertiser/publisher/compliance approvals, deterministic checkout gates, reference payment authorization, operations activation, evidence reconciliation and reference settlement release |
| Publisher OS / P-001-P-039 | `/screenos/publisher` | Revenue, occupancy, fill, publisher floors, availability, Screen Passport links and policy-bounded yield recommendations |
| Publisher onboarding / P-014-P-030 | `/screenos/publisher/assets/new` | Four-step asset identity, technical, availability/restriction and review flow; role-gated draft creation; verification pending before marketplace publication |
| Publisher Screen Passport / P-014-P-039 | `/screenos/publisher/assets/:id` | Organization-scoped owner record, completeness, availability, publisher floor and publication-gate readiness |
| Edge / device and CMS | `/screenos/edge` | Connector, firmware, heartbeat, uptime, offline-safe cache, remote diagnostic command and queued state |
| Measurement and evidence | `/screenos/measure` | Playback-to-outcome evidence ladder, provider, freshness, confidence, methodology and unresolved reconciliation |
| Commerce / physical-to-digital | `/screenos/commerce` | QR/NFC/WebAR journeys, landing, conversion, attributed revenue and anonymous/consent boundaries |
| AI Control Plane / sections 54, 66, 70 | `/screenos/control` | Autonomy, financial/creative/data policies, deterministic denial, authority limits, audit and reversibility |
| Privacy, security, AI Terms and MUC | `/app/trust` | All 15 Minimal-Use Clauses, local-vs-commissioned security controls, purpose/identity/retention/sharing inventory, durable data-rights requests and role-gated reference AI Terms acceptance |
| Reporting / R-001-R-016 | `/reports` | Campaign, evidence, publisher and executive templates; evidence-level preview; working CSV export; access-aware durable schedules and reference delivery state |
| Finance & Billing / F-001-F-025 | `/finance` | Advertiser fee composition, orders, payment state, publisher earnings, reconciliation, reference settlement, and provider-gated billing/bank controls |
| Settings Users/RBAC and Integrations / 44, 50 | `/workspace`, `/app/workspace-admin` | Member directory, organization-scoped access-profile assignment, multi-perspective small-company ownership, last-owner lockout protection, separation-of-duty warnings, permission matrix, connector ownership, lifecycle state and commissioning boundaries |
| Support, Admin, Compliance and NOC / 52-56 | `/operations` | Support ticket creation/resolution, approvals, incidents, privacy requests, finance holds, critical-action safeguards and linked recovery queues |
| G-007, CP-019-CP-020 | `/activity` | Event filters, loading, empty and audit record |
| Settings sections 46-47 | `/settings` | Evidence policy, confidence floor, notifications and save-success state |
| Eight-domain operating view | `/screenos` | Demand, Exchange, Publisher, Edge, Measure, Commerce, Transactions and Trust/AI Control share one canonical state |

## Role and authority model

Twenty-four human reference identities map to eleven isolated portal perspectives: Advertiser, Agency, Publisher, Creative, Approver, Finance, Operations/NOC, Compliance, AI Administration, Organization Administration and ORKIVA Platform Administration. Each perspective has its own home, navigation, command set, notifications, data scope and action authority.

An administrator can assign governed access profiles such as Small Business Owner, Agency Administrator, Publisher Administrator, Campaign Specialist, Creative Specialist and Read-only Auditor. One person may hold multiple assigned perspectives for a small organization. The visible perspective chooser does not create roles or impersonate users: the server revalidates the requested assignment, revokes the previous session and returns a rotated signed session. Organization Administration cannot enter Platform Administration. The final-owner safeguard prevents accidental organization lockout, and combined approval/finance authority raises a separation-of-duty warning.

Mutating API routes independently enforce the signed session, active perspective, organization scope and allowed role; hidden or disabled UI controls are never the security boundary.

The operating rule is implemented directly:

`Models reason -> policy authorizes -> deterministic services transact`

AI can analyze, recommend, simulate and pre-check. It cannot independently spend budget, approve creative, publish inventory, activate media, release settlement, enable customer-data training or override a publisher floor. Critical training policy changes fail closed.

## Canonical transaction path

`Brief -> plan -> inventory -> deal -> creative -> advertiser/publisher/compliance approval -> checkout -> booking -> activation -> evidence -> settlement -> optimization -> audit`

Checkout returns explicit blockers until all required approvals are complete. Payments and payouts are intentionally labeled reference authorization/reference settlement; no live charge or transfer is claimed.

## Data and runtime boundary

The Vite client proxies `/api` to the local Express service. ScreenOS data and mutations are stored in PostgreSQL (`DATABASE_URL`, required in production); without it, as in local tests, an in-memory store is used and data is lost on restart. Organization, role and portal authority come from an HMAC-signed bearer session; spoofable organization or role headers are ignored. The Trust Center separates controls verified in the local reference build from controls requiring external commissioning.

Local reference enforcement includes organization scope, server-side RBAC and profile assignment, 2-hour absolute and 45-minute idle sessions, session rotation/revocation, approval gates, policy locks, high-risk idempotency, rate limiting, mutation-origin and JSON guards, publisher-floor protection, security headers, no-store API responses, audit records, Minimal-Use declarations and durable workflow state.

External production gates include tenant-grade transactional storage and migrations, SSO/MFA/SCIM, identity-provider role provisioning, hosted TLS and managed secrets, payment and settlement providers, CMS/edge hardware, OpenRTB/OpenDirect connectors, publisher contracts/rate cards, measurement-provider validation, UAE permit/compliance authority, production observability/SRE, penetration testing, privacy/legal approval and deployment infrastructure.

## Acceptance evidence, 26 August 2026

1. API and GRID client TypeScript checks pass.
2. API and GRID production bundles build successfully.
3. The catalogue architecture verifier passes 19/19 checks: 60/60 public surfaces, 33/33 auth states, eleven isolated portal configurations, 24 human reference identities, signed-session enforcement, HFD tokens, RTL/theme controls, tenant-safe homes and reports, cache isolation, command permissions, publisher ownership and NOC least privilege.
4. All 24 human demo identities complete live API login with their assigned role, portal and organization.
5. Live frontend and API respond at `http://127.0.0.1:5173` and `http://127.0.0.1:5000`.
6. Browser journeys have been exercised for the public website, advertiser, organization owner and platform-admin boundaries, including signed multi-perspective rotation and cross-portal denial.
7. A fresh publisher account completes organization onboarding, creates a tenant-bound Screen Passport, returns to Publisher OS and sees only its own verification-pending asset.
8. Publisher campaign relationships are scoped by booked network and rendered view-only; buyer campaign mutation controls are absent.
9. The dedicated PWA mobile command route and public site have been rendered at a 390x844 mobile viewport with no horizontal overflow; service-worker control, install manifest, live map, governed AI explanation and raster/maskable icons have been verified.
10. The live security suite also verifies unassigned-perspective denial, old-token revocation, last-owner protection, cross-site mutation rejection, prompt-injection/contact-data denial and required/replayed idempotency for high-risk mutations.
11. The expanded organization, audit, trust, report, team, integration, support and publisher-asset state survives controlled API restarts.
12. Browser checks are local reference acceptance, not formal real-device, WCAG certification, penetration testing or production-provider acceptance.
13. The approved premium website HFD is implemented route by route and rendered at 1920x1080, 1440x1000, 768x1024 and 390x844. All nine SEO-managed public routes, sign-in, account creation and 404 have one primary heading, labeled controls, intact local imagery and no document-level horizontal overflow. The purpose-built `/mobile` PWA remains separate from the responsive website; its manifest and controlled service worker were verified in-browser.

## Blueprint operating loop

`Sense (Edge) -> Understand (Evidence/Context) -> Predict/Plan (AI Planner) -> Simulate (Strategy) -> Create (Campaign Builder) -> Buy (Exchange) -> Activate (Transactions/Operations) -> Verify (Measure) -> Attribute (Commerce) -> Optimize (Recommendations) -> Learn (Audit/Control)`

This is a high-fidelity, runnable ScreenOS reference platform. Production readiness depends on the external gates above and formal browser/device, accessibility, security, legal and provider acceptance.
