# HFD-02: Trusted Transaction and Control Plane

**Scope:** V1 functional architecture that operationalizes the ScreenOS blueprint's AI safety and evidence model.

## 1. Non-negotiable boundary

Probabilistic systems may interpret briefs, generate alternatives, score inventory, and propose actions. Only deterministic services may reserve inventory, verify price, validate eligibility, commit spend, or bind an order.

```text
Outcome brief -> AI plan -> policy evaluation -> approval (when required)
 -> live inventory + price read -> deterministic transaction gate -> binding order
 -> activation -> proof -> reconciliation -> settlement eligible
```

## 2. Functional services

| Service | Responsibility | Guardrail |
|---|---|---|
| Tenant & Authority | SSO, RBAC/ABAC, delegated budgets, consent | Every actor and agent has a scoped identity |
| Asset Passport | Canonical asset digital twin and field provenance | Rights, permit, and capability expiry block eligibility |
| Inventory & Reservation | Availability, holds, packages, rate rules | Holds are idempotent and time-bound |
| Planner & Simulator | Scenario ranking and uncertainty ranges | Recommendations cannot create orders |
| Policy Engine | Financial, marketplace, data, creative, confidence rules | Policy evaluated at plan and commit time |
| Approval Service | Maker-checker workflow and authority evidence | Approval is bound to a hashed action and expiry |
| Transaction Gate | Last-mile checks and idempotent order commit | Reads current price and availability immediately before order |
| Activation Gateway | CMS/SSP/Edge scheduling | Reports connector state separately from playback |
| Evidence Graph | PoP, telemetry, measurement lineage | Confidence never exceeds weakest required component |
| Audit Ledger | Append-only decision and action trace | No user interface can edit canonical audit events |

## 3. Core data contracts

### Asset Passport

`asset_id`, passport version, owner tenant, rights attestation, geo/time zone, display capability, sell modes, inventory availability, rate rules, permit/approval state, connector/device identity, health, evidence methodology, field-level provenance and freshness.

### Campaign policy envelope

`campaign_id`, total/daily/single-action limits, currency, geography, eligible asset/publisher classes, excluded content/venue classes, evidence floor, allowed creative variants, autonomy level, approval thresholds, model/provider allowlist, jurisdiction policy pack.

### Agent Decision Record

`decision_id`, agent/model/version, input snapshot hash, alternatives, selected action, reason codes, confidence, policy evaluations, financial impact, approval reference, execution result, outcome link, trace id.

### Canonical event

All events include `event_id`, `event_type`, `event_time`, tenant, actor, asset/campaign/creative identifiers where relevant, trace id, source connector, jurisdiction, confidence, classification, policy/consent references, schema version, and signature/hash.

## 4. Deterministic transaction gate

The gate accepts an approved action proposal only when all checks succeed in one coherent request:

1. Actor/agent identity and delegated authority are valid.
2. Campaign policy envelope permits the action.
3. Budget remains available after reservations and commitments.
4. Inventory is live, eligible, and still reservable.
5. Current price is within approved ceiling/tolerance.
6. Creative is approved for asset, venue, category, and jurisdiction.
7. Permit, rights, and publisher approval requirements are satisfied.
8. Required human approval matches the exact action hash and is unexpired.
9. An idempotency key has not committed the action already.

The result is either a binding order with immutable decision/audit references or a structured rejection containing no side effect.

## 5. Evidence and settlement

ScreenOS never collapses delivery into a single impressions number. It records proof as a layered graph:

| Level | Meaning | V1 treatment |
|---|---|---|
| L1 | Playback | signed schedule, play window, creative hash |
| L2 | Screen health | device/display operational evidence |
| L3 | Opportunity to see | sourced aggregate estimate with methodology |
| L4 | Likelihood/attention | only where enabled and methodologically valid |
| L5 | Outcome | attributed visit, sale, lead, or measured lift |

Settlement eligibility follows contracted delivery reconciliation. It is not created by payment authorization alone.

## 6. Security and privacy requirements

- mTLS and per-device identity for Edge; signed content manifests; secure boot and signed OTA for reference Edge.
- Encrypt data in transit and at rest; centralize keys and rotation controls.
- Default to contextual and aggregate data. V1 excludes facial recognition, persistent biometric identity, and raw surveillance retention.
- Tenant-isolate conversion data; a separate opt-in is required for generalized model improvement.
- Use jurisdiction policy packs rather than a generic GCC compliance toggle.
- Include kill switches for spend, agent tools, device quarantine, and emergency content override.

## 7. Operational SLOs and audit signals

Monitor availability-read latency, reservation conflicts, transaction-gate rejection reasons, event ingestion lag, playback proof latency, connector error rate, policy blocks, low-confidence escalations, action reversal, and spend-weighted autonomous error/reversal rate. Alerting must route business-risk signals to Trust/Finance and device-risk signals to NOC.
