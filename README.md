# Orkiva ScreenOS - HFD and visual design pack

This pack translates the supplied **Orkiva ScreenOS: AI-First Product Blueprint for the Physical Advertising Internet** into an implementation-oriented HFD set and an interactive visual concept.

## Deliverables

- `docs/HFD-01-Outcome-Experience.md` - information architecture, roles, core journeys, states, and acceptance criteria.
- `docs/HFD-02-Trusted-Transaction-Control-Plane.md` - service, data, decision, and trust design.
- `docs/HFD-03-Visual-System-and-UI-Patterns.md` - design system, accessibility requirements, and reusable UI patterns.
- `design/index.html` - responsive visual concept for Campaign Command, Campaign Plan, and Trust Console.

## Run locally

```powershell
python -m http.server 8080 -d design
```

Then open `http://127.0.0.1:8080`.

## Deliberate scope

This is a V1 product-design pack, not a production implementation or legal advice. It keeps the blueprint's critical safety boundary: AI can interpret, plan, and recommend; a deterministic transaction gate and configured approval policy control spend commitments.
