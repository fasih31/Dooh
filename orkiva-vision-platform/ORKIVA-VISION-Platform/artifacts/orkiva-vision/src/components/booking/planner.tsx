import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { Check, ChevronDown, Loader2, Sparkles } from 'lucide-react';
import { card, field, h2Class, Problem, quiet } from '@/components/app-ui';
import { mainButton } from '@/components/rows';
import { PlacePhoto } from '@/components/booking/place-photo';
import { ageWords, daysCounted, keepTogether, listSep, screensCounted } from '@/components/booking/words';
import { aed, aiLabel, COUNTRIES, countryName, planCampaign, views, type CampaignPlan, type Country, type PlanResult } from '@/lib/market-client';
import { fmtDate } from '@/lib/dates';
import { placeList, placeName } from '@/lib/place-names';
import { siteLang, t, tf } from '@/lib/site-lang';

/** The plan's one line, with the counts in the reader's language (Arabic counts take a different word for 3 to 10). */
function planSummary(plan: CampaignPlan, budget: boolean): string {
  const n = plan.screens.length;
  if (plan.id === 'best' && n > 1) return tf(budget ? 'The {screens} closest to where this audience spends time, within your budget.' : 'The {screens} closest to where this audience spends time.', { screens: screensCounted(n) });
  if (plan.id === 'reach') return tf('The most views for the money among matching screens: about {views} over {days}.', { views: views(plan.quote.views), days: daysCounted(plan.quote.days) });
  return plan.summary;
}

/** An estimate reads as one: 82,966 becomes 83,000. */
const roundViews = (n: number) => (n < 100 ? n : Number(n.toPrecision(2)));

const PLANNER_EXAMPLE = 'I have a new mobile game for teens aged 12 to 17 in Saudi Arabia. Budget 20,000 SAR for 2 weeks, starting next Sunday.';

/** What the planner holds. The booking keeps it, so a look at the dates and back doesn't plan again. */
export type PlannerState = { brief: string; country: '' | Country; busy: boolean; error: string; result: PlanResult | null; used: string; asked: boolean };
export const plannerStart = (): PlannerState => ({
  brief: (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('ask') ?? '').slice(0, 2000),
  country: '', busy: false, error: '', result: null, used: '', asked: false,
});

/** A brand says what it's advertising, to whom, where and for how much; the AI finds the screens across the country that fit. */
export function AiPlanner({ state, onState, onUse, onPlanned }: { state: PlannerState; onState: Dispatch<SetStateAction<PlannerState>>; onUse: (plan: CampaignPlan, result: PlanResult) => void; onPlanned?: (result: PlanResult) => void }) {
  const { brief, country, busy, error, result, used } = state;
  const set = (patch: Partial<PlannerState>) => onState((now) => ({ ...now, ...patch }));

  // A pressed plan comes into view by itself: on a phone it lands below the keyboard and the form, where it was easy to miss.
  const found = useRef<HTMLDivElement>(null);
  const show = useRef(false);
  useEffect(() => {
    if (!result || !show.current) return;
    show.current = false;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    found.current?.focus({ preventScroll: true });
    found.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  }, [result]);

  const run = async () => {
    if (brief.trim().length < 2) { set({ error: t('What, who for, and your budget.'), used: '' }); return; }
    set({ error: '', used: '', busy: true, asked: true });
    try { const next = await planCampaign({ brief: brief.trim(), country: country || undefined }); show.current = true; set({ result: next, busy: false }); onPlanned?.(next); }
    catch (problem) { set({ result: null, busy: false, error: problem instanceof Error ? problem.message : t('The planner could not run') }); }
  };

  // Arriving from the home page's prompt box: plan straight away, once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!state.asked && brief.trim().length >= 2) void run(); }, []);

  const ask = result?.ask;
  const currency = ask ? COUNTRIES.find((c) => c.code === ask.country)?.currency ?? 'AED' : 'AED';
  return <div className="space-y-4" data-testid="ai-planner">
    <section className="max-w-[680px] space-y-3">
      <label className="block">
        <span className="mb-2 block text-[16px] leading-6">{t("Say what it is, who it's for and your budget. We suggest the screens.")}</span>
        <textarea className={field} rows={4} maxLength={2000} value={brief} onChange={(e) => set({ brief: e.target.value })} placeholder={t(PLANNER_EXAMPLE)} data-testid="input-plan-brief" aria-label={t("What you're advertising")}
          aria-invalid={error ? true : undefined} aria-describedby={error ? 'plan-problem' : undefined} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${field} sm:w-auto`} value={country} onChange={(e) => set({ country: e.target.value as '' | Country })} aria-label={t('Country')} data-testid="select-plan-country">
          <option value="">{t('Country: we pick')}</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}
        </select>
        <button type="button" className={result ? `${quiet} max-sm:w-full` : mainButton} onClick={() => void run()} disabled={busy} data-testid="button-plan">
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Sparkles size={16} aria-hidden />} {busy ? t('Planning…') : t('Plan it')}
        </button>
        {!brief && <button type="button" className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-accent hover:underline" onClick={() => set({ brief: t(PLANNER_EXAMPLE) })}>{t('Try the example')}</button>}
      </div>
      <Problem id="plan-problem" text={error} />
    </section>
    {result && ask && <div ref={found} tabIndex={-1} role="region" aria-label={t('Suggested plans')} className="scroll-mt-20 space-y-4 outline-none" data-testid="plan-result">
      {/* One line says what was understood, so the plans come first; a mistake is one tap away from being seen. */}
      <details className="group rounded-xl bg-muted/60 px-4 text-[15px]" data-testid="plan-understood">
        <summary className="flex min-h-[64px] cursor-pointer list-none items-center justify-between gap-3 py-3 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0"><span className="block text-[16px] font-semibold">{t('What I understood')}</span><span className="block text-muted-foreground [overflow-wrap:anywhere]">{[ask.product, ask.cities.length ? ask.cities.map((city) => t(city)).join(listSep()) : t(countryName(ask.country)), ask.budget !== null ? aed(ask.budget, currency) : '', daysCounted(ask.days)].filter(Boolean).join(' · ')}</span></span>
          <ChevronDown size={18} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="pb-4">
        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {ask.product && <div><span className="text-muted-foreground">{t('Advertising:')} </span>{ask.product}</div>}
          <div><span className="text-muted-foreground">{t('Ages:')} </span><span data-testid="plan-ages">{ageWords(ask.ageMin, ask.ageMax)}</span></div>
          <div><span className="text-muted-foreground">{t('Where:')} </span><span data-testid="plan-country">{t(countryName(ask.country))}</span>{listSep()}{ask.cities.length ? ask.cities.map((city) => t(city)).join(listSep()) : t('the whole country')}</div>
          <div><span className="text-muted-foreground">{t('Budget:')} </span><span data-testid="plan-budget">{ask.budget !== null ? tf('{amount} all in', { amount: aed(ask.budget, currency) }) : t('Not given')}</span></div>
          <div><span className="text-muted-foreground">{t('Dates:')} </span>{ask.days === 1 ? tf('1 day from {date}', { date: fmtDate(ask.startOn, { dateStyle: 'medium' }, 'en-GB') }) : tf('{n} days from {date}', { n: ask.days, date: fmtDate(ask.startOn, { dateStyle: 'medium' }, 'en-GB') })}</div>
          <div><span className="text-muted-foreground">{t('Hours:')} </span>{ask.hours ? tf('{start} to {end} daily', { start: ask.hours.start, end: ask.hours.end }) : t('All day')}</div>
        </div>
        {ask.places.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" data-testid="plan-places">{ask.places.map((p) => <span key={p} className="rounded-full bg-background px-2.5 py-0.5 text-[14px] font-medium text-foreground">{result.placeLabels[p] ?? p}</span>)}</div>}
        {ask.notes.map((note) => <p key={note} className="mt-1 text-[14px] text-muted-foreground">{note}</p>)}
        <div className="mt-2 text-[14px] text-muted-foreground">{t(aiLabel(result.trace))} · {tf('Screens looked at in {country}: {n}', { n: result.considered, country: t(countryName(ask.country)) })}</div>
        </div>
      </details>
      {result.message && <p className={`text-[16px] leading-6 ${ask.blocked ? 'font-semibold text-destructive' : 'text-muted-foreground'}`} data-testid="plan-message">{result.message}</p>}
      {result.plans.map((plan, index) => {
        const q = plan.quote;
        const inUse = used === plan.id;
        // The same basis as the total: what the brand pays all in, per 1000 expected views.
        const perThousand = q.cpmAllInAed ?? (q.views > 0 ? Math.round((q.totalAed / q.views) * 100000) / 100 : null);
        const why = (s: (typeof plan.screens)[number]) => {
          const near = placeList(s.places.slice(0, 3).map((label) => (siteLang() === 'ar' ? t(label) : label.toLowerCase())));
          const people = s.dailyViews ? views(s.dailyViews) : '';
          return keepTogether(near && people ? tf('Near {places} · about {people} people a day (estimate)', { places: near, people })
            : near ? tf('Near {places}', { places: near }) : people ? tf('About {n} people a day (estimate)', { n: people }) : s.why);
        };
        return <section key={plan.id} className={`${card} text-[15px] ${inUse ? 'border-accent ring-1 ring-accent' : ''}`} data-testid={`plan-${plan.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0 flex-1 basis-60">
              <h2 className={h2Class}>{t(plan.name)}</h2>
              <p className="mt-0.5 text-muted-foreground [text-wrap:pretty]">{planSummary(plan, ask.budget !== null)}</p>
            </div>
            <div className="sm:text-end" data-testid={`plan-${plan.id}-price`}>
              <div><span className="text-[24px] font-semibold tracking-[-.02em]" data-testid={`plan-${plan.id}-total`}>{aed(q.totalAed, q.currency)}</span></div>
              <div className="text-muted-foreground">{t('all in, with fee and VAT')}</div>
            </div>
          </div>
          <p className="mt-2 text-muted-foreground" data-testid={`plan-${plan.id}-views`}>
            {tf('About {n} views', { n: views(roundViews(q.views)) })}{perThousand !== null ? <> · <span className="whitespace-nowrap">{tf('{amount} per 1,000 views', { amount: aed(perThousand, q.currency) })}</span></> : null}
          </p>
          {/* The first plan is the suggestion, so only its button is the page's main one. */}
          <button type="button" className={`${index === 0 ? mainButton : `${quiet} max-sm:w-full`} mt-4`} onClick={() => { set({ used: plan.id }); onUse(plan, result); }} aria-pressed={inUse} data-testid={`button-use-${plan.id}`}>
            {inUse ? <><Check size={18} aria-hidden /> {t('Plan in use')}</> : t('Use this plan')}
          </button>
          <ul className="m-0 mt-4 list-none divide-y divide-border border-t border-border p-0" aria-label={t('Screens in this plan')}>{plan.screens.map((s) => <li key={s.id} className="flex items-start gap-3 py-3 last:pb-0">
            <PlacePhoto venue={s.venue} name={s.name} className="h-11 w-11 rounded-xl" />
            <div className="min-w-0 flex-1">
              <div className="text-[16px] font-semibold [overflow-wrap:anywhere]">{placeName(s.name, s.nameAr)}</div>
              <div className="text-[14px] leading-5 text-muted-foreground [text-wrap:pretty]">{placeName(s.area, s.areaAr)} · {why(s)}</div>
              {s.learned && <div className="mt-1 flex items-start gap-1.5 text-[14px] leading-5" data-testid={`plan-learned-${s.id}`}><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" /><span>{s.learned}</span></div>}
            </div>
          </li>)}</ul>
        </section>;
      })}
    </div>}
  </div>;
}
