# ORKIVA GRID

AI-native operating system for the physical advertising internet.

This repository is the first working V1 vertical slice of the product blueprint/HFD system. It includes:

- Advertiser marketplace and geospatial inventory model
- AI Campaign Planner / Autopilot orchestration skeleton
- Asset Passport / digital twin domain
- Campaign performance workspace
- Publisher revenue/asset operating surfaces
- AI Control Plane admin surface
- NestJS API modules and agent orchestration
- Prisma/PostgreSQL domain schema
- Zero-dependency interactive preview for design review

## Architecture

- `apps/web` — Next.js App Router client
- `apps/api` — NestJS API with modular domain boundaries
- `packages/contracts` — shared platform contracts
- `apps/api/prisma/schema.prisma` — initial relational model
- `preview` — standalone interactive prototype that runs without npm install

## Quick visual preview (no Node dependencies required)

```bash
cd preview
python3 -m http.server 8080
# open http://localhost:8080
```

## Full stack

```bash
cp .env.example .env
docker compose up -d
npm install
npm run dev:api
npm run dev:web
```

Web: http://localhost:3000  
API: http://localhost:4000/v1

## V1 implementation principles

1. AI is a cross-cutting intelligence fabric, not a chatbot feature.
2. Every recommendation must be explainable and confidence-scored.
3. Autopilot actions are policy-bound and auditable.
4. Proof-of-play is distinct from estimated exposure and attribution.
5. Advertising inventory is modeled as media-agnostic `AdvertisingAsset` objects.
6. Multi-tenant ownership and RBAC are foundational.
7. Local/fallback AI keeps core planning usable when external model providers are unavailable.

## Current implementation truth

This is a real code baseline and functional visual vertical slice, not a claim of production readiness. External payment rails, live pDOOH exchange adapters, mapping tiles, audience data vendors, CMS/device connectors, identity provider integration, and production AI provider credentials still require commissioning.
