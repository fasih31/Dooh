import { useState } from 'react';
import { Check, ChevronRight, CircleAlert, FileCheck2, Lightbulb, Loader2, LockKeyhole, MapPin, Save, ShieldCheck, Sparkles, Target, WandSparkles } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { approvePlannerPlan, generateGovernedAIPlan, savePlannerDraft, type GovernedAIPlan, type PlannerBrief } from '@/lib/screenos-client';

const cn = (...classes: Array<string | false | undefined>) => classes.filter(Boolean).join(' ');

function Label({ children }: { children: string }) {
  return <label className="mb-1.5 block font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{children}</label>;
}

export function Planner() {
  const [, setLocation] = useLocation();
  const [objective, setObjective] = useState('Drive store visits for a new Dubai Marina location');
  const [market, setMarket] = useState('Dubai Marina + JLT');
  const [budget, setBudget] = useState('30,000');
  const [audience, setAudience] = useState('Urban professionals, 25–44');
  const [flight, setFlight] = useState('02 Sep – 30 Sep 2026');
  const [stage, setStage] = useState<'brief' | 'processing' | 'strategy'>('brief');
  const [plan, setPlan] = useState<GovernedAIPlan | null>(null);
  const [planError, setPlanError] = useState('');
  const [saved, setSaved] = useState(false);
  const [approved, setApproved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [planActionError, setPlanActionError] = useState('');
  const [showWhy, setShowWhy] = useState(false);

  const brief = (): PlannerBrief => ({ objective, market, budget: Number(budget.replace(/[^0-9.]/g, '')), audience, flight });

  const saveDraft = async () => {
    setSaving(true); setPlanActionError('');
    try { await savePlannerDraft(brief()); setSaved(true); window.setTimeout(() => setSaved(false), 2200); }
    catch (error) { setPlanActionError(error instanceof Error ? error.message : 'The draft could not be persisted'); }
    finally { setSaving(false); }
  };

  const approve = async () => {
    if (!plan) return;
    setApproving(true); setPlanActionError('');
    try { await approvePlannerPlan(plan.requestId); setApproved(true); }
    catch (error) { setPlanActionError(error instanceof Error ? error.message : 'The plan approval could not be persisted'); }
    finally { setApproving(false); }
  };

  const generate = async () => {
    setPlanError('');
    setStage('processing');
    try {
      const next = await generateGovernedAIPlan({ objective, market, budget: Number(budget.replace(/[^0-9.]/g, '')), audience, flight });
      setPlan(next);
      setStage('strategy');
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : 'The governed planner could not complete this brief');
      setStage('brief');
    }
  };

  return <div className="mx-auto max-w-[1280px]">
    <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div><div className="mb-2 font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">AI campaign planner / governed draft</div><h1 className="text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.055em]">Plan with intent, not guesswork.</h1><p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">Describe the outcome. ORKIVA AI proposes a transparent media strategy; a person retains approval authority.</p></div>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 font-mono text-[10px] text-muted-foreground"><ShieldCheck size={14} className="text-emerald-600" />Human approval required</div>
    </div>

    <div className="mb-5 grid gap-3 sm:grid-cols-3"><Step active label="1. Brief" detail="Outcome and boundaries" /><Step active={stage !== 'brief'} label="2. Strategy" detail="AI recommendation" /><Step active={stage === 'strategy'} label="3. Approval" detail="Human decision" /></div>

    {stage !== 'strategy' && <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7"><div className="flex items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-primary"><Sparkles size={17} /></div><div><div className="text-[14px] font-extrabold">What should this campaign achieve?</div><p className="mt-1 text-[11px] leading-5 text-muted-foreground">The brief remains editable and no inventory is reserved at this stage.</p></div></div>
      <div className="mt-7 grid gap-5 md:grid-cols-2"><div className="md:col-span-2"><Label>Objective</Label><textarea value={objective} onChange={event => setObjective(event.target.value)} data-testid="input-planner-objective" className="field min-h-24 resize-y" /></div><div><Label>Priority geography</Label><div className="relative"><MapPin size={14} className="absolute left-3 top-3 text-muted-foreground" /><input value={market} onChange={event => setMarket(event.target.value)} data-testid="input-planner-market" className="field pl-9" /></div></div><div><Label>Working budget / AED</Label><input value={budget} onChange={event => setBudget(event.target.value)} data-testid="input-planner-budget" className="field" inputMode="numeric" /></div><div><Label>Audience</Label><select value={audience} onChange={event => setAudience(event.target.value)} data-testid="select-planner-audience" className="field"><option>Urban professionals, 25–44</option><option>Families and destination visitors</option><option>Fitness and wellness audiences</option></select></div><div><Label>Flight</Label><select value={flight} onChange={event => setFlight(event.target.value)} data-testid="select-planner-flight" className="field"><option>02 Sep – 30 Sep 2026</option><option>01 Oct – 31 Oct 2026</option><option>Custom dates</option></select></div></div>
      <div className="mt-5 grid gap-2 sm:grid-cols-3">{[['Prompt preflight','Injection and policy scan'],['Data minimization','No contact data in brief'],['Tool authority','Read, calculate, draft only']].map(([label,detail]) => <div key={label} className="rounded-lg border border-border bg-secondary/35 p-3"><div className="flex items-center gap-2 text-[9px] font-bold"><ShieldCheck size={12} className="text-emerald-600" />{label}</div><div className="mt-1 text-[8px] text-muted-foreground">{detail}</div></div>)}</div>
      {planError && <div className="mt-4 flex gap-2 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-[9px] text-destructive"><CircleAlert size={13} className="shrink-0" />{planError}</div>}
      <div className="mt-6 flex flex-col-reverse justify-between gap-3 border-t border-border pt-5 sm:flex-row sm:items-center"><div className="text-[10px] text-muted-foreground">AI uses indexed inventory, availability signals, and your workspace policy.</div><div className="flex gap-2"><button onClick={() => void saveDraft()} disabled={saving} data-testid="button-save-plan-draft" className="inline-flex items-center gap-2 rounded-lg border border-border px-3.5 py-2.5 text-[11px] font-bold hover:bg-secondary disabled:opacity-45">{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{saved ? 'Draft persisted' : 'Save draft'}</button><button onClick={() => void generate()} data-testid="button-generate-strategy" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground"><WandSparkles size={14} />Generate strategy</button></div></div>{planActionError && <div className="mt-3 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-[10px] text-destructive">{planActionError}</div>}
    </section>}

    {stage === 'processing' && <section data-testid="planner-processing" className="flex min-h-80 flex-col items-center justify-center rounded-xl border border-card-border bg-card p-8 text-center shadow-sm"><div className="relative flex h-14 w-14 items-center justify-center rounded-full border border-primary/30 text-primary"><Loader2 size={24} className="animate-spin" /><span className="absolute h-14 w-14 animate-ping rounded-full border border-primary/20" /></div><h2 className="mt-5 text-[18px] font-extrabold">Building a policy-aware strategy</h2><p className="mt-2 max-w-md text-[11px] leading-5 text-muted-foreground">Checking availability, budget guardrails, audience context, and evidence quality. This recommendation will remain reviewable.</p></section>}

    {stage === 'strategy' && <div data-testid="planner-strategy" className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]"><div className="space-y-5"><section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start"><div><div className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{plan?.requestId ?? 'AI PLAN'} / governed strategy</div><h2 className="mt-1 text-[22px] font-extrabold tracking-[-.04em]">{plan?.strategy.name ?? `${market} strategy`}</h2><p className="mt-2 text-[12px] leading-5 text-muted-foreground">{plan?.strategy.narrative}</p></div><span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/20 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300"><Check size={12} />{plan?.strategy.confidence ?? 0}% confidence</span></div>
        <div className="mt-6 grid gap-3 sm:grid-cols-3"><Metric label="Budget" value={`AED ${budget}`} detail="Within brief" /><Metric label="Projected reach" value={(plan?.strategy.projectedReach ?? 0).toLocaleString('en-AE')} detail="Modeled estimate" /><Metric label="Frequency" value={`${plan?.strategy.frequency ?? 0}×`} detail="Below 4.0× guardrail" /></div>
        <div className="mt-6 rounded-lg border border-border bg-secondary/35 p-4"><div className="flex items-center justify-between"><div><div className="text-[12px] font-bold">Inventory allocation</div><div className="mt-1 text-[10px] text-muted-foreground">{plan?.strategy.inventory.length ?? 0} verified sites · availability checked for the selected flight</div></div><button onClick={() => setLocation('/marketplace?view=map')} data-testid="button-review-inventory" className="text-[10px] font-bold text-primary">Review live map <ChevronRight size={12} className="inline" /></button></div><div className="mt-4 space-y-3">{(plan?.strategy.inventory ?? []).map(item => <div key={item.id} className="grid grid-cols-[1fr_auto] gap-3 border-t border-border/70 pt-3 first:border-0 first:pt-0"><div><div className="text-[11px] font-bold">{item.name}</div><div className="mt-1 text-[10px] text-muted-foreground">{item.daypart} · {item.evidence}</div></div><div className="font-mono text-[12px] text-primary">{item.allocation}%</div></div>)}</div></div>
        <div className="mt-6 flex flex-wrap gap-2"><button onClick={() => setStage('brief')} data-testid="button-edit-plan" className="rounded-lg border border-border px-3.5 py-2.5 text-[11px] font-bold hover:bg-secondary">Edit plan</button><button onClick={() => void generate()} data-testid="button-regenerate-plan" className="rounded-lg border border-border px-3.5 py-2.5 text-[11px] font-bold hover:bg-secondary">Regenerate</button><button onClick={() => void approve()} disabled={approving || approved} data-testid="button-approve-plan" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground disabled:opacity-55">{approving ? <Loader2 size={14} className="animate-spin" /> : <FileCheck2 size={14} />}{approved ? 'Plan approved for campaign build' : 'Approve plan'}</button></div>{planActionError && <div className="mt-3 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-[10px] text-destructive">{planActionError}</div>}{approved && <div data-testid="status-plan-approved" className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200"><span className="flex items-center gap-2"><Check size={14} />Approval persisted with your identity and organization.</span><Link href="/campaigns/new" data-testid="link-build-approved-campaign" className="ml-auto text-primary underline underline-offset-2">Continue to campaign build</Link></div>}
      </section></div>
      <aside className="space-y-5"><section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground shadow-sm"><div className="flex items-center gap-2"><Lightbulb size={16} className="text-sidebar-primary" /><div className="text-[12px] font-bold">Why this strategy?</div></div><p className="mt-3 text-[11px] leading-5 text-sidebar-foreground/65">The selected mix balances proximity to {market}, proof quality, publisher floors, live availability and the campaign frequency boundary.</p><button onClick={() => setShowWhy(!showWhy)} data-testid="button-explain-strategy" className="mt-4 text-[10px] font-bold text-sidebar-primary">{showWhy ? 'Hide explanation' : 'Inspect evidence and assumptions'} <ChevronRight size={12} className="inline" /></button>{showWhy && <div data-testid="strategy-explanation" className="mt-4 space-y-3 border-t border-sidebar-border pt-4 text-[10px]"><Explain label="Data considered" value={(plan?.dataSources ?? []).map(item => `${item.source} (${item.freshness})`).join('; ')} /><Explain label="Assumptions" value={plan?.assumptions[0] ?? 'Modeled estimates require review.'} /><Explain label="Risk" value={plan?.risks[0] ?? 'Availability can change before booking.'} /><Explain label="Alternative" value={plan?.alternatives[0] ? `${plan.alternatives[0].impact}; ${plan.alternatives[0].tradeoff}` : 'No alternative returned.'} /><Explain label="Policy / execution" value={`${plan?.policy.version ?? 'ORKIVA policy'} · ${plan?.execution ?? 'reference copilot'}`} /></div>}</section>
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm"><div className="flex items-center gap-2"><LockKeyhole size={15} className="text-primary" /><div className="text-[12px] font-bold">Approval boundary</div></div><div className="mt-3 space-y-3 text-[10px] leading-5 text-muted-foreground"><div className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-emerald-600" />Recommendation is explainable and reversible before checkout.</div><div className="flex gap-2"><CircleAlert size={14} className="mt-0.5 shrink-0 text-amber-600" />No inventory, spend, or publisher booking action is executed by AI.</div><div className="flex gap-2"><Target size={14} className="mt-0.5 shrink-0 text-primary" />A named approver is required before campaign activation.</div></div></section></aside>
    </div>}
  </div>;
}

function Step({ active, label, detail }: { active: boolean; label: string; detail: string }) { return <div className={cn('rounded-xl border p-3', active ? 'border-primary/30 bg-accent/10' : 'border-border bg-card')}><div className="flex items-center gap-2"><span className={cn('flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold', active ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground')}>{active ? <Check size={12} /> : '•'}</span><span className="text-[11px] font-bold">{label}</span></div><div className="mt-1 pl-7 text-[9px] text-muted-foreground">{detail}</div></div>; }
function Metric({ label, value, detail }: { label: string; value: string; detail: string }) { return <div className="rounded-lg bg-secondary/60 p-3"><div className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">{label}</div><div className="mt-2 font-mono text-[20px] tracking-[-.06em]">{value}</div><div className="mt-1 text-[9px] text-muted-foreground">{detail}</div></div>; }
function Explain({ label, value }: { label: string; value: string }) { return <div><div className="font-mono uppercase tracking-[.12em] text-sidebar-primary/80">{label}</div><div className="mt-1 leading-4 text-sidebar-foreground/65">{value}</div></div>; }
