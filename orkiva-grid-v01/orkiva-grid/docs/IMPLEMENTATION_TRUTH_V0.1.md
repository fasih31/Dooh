# ORKIVA GRID — Implementation Truth V0.1

## Implemented in this baseline

- Monorepo structure for web, API, shared contracts and data model.
- Next.js application surfaces for Overview, Marketplace, AI Planner, Asset Passport, Campaign Workspace, Publisher OS and AI Control Plane.
- NestJS API endpoints for health, marketplace assets, asset details, AI campaign plans, campaign state and publisher overview.
- Governed multi-agent planning skeleton: Campaign Strategist, Inventory Intelligence, Budget Allocator, Dynamic Creative Director and Compliance Guardian.
- Initial PostgreSQL/Prisma models for tenants/users, venues/assets, campaigns/bookings, delivery evidence, agent runs and audit events.
- Zero-dependency interactive design/product preview with routing, responsive mobile behavior, light/dark modes, AI planner simulation and notifications.

## Real but intentionally simulated in V0.1

- Asset inventory is seeded sample data.
- AI agents use deterministic local logic and do not call a paid external model provider.
- Campaign performance and publisher metrics are representative seed data.
- Map rendering is a local stylized geospatial canvas, not a licensed mapping provider.

## Not yet commissioned

- Authentication/SSO/MFA and full RBAC enforcement.
- Real PostgreSQL repositories and migrations executed in environment.
- Redis/NATS workers and asynchronous orchestration.
- Live pDOOH DSP/SSP/exchange adapters.
- Payment, escrow, invoicing and publisher settlement rails.
- Live CMS/ScreenOS Edge protocol and hardware agent.
- External mapping/geocoding, audience/footfall and weather/traffic/event data feeds.
- Production LLM/provider gateway and model evaluation pipeline.
- Creative generation/rendering pipeline and media moderation.
- Production proof-of-play signing/verification and attribution connectors.
- Localization/Arabic/RTL.
- Automated test suites, CI/CD, observability and deployment hardening.

No production-readiness claim is made for this iteration.
