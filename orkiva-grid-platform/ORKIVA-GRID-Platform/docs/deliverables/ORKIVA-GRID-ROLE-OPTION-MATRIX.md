# ORKIVA VISION role and option matrix

This is the governing menu and authority model for the authenticated product. A user may hold several assigned perspectives, but only one perspective is active in a signed session. Navigation visibility never replaces API authorization.

| Perspective | Primary options | Permitted work | Deliberately excluded |
|---|---|---|---|
| Advertiser | Overview, Marketplace, live map, AI planner, Campaigns, Creative Studio, billing, reports, trust, support, settings | Discover inventory, prepare plans, create campaigns and creative, review spend and evidence | Publisher inventory operations, platform administration |
| Agency | Client portfolio, Marketplace, client plans, approvals, Campaigns, Creative Studio, client billing, reports, activity, trust, support | Work across explicitly assigned client relationships | Unassigned tenants and platform controls |
| Publisher | Network overview, asset passports, list asset, inventory and pricing, booked campaigns, edge fleet, revenue, reports, activity, trust, support | Operate owned or contracted inventory and evidence | Advertiser spend authorization and unrelated publisher networks |
| Creative | Production overview, Creative Studio, reviews, campaign context, evidence, activity, policy, support | Generate, pre-check and submit creative variants | Spend, activation and settlement authority |
| Approver | Decision queue, campaign and creative review, transaction context, evidence, audit, policy, support | Approve or reject within assigned limits with reason and audit | Drafting as another role, settlement release |
| Finance | Finance overview, billing and settlements, orders, statements, audit, trust, support | Review charges, reconciliation, holds and authorized releases | Campaign or creative production |
| Operations / NOC | Operations overview, device fleet, campaign health, incidents, evidence, operations log, trust | Diagnose fleet, operate approved commands, manage incidents and support | Commercial pricing, spend approval and AI policy administration |
| Compliance | Review overview, decision queue, creative compliance, policies and data rights, compliance audit, exports, support | Review assigned policy, privacy and evidence work | Platform access mutation, payment release and general platform ownership |
| AI administrator | AI overview, models and authority, planner evaluation, terms and data policy, AI audit, reports, support | Configure governed model and automation boundaries | Human approval replacement, independent spend or publication |
| Workspace administrator | Access overview, members and profiles, security, governance reports, access audit, support, settings | Invite members and assign approved profiles inside one organization | Cross-tenant platform administration |
| ORKIVA platform owner / Super Admin | Owner overview, organizations and access, Marketplace, Campaigns, inventory, exchange, Creative Studio, finance, operations, AI, compliance, trust, audit, reports, settings | Govern the ORKIVA control plane with full platform authority and audited high-risk actions | Silent customer impersonation or bypass of MFA, confirmation and separation-of-duty controls |

## Manager profiles

- Advertiser Enterprise, Agency Administrator and Publisher Administrator receive `Team & access` for their own organization.
- Organization Owner can combine several perspectives for a small company. Perspective switching rotates the signed session; it does not merge dashboards or permissions.
- High-risk combined authority is allowed only as an explicit small-company exception with step-up authentication, reason capture, audit and periodic owner review.

## Navigation rules

- Desktop uses one role navigation rail.
- Mobile/PWA shows three primary actions and `All tools`, which opens the same complete role menu.
- Support and profile/settings are available to every human role.
- A route is rendered only after portal and, where required, exact-profile checks. The API repeats role, organization and resource-scope validation for every protected action.
