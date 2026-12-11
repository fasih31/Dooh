# HFD-01: Outcome Experience

**Product:** Orkiva ScreenOS  
**Scope:** V1 Trusted Marketplace + Copilot  
**Primary promise:** Tell Orkiva the outcome. ScreenOS handles the physical media.

## 1. Design intent

ScreenOS must not lead users through a catalogue of screens. It begins with an outcome brief, turns it into a transparent plan, and shows what the system knows, what it assumes, and what needs a human decision. The interface therefore treats trust, evidence, and policy as first-class product content rather than administration hidden behind settings.

### Success conditions

- An advertiser can move from outcome brief to an approval-ready plan without manipulating raw inventory tables.
- A publisher can see commercial opportunity without exposing confidential floor strategy.
- No autonomous action creates a binding order until deterministic checks and required approvals pass.
- Every delivery and optimization claim shows its evidence level and confidence.

## 2. Users and permissions

| Role | Primary job | Can do | Cannot do by default |
|---|---|---|---|
| Advertiser strategist | Create outcome campaigns | Brief, compare scenarios, request launch | Bypass spend/creative policy |
| Advertiser approver | Commit buyer spend | Approve/reject thresholded actions | Change publisher floor |
| Agency planner | Plan across client workspaces | Draft, simulate, collaborate | Spend client budget without delegated authority |
| Publisher operator | Supply and compliance | Manage Passport, inventory, approvals | Read buyer-sensitive data |
| Publisher commercial lead | Yield control | Set floors and packages, accept quotes | See competitor floors |
| NOC operator | Delivery reliability | Triage devices, quarantine, override content | Change campaign commercial terms |
| Trust administrator | Control safety | Policies, roles, audit, incident response | Retroactively alter audit records |

## 3. Information architecture

```text
Campaign Command
  Campaigns / Plans / Approvals
  Inventory map / Asset Passport
  Measurement / Evidence ledger
Publisher OS
  Assets / Inventory / Commercial / Operations
Trust Console
  Policy / Agent activity / Approvals / Audit / Incidents
```

Global UI: workspace switcher, jurisdiction, campaign selector, notifications, help, and a persistent policy-status indicator.

## 4. Core advertiser journey

1. **Outcome Brief.** The user enters a goal in natural language or structured fields: outcome, geography, budget, flight, audience, category, and conversion method.
2. **Interpretation.** Copilot returns editable structured intent and states the inferred assumptions. Each non-obvious inference has an edit path.
3. **Policy envelope.** The user sees budget ceilings, eligible asset classes, evidence floor, creative limits, approval rules, and autonomy setting before simulation.
4. **Scenario comparison.** ScreenOS presents 3-4 named portfolios, never a single unqualified recommendation. Each card exposes delivery range, cost, evidence coverage, outcome confidence, constraints, and trade-offs.
5. **Plan review.** Map, mix, creative variants, price exposure, and exceptions form one review surface. A clear `Why this plan?` disclosure explains ranking factors and uncertainty.
6. **Approval and launch.** The approval drawer states the exact commitment, approver, expiry, and checks remaining. The launch button only becomes actionable after availability, price, creative, permit, budget, and authority checks pass.
7. **Live command.** Campaign Command privileges goal progress, pacing, verified delivery, confidence, and pending exceptions over vanity impressions.
8. **Optimization.** Each proposed or executed allocation change retains reason, expected benefit, confidence, financial impact, policy result, reversibility, approver, and resulting outcome.

## 5. Key screens and states

| Screen | Main question answered | Required elements |
|---|---|---|
| Campaign Command | Are we moving toward the outcome safely? | goal, pace, VAMV, evidence ladder, map, AI activity, approval queue |
| Plan review | Which portfolio is best for this objective? | scenario cards, confidence ranges, trade-offs, map, asset mix, assumptions |
| Asset Passport | Is this asset legitimate, compatible, and dependable? | identity, rights, permit, technical capability, availability, health, PoP method, field provenance |
| Approval drawer | What am I authorizing? | exact action, budget, policy checks, evidence, expiry, approve/reject and comment |
| Publisher OS | Is supply healthy and commercially effective? | revenue, occupancy, availability, demand heat, device alerts, Passport quality |
| Trust Console | Is AI operating within policy? | actions, spend, policy blocks, model/version, reversals, audit trace, kill switch |

### Empty, error, and uncertainty states

- **No eligible inventory:** explain the binding constraint and provide safe relaxations (for example, extend flight or approval-eligible asset class). Never silently substitute out-of-policy inventory.
- **Low evidence:** show the metric as unavailable or a wide range, not a precise value.
- **Stale availability:** label it stale; require a live availability read before binding order.
- **Policy block:** name the policy in plain language, display the owner/path to resolve, and preserve the trace.
- **Connector outage:** separate planned, scheduled, and verified delivery. Do not represent a schedule as a play.

## 6. Acceptance criteria

1. Every plan has an explicit objective, constraints, simulation timestamp, assumptions, and confidence range.
2. Every financial action shows currency, amount, actor, policy result, and approval state.
3. Evidence labels distinguish Playback (L1), Screen health (L2), Opportunity to see (L3), Likelihood to see (L4), and Outcome (L5).
4. `Why?` is available on recommendations, allocation changes, confidence scores, and policy blocks.
5. Keyboard users can operate plan comparison, map alternatives, approval actions, and all dialogs.
6. The responsive version maintains action clarity: metrics stack, map can become a list, and the approval action remains reachable without horizontal scrolling.
