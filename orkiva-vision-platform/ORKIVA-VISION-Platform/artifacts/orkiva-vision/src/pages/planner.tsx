import { useId, useState } from 'react';
import { Check, CircleAlert, FileCheck2, Loader2, MapPin, ShieldCheck, Sparkles, WandSparkles } from 'lucide-react';
import { Link } from 'wouter';
import { approvePlannerPlan } from '@/lib/screenos-client';
import { aed, compact, planFromBrief, type BriefPlanResponse, type PlanOption } from '@/lib/ai-client';
import { AiTraceBadge, ErrorNote } from '@/components/ai/ai-trace-badge';
import { t, tf } from '@/lib/site-lang';
import { placeList, placeName } from '@/lib/place-names';

const cn = (...classes: Array<string | false | undefined>) => classes.filter(Boolean).join(' ');

const EXAMPLES = [
  'Launch our new specialty coffee in Dubai Marina and JLT. AED 40,000, two weeks from 1 February, office workers and residents, English and Arabic.',
  'نريد زيادة زيارات متاجرنا في دبي مول وسيتي ووك، الميزانية 60 ألف درهم لمدة 3 أسابيع',
  'Recruitment campaign for nurses near hospitals and metro stations, AED 25k for a month.',
];

const OBJECTIVE_LABEL: Record<string, string> = { awareness: 'Awareness', store_visits: 'Store visits', launch: 'Launch', app_installs: 'App installs', event: 'Event', recruitment: 'Recruitment' };

export function Planner() {
  const uid = useId();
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
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('The planner could not read this brief')); }
    finally { setBusy(false); }
  };

  const approve = async () => {
    if (!result?.requestId || !chosen) return;
    setApproving(true); setError('');
    try { await approvePlannerPlan(result.requestId, chosen); setApproved(true); }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('The approval could not be saved')); }
    finally { setApproving(false); }
  };

  const plan = result?.plans.find((option) => option.id === chosen) ?? null;

  return <div className="mx-auto max-w-[1280px]">
    <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div><h1 className="text-[clamp(26px,2.6vw,32px)] font-semibold tracking-[-.02em]">{t('Write the brief. Get three plans.')}</h1><p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">{t('Describe the campaign the way you would to a colleague, in English or Arabic. ORKIVA reads it, then builds three plans from verified, bookable screens. Prices, reach and dates come from the inventory, never from the AI.')}</p></div>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-muted-foreground"><ShieldCheck size={14} className="text-emerald-600" />{t('Nothing is booked until you approve')}</div>
    </div>

    <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7">
      <div className="flex items-start gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-primary"><Sparkles size={17} /></div><div><div id={`${uid}-brief`} className="text-[14px] font-semibold">{t('What is the campaign?')}</div><p className="mt-1 text-[13px] leading-5 text-muted-foreground">{t('Include the goal, areas, budget, dates and who you want to reach. Leave out names, phone numbers and other personal details.')}</p></div></div>
      <textarea aria-labelledby={`${uid}-brief`} value={brief} onChange={(event) => setBrief(event.target.value)} dir="auto" maxLength={2000} data-testid="input-planner-brief" className="field mt-5 min-h-28 resize-y" />
      <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map((example, index) => <button key={index} onClick={() => setBrief(example)} className="rounded-full border border-border px-3 py-1 text-[13px] text-muted-foreground hover:bg-secondary" dir="auto">{example.slice(0, 48)}…</button>)}</div>
      <div className="mt-5 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full max-w-[240px]"><label htmlFor={`${uid}-budget`} className="mb-1.5 block text-[12px] text-muted-foreground">{t('Budget in AED, if not in the brief')}</label><input id={`${uid}-budget`} value={budget} onChange={(event) => setBudget(event.target.value)} inputMode="numeric" placeholder={t('e.g. 30,000')} data-testid="input-planner-budget" className="field" /></div>
        <button onClick={() => void generate()} disabled={busy || brief.trim().length < 10} data-testid="button-generate-strategy" className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <WandSparkles size={14} />}{busy ? t('Reading the brief') : t('Build three plans')}</button>
      </div>
      <ErrorNote message={error} />
    </section>

    {result && <section className="mt-5 rounded-xl border border-card-border bg-card p-5 shadow-sm" data-testid="planner-understood">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="text-[12px] font-semibold">{t('What ORKIVA understood')}</div><AiTraceBadge trace={result.ai} /></div>
      <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
        <Chip label={t('Goal')} value={OBJECTIVE_LABEL[result.brief.objective] ? t(OBJECTIVE_LABEL[result.brief.objective]) : result.brief.objective} />
        <Chip label={t('Budget')} value={result.brief.budgetAed ? aed(result.brief.budgetAed) : t('Not given')} warn={!result.brief.budgetAed} />
        <Chip label={t('Length')} value={tf('{n} days', { n: result.brief.flightDays })} />
        {result.brief.startDate && <Chip label={t('Starts')} value={result.brief.startDate} />}
        <Chip label={t('Areas')} value={placeList(result.brief.areas.map((area) => placeName(area))) || t('Anywhere in the network')} />
        {result.brief.venueTypes.length > 0 && <Chip label={t('Venues')} value={placeList(result.brief.venueTypes.map((venue) => placeName(venue)))} />}
        {result.brief.audience && <Chip label={t('Audience')} value={result.brief.audience} />}
        <Chip label={t('Languages')} value={result.brief.languages.map((language) => (language === 'ar' ? t('Arabic') : t('English'))).join(t(' and '))} />
      </div>
      {result.brief.unresolved.length > 0 && <p className="mt-3 flex gap-2 text-[13px] text-amber-700 dark:text-amber-300"><CircleAlert size={13} className="mt-0.5 shrink-0" />{tf('Not covered by the plans: {items}.', { items: result.brief.unresolved.join('; ') })}</p>}
      {result.inventorySource === 'reference' && <p className="mt-2 text-[13px] text-muted-foreground">{t('These plans use the demo screen list, not live publisher supply.')}</p>}
      {result.needs === 'budget' && <p className="mt-3 text-[12px] font-semibold">{result.message}</p>}
      {result.plans.length === 0 && !result.needs && <p className="mt-3 text-[12px]">{t('No bookable screens match this brief yet. Try fewer limits or other areas.')}</p>}
    </section>}

    {result && result.plans.length > 0 && <div className="mt-5 grid gap-4 lg:grid-cols-3" data-testid="planner-options">
      {result.plans.map((option) => <PlanCard key={option.id} option={option} selected={option.id === chosen} onSelect={() => { setChosen(option.id); setApproved(false); }} />)}
    </div>}

    {plan && <section className="mt-5 rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7" data-testid="planner-strategy">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-[12px] text-muted-foreground">{plan.label}</div><h2 className="mt-1 text-[20px] font-semibold tracking-[-.02em]">{tf('{n} screens, {total}', { n: plan.lines.length, total: aed(plan.totalSpendAed) })}</h2></div>
        <button onClick={() => void approve()} disabled={approving || approved || !result?.requestId || !chosen} data-testid="button-approve-plan" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-primary-foreground disabled:opacity-55">{approving ? <Loader2 size={14} className="animate-spin" /> : <FileCheck2 size={14} />}{approved ? t('Approved for campaign build') : t('Approve this plan')}</button></div>
      <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[720px] text-start text-[13px]"><thead className="text-[12px] text-muted-foreground"><tr><th className="py-2">{t('Screen')}</th><th>{t('Share')}</th><th>{t('Spend')}</th><th>{t('CPM')}</th><th>{t('Impressions')}</th><th>{t('Plays a day')}</th><th>{t('Why')}</th></tr></thead>
        <tbody>{plan.lines.map((line) => <tr key={line.screenId} className="border-t border-border/70 align-top"><td className="py-2.5"><div className="font-semibold">{placeName(line.screenName, line.screenNameAr)}</div><div className="text-[13px] text-muted-foreground"><MapPin size={10} className="inline" /> {placeName(line.location, line.locationAr)} · {line.category}</div></td><td className="">{line.allocationPercent}%</td><td className="">{aed(line.spendAed)}</td><td className="">{line.cpm}</td><td className="">{compact(line.impressions)}</td><td className="">{line.playsPerDay}</td><td className="text-[13px] text-muted-foreground">{line.reasons.join(' · ')}</td></tr>)}</tbody></table></div>
      {plan.risks.length > 0 && <div className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-[13px]"><div className="font-semibold">{t('Check before approving')}</div><ul className="mt-1 list-disc ps-5">{plan.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul></div>}
      {approved && <div data-testid="status-plan-approved" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-[13px] font-semibold text-emerald-800 dark:text-emerald-200"><span className="flex items-center gap-2"><Check size={14} />{t('Approval saved with your name and organization.')}</span><Link href="/send-ad" className="ms-auto text-primary underline underline-offset-2">{t('Send the ad for approval')}</Link></div>}
      {!result?.requestId && <p className="mt-3 text-[13px] text-muted-foreground">{t('Saving and approving plans needs the database; this environment shows the plans only.')}</p>}
      <p className="mt-4 text-[13px] text-muted-foreground">{result?.approval}</p>
    </section>}
  </div>;
}

function Chip({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return <span className={cn('rounded-lg border px-2.5 py-1', warn ? 'border-amber-500/30 bg-amber-500/10' : 'border-border bg-secondary/40')} dir="auto"><span className="text-[12px] text-muted-foreground">{label}</span> <b>{value}</b></span>;
}

function PlanCard({ option, selected, onSelect }: { option: PlanOption; selected: boolean; onSelect: () => void }) {
  return <button onClick={onSelect} data-testid={`plan-option-${option.strategy}`} className={cn('rounded-xl border p-5 text-start shadow-sm transition', selected ? 'border-primary/50 bg-accent/10 ring-1 ring-primary/30' : 'border-card-border bg-card hover:border-primary/30')}>
    <div className="flex items-center justify-between"><div className="text-[13px] font-semibold">{option.label}</div>{selected && <Check size={15} className="text-primary" />}</div>
    <div className="mt-4 grid grid-cols-2 gap-3">
      <Stat label={t('Spend')} value={aed(option.totalSpendAed)} />
      <Stat label={t('Estimated views')} value={compact(option.impressions)} />
      <Stat label={t('Estimated people reached')} value={`${compact(option.reachLow)} – ${compact(option.reachHigh)}`} />
      <Stat label={t('Average per 1,000 estimated views')} value={`AED ${option.averageCpm}`} />
      <Stat label={t('Screens')} value={String(option.lines.length)} />
      <Stat label={t('Earliest start')} value={option.earliestStart ?? tf('{n} working days', { n: option.permitLeadDays })} />
    </div>
    <ul className="mt-4 space-y-1 text-[13px] leading-4 text-muted-foreground">{option.why.map((reason) => <li key={reason}>• {reason}</li>)}</ul>
  </button>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><div className="text-[12px] text-muted-foreground">{label}</div><div className="mt-0.5 text-[13px]">{value}</div></div>;
}
