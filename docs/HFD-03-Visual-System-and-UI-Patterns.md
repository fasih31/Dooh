# HFD-03: Visual System and UI Patterns

## 1. Visual direction

The product should feel like a calm, high-trust command system rather than a generic ad-tech dashboard. The visual metaphor is a **luminous field of verified physical media**: deep night surfaces, orbital data, soft glass panels, and evidence-colored status signals. The interface is deliberately editorial: one outcome, one next decision, and a visible proof trail.

## 2. Foundation tokens

| Token | Value | Use |
|---|---|---|
| Ink | `#070B1E` | canvas and header depth |
| Surface | `#111735` | cards and panels |
| Surface raised | `#182044` | selected card, dialogs |
| Text | `#F6F7FF` | primary type |
| Muted | `#A7B0CE` | labels and support text |
| Violet | `#8C70FF` | planning and AI context |
| Cyan | `#49DCF2` | verified technical signal |
| Mint | `#68E4AD` | positive/compliant status |
| Amber | `#F6BE62` | review and uncertainty |
| Coral | `#FF7E89` | blocked/error state |

Use a 4px spacing base. Major regions use 24-32px padding; compact data cards use 16px. Prefer 14px UI text, 16px body, 22px section titles, and 32-44px page titles. Use a geometric sans such as Inter/Manrope with tabular numerals for operating data.

## 3. Layout grammar

- A 72px desktop rail gives the product a stable command-center anchor.
- The top bar always shows workspace, jurisdiction, campaign status, and a trust indicator.
- Wide desktop layouts use a 12-column grid: decisive content at 8 columns, live map/portfolio at 4 columns.
- At 960px, reduce to one column and allow the map to become a stacked module. At 640px, turn metric rows into two-column cards and make approval actions full width.
- Avoid data walls. Use a maximum of 3 primary metrics before progressive disclosure.

## 4. Reusable patterns

### Outcome header

Contains campaign name, plain-language goal, live state, and the single priority action. This replaces dashboard-first navigation.

### Evidence badge

Always pairs level with a human label: `L2 Screen health`, not only `L2`. A compact confidence dot is never the only explanation; detail opens methodology, freshness, and coverage.

### Why drawer

The recurring explanation surface for recommendations and automation. It contains: reason codes, input signals, alternatives considered, projected impact range, uncertainty, policy result, and audit trace link.

### Policy rail

An always-readable summary of autonomy mode, spend boundary, confidence floor, and pending approvals. Green means an action is permitted, not that the outcome is guaranteed.

### Approval card

Shows the exact proposed change in before/after form, the amount exposed, threshold, signer, expiry, and a reject/comment path. Never bury a spend commitment in a confirmation toast.

### Passport confidence

Display Passport completeness, verification state, rights/permit expiry, connector health, and PoP support in the asset inspection experience. A map pin alone is not an asset decision.

## 5. Accessibility and content requirements

- Meet WCAG 2.2 AA contrast. Do not encode health, policy, or evidence only by color.
- Treat map locations as supplementary visualizations: provide a sortable/list alternative and keyboard focus sequence.
- All confidence values need text equivalents and source/methodology access.
- Avoid falsely precise language. Use `estimated`, `modeled`, `range`, and `unavailable` where appropriate.
- Design all critical paths for English and Arabic/RTL. Mirror layout deliberately while preserving numerical and map semantics.
- Support 200% text zoom without clipping approval controls or core metric labels.

## 6. Visual screens delivered in prototype

1. **Campaign Command:** goal progress, verified value, pacing, map, evidence, and action queue.
2. **Plan Review:** outcome-first scenario portfolio selection with uncertainty visible.
3. **Trust Console:** policy and agent activity with an approval decision surface.
