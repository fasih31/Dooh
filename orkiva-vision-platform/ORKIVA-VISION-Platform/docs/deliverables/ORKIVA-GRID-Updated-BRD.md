# ORKIVA VISION â€” Updated BRD (Release Candidate)

**Date:** 26 August 2026  
**Product:** ScreenOS / Physical Advertising Internet  
**Target host:** `digital.orkiva.io` (commissioning required)

## 1. Product outcome
ORKIVA VISION connects advertisers, agencies, publishers, creatives, approvers, finance, operations, compliance and administrators through one governed operating system for physical advertising. The experience is role-specific, profile-controlled and evidence-led.

## 2. Personas and portals
Advertiser, Agency, Publisher, Creative, Approver, Finance, Operations, Compliance, AI Admin, Workspace Admin and Platform Admin each receive a scoped portal. A user may hold multiple profiles for a small company, but every profile grant is explicitly assigned and revocable by the organisation/workspace administrator.

## 3. Public-to-protected funnel
- `/` communicates the product and trust model.
- `/marketplace` is public discovery: search, category/status filters, basic site details, imagery and approximate district map preview.
- Commercial terms, pricing, exact commercial inventory and protected actions require `/sign-in`.
- `/demo` provides role-specific guided entry using reference/sample data only.
- After authentication, `/marketplace` resolves to the protected marketplace for authorised buyer profiles.

## 4. Core requirements
1. Server-side authorization for every protected route/API; UI hiding is not a control.
2. Tenant/workspace isolation and least-privilege profile grants.
3. MFA/SSO-ready identity, safe return paths, session expiry and revocation.
4. Governed AI policy gateway with approved models/tools, logging and human approval for consequential actions.
5. Proof-of-play, asset/version lineage, approvals, billing/reconciliation and audit evidence.
6. Responsive desktop plus touch-first PWA layouts; offline drafts sync before submission.
7. SEO metadata, sitemap/robots generation and accessible page structure.
8. Maps provider integration must use restricted production keys and avoid exposing sensitive coordinates publicly.

## 5. Non-functional targets
Availability target and RTO/RPO are set by the production service owner. Release gates include build, typecheck, authorization/security probes, dependency/SBOM review, CSP/security headers, backup/restore test, monitoring, rate limits, incident response and rollback rehearsal.

## 6. Acceptance criteria for this release candidate
- Local build succeeds.
- Production-security static checks: 8/8.
- Live authorization/security probes: 25/25.
- Release verification: UX 19/19 and security 28/28.
- Public marketplace returns only approved public fields and contains no price/CPM/footfall/exact coordinates.
- All public commercial CTAs route to sign-in.
- Demo links select the correct role and can force the first-run Product Guide.
- Product Guide is available from every portal shell and records only a local completion preference.

## 7. Production commissioning still required
DNS record and TLS for `digital.orkiva.io`, hosting/CDN, managed database/storage, secret manager, OIDC/SSO, email provider, maps key, observability, backups, WAF/rate limits, legal/privacy review and go-live approval. These are external controls and are not represented as completed by local validation.

## 8. Risks and decisions
- Commercial inventory/pricing policy must be approved before enabling buyer data in production.
- Map precision and provider licensing must be confirmed.
- AI model/provider selection, data residency and retention require a signed policy.
- Organisation administrators need an operational process for multi-profile users and separation of duties.