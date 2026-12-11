import { useState } from 'react';
import { Check, CircleAlert, FileCheck2, Loader2, MapPin, ShieldCheck, Sparkles, WandSparkles } from 'lucide-react';
import { Link } from 'wouter';
import { approvePlannerPlan } from '@/lib/screenos-client';
import { aed, compact, planFromBrief, type BriefPlanResponse, type PlanOption } from '@/lib/ai-client';
import { AiTraceBadge, ErrorNote } from '@/components/ai/ai-trace-badge';

const cn = (...classes: Array<string | false | undefined>) => classes.filter(Boolean).join(' ');

const EXAMPLES = [
  'Launch our new specialty coffee in Dubai Marina and JLT. AED 40,000, two weeks from 1 February, office workers and residents, English and Arabic.',
  'نريد زيادة زيارات متاجرنا في دبي مول وسيتي ووك، الميزانية 60 ألف درهم لمدة 3 أسابيع',
  'Recruitment campaign for nurses near hospitals and metro stations, AED 25k for a month.',
];

const OBJECTIVE_LABEL: Record<string, string> = { awareness: 'Awareness', store_visits: 'Store visits', launch: 'Launch', app_installs: 'App installs', event: 'Event', recruitment: 'Recruitment' };

export function Planner() {
  const [brief, setBrief] = useState(() => {
    const given = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('brief') ?? '';
    return given.trim() ? given.slice(0, 2000) : EXAMPLES[0]!;
  });
  const [budget, setBudget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BriefPlanResponse | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [approved, setApproved] = useState(false);

  const generate = async () => {
    setBusy(true); setError(''); setApproved(false); setChosen(null);
    try {
      const amount = Number(budget.replace(/[^0-9.]/g, ''));
      const next = await planFromBrief(brief, Number.isFinite(amount) && amount > 0 ? amount : undefined);
      setResult(next);
      setChosen(next.plans[0]?.id ?? null);
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'The planner could not read this brief'); }
    finally { setBusy(false); }
  };

  const approve = async () => {
    if (!result?.requestId || !chosen) return;
    setApproving(true); setError('');
    try { await approvePlannerPlan(result.requestId, chosen); setApproved(true); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The approval could not be saved'); }
    finally { setApproving(false); }
  };

  const plan = result?.plans.find((option) => option.id === chosen) ?? null;

  return <div className="mx-auto max-w-[1280px]">
    <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div><div className="mb-2 font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">AI campaign planner / brief to plan</div><h1 className="text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.055em]">Write the brief. Get three plans.</h1><p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">Describe the campaign the way you would to a colleague, in English or Arabic. ORKIVA reads it, then builds three plans from verified, bookable screens. Prices, reach and dates come from the inventory, never from the AI.</p></div>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 font-mono text-[10px] text-muted-foreground"><ShieldCheck size={14} className="text-emerald-600" />Nothing is booked until you approve</div>
    </div>

    <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7">
      <div className="flex items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-primary"><Sparkles size={17} /></div><div><div className="text-[14px] font-extrabold">What is the campaign?</div><p className="mt-1 text-[11px] leading-5 text-muted-foreground">Include the goal, areas, budget, dates and who you want to reach. Leave out names, phone numbers and other personal details.</p></div></div>
      <textarea value={brief} onChange={(event) => setBrief(event.target.value)} dir="auto" maxLength={2000} data-testid="input-planner-brief" className="field mt-5 min-h-28 resize-y" />
      <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map((example, index) => <button key={index} onClick={() => setBrief(example)} className="rounded-full border border-border px-3 py-1 text-[10px] text-muted-foreground hover:bg-secondary" dir="auto">{example.slice(0, 48)}…</button>)}</div>
      <div className="mt-5 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full max-w-[240px]"><label className="mb-1.5 block font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">Budget in AED, if not in the brief</label><input value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="numeric" placeholder="e.g. 30,000" data-testid="input-planner-budget" className="field" /></div>
        <button onClick={() => void generate()} disabled={busy || brief.trim().length < 10} data-testid="button-generate-strategy" className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <WandSparkles size={14} />}{busy ? 'Reading the brief' : 'Build three plans'}</button>
      </div>
      <ErrorNote message={error} />
    </section>

    {result && <section className="mt-5 rounded-xl border border-card-border bg-card p-5 shadow-sm" data-testid="planner-understood">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="text-[12px] font-extrabold">What ORKIVA understood</div><AiTraceBadge trace={result.ai} /></div>
      <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
        <Chip label="Goal" value={OBJECTIVE_LABEL[result.brief.objective] ?? result.brief.objective} />
        <Chip label="Budget" value={result.brief.budgetAed ? aed(result.brief.budgetAed) : 'Not given'} warn={!result.brief.budgetAed} />
        <Chip label="Length" value={`${result.brief.flightDays} days`} />
        {result.brief.startDate && <Chip label="Starts" value={result.brief.startDate} />}
        <Chip label="Areas" value={result.brief.areas.join(', ') || 'Anywhere in the network'} />
        {result.brief.venueTypes.length > 0 && <Chip label="Venues" value={result.brief.venueTypes.join(', ')} />}
        {result.brief.audience && <Chip label="Audience" value={result.brief.audience} />}
        <Chip label="Languages" value={result.brief.languages.map((language) => (language === 'ar' ? 'Arabic' : 'English')).join(' and ')} />
      </div>
      {result.brief.unresolved.length > 0 && <p className="mt-3 flex gap-2 text-[11px] text-amber-700 dark:text-amber-300"><CircleAlert size={13} className="mt-0.5 shrink-0" />Not covered by the plans: {result.brief.unresolved.join('; ')}.</p>}
      {result.inventorySource === 'reference' && <p className="mt-2 text-[10px] text-muted-foreground">These plans use the demo screen list, not live publisher supply.</p>}
      {result.needs === 'budget' && <p className="mt-3 text-[12px] font-bold">{result.message}</p>}
      {result.plans.length === 0 && !result.needs && <p className="mt-3 text-[12px]">No bookable screens match this brief yet. Try fewer limits or other areas.</p>}
    </section>}

    {result && result.plans.length > 0 && <div className="mt-5 grid gap-4 lg:grid-cols-3" data-testid="planner-options">
      {result.plans.map((option) => <PlanCard key={option.id} option={option} selected={option.id === chosen} onSelect={() => { setChosen(option.id); setApproved(false); }} />)}
    </div>}

    {plan && <section className="mt-5 rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7" data-testid="planner-strategy">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">{plan.label}</div><h2 className="mt-1 text-[20px] font-extrabold tracking-[-.04em]">{plan.lines.length} screens, {aed(plan.totalSpendAed)}</h2></div>
        <button onClick={() => void approve()} disabled={approving || approved || !result?.requestId || !chosen} data-testid="button-approve-plan" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground disabled:opacity-55">{approving ? <Loader2 size={14} className="animate-spin" /> : <FileCheck2 size={14} />}{approved ? 'Approved for campaign build' : 'Approve this plan'}</button></div>
      <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[720px] text-left text-[11px]"><thead className="font-mono text-[9px] uppercase tracking-[.12em] text-muted-foreground"><tr><th className="py-2">Screen</th><th>Share</th><th>Spend</th><th>CPM</th><th>Impressions</th><th>Plays a day</th><th>Why</th></tr></thead>
        <tbody>{plan.lines.map((line) => <tr key={line.screenId} className="border-t border-border/70 align-top"><td className="py-2.5"><div className="font-bold">{line.screenName}</div><div className="text-[10px] text-muted-foreground"><MapPin size={10} className="inline" /> {line.location} · {line.category}</div></td><td className="font-mono">{line.allocationPercent}%</td><td className="font-mono">{aed(line.spendAed)}</td><td className="font-mono">{line.cpm}</td><td className="font-mono">{compact(line.impressions)}</td><td className="font-mono">{line.playsPerDay}</td><td className="text-[10px] text-muted-foreground">{line.reasons.join(' · ')}</td></tr>)}</tbody></table></div>
      {plan.risks.length > 0 && <div className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-[11px]"><div className="font-bold">Check before approving</div><ul className="mt-1 list-disc pl-5">{plan.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul></div>}
      {approved && <div data-testid="status-plan-approved" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200"><span className="flex items-center gap-2"><Check size={14} />Approval saved with your name and organization.</span><Link href="/campaigns/new" className="ml-auto text-primary underline underline-offset-2">Continue to campaign build</Link></div>}
      {!result?.requestId && <p className="mt-3 text-[10px] text-muted-foreground">Saving and approving plans needs the database; this environment shows the plans only.</p>}
      <p className="mt-4 text-[10px] text-muted-foreground">{result?.approval}</p>
    </section>}
  </div>;
}

function Chip({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return <span className={cn('rounded-lg border px-2.5 py-1', warn ? 'border-amber-500/30 bg-amber-500/10' : 'border-border bg-secondary/40')} dir="auto"><span className="font-mono text-[9px] uppercase tracking-[.12em] text-muted-foreground">{label}</span> <b>{value}</b></span>;
}

function PlanCard({ option, selected, onSelect }: { option: PlanOption; selected: boolean; onSelect: () => void }) {
  return <button onClick={onSelect} data-testid={`plan-option-${option.strategy}`} className={cn('rounded-xl border p-5 text-left shadow-sm transition', selected ? 'border-primary/50 bg-accent/10 ring-1 ring-primary/30' : 'border-card-border bg-card hover:border-primary/30')}>
    <div className="flex items-center justify-between"><div className="text-[13px] font-extrabold">{option.label}</div>{selected && <Check size={15} className="text-primary" />}</div>
    <div className="mt-4 grid grid-cols-2 gap-3">
      <Stat label="Spend" value={aed(option.totalSpendAed)} />
      <Stat label="Impressions" value={compact(option.impressions)} />
      <Stat label="People reached" value={`${compact(option.reachLow)} to ${compact(option.reachHigh)}`} />
      <Stat label="Average CPM" value={`AED ${option.averageCpm}`} />
      <Stat label="Screens" value={String(option.lines.length)} />
      <Stat label="Earliest start" value={option.earliestStart ?? `${option.permitLeadDays} working days`} />
    </div>
    <ul className="mt-4 space-y-1 text-[10px] leading-4 text-muted-foreground">{option.why.map((reason) => <li key={reason}>• {reason}</li>)}</ul>
  </button>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">{label}</div><div className="mt-0.5 font-mono text-[13px]">{value}</div></div>;
}
