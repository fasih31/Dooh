from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether

OUT = Path('output/pdf/Orkiva-ScreenOS-HFD-and-Visual-Design-Pack.pdf')
OUT.parent.mkdir(parents=True, exist_ok=True)

INK = colors.HexColor('#070B1E'); SURFACE = colors.HexColor('#111735'); RAISED = colors.HexColor('#182044')
TEXT = colors.HexColor('#F6F7FF'); MUTED = colors.HexColor('#A7B0CE'); VIOLET = colors.HexColor('#8C70FF')
CYAN = colors.HexColor('#49DCF2'); MINT = colors.HexColor('#68E4AD'); AMBER = colors.HexColor('#F6BE62')

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name='CoverKicker', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=9, leading=13, textColor=CYAN, spaceAfter=10, uppercase=True))
styles.add(ParagraphStyle(name='CoverTitle', parent=styles['Normal'], fontName='Helvetica-Bold', fontSize=30, leading=35, textColor=TEXT, spaceAfter=15))
styles.add(ParagraphStyle(name='CoverText', parent=styles['Normal'], fontName='Helvetica', fontSize=12, leading=18, textColor=MUTED, spaceAfter=18))
styles.add(ParagraphStyle(name='H1x', parent=styles['Heading1'], fontName='Helvetica-Bold', fontSize=22, leading=27, textColor=TEXT, spaceBefore=0, spaceAfter=13))
styles.add(ParagraphStyle(name='H2x', parent=styles['Heading2'], fontName='Helvetica-Bold', fontSize=13, leading=17, textColor=CYAN, spaceBefore=13, spaceAfter=7))
styles.add(ParagraphStyle(name='Bodyx', parent=styles['BodyText'], fontName='Helvetica', fontSize=9.4, leading=14, textColor=TEXT, spaceAfter=8))
styles.add(ParagraphStyle(name='Smallx', parent=styles['BodyText'], fontName='Helvetica', fontSize=8, leading=11, textColor=MUTED, spaceAfter=5))
styles.add(ParagraphStyle(name='Callout', parent=styles['BodyText'], fontName='Helvetica-Bold', fontSize=11, leading=16, textColor=TEXT, leftIndent=10, rightIndent=10, spaceBefore=8, spaceAfter=8))
styles.add(ParagraphStyle(name='TableHead', parent=styles['BodyText'], fontName='Helvetica-Bold', fontSize=7.5, leading=10, textColor=INK))
styles.add(ParagraphStyle(name='TableCell', parent=styles['BodyText'], fontName='Helvetica', fontSize=7.3, leading=10, textColor=TEXT))

def P(text, style='Bodyx'):
    return Paragraph(text, styles[style])

def table(headers, rows, widths):
    data = [[P(h, 'TableHead') for h in headers]] + [[P(c, 'TableCell') for c in row] for row in rows]
    t = Table(data, colWidths=widths, repeatRows=1, hAlign='LEFT')
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), MINT), ('TEXTCOLOR',(0,0),(-1,0), INK),
        ('BACKGROUND',(0,1),(-1,-1), SURFACE), ('GRID',(0,0),(-1,-1),.35,colors.HexColor('#39426C')),
        ('VALIGN',(0,0),(-1,-1),'TOP'), ('LEFTPADDING',(0,0),(-1,-1),6), ('RIGHTPADDING',(0,0),(-1,-1),6),
        ('TOPPADDING',(0,0),(-1,-1),6), ('BOTTOMPADDING',(0,0),(-1,-1),6),
    ]))
    return t

class PDF(BaseDocTemplate):
    def __init__(self, path):
        super().__init__(str(path), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=18*mm, bottomMargin=16*mm)
        self.addPageTemplates(PageTemplate(id='base', frames=[Frame(self.leftMargin, self.bottomMargin, self.width, self.height, id='main')], onPage=self.decorate))
    def decorate(self, canv, doc):
        canv.saveState(); canv.setFillColor(INK); canv.rect(0, 0, A4[0], A4[1], fill=1, stroke=0)
        canv.setStrokeColor(colors.HexColor('#2A3157')); canv.line(18*mm, 12*mm, A4[0]-18*mm, 12*mm)
        canv.setFont('Helvetica-Bold', 7); canv.setFillColor(MUTED); canv.drawString(18*mm, 7*mm, 'ORKIVA SCREENOS  /  HFD + VISUAL DESIGN PACK')
        canv.drawRightString(A4[0]-18*mm, 7*mm, f'{doc.page}')
        canv.restoreState()

story = []
story += [Spacer(1, 38*mm), P('ORKIVA SCREENOS', 'CoverKicker'), P('HFD + Visual Design Pack', 'CoverTitle'),
          P('A V1 product-definition and interface-design pack for the Physical Advertising Internet.', 'CoverText'),
          P('ScreenOS is designed as an outcome-first operating layer: it plans, verifies and optimizes physical media while policy, approval and deterministic transaction controls govern every spend commitment.', 'Callout'), Spacer(1, 10*mm),
          P('<b>Prepared from:</b> Orkiva ScreenOS: AI-First Product Blueprint for the Physical Advertising Internet', 'Smallx'),
          P('<b>Scope:</b> V1 Trusted Marketplace + Copilot. This is a design and functional-definition artifact, not legal advice or a production readiness assertion.', 'Smallx'), PageBreak()]

story += [P('01  Product synthesis', 'H1x'), P('The blueprint is strongest when ScreenOS is understood as a trusted operating layer rather than a digital-signage catalogue. The product begins with an outcome brief and makes the resulting plan, policy, proof and uncertainty inspectable.', 'Bodyx'),
          P('Product thesis', 'H2x'), P('Tell Orkiva the outcome. ScreenOS handles the physical media. The north-star loop is: Sense - Understand - Predict - Plan - Simulate - Create - Buy - Activate - Verify - Attribute - Optimize - Learn.', 'Callout'),
          P('V1 decision', 'H2x'), table(['Do now', 'Defer'], [
              ['Trusted supply and Asset Passport, campaign objectives, AI planner Copilot, policy engine, maker-checker approvals, reservations, CMS/Edge connectivity, Proof-of-Play L1-L2 and dashboards.', 'Open exchange trading, unconstrained Autopilot, biometric targeting, generalized outcome bidding, and sophisticated attention-camera systems.']
          ], [82*mm, 82*mm]),
          P('Key design implication', 'H2x'), P('The primary interface question is not "Which screen do you want?" It is "What result are you trying to produce?" Inventory is a transparent consequence of the outcome, policy and simulation - not the starting point.', 'Bodyx'), PageBreak()]

story += [P('02  HFD: Outcome experience', 'H1x'), P('The experience is organized around one campaign command surface, plan review, the Asset Passport, a publisher operating surface and a Trust Console.', 'Bodyx'),
          P('Roles and authority', 'H2x'), table(['Role', 'Primary job', 'Default boundary'], [
              ['Advertiser strategist', 'Create outcome campaigns; compare and refine scenarios.', 'Cannot bypass spend or creative policy.'],
              ['Advertiser approver', 'Commit thresholded buyer spend.', 'Cannot change publisher floor.'],
              ['Publisher operator', 'Manage assets, Passport, inventory and approvals.', 'Cannot view buyer-sensitive data.'],
              ['NOC operator', 'Operate devices and delivery reliability.', 'Cannot change commercial terms.'],
              ['Trust administrator', 'Set policy, inspect audit and respond to incidents.', 'Cannot alter canonical audit records.'],
          ], [34*mm, 67*mm, 63*mm]),
          P('Advertiser journey', 'H2x'), P('<b>1. Outcome brief.</b> Goal, geography, budget, flight, audience and conversion method.  <b>2. Interpretation.</b> Copilot returns editable structured intent and assumptions.  <b>3. Policy envelope.</b> Spend, eligibility, evidence, autonomy and approval rules are visible before simulation.  <b>4. Scenario review.</b> Compare named portfolios with trade-offs.  <b>5. Plan approval.</b> The exact financial commitment and outstanding checks are exposed.  <b>6. Command.</b> Monitor outcome, pacing, evidence and exceptions.  <b>7. Optimization.</b> Every change retains reason, projected benefit, confidence, policy result and audit trace.', 'Bodyx'),
          P('Critical states', 'H2x'), table(['State', 'Required behavior'], [
              ['No eligible inventory', 'Name the binding constraint and offer safe relaxations. Never silently substitute out-of-policy supply.'],
              ['Low evidence', 'Show a range or unavailable state, not false precision.'],
              ['Stale availability', 'Label as stale and require a live availability read before order commitment.'],
              ['Policy block', 'Explain the policy, owner and resolution path; retain the trace.'],
          ], [48*mm, 116*mm]), PageBreak()]

story += [P('03  HFD: Trusted transaction control plane', 'H1x'), P('The defining functional boundary is separation of probabilistic reasoning from deterministic commercial execution.', 'Bodyx'),
          P('Commitment path', 'H2x'), P('Outcome brief -> AI plan -> policy evaluation -> approval when required -> live availability and price read -> deterministic transaction gate -> binding order -> activation -> proof -> reconciliation -> settlement eligible.', 'Callout'),
          P('Core services', 'H2x'), table(['Service', 'Responsibility', 'Non-negotiable guardrail'], [
              ['Asset Passport', 'Canonical physical-media digital twin.', 'Rights, permit and capability expiry affect eligibility.'],
              ['Inventory & Reservation', 'Availability, holds, packages and rate rules.', 'Holds are idempotent and time-bound.'],
              ['Planner & Simulator', 'Scenario ranking with uncertainty.', 'Recommendation cannot create an order.'],
              ['Policy & Approval', 'Financial, data, creative and marketplace constraints.', 'Approval binds to an exact action hash and expiry.'],
              ['Transaction Gate', 'Last-mile current-state validation and order commit.', 'A structured rejection has no side effect.'],
              ['Evidence Graph', 'Proof, telemetry, measurement lineage.', 'Confidence cannot exceed its weakest mandatory component.'],
          ], [35*mm, 58*mm, 71*mm]),
          P('Deterministic gate checks', 'H2x'), P('Identity and delegated authority; campaign policy; budget availability; live inventory; current price; creative eligibility; permit and jurisdiction eligibility; unexpired matching approval; and idempotency. All must pass coherently before a binding order exists.', 'Bodyx'), PageBreak()]

story += [P('04  Evidence, privacy and governance', 'H1x'), P('Delivery must never be presented as a single unqualified impressions number. ScreenOS is designed to expose the evidence hierarchy and its methodology.', 'Bodyx'),
          P('Proof-of-Play 2.0', 'H2x'), table(['Level', 'Meaning', 'Design treatment'], [
              ['L1', 'Playback', 'Signed schedule, actual play window and creative hash.'],
              ['L2', 'Screen health', 'Device/display operational evidence.'],
              ['L3', 'Opportunity to see', 'Sourced aggregate estimate with method, coverage and confidence.'],
              ['L4', 'Likelihood / attention', 'Only where enabled and methodologically valid.'],
              ['L5', 'Outcome', 'Attributed visit, sale, lead or measured lift.'],
          ], [20*mm, 46*mm, 98*mm]),
          P('Privacy by architecture', 'H2x'), P('V1 uses contextual signals and aggregate audience information: time, venue, weather, POI, traffic and licensed aggregate measures. It excludes facial recognition, persistent biometric identity and raw-surveillance retention. Customer conversion data remains tenant-isolated by default.', 'Bodyx'),
          P('AI governance', 'H2x'), P('Every production AI system needs an owner, purpose, prohibited uses, risk tier, data and model provenance, tool and financial permissions, evaluation results, human fallback, monitoring thresholds and retirement criteria. Every consequential action creates a replayable AI Decision Record.', 'Bodyx'), PageBreak()]

story += [P('05  Visual design direction', 'H1x'), P('The visual language is a calm, high-trust command system - not a generic ad-tech dashboard. It uses a luminous physical-media field: midnight surfaces, violet planning context, cyan verification signals and mint compliance signals.', 'Bodyx'),
          P('Foundation tokens', 'H2x'), table(['Token', 'Value', 'Role'], [
              ['Ink', '#070B1E', 'Canvas and header depth'], ['Surface', '#111735', 'Cards and panels'], ['Violet', '#8C70FF', 'Planning and AI context'], ['Cyan', '#49DCF2', 'Verified technical signal'], ['Mint', '#68E4AD', 'Positive / compliant status'], ['Amber', '#F6BE62', 'Review and uncertainty'], ['Coral', '#FF7E89', 'Blocked / error state'],
          ], [39*mm, 35*mm, 90*mm]),
          P('Interaction patterns', 'H2x'), table(['Pattern', 'Purpose'], [
              ['Outcome header', 'Shows campaign goal, plain-language objective, state and single priority action.'],
              ['Evidence badge', 'Always pairs L1-L5 with a readable label and methodology detail.'],
              ['Why drawer', 'Shows reason codes, alternatives, expected impact, uncertainty, policy result and trace.'],
              ['Policy rail', 'Keeps autonomy mode, spend limit, evidence floor and approval status in view.'],
              ['Approval card', 'Displays before/after action, amount exposed, threshold, signer, expiry and reject path.'],
          ], [40*mm, 124*mm]), PageBreak()]

story += [P('06  Delivered visual screens', 'H1x'), P('The companion interactive concept is a responsive browser prototype. It demonstrates the visual system and interaction behavior below.', 'Bodyx'),
          P('Campaign Command', 'H2x'), P('A single outcome view: outcome trajectory, verified media value, spend, evidence coverage, portfolio map, policy status and a time-ordered AI decision feed. The core design principle is that goal progress and confidence precede raw inventory data.', 'Bodyx'),
          P('Plan Studio', 'H2x'), P('Scenario cards let the user compare a distributed contextual plan, premium reach plan and lowest-risk verified plan. Each plan shows expected verified delivery range, plan confidence, projected outcome contribution, evidence floor and meaningful trade-offs.', 'Bodyx'),
          P('AI Trust Console', 'H2x'), P('A visible governance surface for policy adherence, agent authority, action count, blocks and a replayable decision trace. It makes approval an understandable business action rather than a hidden system event.', 'Bodyx'),
          P('Responsive behavior', 'H2x'), P('Desktop uses a command rail and two-column operating layout. Tablet stacks decisive content before supporting context. Mobile makes priority actions full width, retains evidence labels, avoids horizontal scroll and preserves a bottom navigation rail.', 'Bodyx'),
          P('Accessibility requirements', 'H2x'), P('Meet WCAG 2.2 AA contrast; do not encode state by color only; provide an accessible list alternative to maps; support keyboard plan comparison and dialogs; preserve numerical/map semantics for RTL; and retain readable approval controls at 200% zoom.', 'Bodyx'), PageBreak()]

story += [Spacer(1, 31*mm), P('Implementation handoff', 'H1x'), P('The first build should prioritize the canonical Asset Passport, reservations, CMS heterogeneity, event integrity and normalized proof - these are the hard trust primitives that make the AI promise credible.', 'Callout'),
          P('Deliverables in this workspace', 'H2x'), table(['Artifact', 'Location'], [
              ['Outcome Experience HFD', 'docs/HFD-01-Outcome-Experience.md'], ['Trusted Transaction & Control Plane HFD', 'docs/HFD-02-Trusted-Transaction-Control-Plane.md'], ['Visual System & UI Patterns HFD', 'docs/HFD-03-Visual-System-and-UI-Patterns.md'], ['Interactive prototype', 'design/index.html'], ['This PDF', 'output/pdf/Orkiva-ScreenOS-HFD-and-Visual-Design-Pack.pdf'],
          ], [65*mm, 99*mm]), Spacer(1, 12*mm), P('Source boundary', 'H2x'), P('This pack translates the supplied blueprint. Market, legal and competitive statements appearing in that source were used as product context and have not been independently validated in this design exercise.', 'Smallx')]

PDF(OUT).build(story)
print(OUT.resolve())
