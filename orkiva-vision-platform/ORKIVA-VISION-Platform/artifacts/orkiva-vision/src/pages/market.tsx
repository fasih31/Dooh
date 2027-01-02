import { dubaiInput, fromDubai } from '@/lib/booking-time';
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Download, Info, Loader2, PencilLine, Play, Plus, Send, Siren, Sparkles, Upload, XCircle } from 'lucide-react';
import { apiUrl } from '@/lib/api-url';
import { Link } from 'wouter';
import {
  aed, aiLabel, myCompanyCheck, listListings, countryName, vatLabel, percentText, views, bookableScreens, describeScreen, isPrinted, brandResults, creativeBlobUrl, decide, endAlert, governmentReport, hourlyPricing,
  audiencePackages, checkAd, uploadAdVersion, planCampaign, COUNTRIES, NEARBY, listAlerts, listSubmissions, marketMap, freeDays, quote, forecast, screenHealth, sendAd, sendAlert, when,
  type AdCheck, type FitFinding, type AlertRecord, type BookableScreen, type BrandResults, type GovernmentReport, type Health, type HourPrice, type Pricing, type Quote, type Forecast,
  type CampaignPlan, type Country, type ListingRow, type PlanResult, type Stored, type SavedMoment, type Submission, type TargetAge, type Written,
} from '@/lib/market-client';
import { drawVersion, loadImage, shapeGroups, shapeWord, targetOf, type FitMode, type MadeVersion, type ShapeGroup } from '@/lib/ad-resize';
import { getPermitsToCheck, openPermitFile, reviewPermit, type PermitToCheck } from '@/lib/governance-client';
import { useReviewRights } from '@/lib/approval-authority';
import { ScreenScene } from '@/components/motion';
import { placeLine, placeList, placeMatches, placeName } from '@/lib/place-names';
import { FreeDaysCalendar, SwapSuggestions } from '@/pages/market-extras';
import { ApprovalMeter, useApprovalTimes } from '@/components/approval-meter';
import { WhatChanged } from '@/components/what-changed';
import { AiLearned } from '@/components/ai-learned';
import { GetHelpLink } from '@/components/get-help';
import { DemoNextStep } from '@/components/demo-role-bar';
import { isSandboxBuild } from '@/lib/demo-link';
import { drawSampleAd, SAMPLE_AD } from '@/lib/sample-ad';
import { canGetPlayerKey, PlayerKeyButton } from '@/components/player-key';
import { useWorkspace } from '@/lib/workspace-context';
import { NoResults, ScreenFilters, useScreenFilters } from '@/components/screen-filters';
import { CompactSkeleton, DetailDialog } from '@/components/screen-results';
import { BrandScreenSheet, isOfflineScreen, OfflineFootNote } from '@/pages/screen-details';
import { applyFilters, cityFor, cityWords, faceArea, type FilterItem } from '@/lib/screen-filters';
import { useBusyOnDates } from '@/lib/screen-filter-dates';
import { lh, siteLang, t, tf } from '@/lib/site-lang';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { csvText } from '@/lib/csv';
import { clearDraft, loadDraft, saveDraft } from '@/lib/drafts';
import { momentPhrase, momentSentence } from '@/lib/moment-words';
import { clearHandedAd, waitingAd } from '@/lib/ad-handoff';

/**
 * The simple marketplace's own pages. Each one does one job in plain words,
 * with the AI's part marked so people know what it wrote and what it didn't.
 */

export const card = 'rounded-xl border border-card-border bg-card p-5 sm:p-6';
/** On a phone a step's card gives its room to the text: no frame, no inner padding, so nothing sits three boxes deep. */
const flatOnPhone = 'max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0';
export const button = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-[14px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[38px] sm:text-[14px] pointer-coarse:min-h-[44px]';
export const primary = `${button} bg-primary text-primary-foreground hover:opacity-90`;
export const quiet = `${button} border border-border bg-card text-foreground hover:bg-muted`;
/** A secondary button that removes, suspends or refuses: red words and border, so it never looks like the next step. */
export const danger = `${button} border border-destructive/45 bg-card text-destructive hover:bg-destructive/10`;
export const field = 'w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2.5 text-[16px] outline-none focus:border-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-[14px] pointer-coarse:min-h-[44px] pointer-coarse:text-[16px]';
export const label = 'mb-1.5 block text-[13px] font-medium text-foreground/75';
/** The words on an ad, English and Arabic each on a line of its own, so neither changes the other's order. */
function AdWordsShown({ text }: { text: string }) {
  const runs: Array<{ arabic: boolean; text: string }> = [];
  for (const part of text.split(/(?<=[.!?؟])\s+|\n+/).filter((line) => line.trim())) {
    const arabic = /[\u0600-\u06ff]/.test(part);
    const last = runs[runs.length - 1];
    if (last && last.arabic === arabic) last.text += ` ${part}`; else runs.push({ arabic, text: part });
  }
  return <>{runs.map((run, i) => <bdi key={i} data-no-translate lang={run.arabic ? 'ar' : 'en'} dir={run.arabic ? 'rtl' : 'ltr'} className={runs.length > 1 ? 'block w-fit max-w-full' : undefined}>“{run.text}”</bdi>)}</>;
}

const NEAR_WORDS: Record<string, string> = Object.fromEntries(NEARBY);

export function Page({ title, intro, children, testId, bare }: { title: string; intro?: string; children: ReactNode; testId: string; bare?: boolean }) {
  return <div className="mx-auto max-w-[1040px] space-y-7 sm:space-y-10" data-testid={testId}>
    <header className={bare ? 'sr-only' : undefined}>
      <h1 className="text-[clamp(26px,2.6vw,32px)] font-semibold leading-[1.15] tracking-[-.025em]">{title}</h1>
      {intro && <p className="mt-2 max-w-lg text-[15px] leading-6 text-muted-foreground">{intro}</p>}
    </header>
    {children}
  </div>;
}

export function Problem({ text, onRetry }: { text: string; onRetry?: () => unknown }) {
  return text ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-[14px] text-destructive">
    <span>{text}</span>
    {onRetry && <RetryButton onRetry={onRetry} />}
  </div> : null;
}

function RetryButton({ onRetry }: { onRetry: () => unknown }) {
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  return <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-destructive/30 px-3 py-1.5 font-semibold hover:bg-destructive/10 disabled:opacity-60"
    onClick={() => { setBusy(true); void Promise.resolve(onRetry()).finally(() => { if (live.current) setBusy(false); }); }}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{busy ? t('Trying…') : t('Try again')}</button>;
}

export function Loading() {
  return <div role="status" aria-live="polite" className="flex items-center gap-2 text-[14px] text-muted-foreground"><Loader2 size={14} className="animate-spin" aria-hidden /> {t('Loading…')}</div>;
}

function Summary({ written }: { written: Written }) {
  return <section className={card}>
    <div className="flex items-center gap-2 text-[13px] font-medium text-accent"><Sparkles size={14} /> {t('Summary')}</div>
    <p className="mt-2 text-[14px] leading-6">{written.summary}</p>
    {written.tips.length > 0 && <ul className="mt-3 space-y-1.5 text-[14px] text-muted-foreground">{written.tips.map((tip) => <li key={tip}>• {tip}</li>)}</ul>}
    <div className="mt-3 text-[12px] text-muted-foreground">{t(aiLabel(written.ai))}</div>
  </section>;
}

export function Stat({ name, value, tone, hint }: { name: string; value: ReactNode; tone?: 'good' | 'bad' | 'warn'; hint?: string }) {
  // A long amount (AED 1,234,567.50) is a size smaller on phones, so it never breaks in the middle of the number.
  const long = typeof value === 'string' && value.length > 11;
  const color = tone === 'bad' ? 'text-destructive' : tone === 'warn' ? 'text-amber-600' : tone === 'good' ? 'text-emerald-600' : '';
  return <div className="min-w-0 border-t border-border pt-4"><div className="text-[13px] text-muted-foreground">{name}</div><div className={`mt-1 break-words text-[22px] font-semibold leading-tight tracking-[-.025em] tabular-nums sm:text-[24px] ${long ? 'max-sm:text-[18px]' : ''} ${color}`}>{value}</div>{hint && <div className="mt-1 text-[13px] text-muted-foreground">{hint}</div>}</div>;
}

export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = [], { clear = false }: { /** Another period or list: show a loading line, never the old figures under the new choice. */ clear?: boolean } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const turn = useRef(0);
  const refresh = useCallback(async () => {
    // Only the newest request counts, so a slow older answer never replaces a newer one.
    const mine = ++turn.current;
    try { const next = await load(); if (mine === turn.current) { setData(next); setError(''); } }
    catch (problem) { if (mine === turn.current) setError(problem instanceof Error ? problem.message : t('Could not load')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { if (clear) { setData(null); setError(''); } void refresh(); }, [refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, refresh, setError };
}

const verdictText = { clear: 'Looks fine', needs_changes: 'Needs changes', likely_refused: 'Likely to be refused' } as const;
const verdictTone = { clear: 'text-emerald-700 dark:text-emerald-400', needs_changes: 'text-amber-700 dark:text-amber-400', likely_refused: 'text-destructive' } as const;
const fmtDay = (local: string) => { const d = fromDubai(local); return Number.isNaN(d.getTime()) ? local.replace('T', ' ') : fmtDateTime(d, { timeZone: 'Asia/Dubai', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, 'en-GB'); };
const localInput = dubaiInput;
/** Ad files are sent as base64 and stored whole, so the API takes up to 8 MB (see the API's MAX_MEDIA_BYTES). */
const MAX_FILE = 8 * 1024 * 1024;
const megabytes = (bytes: number) => (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1);

// ------------------------------------------------------------------ brands: the AI planner

/** "(estimate)" stays on the line with the words before it, so it never wraps onto a line of its own. */
/** A comma between items in the reader's language. */
const listSep = () => (siteLang() === 'ar' ? '، ' : ', ');
export const keepTogether = (text: string) => text.replace(/ \(/g, '\u00a0(');
/**
 * A count with its noun. English has one word for 1 and one for more; Arabic has its own word for 1 and 2,
 * the plural for 3 to 10 and the singular from 11, so those are separate keys read only on Arabic pages.
 */
export function counted(n: number, words: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return t(words.one);
  if (siteLang() === 'ar') {
    if (n === 2) return t(words.two);
    if (n % 100 >= 3 && n % 100 <= 10) return tf(words.few, { n: n.toLocaleString('en-US') });
  }
  return tf(words.many, { n: n.toLocaleString('en-US') });
}
export const screensCounted = (n: number) => counted(n, { one: '1 screen', two: '2 screens', few: '{n} screens, 3 to 10', many: '{n} screens' });
export const daysCounted = (n: number) => counted(n, { one: '1 day', two: '2 days', few: '{n} days, 3 to 10', many: '{n} days' });

/** The plan's one line, with the counts in the reader's language (Arabic counts take a different word for 3 to 10). */
function planSummary(plan: CampaignPlan, budget: boolean): string {
  const n = plan.screens.length;
  if (plan.id === 'best' && n > 1) return tf(budget ? 'The {screens} closest to where this audience spends time, within your budget.' : 'The {screens} closest to where this audience spends time.', { screens: screensCounted(n) });
  if (plan.id === 'reach') return tf('The most views for the money among matching screens: about {views} over {days}.', { views: views(plan.quote.views), days: daysCounted(plan.quote.days) });
  return plan.summary;
}

const PLANNER_EXAMPLE = 'I have a new mobile game for teens aged 12 to 17 in Saudi Arabia. Budget 20,000 SAR for 2 weeks, starting next Sunday.';
/** Planned for anyone under 18, in part or in whole. */
const aimedAtMinors = (age: TargetAge | undefined) => Boolean(age && ((age.min !== null && age.min < 18) || (age.max !== null && age.max < 18)));
const ageWords = (min: number | null, max: number | null) => min === null && max === null ? t('Anyone') : max === null ? tf('{min} and over', { min: min ?? 0 }) : `${min ?? 0}–${max}`;

/** A brand says what it's advertising, to whom, where and for how much; the AI finds the screens across the country that fit. */
function AiPlanner({ onUse, onPlanned }: { onUse: (plan: CampaignPlan, result: PlanResult) => void; onPlanned?: (result: PlanResult) => void }) {
  const [brief, setBrief] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('ask') ?? '').slice(0, 2000));
  const [country, setCountry] = useState<'' | Country>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PlanResult | null>(null);
  const [used, setUsed] = useState('');

  const run = async () => {
    setError(''); setUsed('');
    if (brief.trim().length < 2) { setError(t("What, who for, and your budget.")); return; }
    setBusy(true);
    try { const next = await planCampaign({ brief: brief.trim(), country: country || undefined }); setResult(next); onPlanned?.(next); }
    catch (problem) { setResult(null); setError(problem instanceof Error ? problem.message : t('The planner could not run')); }
    finally { setBusy(false); }
  };

  // Arriving from the home page's prompt box: plan straight away.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (brief.trim().length >= 2) void run(); }, []);

  const ask = result?.ask;
  const currency = ask ? COUNTRIES.find((c) => c.code === ask.country)?.currency ?? 'AED' : 'AED';
  return <section className={`${card} ${flatOnPhone} space-y-3`} data-testid="ai-planner">
    <div className="flex items-center gap-2 text-[17px] font-semibold tracking-[-.02em]"><Sparkles size={15} className="text-accent" /> {t('Plan it for me')}</div>
    <p className="text-[14px] text-muted-foreground">{t("Say what it is, who it's for and your budget. We suggest the screens.")}</p>
    <textarea className={field} rows={3} maxLength={2000} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder={t(PLANNER_EXAMPLE)} data-testid="input-plan-brief" aria-label={t("What you're advertising")} />
    <div className="flex flex-wrap items-center gap-2">
      <select className={`${field} sm:w-auto`} value={country} onChange={(e) => setCountry(e.target.value as '' | Country)} aria-label={t('Country')} data-testid="select-plan-country">
        <option value="">{t('Country: we pick')}</option>
        {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}
      </select>
      <button type="button" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[14px] font-semibold text-primary-foreground disabled:opacity-60" onClick={() => void run()} disabled={busy} data-testid="button-plan">
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {busy ? t('Planning…') : t('Plan it')}
      </button>
      {!brief && <button type="button" className="inline-flex min-h-[44px] items-center text-[14px] text-muted-foreground hover:text-foreground" onClick={() => setBrief(t(PLANNER_EXAMPLE))}>{t('Try the example')}</button>}
    </div>
    <Problem text={error} />
    {result && ask && <div className="space-y-3" data-testid="plan-result">
      <div className="rounded-lg bg-muted/40 p-3 text-[14px]" data-testid="plan-understood">
        <div className="mb-1 font-semibold">{t('What I understood')}</div>
        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {ask.product && <div><span className="text-muted-foreground">{t('Advertising:')} </span>{ask.product}</div>}
          <div><span className="text-muted-foreground">{t('Ages:')} </span><span data-testid="plan-ages">{ageWords(ask.ageMin, ask.ageMax)}</span></div>
          <div><span className="text-muted-foreground">{t('Where:')} </span><span data-testid="plan-country">{t(countryName(ask.country))}</span>{ask.cities.length ? `, ${ask.cities.map((city) => t(city)).join(siteLang() === 'ar' ? '، ' : ', ')}` : `, ${t('the whole country')}`}</div>
          <div><span className="text-muted-foreground">{t('Budget:')} </span><span data-testid="plan-budget">{ask.budget !== null ? tf('{amount} all in', { amount: aed(ask.budget, currency) }) : t('Not given')}</span></div>
          <div><span className="text-muted-foreground">{t('Dates:')} </span>{ask.days === 1 ? tf('1 day from {date}', { date: fmtDate(ask.startOn, { dateStyle: 'medium' }, 'en-GB') }) : tf('{n} days from {date}', { n: ask.days, date: fmtDate(ask.startOn, { dateStyle: 'medium' }, 'en-GB') })}</div>
          <div><span className="text-muted-foreground">{t('Hours:')} </span>{ask.hours ? tf('{start} to {end} daily', { start: ask.hours.start, end: ask.hours.end }) : t('All day')}</div>
        </div>
        {ask.places.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" data-testid="plan-places">{ask.places.map((p) => <span key={p} className="rounded-full bg-muted px-2.5 py-0.5 text-[13px] font-medium text-foreground">{result.placeLabels[p] ?? p}</span>)}</div>}
        {ask.notes.map((note) => <p key={note} className="mt-1 text-[13px] text-muted-foreground">{note}</p>)}
        <div className="mt-2 text-[13px] text-muted-foreground">{t(aiLabel(result.trace))} · {tf('Screens looked at in {country}: {n}', { n: result.considered, country: t(countryName(ask.country)) })}</div>
      </div>
      {result.message && <p className={`text-[14px] ${ask.blocked ? 'font-semibold text-destructive' : 'text-muted-foreground'}`} data-testid="plan-message">{result.message}</p>}
      {result.plans.map((plan) => {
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
        return <div key={plan.id} className={`rounded-xl border p-4 text-[14px] transition-colors ${inUse ? 'border-primary ring-1 ring-primary' : 'border-border'}`} data-testid={`plan-${plan.id}`}>
          <div className="text-[16px] font-semibold tracking-[-.01em]">{t(plan.name)}</div>
          <p className="mt-0.5 text-muted-foreground [text-wrap:pretty]">{planSummary(plan, ask.budget !== null)}</p>
          <div className="mt-3 border-t border-border pt-3" data-testid={`plan-${plan.id}-price`}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-[20px] font-semibold tracking-[-.02em]" data-testid={`plan-${plan.id}-total`}>{aed(q.totalAed, q.currency)}</span>
              <span className="text-[14px] text-muted-foreground">{t('all in, with fee and VAT')}</span>
            </div>
            <div className="mt-0.5 text-[14px] text-muted-foreground" data-testid={`plan-${plan.id}-views`}>
              {tf('About {n} views', { n: views(q.views) })}{perThousand !== null ? <> · <span className="whitespace-nowrap">{tf('{amount} per 1000 views, all in', { amount: aed(perThousand, q.currency) })}</span></> : null}
            </div>
          </div>
          <ul className="mt-3 divide-y divide-border border-y border-border" aria-label={t('Screens in this plan')}>{plan.screens.map((s) => <li key={s.id} className="py-2.5">
            <div className="font-semibold [overflow-wrap:anywhere]">{placeName(s.name, s.nameAr)}</div>
            <div className="text-muted-foreground">{placeName(s.area, s.areaAr)}</div>
            <div className="mt-0.5 text-muted-foreground [text-wrap:pretty]">{why(s)}</div>
            {s.learned && <div className="mt-1 flex items-start gap-1.5 text-foreground/80" data-testid={`plan-learned-${s.id}`}><Sparkles className="mt-1 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" /><span>{s.learned}</span></div>}
          </li>)}</ul>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" className={`${used && !inUse ? quiet : primary} max-sm:w-full`} onClick={() => {
              onUse(plan, result); setUsed(plan.id);
              // The note under the button says what happened; bring it up above the pick bar.
              window.requestAnimationFrame(() => document.querySelector(`[data-testid="plan-${plan.id}-used"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
            }} aria-pressed={inUse} data-testid={`button-use-${plan.id}`}>
              {inUse ? <><Check size={16} aria-hidden /> {t('Plan in use')}</> : t('Use this plan')}
            </button>
            {inUse && <span className="text-[14px] text-emerald-700 dark:text-emerald-400" role="status" data-testid={`plan-${plan.id}-used`}>{t('Screens, dates and hours are picked. Press Next.')}</span>}
          </div>
        </div>;
      })}
    </div>}
  </section>;
}

// ------------------------------------------------------------------ brands: send an ad

const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** True when every minute of the wanted daily hours is inside the screen's own hours (either may run past midnight). Mirrors hoursFit on the server. */
function hoursFit(open: { start: string; end: string } | null, wanted: { start: string; end: string } | null | undefined): boolean {
  if (!open || !wanted) return true;
  const from = minuteOf(open.start), to = minuteOf(open.end), start = minuteOf(wanted.start);
  const inside = (m: number) => (from < to ? m >= from && m < to : m >= from || m < to);
  const length = (minuteOf(wanted.end) - start + 1440) % 1440;
  for (let step = 0; step < length; step += 5) if (!inside((start + step) % 1440)) return false;
  return true;
}

type BookingDraft = {
  picked: string[]; from: string; to: string; hours: { start: string; end: string }; title: string; copy: string; landingUrl: string; qrOnScreen: boolean;
  momentAction: 'always' | 'show' | 'pause' | 'boost'; momentText: string; liveText: string; livePosition: 'top' | 'bottom'; step: number; fileName: string;
  adPermit?: string; targetAge?: TargetAge | null;
};

export function SendAdPage() {
  // Who reviews now, so no sentence names a government that isn't reviewing.
  const { mode } = useReviewRights();
  const uid = useId();
  const screens = useLoad(() => bookableScreens().then((r) => r.screens));
  const packages = useLoad(() => audiencePackages());
  const [title, setTitle] = useState('');
  const [copy, setCopy] = useState('');
  const [file, setFile] = useState<{ name: string; dataUrl: string } | null>(null);
  // An ad just made in the Ad maker ("Use in a booking"): its picture, name and words start this booking.
  const [fromMaker] = useState(() => waitingAd());
  useEffect(() => {
    if (!fromMaker) return;
    clearHandedAd();
    setFile({ name: fromMaker.name, dataUrl: fromMaker.dataUrl }); setTitle(fromMaker.title); setCopy(fromMaker.copy);
    void measureMedia(fromMaker.dataUrl, fromMaker.dataUrl.slice(5, fromMaker.dataUrl.indexOf(';'))).then(setMedia);
  }, [fromMaker]);
  const [media, setMedia] = useState<{ kind: 'image' | 'video'; width: number; height: number; seconds?: number } | null>(null);
  const [adCheck, setAdCheck] = useState<AdCheck | null>(null);
  const [checking, setChecking] = useState(false);
  // Resized versions for screens of another shape, made in this browser.
  const [fits, setFits] = useState<Record<string, FitMode>>({});
  const [made, setMade] = useState<MadeVersion[]>([]);
  const [resizeProblem, setResizeProblem] = useState('');
  // A screen picked on the link, or while browsing before signing in.
  const [carried] = useState(() => {
    let wanted = new URLSearchParams(window.location.search).get('screen') ?? '';
    try { wanted ||= localStorage.getItem('orkiva.screen') ?? ''; } catch { /* private mode */ }
    return /^[\w-]{1,80}$/.test(wanted) ? wanted : '';
  });
  useEffect(() => { try { localStorage.removeItem('orkiva.screen'); } catch { /* private mode */ } }, []);
  const [picked, setPicked] = useState<string[]>(() => (carried ? [carried] : []));
  // The screen whose full details are open over the list.
  const [detailId, setDetailId] = useState('');
  // Country, city, area, search and the other screen filters, kept in the address.
  const [filters, setFilters] = useScreenFilters({ carry: true });
  const country = filters.country;
  const setCountry = (code: string) => setFilters((now) => ({ ...now, country: code, city: '', area: '', min: null, max: null }));
  // In the demo a visitor approves and pays the ad themselves within minutes, so it may start at once.
  const [firstDates] = useState(() => {
    const start = Date.now() + (isSandboxBuild ? 5 * 60_000 : 3_600_000);
    return { from: localInput(new Date(start)), to: localInput(new Date(start + 14 * 86_400_000)) };
  });
  const [from, setFrom] = useState(firstDates.from);
  const [to, setTo] = useState(firstDates.to);
  const [hours, setHours] = useState({ start: '', end: '' });
  const [momentAction, setMomentAction] = useState<'always' | 'show' | 'pause' | 'boost'>('always');
  const [momentText, setMomentText] = useState('');
  // A refused ad's moment as it was saved: sent back as it is unless its words are changed here.
  const [savedMoment, setSavedMoment] = useState<{ text: string; conditions: SavedMoment['conditions'] } | null>(null);
  const [adPermit, setAdPermit] = useState('');
  // The ages an AI plan was made for, so the reviewer knows who the ad is aimed at.
  const [targetAge, setTargetAge] = useState<TargetAge | null>(null);
  const [liveText, setLiveText] = useState('');
  const [livePosition, setLivePosition] = useState<'top' | 'bottom'>('bottom');
  const [landingUrl, setLandingUrl] = useState('');
  const [qrOnScreen, setQrOnScreen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<Stored<Submission> | null>(null);
  // The total the brand saw before sending, kept for the confirmation: the bill after approval is for this amount.
  const [sentTotal, setSentTotal] = useState<{ amount: number; currency?: string } | null>(null);
  const [step, setStep] = useState(0);
  const [price, setPrice] = useState<Quote | null>(null);
  const [priceProblem, setPriceProblem] = useState('');
  const [outlook, setOutlook] = useState<Forecast | null>(null);
  // Fixing a refused ad: start from it, keep its file unless a new one is added, and tell the reviewer what changed.
  const [fixesId] = useState(() => { const id = new URLSearchParams(window.location.search).get('fixes') ?? ''; return /^[\w-]{1,40}$/.test(id) ? id : ''; });
  const [fixing, setFixing] = useState<Stored<Submission> | null>(null);
  const [fixNote, setFixNote] = useState('');
  useEffect(() => {
    if (!fixesId) return;
    let live = true;
    listSubmissions('refused').then(({ submissions }) => {
      const found = submissions.find((row) => row.id === fixesId);
      if (!live || !found) return;
      setFixing(found);
      setPicked(found.data.screens); setTitle(found.data.title); setCopy(found.data.copy);
      if (Date.parse(found.data.validFrom) > Date.now()) { setFrom(localInput(new Date(found.data.validFrom))); setTo(localInput(new Date(found.data.validTo))); }
      if (found.data.dailyHours) setHours(found.data.dailyHours);
      if (found.data.moment) { setMomentAction(found.data.moment.action); const text = momentPhrase(found.data.moment.description); setMomentText(text); setSavedMoment({ text, conditions: found.data.moment.conditions }); }
      if (found.data.adPermit) setAdPermit(found.data.adPermit);
      if (found.data.targetAge) setTargetAge(found.data.targetAge);
      if (found.data.liveLine) { setLiveText(found.data.liveLine.template); setLivePosition(found.data.liveLine.position); }
      if (found.data.landingUrl) { setLandingUrl(found.data.landingUrl); setQrOnScreen(found.data.qrOnScreen !== false); }
      setStep(2);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [fixesId]);

  // "Continue where you left off": the picks, dates and words are kept in this browser while booking,
  // so a reload, a trip to Bills for the company check or a new sign-in doesn't lose them. Files aren't kept.
  const owner = useWorkspace().session?.sub;
  // A screen picked on a link starts a new booking, so the old draft isn't offered then.
  const [draft, setDraft] = useState(() => (fixesId || carried || fromMaker ? null : loadDraft<BookingDraft>('booking', owner)));
  const [draftFile, setDraftFile] = useState('');
  useEffect(() => { if (!draft && !fixesId && !carried && !fromMaker && owner) setDraft(loadDraft<BookingDraft>('booking', owner)); }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps
  const resume = (saved: BookingDraft) => {
    const open = new Set((screens.data ?? []).map((s) => s.id));
    const keep = saved.picked.filter((id) => !screens.data || open.has(id));
    setPicked([...new Set([...picked, ...keep])]);
    if (fromDubai(saved.from).getTime() > Date.now() && saved.to > saved.from) { setFrom(saved.from); setTo(saved.to); }
    setHours(saved.hours); setTitle(saved.title); setCopy(saved.copy); setLandingUrl(saved.landingUrl); setQrOnScreen(saved.qrOnScreen);
    setMomentAction(saved.momentAction); setMomentText(saved.momentText); setLiveText(saved.liveText); setLivePosition(saved.livePosition);
    setAdPermit(saved.adPermit ?? ''); setTargetAge(saved.targetAge ?? null);
    setDraftFile(saved.fileName);
    setDraft(null);
    // With screens already picked, the next thing to do is the dates (the Screens step stays one tap away).
    goTo(keep.length ? Math.max(1, Math.min(saved.step, 2)) : 0);
  };
  const startOver = () => { clearDraft('booking', owner); setDraft(null); };
  useEffect(() => {
    if (fixing || fixesId || sent || draft) return;
    if (!picked.length && !title.trim() && !copy.trim()) return;
    const timer = window.setTimeout(() => saveDraft<BookingDraft>('booking', owner, {
      picked, from, to, hours, title, copy, landingUrl, qrOnScreen, momentAction, momentText, liveText, livePosition, step, fileName: file?.name ?? draftFile, adPermit, targetAge,
    }), 400);
    return () => window.clearTimeout(timer);
  }, [picked, from, to, hours, title, copy, landingUrl, qrOnScreen, momentAction, momentText, liveText, livePosition, step, file, owner, fixing, sent, draft, adPermit, targetAge]); // eslint-disable-line react-hooks/exhaustive-deps

  // Printed billboards show one poster all day: no daily hours, moments or live text, and no video.
  const anyPrinted = (screens.data ?? []).some((s) => picked.includes(s.id) && isPrinted(s.details));
  const anyDigital = (screens.data ?? []).some((s) => picked.includes(s.id) && !isPrinted(s.details));
  // A video may be no longer than each digital screen's slot: the upload box says the shortest.
  const slots = (screens.data ?? []).filter((s) => picked.includes(s.id) && !isPrinted(s.details) && (s.details?.spotSeconds ?? 0) > 0).map((s) => s.details.spotSeconds);
  const shortestSlot = slots.length ? Math.min(...slots) : null;
  const slotsDiffer = slots.some((n) => n !== shortestSlot);
  const dailyHours = !anyPrinted && hours.start && hours.end ? hours : undefined;
  useEffect(() => {
    if (!picked.length || !from || !to) { setPrice(null); setPriceProblem(''); setOutlook(null); return; }
    const timer = window.setTimeout(() => {
      quote({ screens: picked, validFrom: fromDubai(from).toISOString(), validTo: fromDubai(to).toISOString(), dailyHours })
        .then((next) => { setPrice(next); setPriceProblem(''); })
        .catch((problem) => { setPrice(null); setPriceProblem(problem instanceof Error ? problem.message : t('Could not price this booking')); });
      // The forecast is extra: if it fails the booking still works, so it never shows an error.
      forecast({ screens: picked, validFrom: fromDubai(from).toISOString(), validTo: fromDubai(to).toISOString(), dailyHours })
        .then(setOutlook).catch(() => setOutlook(null));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [picked, from, to, dailyHours?.start, dailyHours?.end]); // eslint-disable-line react-hooks/exhaustive-deps

  const countries = useMemo(() => [...new Set((screens.data ?? []).map((s) => s.country ?? 'AE'))], [screens.data]);
  // Today's free slots come from the map; if it can't load, the free-slot filter and sort just don't show.
  const freeToday = useLoad(() => marketMap().then((r) => new Map(r.screens.map((s) => [s.id, s.freeSlots]))).catch(() => new Map<string, number | null>()));
  const filterItems = useMemo(() => (screens.data ?? []).map((s, rank): FilterItem => {
    const city = cityFor({ area: s.area, name: s.name, latitude: (s as { latitude?: number }).latitude, longitude: (s as { longitude?: number }).longitude });
    return {
      id: s.id, rank, name: placeName(s.name, s.nameAr), country: s.country ?? 'AE', city, area: s.area, areaAr: s.areaAr, type: s.venue || undefined,
      search: [s.name, s.area, s.venue, s.owner, s.details?.building, s.details?.street, s.nameAr, s.areaAr, s.venueAr, s.details?.addressAr, ...cityWords(city)],
      nearby: s.details?.nearby, price: s.dailyAed, currency: s.currency ?? 'AED', shape: s.details?.orientation ?? null, format: s.details?.format ?? 'digital',
      areaM2: faceArea(s.details?.widthM, s.details?.heightM), freeSlots: freeToday.data?.get(s.id) ?? null, people: s.dailyViews,
    };
  }), [screens.data, freeToday.data]);
  const freeOn = useBusyOnDates(freeDays, 'brand', useMemo(() => (screens.data ?? []).map((s) => s.id), [screens.data]), filters.from, filters.to, true);
  const packageMap = useMemo(() => new Map((packages.data ?? []).map((p) => [p.id, p.screens])), [packages.data]);
  // The screens every filter but the dates leaves, for the free days the date picker shades.
  const calendarIds = useMemo(() => applyFilters(filterItems, { ...filters, from: '', to: '' }, { packages: packageMap }).map((item) => item.id), [filterItems, filters, packageMap]);
  const [showAll, setShowAll] = useState(false);
  const filterKey = JSON.stringify(filters);
  useEffect(() => { setShowAll(false); }, [filterKey]);
  const filterCtx = useMemo(() => ({ busy: freeOn.busy, packages: packageMap }), [freeOn.busy, packageMap]);
  // The booking's country: the picked screens' country once there is a pick. Until then the country chosen in the filter (or by a plan).
  const countryOf = (id: string) => (screens.data ?? []).find((s) => s.id === id)?.country ?? 'AE';
  const fixedCountry = picked.length && screens.data ? countryOf(picked[0]!) : undefined;
  const listCountry = fixedCountry || country;
  const shown = useMemo(() => {
    const byId = new Map((screens.data ?? []).map((s) => [s.id, s]));
    return applyFilters(filterItems, filters, filterCtx).map((item) => byId.get(item.id)!).filter((s) => !fixedCountry || (s.country ?? 'AE') === fixedCountry);
  }, [screens.data, filterItems, filters, filterCtx, fixedCountry]);
  // A pick made elsewhere (a link, a refused ad being fixed) shows its country in the filter too.
  useEffect(() => { if (fixedCountry && filters.country !== fixedCountry) setFilters((f) => ({ ...f, country: fixedCountry })); }, [fixedCountry]); // eslint-disable-line react-hooks/exhaustive-deps
  // Changing the country while screens are picked asks first, because the picks are in the old country.
  const [pendingCountry, setPendingCountry] = useState<string | null>(null);
  const onFilters: typeof setFilters = (next) => {
    const wanted = typeof next === 'function' ? next(filters) : next;
    if (fixedCountry && wanted.country !== fixedCountry) { setPendingCountry(wanted.country); setFilters({ ...wanted, country: fixedCountry, city: filters.city, area: filters.area }); return; }
    setFilters(wanted);
  };
  // Audience chips count only the screens a tap would add: the booking's country, or with none yet the country most of the group is in.
  const packageView = useMemo(() => (packages.data ?? []).map((p) => {
    const ids = p.screens.filter((id) => (screens.data ?? []).some((s) => s.id === id));
    const counts = new Map<string, number>();
    for (const id of ids) { const c = countryOf(id); counts.set(c, (counts.get(c) ?? 0) + 1); }
    const target = listCountry || [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { ...p, screens: ids.filter((id) => countryOf(id) === target) };
  }).filter((p) => p.screens.length > 0), [packages.data, screens.data, listCountry]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownCountries = new Set(shown.map((s) => s.country ?? 'AE'));
  // Dates picked in the filter become the booking's dates, so the screens shown are free when the ad plays.
  useEffect(() => {
    if (!filters.from || !filters.to || filters.to < filters.from) return;
    const start = fromDubai(`${filters.from}T00:00`);
    setFrom(localInput(new Date(Math.max(start.getTime(), Date.now() + 3_600_000))));
    setTo(localInput(fromDubai(`${filters.to}T23:59`)));
  }, [filters.from, filters.to]);
  // Until the person sets dates, the booking starts once approval is likely: an ad approved after its start
  // loses days that were paid for.
  const approvalTimes = useApprovalTimes(isSandboxBuild ? undefined : fixedCountry);
  useEffect(() => {
    if (!approvalTimes || from !== firstDates.from || to !== firstDates.to) return;
    const start = Date.parse(approvalTimes.suggestedStart);
    if (!Number.isFinite(start) || start <= fromDubai(from).getTime()) return;
    setFrom(localInput(new Date(start))); setTo(localInput(new Date(start + 14 * 86_400_000)));
  }, [approvalTimes]); // eslint-disable-line react-hooks/exhaustive-deps
  const screenCountry = new Map((screens.data ?? []).map((s) => [s.id, s.country ?? 'AE']));
  // One country per booking: the first pick fixes it, and a screen in another country can't be added.
  const toggle = (id: string) => {
    if (picked.includes(id)) { setPicked(picked.filter((x) => x !== id)); return; }
    const here = screenCountry.get(id);
    if (fixedCountry && here !== fixedCountry) return;
    if (!picked.length && here && country !== here) setFilters((f) => ({ ...f, country: here }));
    setPicked([...picked, id]);
  };
  // A booking is for one country. Adding a group of screens keeps to the country already picked or chosen in the filter;
  // with neither, it takes the country most of the group is in and shows that country in the filter.
  const addScreens = (ids: string[]) => {
    const already = picked.length ? screenCountry.get(picked[0]!) : undefined;
    let target = country || already;
    if (!target) {
      const counts = new Map<string, number>();
      for (const id of ids) { const c = screenCountry.get(id); if (c) counts.set(c, (counts.get(c) ?? 0) + 1); }
      target = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (target && counts.size > 1) setCountry(target);
    }
    const next = [...new Set([...picked, ...ids.filter((id) => !target || screenCountry.get(id) === target)])];
    setPicked(next);
    return next;
  };

  // A finished plan fixes the country, so the list, counts and audience chips below follow it (the country chip changes it).
  const onPlanned = (result: PlanResult) => { if (!picked.length && result.plans.length && country !== result.ask.country) setCountry(result.ask.country); };
  const usePlan = (plan: CampaignPlan, result: PlanResult) => {
    setCountry(result.ask.country); setPendingCountry(null);
    setPicked(plan.screens.map((s) => s.id));
    setFrom(localInput(new Date(plan.quote.from))); setTo(localInput(new Date(plan.quote.to)));
    setHours(result.ask.hours ?? { start: '', end: '' });
    setTargetAge(result.ask.ageMin === null && result.ask.ageMax === null ? null : { min: result.ask.ageMin, max: result.ask.ageMax });
    if (!title && result.ask.product) setTitle(result.ask.product.slice(0, 120));
  };

  const choose = (input: File | undefined) => {
    if (!input) return;
    setError('');
    // A phone's file picker can offer any file; only pictures and videos the screens play are taken.
    const kinds = anyPrinted ? ['image/png', 'image/jpeg', 'image/webp'] : ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm'];
    if (!kinds.includes(input.type)) {
      setError(anyPrinted ? t('This file type can\'t be used. Printed billboards need a PNG, JPEG or WebP picture.') : t('This file type can\'t be used. Use a PNG, JPEG or WebP picture, or an MP4 or WebM video.'));
      return;
    }
    if (input.size > MAX_FILE) {
      setError(input.type.startsWith('video/')
        ? tf("This video is {mb} MB and ad files can be up to 8 MB. Export it again as an H.264 MP4 at the screen's size, at about 4 Mbps for a 15 second ad or 2 Mbps for 30 seconds, and remove the sound, which screens don't play.", { mb: megabytes(input.size) })
        : tf("This picture is {mb} MB and ad files can be up to 8 MB. Save it as a JPEG or WebP at the screen's size.", { mb: megabytes(input.size) }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setFile({ name: input.name, dataUrl }); setMedia(null);
      if (!title) setTitle(input.name.replace(/\.[^.]+$/, ''));
      void measureMedia(dataUrl, input.type).then(setMedia);
    };
    reader.readAsDataURL(input);
  };

  /** The demo's made-up ad, at the first picked screen's shape. */
  const useSample = () => {
    setError('');
    const first = (screens.data ?? []).find((s) => picked.includes(s.id));
    try {
      const dataUrl = drawSampleAd(first ? targetOf(first.details) : null);
      setFile({ name: SAMPLE_AD.name, dataUrl }); setMedia(null);
      if (!title) setTitle(SAMPLE_AD.title);
      if (!copy) setCopy(SAMPLE_AD.copy);
      void measureMedia(dataUrl, 'image/png').then(setMedia);
    } catch (problem) { setError(problem instanceof Error ? t(problem.message) : t('Something went wrong')); }
  };

  const submit = async () => {
    setError('');
    if ((!file && !fixing) || !title.trim() || !picked.length) { setError(t('Add the file, a name and at least one screen.')); return; }
    setBusy(true);
    try {
      const versions: Array<{ creativeId: string; screens: string[]; fit: 'fill' | 'crop' }> = [];
      for (const version of made.filter((v) => v.screens.some((id) => picked.includes(id)))) {
        const uploaded = await uploadAdVersion({ title: `${title.trim()} ${version.width}×${version.height}`, dataUrl: version.dataUrl });
        versions.push({ creativeId: uploaded.id, screens: version.screens.filter((id) => picked.includes(id)), fit: version.fit });
      }
      const result = await sendAd({
        title, copy, dataUrl: file?.dataUrl, screens: picked,
        ...(fixing ? { fixes: fixing.id, fixNote: fixNote.trim() || undefined } : {}),
        validFrom: fromDubai(from).toISOString(), validTo: fromDubai(to).toISOString(),
        dailyHours,
        moment: !anyPrinted && momentAction !== 'always' && momentText.trim() ? { action: momentAction, text: momentText.trim(), ...(savedMoment?.conditions?.length && savedMoment.text === momentText ? { conditions: savedMoment.conditions } : {}) } : undefined,
        adPermit: adPermit.trim() || (fixing ? '' : undefined), targetAge: targetAge ?? undefined,
        liveLine: !anyPrinted && liveText.trim() ? { template: liveText.trim(), position: livePosition } : undefined,
        landingUrl: landingUrl.trim() || undefined, qrOnScreen: anyDigital ? qrOnScreen : undefined,
        versions: versions.length ? versions : undefined,
      });
      setSent(result);
      clearDraft('booking', owner); setDraftFile('');
      setSentTotal(price ? { amount: price.totalAed, currency: price.currency } : null);
      setFile(null); setPicked([]); setCopy(''); setLandingUrl(''); setMade([]); setFits({}); setFixing(null); setFixNote(''); setSavedMoment(null); setMomentAction('always'); setMomentText(''); setAdPermit(''); setTargetAge(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('The ad could not be sent'));
    } finally {
      setBusy(false);
    }
  };

  // The ad check: owner rules, shape, length and words, run on ORKIVA's own servers.
  useEffect(() => {
    if (step !== 3 || !picked.length || (!file && !fixing)) return;
    let live = true;
    setChecking(true);
    const timer = window.setTimeout(() => {
      checkAd({ screens: picked, title, copy, media, versions: made.map((v) => ({ width: v.width, height: v.height, screens: v.screens })) })
        .then((result) => { if (live) setAdCheck(result); })
        .catch(() => { if (live) setAdCheck(null); })
        .finally(() => { if (live) setChecking(false); });
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [step, picked, title, copy, media, file, made]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocked = adCheck?.blockedScreens ?? [];

  const groups: ShapeGroup[] = useMemo(() => (media?.kind === 'image' ? shapeGroups((screens.data ?? []).filter((s) => picked.includes(s.id)), media) : []), [media, screens.data, picked]);
  useEffect(() => {
    if (!file || media?.kind !== 'image' || !groups.length) { setMade([]); return; }
    let live = true;
    setResizeProblem('');
    void loadImage(file.dataUrl).then((img) => {
      if (!live) return;
      const next: MadeVersion[] = [];
      for (const group of groups) {
        const mode = fits[group.key] ?? 'fill';
        if (mode === 'off') continue;
        const version = drawVersion(img, group, mode);
        next.push({ key: group.key, ...version, screens: group.screens.map((s) => s.id), fit: mode });
      }
      setMade(next);
    }).catch((problem) => { if (live) { setMade([]); setResizeProblem(problem instanceof Error ? problem.message : t('The picture could not be resized')); } });
    return () => { live = false; };
  }, [file, media, groups, fits]);

  const steps = ['Who and where', 'When', 'Your ad', 'Check and send'] as const;
  const stepsShort = ['Screens', 'When', 'Ad', 'Send'] as const;
  const canNext = step === 0 ? picked.length > 0 : step === 1 ? Boolean(from && to) && !priceProblem : step === 2 ? Boolean((file || fixing) && title.trim()) && !(anyPrinted && file?.dataUrl.startsWith('data:video/')) : true;
  const why = step === 0 ? t('Pick at least one screen, or use a plan.') : step === 1 ? (priceProblem || t('Set the dates.')) : anyPrinted && file?.dataUrl.startsWith('data:video/') ? t('Printed billboards need a picture, not a video.') : t('Add the ad file and a name.');
  const pickedScreens = (screens.data ?? []).filter((s) => picked.includes(s.id));
  // A new step starts at its top: after a long pick list, Next would otherwise land part way down the next step.
  const goTo = (next: number) => { setStep(next); window.requestAnimationFrame(() => window.scrollTo({ top: 0 })); };
  const pickedPrinted = pickedScreens.filter((s) => isPrinted(s.details));
  if (sent) return <Page testId="send-ad" title={t('Sent for approval')}>
    <section className={`${card} space-y-3`} data-testid="send-ad-done">
      <div className="text-[14px]">
          <div className={`font-semibold ${verdictTone[sent.data.check.verdict]}`}>{tf('Sent. Content check: {verdict}', { verdict: t(verdictText[sent.data.check.verdict]) })}</div>
          <p className="mt-1 text-muted-foreground">{sent.data.check.summary}</p>
          {(sent.data.check.fit ?? []).some((f) => f.level === 'fix') && <p className="mt-1 text-amber-700 dark:text-amber-400" data-testid="sent-fit">{sent.data.check.fit!.filter((f) => f.level === 'fix').map((f) => f.title).join('. ')}. {t('The reviewer sees these too.')}</p>}
      </div>
      {sent.status === 'signoff' && <p className="rounded-lg bg-amber-500/10 p-3 text-[13px] text-amber-700 dark:text-amber-300" data-testid="sent-signoff">
        <b>{t("Waiting for your team's sign-off")}.</b> {tf('Your workflows ask for a sign-off first. The screens are held until {date}, and the reviewer sees the ad once it is signed off.', { date: when(sent.data.signoff?.expiresAt ?? sent.data.validFrom) })} <Link href="/workflows" className="font-semibold underline">{t('Open Workflows')}</Link>
      </p>}
      {sentTotal && <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-y border-border py-3 text-[14px]" data-testid="sent-total">
        <span className="text-muted-foreground">{t('To pay once approved, with fee and VAT')}</span>
        <b className="whitespace-nowrap text-[18px]">{aed(sentTotal.amount, sentTotal.currency)}</b>
      </div>}
      <ol className="space-y-2 text-[14px]">
        <li><b>1.</b> {mode === 'orkiva' ? t('ORKIVA Verification reviews it, usually within a day.') : t('The government reviewer checks it, usually within a day.')}</li>
        <li><b>2.</b> {t('Once approved, the bill shows under Bills. Pay it before the start.')} <Link href="/billing" className="font-semibold text-primary underline-offset-2 hover:underline" data-testid="link-sent-bills">{t('Open Bills')}</Link></li>
        <li><b>3.</b> {t('It plays once paid. Refused means nothing to pay.')}</li>
        {sent.data.links?.length ? <li><b>4.</b> {t("Each screen has its own QR code. Scans show under Results once it's approved.")}</li> : null}
      </ol>
      <DemoNextStep role="compliance" text={mode === 'orkiva' ? t('Next in this demo: approve the ad as ORKIVA Verification.') : t('Next in this demo: approve the ad as the government reviewer.')} action={t('Open the reviewer')} />
      <div className="flex flex-wrap gap-2 pt-1">
        <Link href="/campaigns" className={`${primary} max-sm:flex-1`} data-testid="button-see-ads">{t('See your ads')}</Link>
        <button type="button" className={`${quiet} max-sm:flex-1`} onClick={() => { setSent(null); setSentTotal(null); setStep(0); }} data-testid="button-book-more">{t('Book more screens')}</button>
      </div>
      <GetHelpLink topic="approval" refId={sent.id} label="Questions about this ad? Get help" />
    </section>
  </Page>;
  const bookingCountry = picked.length ? screenCountry.get(picked[0]!) : undefined;
  // How long approval takes, with a later start one tap away, both where the dates are set and just before sending.
  const meter = isSandboxBuild
    ? <p className="rounded-lg border border-border p-3 text-[14px] text-muted-foreground" data-testid="demo-approval-note">{t('In this demo you approve it yourself: send it, then open the reviewer.')}</p>
    : <ApprovalMeter country={bookingCountry} from={from} onUseStart={(iso) => {
      const length = fromDubai(to).getTime() - fromDubai(from).getTime();
      setFrom(localInput(new Date(iso)));
      if (Number.isFinite(length) && length > 0 && fromDubai(to).getTime() <= Date.parse(iso)) setTo(localInput(new Date(Date.parse(iso) + length)));
    }} />;
  return <Page testId="send-ad" title={fixing ? t('Fix and send again') : t('Book screens')}>
    {draft && (draft.value.picked.length > 0 || draft.value.title.trim()) && <div className="ox-fade flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-[14px] sm:flex-row sm:items-center sm:justify-between" role="region" aria-label={t('Continue where you left off')} data-testid="booking-draft">
      <p className="min-w-0"><b className="block font-semibold">{t('Continue where you left off?')}</b>
        <span className="text-muted-foreground">{[draft.value.picked.length ? screensCounted(draft.value.picked.length) : '', draft.value.title.trim() ? `“${draft.value.title.trim()}”` : '', tf('saved {when}', { when: when(new Date(draft.savedAt).toISOString()) })].filter(Boolean).join(' · ')}</span></p>
      <div className="flex shrink-0 gap-2">
        <button type="button" className={`${primary} flex-1 sm:flex-none`} onClick={() => resume(draft.value)} data-testid="button-draft-continue">{t('Continue')}</button>
        <button type="button" className={`${quiet} flex-1 sm:flex-none`} onClick={startOver} data-testid="button-draft-start-over">{t('Start over')}</button>
      </div>
    </div>}
    {fromMaker && file?.dataUrl === fromMaker.dataUrl && step < 2 && <p role="status" className="rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-[14px]" data-testid="ad-from-maker"><b className="font-semibold">{t('Your ad is ready.')}</b> {t('Pick the screens and dates. Your picture and words are already filled in.')}</p>}
    <CompanyCheckNotice />
    <GetHelpLink topic={fixing ? 'approval' : 'booking'} refId={fixing?.id} label="Stuck booking? Get help" />
    {fixing && <div className="ox-fade space-y-1 rounded-2xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-[14px]" data-testid="fixing-banner">
      <div><b className="font-semibold">{tf('Fixing “{title}”.', { title: fixing.data.title })}</b> {t('The reviewer said:')}</div>
      <div className="font-medium" dir="auto">“{fixing.data.decision?.note}”</div>
      <div className="text-muted-foreground">{t('Change what they asked for. Everything else is filled in from the refused ad, and the reviewer sees exactly what you changed.')}</div>
    </div>}
    <ol className="grid grid-cols-4 gap-1.5" aria-label={t('Steps')} data-testid="send-ad-steps">
      {steps.map((name, index) => <li key={name}>
        <button type="button" disabled={index > step} onClick={() => setStep(index)} aria-current={index === step ? 'step' : undefined} className="w-full text-start disabled:cursor-default">
          <span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className={`block h-full origin-left rounded-full bg-primary transition-transform duration-500 ease-out ${index <= step ? 'scale-x-100' : 'scale-x-0'}`} /></span>
          <span className={`mt-1.5 block text-[14px] font-semibold leading-5 ${index === step ? 'text-foreground' : 'text-muted-foreground'}`}><span className="hidden sm:inline">{index + 1}. {t(name)}</span><span className="sm:hidden">{t(stepsShort[index] ?? '')}</span></span>
        </button>
      </li>)}
    </ol>
    {step === 0 && <>
      {carried && picked.includes(carried) && (() => {
        const chosen = (screens.data ?? []).find((s) => s.id === carried);
        return chosen ? <div className="ox-fade flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-[14px]" data-testid="carried-screen">
          <span><b className="font-semibold">{placeName(chosen.name, chosen.nameAr)}</b> {t('is picked from the screens you browsed. Add more, or go on to the dates.')}</span>
          <button type="button" className="min-h-[44px] rounded-full bg-foreground px-4 py-1.5 text-[14px] font-semibold text-background" onClick={() => { setStep(1); window.scrollTo({ top: 0 }); }} data-testid="button-carried-next">{t('Choose dates')}</button>
        </div> : null;
      })()}
      <AiPlanner onUse={usePlan} onPlanned={onPlanned} />
      <hr className="border-border sm:hidden" aria-hidden />
      <section className={`${card} ${flatOnPhone} sf-in-card space-y-3`} data-testid="pick-yourself">
        <div className="flex items-center justify-between"><div className="text-[17px] font-semibold tracking-[-.02em]">{t('Or pick screens yourself')}</div><span className="text-[14px] text-muted-foreground" data-testid="picked-count">{tf('Picked: {n}', { n: picked.length })}</span></div>
        {packageView.length > 0 && <div data-testid="audience-packages">
          <span className={label}>{t('Or reach an audience')}</span>
          <div className="flex flex-wrap gap-1.5">{packageView.map((p) => <button key={p.id} type="button" title={`${t(p.description)}. ${tf('{n} screens in {areas}', { n: p.screens.length, areas: placeList(p.areas.map((area) => placeName(area))) })}`}
            className={`min-h-[44px] rounded-full border px-3.5 py-2 text-[14px] font-medium ${p.screens.every((id) => picked.includes(id)) ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/40'}`}
            onClick={() => {
              const next = addScreens(p.screens);
              // The package's hours are offered only when every picked screen is on for all of them; otherwise the ad runs whenever each screen is on.
              const fits = next.every((id) => hoursFit((screens.data ?? []).find((s) => s.id === id)?.details?.openHours ?? null, p.hours));
              if (p.hours && !hours.start && !hours.end && fits) setHours(p.hours);
            }} data-testid={`package-${p.id}`}>
            {t(p.name)} · {p.screens.length}</button>)}</div>
          <p className="mt-1 text-[13px] text-muted-foreground">{t('Tap one to add its screens.')}</p>
        </div>}
        {screens.data && screens.data.length > 0 && <ScreenFilters items={filterItems} state={filters} onChange={onFilters} resultCount={shown.length}
          features={{ price: true, free: 'today', dates: 'check' }} packages={packageView} nearWords={NEAR_WORDS} datesNote={freeOn.note}
          freeDays={{ load: freeDays, scope: 'brand', screens: calendarIds }}
          searchPlaceholder={t('Search a city, place or screen')} testIds={{ root: 'send-ad-filters', search: 'input-screen-search' }} />}
        {pendingCountry !== null && fixedCountry && <div role="alert" className="ox-fade rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-[14px]" data-testid="country-change">
          <p><b className="font-semibold">{tf('You picked {screens} in {country}.', { screens: screensCounted(picked.length), country: t(countryName(fixedCountry as Country)) })}</b>{' '}
            {pendingCountry ? tf('A booking is for one country, so showing {other} clears your picks.', { other: t(countryName(pendingCountry as Country)) }) : t('A booking is for one country, so only its screens show while they are picked.')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={primary} onClick={() => { setPicked([]); setFilters((f) => ({ ...f, country: pendingCountry, city: '', area: '', min: null, max: null })); setPendingCountry(null); }} data-testid="button-country-switch">
              {pendingCountry ? tf('Clear picks and show {other}', { other: t(countryName(pendingCountry as Country)) }) : t('Clear picks and show every country')}</button>
            <button type="button" className={quiet} onClick={() => setPendingCountry(null)} data-testid="button-country-keep">{tf('Keep {country}', { country: t(countryName(fixedCountry as Country)) })}</button>
          </div>
        </div>}
        {fixedCountry ? pendingCountry === null && <div className="flex flex-wrap items-center gap-x-3 text-[14px] text-muted-foreground" data-testid="booking-country">
          <span>{tf('Booking in {country}. One country per booking, so only its screens show.', { country: t(countryName(fixedCountry as Country)) })}</span>
          {countries.length > 1 && <button type="button" className="inline-flex min-h-[44px] items-center font-semibold text-primary" onClick={() => setPendingCountry('')} data-testid="button-change-country">{t('Change country')}</button>}
        </div>
          : countries.length > 1 && !country && <p className="text-[14px] text-muted-foreground" data-testid="one-country-note">{t('One country per booking. Your first pick sets it.')}</p>}
        <Problem text={screens.error} onRetry={screens.refresh} />
        {!screens.data ? (screens.error ? null : <div className="sfl-picks" aria-hidden>{[0, 1, 2].map((i) => <CompactSkeleton key={i} />)}</div>)
          : shown.length === 0 ? (screens.data.length ? <NoResults items={filterItems} state={filters} onChange={setFilters} ctx={filterCtx} total={screens.data.length} /> : <p className="text-[14px] text-muted-foreground">{t('No screens open yet.')}</p>)
          : <ul className="sfl-picks" key={filterKey} data-testid="screen-picker">
          {shown.slice(0, showAll ? shown.length : 12).map((s: BookableScreen) => {
            const on = picked.includes(s.id);
            const name = placeName(s.name, s.nameAr);
            const free = freeToday.data?.get(s.id);
            return <li key={s.id} className="grid">
              <label className={`sfc${on ? ' is-picked' : ''}`} htmlFor={`${uid}-pick-${s.id}`} data-testid={`pick-${s.id}`} data-screen-id={s.id}>
                <button type="button" className="sfc-media" onClick={(event) => { event.preventDefault(); setDetailId(s.id); }} aria-label={tf('See details of {name}', { name })} data-testid={`details-${s.id}`}>
                  {s.photos?.[0] ? <img src={apiUrl(s.photos[0])} alt="" loading="lazy" decoding="async" />
                    : <ScreenScene id={s.id} venue={s.venue} resolution={s.details?.resolution} orientation={s.details?.orientation ?? undefined} playing={on} />}
                  {s.sample ? <span className="sfc-flag" data-testid={`sample-badge-${s.id}`}>{t('Sample')}</span> : isPrinted(s.details) ? <span className="sfc-flag" data-testid={`printed-badge-${s.id}`}>{t('Printed billboard')}</span> : s.videoUrl ? <span className="sfc-flag"><Play size={10} fill="currentColor" className="inline" aria-hidden /> {t('Video')}</span> : null}
                  <span className="sfc-info" aria-hidden><Info size={13} /> {t('Details')}</span>
                </button>
                {/* The label names its checkbox, so a tap on the card picks it while the picture's button opens the details. */}
                <input id={`${uid}-pick-${s.id}`} type="checkbox" className="sr-only" checked={on} onChange={() => toggle(s.id)} aria-label={tf('Pick the screen {name}', { name: s.name })} />
                <span className="sfc-body">
                  <span className="sfc-name">{name}</span>
                  <span className="sfc-place">{placeList([placeName(s.area, s.areaAr), t(s.venue)])}</span>
                  <span className="sfc-facts">
                    <span className="[text-wrap:pretty]">{keepTogether(tf('About {n} people a day (estimate)', { n: views(s.dailyViews) }))}</span>
                    {s.details?.widthM && s.details?.heightM ? <span>{tf('{w} × {h} m', { w: `\u2066${s.details.widthM}`, h: `${s.details.heightM}\u2069` })}</span> : null}
                    {typeof free === 'number' && <b>{free ? tf('{free} of {total} slots free', { free, total: String(s.slots) }) : t('Full today')}</b>}
                  </span>
                  <span className="sfc-foot">
                    <span className="sfc-price">{aed(s.dailyAed, s.currency)} <small>{t('a day')}{isPrinted(s.details) && s.details.printAed ? ` + ${tf('{amount} for printing', { amount: aed(s.details.printAed, s.currency) })}` : ''}</small></span>
                    <span className={`sfc-book sfc-pickword${on ? '' : ' is-quiet'}`} aria-hidden>{on ? <><Check size={16} /> {t('Picked')}</> : <><Plus size={16} /> {t('Pick')}</>}</span>
                  </span>
                </span>
              </label>
            </li>;
          })}
        </ul>}
        <div className="flex flex-wrap items-center gap-4">
          {shown.length > 12 && !showAll && <button type="button" className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-primary" onClick={() => setShowAll(true)}>{tf('Show all {n} screens', { n: shown.length })}</button>}
          {shown.length > 0 && (shownCountries.size === 1
            ? <button type="button" className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-primary" onClick={() => addScreens(shown.map((s) => s.id))} data-testid="button-pick-all">{tf('Pick all {n} shown', { n: shown.length })}</button>
            : <span className="text-[14px] text-muted-foreground" data-testid="pick-all-note">{t('Choose a country to pick all shown.')}</span>)}
          {picked.length > 0 && <button type="button" className="inline-flex min-h-[44px] items-center text-[14px] text-muted-foreground hover:text-foreground" onClick={() => { setPicked([]); setPendingCountry(null); setTargetAge(null); }} data-testid="button-clear-picks">{t('Clear picks')}</button>}
        </div>
      </section>
      {(() => {
        const open = (screens.data ?? []).find((row) => row.id === detailId);
        if (!open) return null;
        const on = picked.includes(open.id);
        return <DetailDialog open onClose={() => setDetailId('')} title={placeName(open.name, open.nameAr)} testId="screen-detail"
          foot={<div className="ssh-foot-wrap">
            {isOfflineScreen(open) && <OfflineFootNote />}
            <div className="ssh-foot">
            {on ? <>
              <button type="button" className="sf-quiet" onClick={() => toggle(open.id)} data-testid="detail-unpick">{t('Remove from picks')}</button>
              <button type="button" className="sf-primary" onClick={() => setDetailId('')} data-testid="detail-done"><Check size={18} aria-hidden className="me-1.5" />{t('Picked, back to the list')}</button>
            </> : <button type="button" className="sf-primary" onClick={() => { toggle(open.id); setDetailId(''); }} data-testid={`detail-pick-${open.id}`}><Plus size={18} aria-hidden className="me-1.5" />{t('Pick this screen')}</button>}
          </div></div>}>
          <BrandScreenSheet screen={{ ...open, freeSlots: freeToday.data?.get(open.id) ?? null }} all={screens.data ?? []} showPrice showFreeDays
            dates={from && to ? { from, to, kind: 'local', hours: hours.start && hours.end ? hours : undefined } : null} />
        </DetailDialog>;
      })()}
    </>}
    {step === 1 && <section className={`${card} ${flatOnPhone} ox-fade space-y-4`}>
      <div className="text-[17px] font-semibold tracking-[-.02em]">{t('When should it play?')}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><span id={`${uid}-from`} className={label}>{t('From')}</span><input aria-labelledby={`${uid}-from`} type="datetime-local" className={field} value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><span id={`${uid}-to`} className={label}>{t('To')}</span><input aria-labelledby={`${uid}-to`} type="datetime-local" className={field} value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <p className="text-[13px] text-muted-foreground">{t('Dates and times are in Dubai time.')}</p>
        <FreeDaysCalendar screens={picked} start={from} />
        {meter}
        {anyPrinted && <p className="text-[14px] text-muted-foreground" data-testid="printed-dates-note">{tf('You picked a printed billboard. It shows your poster all day, for at least {days} days, and the owner needs {lead} days to print and put it up.', { days: Math.max(...pickedPrinted.map((s) => s.details.minDays ?? 7)), lead: Math.max(...pickedPrinted.map((s) => s.details.leadDays ?? 3)) })}</p>}
        {!anyPrinted && <details className="rounded-lg border border-border p-3 text-[14px]" data-testid="moment-options">
          <summary className="cursor-pointer font-semibold">{t('Only at certain hours or moments (optional)')}{hours.start && hours.end ? <span className="ms-2 font-normal text-muted-foreground">{tf('{start} to {end} daily', { start: hours.start, end: hours.end })}</span> : null}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><span id={`${uid}-daily-start`} className={label}>{t("Daily start (screen's local time)")}</span><input aria-labelledby={`${uid}-daily-start`} type="time" className={field} value={hours.start} onChange={(e) => setHours({ ...hours, start: e.target.value })} /></div>
            <div><span id={`${uid}-daily-end`} className={label}>{t('Daily end')}</span><input aria-labelledby={`${uid}-daily-end`} type="time" className={field} value={hours.end} onChange={(e) => setHours({ ...hours, end: e.target.value })} /></div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[180px_1fr]">
            <div><span id={`${uid}-moment-action`} className={label}>{t('The ad')}</span><select aria-labelledby={`${uid}-moment-action`} className={field} value={momentAction} onChange={(e) => setMomentAction(e.target.value as typeof momentAction)} data-testid="select-moment-action">
              <option value="always">{t('Plays all the time')}</option>
              <option value="show">{t('Plays only when…')}</option>
              <option value="pause">{t('Pauses when…')}</option>
              <option value="boost">{t('Plays twice as often when…')}</option>
            </select></div>
            <div><span id={`${uid}-moment-text`} className={label}>{t('Moment, in plain words')}</span><input aria-labelledby={`${uid}-moment-text`} className={field} value={momentText} onChange={(e) => setMomentText(e.target.value)} disabled={momentAction === 'always'} maxLength={300} placeholder={t('e.g. in the evening, on weekends, after iftar, between 6pm and 10pm')} data-testid="input-moment" /></div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_140px]">
            <div><span id={`${uid}-live-text`} className={label}>{t('Live text over the ad')}</span><input aria-labelledby={`${uid}-live-text`} className={field} value={liveText} onChange={(e) => setLiveText(e.target.value)} maxLength={90} placeholder={t('e.g. Sale ends in {countdown:2027-12-31T23:59}')} data-testid="input-live-line" /></div>
            <div><span id={`${uid}-live-where`} className={label}>{t('Where')}</span><select aria-labelledby={`${uid}-live-where`} className={field} value={livePosition} onChange={(e) => setLivePosition(e.target.value as 'top' | 'bottom')}><option value="bottom">{t('Bottom')}</option><option value="top">{t('Top')}</option></select></div>
          </div>
          <p className="mt-2 text-muted-foreground">{t('Iftar and prayer times are worked out for the screen\'s city. A prayer time lasts 30 minutes.')} {t('Live values:')} {'{time}'}, {'{iftar}'} ({t('time to iftar')}), {'{countdown:2027-12-31T23:59}'}, {'{days_to:2027-12-31}'}. {t('The reviewer approves the wording and the moment with the ad; the screen fills in only the values.')}</p>
        </details>}
      <Problem text={priceProblem} />
      <SwapSuggestions screens={picked} from={from} to={to} dailyHours={dailyHours} problem={priceProblem}
        onDates={(a, b) => { setFrom(localInput(new Date(a))); setTo(localInput(new Date(b))); }}
        onSwap={(oldId, newId) => setPicked((now) => [...new Set(now.map((id) => (id === oldId ? newId : id)))])} />
      {outlook && <ForecastPanel outlook={outlook} />}
    </section>}
    {step === 2 && <section className={`${card} ${flatOnPhone} ox-fade space-y-4`}>
      <div className="text-[17px] font-semibold tracking-[-.02em]">{t('Add your ad')}</div>
        {/* The picked file shows as itself, so it's clear the right one was added. */}
        {file && <div className="flex flex-col gap-3 rounded-xl border border-border p-3 sm:flex-row sm:items-center" data-testid="ad-file-preview">
          {file.dataUrl.startsWith('data:video/')
            ? <video src={file.dataUrl} muted playsInline controls className="h-44 w-full rounded-lg bg-black object-contain sm:w-64" />
            : <img src={file.dataUrl} alt={t('Your ad')} className="h-44 w-full rounded-lg bg-black object-contain sm:w-64" />}
          <div className="min-w-0 flex-1 text-[14px]">
            <div className="break-words font-semibold"><bdi>{file.name}</bdi></div>
            {media && <div className="text-muted-foreground"><bdi>{`${media.width}×${media.height}`}</bdi>{media.seconds ? `, ${tf('{n} sec', { n: media.seconds })}` : ''}</div>}
          </div>
        </div>}
        <label className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-foreground/30 text-center text-[14px] text-muted-foreground focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/30 hover:border-primary/60 hover:bg-muted/50 ${file ? 'p-3' : 'p-6'}`}>
          <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-foreground"><Upload size={18} aria-hidden="true" />{file ? t('Choose a different file') : anyPrinted ? t('Choose a picture') : t('Choose a picture or video')}</span>
          {file ? null : draftFile && !fixing ? <span data-testid="draft-file-again">{tf('Add the file again: {name}. Files aren\'t kept while you book.', { name: draftFile })}</span> : fixing ? <span data-testid="fix-keeps-file">{t("Keeping the refused ad's file. Add a new file to replace it.")}</span> : <span>{anyPrinted ? t('PNG, JPEG or WebP picture, up to 8 MB. Printed billboards need a picture.') : t('PNG, JPEG or WebP picture, or MP4 or WebM video, up to 8 MB')}</span>}
          <input type="file" accept={anyPrinted ? 'image/png,image/jpeg,image/webp' : 'image/png,image/jpeg,image/webp,video/mp4,video/webm'} className="sr-only" onChange={(event) => choose(event.target.files?.[0])} data-testid="input-ad-file" />
        </label>
        {isSandboxBuild && !file && <button type="button" className={quiet} onClick={useSample} data-testid="button-sample-ad">{t('No file ready? Use a sample ad')}</button>}
        <p className="text-[14px] text-muted-foreground">{t('We check the words first. Ads here usually need Arabic text too.')}</p>
        {anyDigital && !anyPrinted && <details className="text-[13px] text-muted-foreground" data-testid="video-requirements">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-[14px] font-semibold text-foreground">{t('What videos can I use?')}</summary>
          <div className="space-y-1">
          <p>{shortestSlot === null
            ? t("Videos: H.264, VP8, VP9 or AV1, up to 60 frames a second, and no longer than each screen's slot. Screens play them without sound.")
            : slotsDiffer
            ? tf("Videos: H.264, VP8, VP9 or AV1, up to 60 frames a second, and no longer than each screen's slot, {n} seconds on the shortest. Screens play them without sound.", { n: shortestSlot })
            : tf('Videos: H.264, VP8, VP9 or AV1, up to 60 frames a second, and {n} seconds or shorter, the slot on these screens. Screens play them without sound.', { n: shortestSlot })}</p>
          <p>{t('A 15 second 1080p H.264 video at about 4 Mbps is under 8 MB.')}</p>
          </div>
        </details>}
        <Problem text={error} />
        {groups.length > 0 && <FitToScreens groups={groups} made={made} fits={fits} onChange={(key, mode) => setFits({ ...fits, [key]: mode })} problem={resizeProblem} />}
        {media?.kind === 'video' && anyDigital && <p className="text-[13px] text-muted-foreground" data-testid="resize-video-note">{t('Videos are sent as they are. Automatic resizing works on pictures.')}</p>}
        <div><span id={`${uid}-name`} className={label}>{t('Name')}</span><input aria-labelledby={`${uid}-name`} className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} data-testid="input-ad-title" /></div>
        <div><span id={`${uid}-words`} className={label}>{t('Words on the ad (helps the check)')}</span><textarea aria-labelledby={`${uid}-words`} className={field} rows={2} value={copy} onChange={(e) => setCopy(e.target.value)} maxLength={600} placeholder={t('e.g. Winter sale, 30% off at Northstar')} /></div>
        <div data-testid="landing-url">
          <span id={`${uid}-landing-url`} className={label}>{t('Your website (optional)')}</span>
          <input className={field} aria-labelledby={`${uid}-landing-url`} inputMode="url" value={landingUrl} onChange={(e) => setLandingUrl(e.target.value)} maxLength={500} placeholder={t('e.g. https://northstar.example/winter')} data-testid="input-landing-url" />
          <p className="mt-1 text-[13px] text-muted-foreground">{t('Each screen gets its own QR code and short link to this page, so you can see which screens bring visits.')}{anyPrinted ? ` ${t('Owners print it on your poster.')}` : ''}</p>
          {landingUrl.trim() && anyDigital && <label className="mt-2 flex min-h-[44px] items-center gap-2 text-[14px]"><input type="checkbox" className="h-5 w-5 shrink-0" checked={qrOnScreen} onChange={(e) => setQrOnScreen(e.target.checked)} data-testid="check-qr-on-screen" /> {t('Show the QR code in the corner of digital screens')}</label>}
        </div>
    </section>}
    {step === 3 && <section className={`${card} ${flatOnPhone} ox-fade space-y-3`}>
      <div className="text-[17px] font-semibold tracking-[-.02em]">{t('Check and send')}</div>
      <div className="grid gap-2 text-[14px] sm:grid-cols-2" data-testid="send-ad-summary">
        <div><span className="text-muted-foreground">{t('Ad:')} </span><b><bdi>{title}</bdi></b>{file ? <> (<bdi>{file.name}</bdi>)</> : fixing ? ` (${t('same file as before')})` : ''}</div>
        <div><span className="text-muted-foreground">{t('Dates:')} </span>{tf('from {from} to {to}', { from: fmtDay(from), to: fmtDay(to) })}{hours.start && hours.end ? `${listSep()}${tf('{start} to {end} daily', { start: hours.start, end: hours.end })}` : ''}</div>
        <div className="sm:col-span-2"><span className="text-muted-foreground">{t('Screens:')} </span>{placeList(pickedScreens.map((s) => `${placeName(s.name, s.nameAr)} (${placeName(s.area, s.areaAr)}${isPrinted(s.details) ? `${listSep()}${t('printed')}` : ''})`))}</div>
        {targetAge && <div data-testid="send-ad-ages"><span className="text-muted-foreground">{t('Ages:')} </span>{ageWords(targetAge.min, targetAge.max)}</div>}
        {landingUrl.trim() && <div className="sm:col-span-2"><span className="text-muted-foreground">{t('QR codes to:')} </span>{landingUrl.trim()}</div>}
        {made.length > 0 && <div className="sm:col-span-2" data-testid="send-ad-versions"><span className="text-muted-foreground">{t('Resized:')} </span>{made.map((v) => (v.screens.length === 1 ? tf('{size} version for 1 screen', { size: `${v.width}×${v.height}` }) : tf('{size} version for {n} screens', { size: `${v.width}×${v.height}`, n: v.screens.length }))).join(', ')}. {t('The reviewer approves each one.')}</div>}
      </div>
      {fixing && <div data-testid="fix-note"><span id={`${uid}-fix-note`} className={label}>{t('What you changed (optional, the reviewer sees it)')}</span><input aria-labelledby={`${uid}-fix-note`} className={field} value={fixNote} onChange={(e) => setFixNote(e.target.value)} maxLength={300} placeholder={t('e.g. Added the offer terms in Arabic')} data-testid="input-fix-note" /></div>}
      <Problem text={priceProblem} />
      {meter}
      <AdCheckPanel check={adCheck} checking={checking} onRemove={(ids) => { setPicked(picked.filter((id) => !ids.includes(id))); setAdCheck(null); }} />
      {(adCheck?.permitNeeded || adPermit) && !adCheck?.banned && <div className="rounded-lg border border-border p-3 text-[14px]" data-testid="ad-permit">
        <span id={`${uid}-ad-permit`} className={label}>{t('Ad permit number (optional)')}</span>
        <input aria-labelledby={`${uid}-ad-permit`} className={field} value={adPermit} onChange={(e) => setAdPermit(e.target.value)} maxLength={60} dir="ltr" autoComplete="off" data-testid="input-ad-permit" />
        <p className="mt-1 text-[13px] text-muted-foreground">{t('Ads like this usually need a permit. Add its number, or the reviewer may ask for it.')}</p>
      </div>}
        {price && <div className="rounded-lg border border-border p-3 text-[14px] sm:p-4" data-testid="send-ad-quote">
          <div className="flex justify-between gap-3"><span className="text-muted-foreground">{tf('{days} of play on {screens}', { days: daysCounted(price.days), screens: screensCounted(price.lines.length) })}{price.dayShare < 1 ? `${listSep()}${tf('{pct}% of each day', { pct: Math.round(price.dayShare * 100) })}` : ''}</span><span className="whitespace-nowrap">{aed(price.subtotalAed, price.currency)}</span></div>
          {price.lines.some((l) => l.printAed) && <div className="flex justify-between gap-3 text-muted-foreground"><span>{t('Includes printing and putting up')}</span><span className="whitespace-nowrap">{aed(price.lines.reduce((sum, l) => sum + (l.printAed ?? 0), 0), price.currency)}</span></div>}
          {price.serviceFeeAed > 0 && <div className="flex justify-between gap-3"><span className="text-muted-foreground">{tf('ORKIVA service fee {pct}', { pct: percentText(price.brandFeeRate) })}</span><span className="whitespace-nowrap">{aed(price.serviceFeeAed, price.currency)}</span></div>}
          <div className="flex justify-between gap-3"><span className="text-muted-foreground" data-testid="send-ad-vat">{t(vatLabel(price.vatRate))}{price.country && price.country !== 'AE' ? ` (${t(countryName(price.country))})` : ''}</span><span className="whitespace-nowrap">{aed(price.vatAed, price.currency)}</span></div>
          <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-border pt-2 font-semibold"><span>{t('Total, with fee and VAT')}</span><span className="whitespace-nowrap text-[16px]" data-testid="send-ad-total">{aed(price.totalAed, price.currency)}</span></div>
          {price.views > 0 && <div className="mt-2 text-muted-foreground" data-testid="send-ad-views">
            <div>{t('Expected views')}{price.lines.some((l) => l.audienceSource === 'estimate') ? ` ${t('(partly ORKIVA estimates)')}` : ''}</div>
            <div className="text-foreground">{outlook && outlook.views.high > outlook.views.low ? tf('Likely {low} to {high}', { low: views(outlook.views.low), high: views(outlook.views.high) }) : views(price.views)}{(price.cpmAllInAed ?? price.cpmAed) !== null ? <> · <span className="whitespace-nowrap">{tf('{amount} per 1000 views, all in', { amount: aed((price.cpmAllInAed ?? price.cpmAed)!, price.currency) })}</span></> : null}</div>
          </div>}
          <p className="mt-2 text-muted-foreground">{t('Slots held during review. Pay after approval, nothing if refused.')}</p>
        </div>}
      <Problem text={error} />
      <p className="text-[14px] text-muted-foreground" data-testid="send-ad-policies">{t('What applies:')} <a href={lh('/legal/content-policy')} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">{t('Advertising Content Policy')}</a> · <a href={lh('/legal/advertiser-terms')} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">{t('Advertiser Terms')}</a></p>
      <div className="flex items-center gap-2 pt-1">
        <button type="button" className={quiet} onClick={() => goTo(2)} data-testid="button-review-back">{t('Back')}</button>
        <button className={`${primary} min-w-0 flex-1 py-3 text-[15px]`} disabled={busy || !price || blocked.length > 0 || Boolean(adCheck?.banned) || !picked.length} onClick={() => void submit()} data-testid="button-send-ad">{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} {t('Send for approval')}</button>
      </div>
    </section>}
    {/* The bar follows the reader only once there is something to go on with, so at first it covers nothing. */}
    {/* The pick bar: once a screen is picked it stays at the bottom of the screen, above the phone's menu, with the count, the total when it's known and Next. */}
    {step < 3 && (() => {
      const docked = step > 0 || picked.length > 0;
      const count = picked.length === 1 ? t('1 screen picked') : tf('{n} screens picked', { n: picked.length });
      return <div className={`${docked ? 'sticky bottom-[calc(76px+env(safe-area-inset-bottom))] shadow-[0_-6px_20px_-12px_rgba(0,0,0,.25)] lg:bottom-4 [@media(max-height:500px)]:static' : ''} z-20 flex items-center gap-3 rounded-xl border border-border bg-background/95 p-3 backdrop-blur`}
        data-testid="send-ad-footer" data-sticky-actions={docked ? '' : undefined}>
        {step > 0 && <button type="button" className={quiet} onClick={() => goTo(step - 1)}>{t('Back')}</button>}
        <span className="min-w-0 flex-1 text-[14px] leading-5" data-testid="send-ad-footer-text" aria-live="polite">
          {canNext ? <>
            <span className="block font-semibold text-foreground" data-testid="send-ad-footer-count">{count}</span>
            {price && <span className="block text-muted-foreground" data-testid="send-ad-footer-total">{t('Total so far')} <b className="text-foreground">{aed(price.totalAed, price.currency)}</b></span>}
          </> : <span className="text-muted-foreground">{why}</span>}
        </span>
        <button type="button" className={`${primary} shrink-0 px-5`} disabled={!canNext} onClick={() => goTo(step + 1)} data-testid="button-next-step">{t('Next')}</button>
      </div>;
    })()}
  </Page>;
}

/** One row per screen shape the picture doesn't fit, with a preview of the version made for it. */
function FitToScreens({ groups, made, fits, onChange, problem }: { groups: ShapeGroup[]; made: MadeVersion[]; fits: Record<string, FitMode>; onChange: (key: string, mode: FitMode) => void; problem: string }) {
  const modes: Array<[FitMode, string]> = [['fill', 'Fit'], ['crop', 'Crop'], ['off', 'Off']];
  return <div className="space-y-3 rounded-xl border border-border p-3" data-testid="fit-to-screens">
    <div>
      <div className="text-[15px] font-semibold">{t('Fit to each screen')}</div>
      <p className="text-[14px] text-muted-foreground sm:text-[13px]">{t('Some screens you picked are a different shape. We made a version for each shape here in your browser. Fit keeps your whole ad on a soft background; Crop fills the screen and trims the edges.')}</p>
    </div>
    <ul className="space-y-3">
      {groups.map((group) => {
        const mode = fits[group.key] ?? 'fill';
        const version = made.find((v) => v.key === group.key);
        const box = group.width >= group.height ? { width: 168, height: Math.round(168 * group.height / group.width) } : { width: Math.round(120 * group.width / group.height), height: 120 };
        return <li key={group.key} className="flex flex-col items-start gap-3 sm:flex-row sm:items-center" data-testid={`fit-group-${group.key}`}>
          <div className="flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted" style={{ width: box.width, height: box.height }}>
            {mode !== 'off' && version ? <img src={version.dataUrl} alt={tf('Your ad shaped for {shape} screens', { shape: t(shapeWord(group)).toLowerCase() })} className="h-full w-full object-contain" /> : <span className="px-2 text-center text-[12px] text-muted-foreground">{mode === 'off' ? t('Sent as it is') : '…'}</span>}
          </div>
          <div className="w-full min-w-0 flex-1 text-[14px] sm:w-auto sm:text-[13px]">
            <div className="font-semibold">{t(shapeWord(group))}{listSep()}<bdi>{version && mode !== 'off' ? `${version.width}×${version.height}` : `${group.width}×${group.height}`}</bdi></div>
            <div className="text-muted-foreground">{placeList(group.screens.slice(0, 3).map((s) => placeName(s.name, (s as { nameAr?: string | null }).nameAr)))}{group.screens.length > 3 ? ` ${tf('and {n} more', { n: group.screens.length - 3 })}` : ''}</div>
            <div className="mt-2 flex w-full overflow-hidden rounded-full border border-border sm:inline-flex sm:w-auto" role="radiogroup" aria-label={tf('How to fit {shape} screens', { shape: t(shapeWord(group)).toLowerCase() })}>
              {modes.map(([value, text]) => <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => onChange(group.key, value)} className={`inline-flex min-h-[44px] flex-1 items-center justify-center px-3 text-[14px] font-medium sm:min-h-[36px] sm:flex-none sm:text-[13px] ${mode === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`} data-testid={`fit-${group.key}-${value}`}>{t(text)}</button>)}
            </div>
          </div>
        </li>;
      })}
    </ul>
    {problem && <p className="text-[13px] text-destructive">{problem}</p>}
  </div>;
}

/** Reads the picture's or video's size in the browser, so the check doesn't need the file sent twice. */
function measureMedia(dataUrl: string, mime: string): Promise<{ kind: 'image' | 'video'; width: number; height: number; seconds?: number } | null> {
  return new Promise((resolve) => {
    const done = window.setTimeout(() => resolve(null), 4000);
    if (mime.startsWith('image/')) {
      const img = new Image();
      img.onload = () => { window.clearTimeout(done); resolve(img.naturalWidth ? { kind: 'image', width: img.naturalWidth, height: img.naturalHeight } : null); };
      img.onerror = () => { window.clearTimeout(done); resolve(null); };
      img.src = dataUrl;
    } else if (mime.startsWith('video/')) {
      const video = document.createElement('video');
      video.preload = 'metadata'; video.muted = true;
      video.onloadedmetadata = () => { window.clearTimeout(done); resolve(video.videoWidth ? { kind: 'video', width: video.videoWidth, height: video.videoHeight, seconds: Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : undefined } : null); };
      video.onerror = () => { window.clearTimeout(done); resolve(null); };
      video.src = dataUrl;
    } else { window.clearTimeout(done); resolve(null); }
  });
}

const levelTone: Record<FitFinding['level'], string> = { blocked: 'text-destructive', fix: 'text-amber-700 dark:text-amber-400', tip: 'text-muted-foreground' };
const levelWord: Record<FitFinding['level'], string> = { blocked: 'Not accepted', fix: 'Fix before approval', tip: 'Tip' };

/** One line per thing the check found, with the screens it applies to. */
export function FitList({ findings, testId, flat }: { findings: FitFinding[]; testId?: string; /** Inside a panel that already has a frame: rows with lines between them, not boxes in a box. */ flat?: boolean }) {
  if (!findings.length) return null;
  return <ul className={flat ? 'divide-y divide-foreground/10 border-t border-foreground/10 text-[14px]' : 'space-y-2 text-[14px] sm:text-[13px]'} data-testid={testId}>
    {findings.map((finding) => <li key={finding.id} className={flat ? 'py-2.5 last:pb-0' : 'rounded-lg border border-border p-2.5'}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="font-semibold">{finding.title}</b><span className={`text-[13px] font-semibold ${levelTone[finding.level]}`}>{t(levelWord[finding.level])}</span></div>
      <p className="mt-0.5 text-muted-foreground">{finding.detail}</p>
      <p className="mt-0.5 text-muted-foreground">{finding.screens.length === 1 ? placeName(finding.screens[0]!.name, finding.screens[0]!.nameAr) : `${tf('{n} screens: {names}', { n: finding.screens.length, names: placeList(finding.screens.slice(0, 4).map((s) => placeName(s.name, s.nameAr))) })}${finding.screens.length > 4 ? '…' : ''}`}{finding.matched?.length ? ` · "${finding.matched.join('", "')}"` : ''}</p>
    </li>)}
  </ul>;
}

const pct = (share: number) => `${Math.round(share * 1000) / 10}%`;
/** A permit's last day (yyyy-mm-dd) as people read it: 31 Dec 2027. */
const permitDay = (value?: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? fmtDate(`${value}T12:00:00Z`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }, 'en-GB') : value ?? '');
const shortDay = (date: string) => fmtDate(`${date}T12:00:00Z`, { weekday: 'short', day: 'numeric', timeZone: 'UTC' }, 'en-GB');
const kg = (value: number) => (value >= 1000 ? `${(value / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${t('tonnes')}` : `${value.toLocaleString('en-US', { maximumFractionDigits: value < 10 ? 2 : 0 })} ${t('kg')}`);
const grams = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: value < 100 ? 1 : 0 })} ${t('g')}`;
const kwh = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: value < 10 ? 2 : 0 })} ${t('kWh')}`;
const sourceText = { counter: "from a people counter the owner fitted", owner: "the owner's own figure", estimate: 'ORKIVA estimate from the type of venue' } as const;

/** What a brand can expect before booking: views per day, the likely range, and its share of each screen's time. */
function ForecastPanel({ outlook }: { outlook: Forecast }) {
  const { views: v, daily, screens: rows } = outlook;
  if (v.expected <= 0 && !rows.length) return null;
  const top = Math.max(...daily.map((d) => d.views), 1);
  return <div className="space-y-3 rounded-lg border border-border p-3 text-[14px]" data-testid="view-forecast">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <div><div className="text-[13px] text-muted-foreground">{t('Estimated views')}</div>
        <div className="text-[22px] font-semibold tracking-[-.02em]" data-testid="forecast-expected">{views(v.expected)}</div></div>
      <div className="text-end text-[14px] text-muted-foreground max-sm:w-full max-sm:text-start" data-testid="forecast-range">{tf('Likely {low} to {high}', { low: views(v.low), high: views(v.high) })}{(outlook.cpmAllInAed ?? outlook.cpmAed) !== null ? <><br />{tf('{amount} per 1000 views, all in', { amount: aed((outlook.cpmAllInAed ?? outlook.cpmAed)!, outlook.currency) })}</> : null}</div>
    </div>
    <details className="group text-[14px]" data-testid="forecast-details">
    <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">{t('See how this is worked out')}</summary>
    <div className="space-y-3 pt-1">
    <p className="text-[13px] text-muted-foreground" data-testid="forecast-estimate-note">{t('Estimates, not measured. ORKIVA does not count the people who see a screen: these figures come from the type of venue and its usual busy hours, or from the owner.')}</p>
    {v.ifNoMoreBook > v.expected && <p className="text-[13px] text-emerald-600 dark:text-emerald-400" data-testid="forecast-upside">{tf('Up to {n} if no other brand books the free slots.', { n: views(v.ifNoMoreBook) })}</p>}
    {daily.length > 1 && <div>
      <div className="flex h-16 items-end gap-[2px]" role="img" aria-label={t('Expected views each day')} data-testid="forecast-days">
        {daily.map((d) => <div key={d.date} title={tf('Views on {day}: {n}', { day: shortDay(d.date), n: views(d.views) })} className={`min-w-[3px] flex-1 rounded-t-sm ${d.weekend ? 'bg-primary' : 'bg-primary/45'}`} style={{ height: `${Math.max(4, (d.views / top) * 100)}%` }} />)}
      </div>
      <div className="mt-1 flex justify-between text-[12px] text-muted-foreground"><span>{shortDay(daily[0].date)}</span><span>{t('Darker bars are weekends')}</span><span>{shortDay(daily[daily.length - 1].date)}</span></div>
    </div>}
    {outlook.busiestHours && <p className="text-[13px] text-muted-foreground" data-testid="forecast-busiest">{t('Usually busiest hours on your screens (estimate):')} <b className="text-foreground">{`${outlook.busiestHours.start}–${outlook.busiestHours.end}`}</b>, {t('screen local time.')}</p>}
    <ul className="divide-y divide-border" data-testid="forecast-screens">
      {rows.map((row) => <li key={row.id} className="py-2 first:pt-0">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2"><span className="font-semibold">{placeName(row.name, row.nameAr)}<span className="font-normal text-muted-foreground">{listSep()}{placeName(row.area, row.areaAr)}</span></span><span className="shrink-0 text-[14px]">{tf('{n} views a day', { n: views(row.viewsPerDay) })}</span></div>
        <div className="mt-1 flex items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: pct(row.share) }} /></div><span className="shrink-0 whitespace-nowrap text-end text-[12px] text-muted-foreground" data-testid={`forecast-share-${row.id}`}>{tf('{pct} of screen time', { pct: pct(row.share) })}</span></div>
        <div className="mt-1 text-[12px] text-muted-foreground">{row.format === 'printed' ? t('Your poster is the only ad on this board.') : <>{row.playsPerDay !== null ? tf('About {n} plays a day', { n: row.playsPerDay.toLocaleString() }) : t('Plays in rotation')}. {row.otherAds === 0 ? tf('The screen takes turns between {slots} ads, and no other brand has booked these dates yet.', { slots: row.slots }) : row.otherAds === 1 ? tf('The screen takes turns between {slots} ads, and 1 other brand has booked these dates.', { slots: row.slots }) : tf('The screen takes turns between {slots} ads, and {n} other brands have booked these dates.', { slots: row.slots, n: row.otherAds })}</>} {tf('Views: {source}.', { source: t(sourceText[row.source]) })}</div>
      </li>)}
    </ul>
    {outlook.carbon.kWh > 0 && <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-muted/60 px-3 py-2" data-testid="forecast-carbon">
      <span><span className="text-muted-foreground">{t('Estimated footprint:')} </span><b>{kg(outlook.carbon.kgCo2e)} CO₂e</b><span className="text-muted-foreground"> {tf('from {kwh} of power', { kwh: kwh(outlook.carbon.kWh) })}</span></span>
      {outlook.carbon.gramsPerThousandViews !== null && <span className="text-[13px] text-muted-foreground">{tf('{amount} per 1000 views', { amount: grams(outlook.carbon.gramsPerThousandViews) })}</span>}
      <span className="w-full text-[13px] text-muted-foreground">{tf("Your share of the screens' power, at {rate} kg CO₂e per kWh", { rate: outlook.carbon.gridKgPerKwh })}{outlook.carbon.gridSource === 'default' ? `${listSep()}${t('the approximate grid average')}` : ''}.</span>
    </div>}
    {outlook.notes.length > 0 && <ul className="space-y-1 text-[13px] text-muted-foreground">{outlook.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
    </div>
    </details>
  </div>;
}

function AdCheckPanel({ check, checking, onRemove }: { check: AdCheck | null; checking: boolean; onRemove: (ids: string[]) => void }) {
  if (!check) return checking ? <div className="flex items-center gap-2 rounded-lg border border-border p-3 text-[14px] text-muted-foreground" data-testid="ad-check-loading"><Loader2 size={14} className="animate-spin" /> {t('Checking your ad against each screen…')}</div> : null;
  // Something that can't run on any screen here: removing screens wouldn't help, so only the message and the way out show.
  if (check.banned) return <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-[14px]" role="alert" data-testid="ad-check-banned">
    <div className="flex items-start gap-2"><XCircle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden /><p className="min-w-0 font-semibold">{check.banned.message}</p></div>
    <GetHelpLink topic="approval" label="Think this is a mistake? Ask support" />
  </div>;
  const blocked = check.blockedScreens;
  const others = check.findings.filter((finding) => finding.level !== 'blocked');
  const tone = blocked.length ? 'border-destructive/30 bg-destructive/5' : others.some((f) => f.level === 'fix') ? 'border-amber-500/30 bg-amber-500/5' : 'border-emerald-500/30 bg-emerald-500/5';
  return <div className={`space-y-3 rounded-lg border p-3 text-[14px] ${tone}`} data-testid="ad-check">
    <div className="flex items-start gap-2">
      {blocked.length ? <XCircle size={16} className="mt-0.5 shrink-0 text-destructive" /> : others.some((f) => f.level === 'fix') ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />}
      <div className="min-w-0"><div className="font-semibold" data-testid="ad-check-summary">{check.summary}</div>
        <p className="text-[14px] text-muted-foreground">{t("Checked on ORKIVA's own servers against each screen owner's rules, the screen's shape and slot length.")}{check.media?.width ? ` ${tf('Your file: {size}.', { size: `${check.media.width}×${check.media.height}${check.media.seconds ? `, ${tf('{n} sec', { n: check.media.seconds })}` : ''}` })}` : ''}</p></div>
    </div>
    {blocked.length > 0 && <div className="space-y-2" data-testid="ad-check-blocked">
      <ul className="space-y-1 text-[14px]">{blocked.map((screen) => <li key={screen.id}><b className="font-semibold">{placeName(screen.name)}</b>: {screen.reasons.join('; ')}.</li>)}</ul>
      <button type="button" className={quiet} onClick={() => onRemove(blocked.map((screen) => screen.id))} data-testid="button-remove-blocked">{blocked.length === 1 ? t('Remove this screen') : tf('Remove these {n} screens', { n: blocked.length })}</button>
    </div>}
    <FitList findings={others} testId="ad-check-findings" flat />
  </div>;
}

// ------------------------------------------------------------------ government: approvals queue

type FileState = 'ready' | 'failed';
/**
 * The ad's own file, as the screen will play it. It reports whether it can really be seen, because nobody may
 * approve an ad they haven't been shown, and offers another try when it didn't load.
 */
function Preview({ creativeId, mime, small, onState }: { creativeId: string; mime: string; small?: boolean; onState?: (id: string, state: FileState | null) => void }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let made = ''; let live = true;
    setUrl(''); setFailed(false); onState?.(creativeId, null);
    creativeBlobUrl(creativeId).then((next) => { made = next; if (live) setUrl(next); else URL.revokeObjectURL(next); }).catch(() => { if (live) { setFailed(true); onState?.(creativeId, 'failed'); } });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [creativeId, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = () => onState?.(creativeId, 'ready');
  const broken = () => { setFailed(true); onState?.(creativeId, 'failed'); };
  if (failed) return <div role="alert" className={`flex ${small ? 'min-h-24' : 'min-h-40'} flex-col items-center justify-center gap-2 rounded-lg bg-destructive/10 p-3 text-center text-[13px] text-destructive`} data-testid={`file-failed-${creativeId}`}>
    {t("The file didn't load.")}
    <button type="button" className="min-h-[44px] rounded-lg border border-destructive/40 px-3 text-[14px] font-semibold" onClick={() => setTries(tries + 1)}>{t('Try again')}</button>
  </div>;
  if (!url) return <div className={`flex ${small ? 'h-24' : 'h-40'} items-center justify-center rounded-lg bg-muted text-[13px] text-muted-foreground`}>{t('Loading the file…')}</div>;
  if (mime.startsWith('video/')) return <video src={url} controls muted onLoadedData={ready} onError={broken} className={small ? 'h-24 w-full rounded-md bg-black object-contain' : 'max-h-56 w-full rounded-lg bg-black object-contain'} />;
  return <img src={url} alt="" onLoad={ready} onError={broken} className={small ? 'h-24 w-full rounded-md bg-black object-contain' : 'max-h-56 w-full rounded-lg bg-black object-contain'} />;
}

/** Says who reviews, and whether this page is read-only for the person looking. */
function ReviewerNotice({ testId, what }: { testId: string; what: 'ads' | 'messages' }) {
  const { mode, canAct, team } = useReviewRights();
  if (!team && mode === 'government') return null;
  const text = mode === 'orkiva'
    ? (canAct ? t('ORKIVA Verification is on. You review ads, permits and emergency messages for every country.') : t('ORKIVA Verification is on. ORKIVA administrators and compliance staff review here.'))
    : what === 'ads' ? t('Read only. The government reviewer approves or refuses ads and checks permits.') : t('Read only. The government reviewer sends and ends emergency messages.');
  return <div className="rounded-lg border border-border bg-muted/50 p-3 text-[14px] text-muted-foreground" data-testid={testId}>{text}</div>;
}

export function ApprovalsQueuePage() {
  const { mode, canAct } = useReviewRights();
  const [tab, setTab] = useState<'waiting' | 'approved,refused,changes'>('waiting');
  const queue = useLoad(() => listSubmissions(tab).then((r) => r.submissions), [tab], { clear: true });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  // Which files are really on the reviewer's screen: Approve stays off until every one of an ad's files is.
  const [files, setFiles] = useState<Record<string, FileState | null>>({});
  const onFile = useCallback((id: string, state: FileState | null) => setFiles((now) => (now[id] === state ? now : { ...now, [id]: state })), []);
  const filesOf = (s: Stored<Submission>) => [s.data.creativeId, ...(s.data.versions ?? []).map((v) => v.creativeId)];
  // A refusal or a request for changes needs a note for the brand: asked for beside the field, before anything is sent.
  const [needNote, setNeedNote] = useState('');
  const [needFor, setNeedFor] = useState<'refuse' | 'changes'>('refuse');
  // After a decision: what was done, and the next ad comes into view so the reviewer doesn't go back to the list.
  const [done, setDone] = useState('');
  const [lastApproved, setLastApproved] = useState(false);
  // Refusing sends the ad back to the brand, so it asks once more before it goes.
  const [confirmRefuse, setConfirmRefuse] = useState('');
  // Ten at a time: each ad is a full card, so a long queue would run for many screens on a phone.
  const [limit, setLimit] = useState(10);
  useEffect(() => setLimit(10), [tab]);
  const act = async (id: string, decision: 'approve' | 'refuse' | 'changes') => {
    if (decision !== 'approve' && (notes[id] ?? '').trim().length < 5) { setNeedNote(id); setNeedFor(decision); return; }
    if (decision === 'refuse' && confirmRefuse !== id) { setNeedNote(''); setConfirmRefuse(id); return; }
    setNeedNote(''); setConfirmRefuse(''); setDone('');
    setBusy(id);
    const rows = queue.data ?? [];
    const next = rows[rows.findIndex((row) => row.id === id) + 1]?.id;
    try {
      await decide(id, decision, notes[id] ?? '');
      setLastApproved(decision === 'approve');
      const left = rows.length - 1;
      setDone(`${decision === 'approve' ? t('Approved.') : decision === 'changes' ? t('Changes asked. The brand gets your note.') : t('Refused.')} ${left === 0 ? t('Nothing else is waiting.') : counted(left, { one: '1 ad left.', two: '2 ads left.', few: '{n} ads left, 3 to 10', many: '{n} ads left.' })}`);
      await queue.refresh();
      // The next ad comes into view, with its first button ready for the keyboard.
      window.requestAnimationFrame(() => {
        const card = next ? document.querySelector<HTMLElement>(`[data-testid="submission-${next}"]`) : null;
        card?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        card?.querySelector<HTMLElement>('[data-testid^="approve-"]')?.focus({ preventScroll: true });
      });
    } catch (problem) { queue.setError(problem instanceof Error ? problem.message : t('That did not work')); } finally { setBusy(''); }
  };
  return <Page testId="approvals-queue" title={mode === 'orkiva' ? t('Ads to verify') : t('Ads to approve')} intro={isReviewOff(queue.error) ? undefined : canAct ? t('The words were checked automatically. Look at each picture yourself, then approve or refuse with a reason.') : t('The words were checked automatically. The reviewer looks at each picture.')}>
    <ReviewerNotice testId="approvals-reviewer-notice" what="ads" />
    {isReviewOff(queue.error) ? <ReviewOffNotice /> : <>
    <PermitsToCheck />
    <div className="flex flex-wrap gap-2">
      <button className={tab === 'waiting' ? primary : quiet} onClick={() => setTab('waiting')}>{t('Waiting')}</button>
      <button className={tab !== 'waiting' ? primary : quiet} onClick={() => { setTab('approved,refused,changes'); setDone(''); }}>{t('Decided')}</button>
      {queue.data && queue.data.length > 0 && <span className="self-center text-[14px] text-muted-foreground" data-testid="queue-count">{tab === 'waiting' ? (queue.data.length === 1 ? t('1 ad waiting') : tf('{n} ads waiting', { n: queue.data.length })) : (queue.data.length === 1 ? t('1 decision') : tf('{n} decisions', { n: queue.data.length }))}</span>}
    </div>
    {/* Stays in view while the next ad comes up, so the reviewer sees that the last decision went through. */}
    {done && <div className="sticky top-[calc(60px+env(safe-area-inset-top))] z-20 space-y-2 rounded-xl border border-border bg-background p-2 shadow-sm">
      {done && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-[14px] font-medium text-emerald-800 dark:text-emerald-300" role="status" data-testid="queue-done">{done}</p>}
      {done && lastApproved && <DemoNextStep role="advertiser" text={t('Next in this demo: pay the bill as the advertiser, so the ad can play.')} action={t('Open the advertiser')} />}
    </div>}
    <Problem text={queue.error} onRetry={queue.refresh} />
    {!queue.data ? (queue.error ? null : <Loading />) : queue.data.length === 0 ? <div className={card}><p className="text-[13px] text-muted-foreground">{tab === 'waiting' ? t('Nothing is waiting. New ads appear here as brands send them.') : t('No decisions yet.')}</p></div> : queue.data.slice(0, limit).map((s) => <section key={s.id} className={`${card} ${isSandboxBuild ? 'scroll-mt-64 sm:scroll-mt-48' : 'scroll-mt-32'} grid gap-4 md:grid-cols-[260px_1fr]`} data-testid={`submission-${s.id}`}>
      <Preview creativeId={s.data.creativeId} mime={s.data.mime} onState={onFile} />
      <div className="space-y-2.5 text-[14px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-[17px] font-semibold tracking-[-.02em]" data-no-translate>{s.data.title}</h2><span className="text-muted-foreground">{tf('sent by {org}', { org: s.data.submittedBy.organization })} · {when(s.createdAt)}</span></div>
        {s.data.fixOf && <WhatChanged fix={s.data.fixOf} after={{ creativeId: s.data.creativeId, mime: s.data.mime }} preview={(id, mime) => <Preview creativeId={id} mime={mime} />} />}
        <div className="text-muted-foreground">{t(countryName(s.data.country))} · {s.data.screens.length === 1 ? t('1 screen') : tf('{n} screens', { n: s.data.screens.length })} · {tf('from {from} to {to}', { from: when(s.data.validFrom), to: when(s.data.validTo) })}{s.data.dailyHours ? ` · ${tf('{start} to {end} daily', { start: s.data.dailyHours.start, end: s.data.dailyHours.end })}` : ''}</div>
        {(s.data.places?.length ?? 0) > 0 && <div data-testid={`places-${s.id}`}><span className="text-muted-foreground">{t('Where it shows:')} </span>{s.data.places!.map((p) => placeLine([p.name, p.nameAr], [p.area, p.areaAr], [p.venue, p.venueAr])).join(' | ')}{s.data.screens.length > s.data.places!.length ? ` ${tf('and {n} more', { n: s.data.screens.length - s.data.places!.length })}` : ''}</div>}
        {s.data.copy && <div>{t('Words on the ad')}: <AdWordsShown text={s.data.copy} /></div>}
        {s.data.moment && <div data-testid={`moment-${s.id}`}><b>{t('Moment:')}</b> {momentSentence(s.data.moment.description)}</div>}
        {aimedAtMinors(s.data.targetAge) && <div className="font-semibold text-amber-700 dark:text-amber-400" data-testid={`minors-${s.id}`}>{t('Aimed at under-18s')} <span className="font-normal">({tf('ages {ages}', { ages: ageWords(s.data.targetAge!.min, s.data.targetAge!.max) })})</span></div>}
        {(s.data.adPermit || s.data.check.findings.some((f) => f.permit)) && <div data-testid={`ad-permit-${s.id}`}><b>{t('Ad permit:')}</b> {s.data.adPermit ? <bdi>{s.data.adPermit}</bdi> : <span className="text-amber-700 dark:text-amber-400">{t('No ad permit given')}</span>}</div>}
        {s.data.liveLine && <div data-testid={`live-line-${s.id}`}><b>{tf('Live text ({position}):', { position: t(s.data.liveLine.position) })}</b> “{s.data.liveLine.template}”</div>}
        {s.data.landingUrl && <div data-testid={`landing-${s.id}`}><b>{t('Website behind the QR codes')}:</b> <span className="break-all">{s.data.landingUrl}</span>{s.data.qrOnScreen ? ` · ${t('shown in the corner of digital screens')}` : ''}<div className="text-[13px] text-muted-foreground">{t('Approving the ad also approves this page. The codes stop working if the ad is cancelled or pulled.')}</div></div>}
        <div className={`font-semibold ${verdictTone[s.data.check.verdict]}`}>{tf('Content check: {verdict}', { verdict: t(verdictText[s.data.check.verdict]) })}</div>
        <p className="text-muted-foreground">{s.data.check.summary}</p>
        {/* Nothing but a model reads a picture, and never a video: say so, so nobody takes the word check for more than it is. */}
        {(s.data.check.ai.mode === 'rules' || !s.data.mime.startsWith('image/')) && <p className="font-semibold" data-testid={`picture-not-read-${s.id}`}>{s.data.mime.startsWith('video/') ? t('Video not read automatically: watch it yourself.') : t('Picture not read automatically: look at it yourself.')}</p>}
        {s.data.check.findings.length > 0 && <ul className="space-y-1">{s.data.check.findings.slice(0, 5).map((f) => <li key={f.ruleId + f.detail} className="flex gap-2"><AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-500" /><span><b>{f.title}.</b> {f.detail}</span></li>)}</ul>}
        {/* Sections of the card are divided by a line, not boxed again inside the card. */}
        {(s.data.versions ?? []).length > 0 && <div className="border-t border-border pt-3" data-testid={`versions-${s.id}`}>
          <div className="font-semibold">{tf('Resized versions ({n})', { n: s.data.versions!.length })}</div>
          <p className="text-[13px] text-muted-foreground">{t('The same ad, reshaped for some screens. Approving approves each version, and each screen plays only its own.')}</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{s.data.versions!.map((v) => <div key={v.creativeId} className="space-y-1 text-[12px]">
            <Preview creativeId={v.creativeId} mime={v.mime} small onState={onFile} />
            <div>{v.width}×{v.height}, {v.fit === 'crop' ? t('cropped') : t('fitted')} · {v.screens.length === 1 ? t('1 screen') : tf('{n} screens', { n: v.screens.length })}</div>
          </div>)}</div>
        </div>}
        {(s.data.check.fit ?? []).length > 0 && <details className="border-t border-border" data-testid={`fit-${s.id}`}>
          <summary className="cursor-pointer py-3 font-semibold sm:py-0">{tf('How it fits the screens ({n})', { n: s.data.check.fit!.length })}</summary>
          <div className="mt-2"><FitList findings={s.data.check.fit!} /></div>
        </details>}
        <div className="text-[12px] text-muted-foreground">{t(aiLabel(s.data.check.ai))}</div>
        {s.status === 'waiting' ? !canAct ? <div className="text-[13px] text-muted-foreground" data-testid={`waiting-read-only-${s.id}`}>{t('Waiting for review')}</div> : <div className="flex flex-wrap items-center gap-2 pt-1">
          {/* The guidance is a visible label above the field, so it never gets cut off on a phone. */}
          <label className="block min-w-0 basis-full" htmlFor={`review-note-${s.id}`}>
            <span className={label}>{t('Note for the brand (needed to ask for changes or refuse)')}</span>
            <input id={`review-note-${s.id}`} className={field} value={notes[s.id] ?? ''} onChange={(e) => { setNotes({ ...notes, [s.id]: e.target.value }); if (needNote === s.id) setNeedNote(''); }} maxLength={400} aria-invalid={needNote === s.id || undefined} autoFocus={needNote === s.id} key={needNote === s.id ? 'note-needed' : 'note'} data-testid={`review-note-${s.id}`} />
          </label>
          {needNote === s.id && <p className="basis-full text-[13px] font-semibold text-destructive" role="alert" data-testid={`refuse-needs-note-${s.id}`}>{needFor === 'changes' ? t('Say what to change, so the brand can fix it') : t('Say why the ad is refused, so the brand can fix it')}</p>}
          {confirmRefuse === s.id ? <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3" role="alertdialog" aria-label={t('Refuse this ad?')} data-testid={`refuse-confirm-${s.id}`}>
            <span className="basis-full text-[14px]">{t('Refuse this ad? The brand gets your note and can send a fixed version.')}</span>
            <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy === s.id} onClick={() => void act(s.id, 'refuse')} data-testid={`refuse-yes-${s.id}`}><XCircle size={14} aria-hidden /> {t('Refuse the ad')}</button>
            <button className={quiet} onClick={() => setConfirmRefuse('')}>{t('Cancel')}</button>
          </div> : <>
          <button className={`${primary} basis-full sm:basis-auto`} disabled={busy === s.id || filesOf(s).some((id) => files[id] !== 'ready')} aria-describedby={`approve-why-${s.id}`} onClick={() => void act(s.id, 'approve')} data-testid={`approve-${s.id}`}><CheckCircle2 size={14} aria-hidden /> {t('Approve')}</button>
          {(s.data.changeRounds ?? []).length < 3 && <button className={`${quiet} flex-1 sm:flex-none`} disabled={busy === s.id} onClick={() => void act(s.id, 'changes')} data-testid={`changes-${s.id}`}><PencilLine size={14} aria-hidden /> {t('Ask for changes')}</button>}
          <button className={`${button} flex-1 border border-destructive/50 bg-card text-destructive hover:bg-destructive/10 sm:flex-none`} disabled={busy === s.id} onClick={() => void act(s.id, 'refuse')} data-testid={`refuse-${s.id}`}><XCircle size={14} aria-hidden /> {t('Refuse')}</button>
          {filesOf(s).some((id) => files[id] !== 'ready') && <p id={`approve-why-${s.id}`} className="basis-full text-[14px] font-medium text-amber-700 dark:text-amber-400" data-testid={`approve-why-${s.id}`}>{filesOf(s).some((id) => files[id] === 'failed') ? t("You can approve once the ad's file shows. Press Try again on the file.") : t("You can approve once the ad's file shows.")}</p>}
          <p className="basis-full text-[13px] text-muted-foreground">{t('Asking for changes keeps the booking and dates, and the fixed ad comes back here.')}</p>
          </>}
        </div> : s.status === 'changes' ? <div className="font-semibold" data-testid={`changes-asked-${s.id}`}>{tf('Changes asked by {name} on {date}', { name: s.data.changesAsked?.name ?? '', date: when(s.data.changesAsked?.at ?? null) })}: <bdi className="font-normal">{s.data.changesAsked?.note}</bdi> <span className="font-normal text-muted-foreground">{t('Waiting for the brand to send the changed ad.')}</span></div>
        : <div className="font-semibold">{s.status === 'approved' ? tf('Approved by {name} on {date}', { name: s.data.decision?.name ?? '', date: when(s.data.decision?.at ?? null) }) : tf('Refused by {name} on {date}', { name: s.data.decision?.name ?? '', date: when(s.data.decision?.at ?? null) })}{s.data.decision?.note ? `: ${s.data.decision.note}` : ''}</div>}
      </div>
    </section>)}
    {queue.data && queue.data.length > limit && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setLimit(limit + 10)} data-testid="button-queue-more">{tf('Show 10 more ({n} left)', { n: queue.data.length - limit })}</button>}
    </>}
  </Page>;
}

/** Owners' screen permits waiting for a government check. A screen can't be booked until its permit is accepted. */
const checkTone = (ok: boolean | null) => (ok === true ? 'text-emerald-600' : ok === false ? 'text-destructive' : 'text-amber-600');

/** False on phones whose browser has no PDF viewer of its own, where the box would stay empty. */
const canShowPdf = () => (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled !== false && !/Android|iPhone|iPad/i.test(navigator.userAgent);

/** The permit document, shown inside the portal. It's fetched with the reviewer's own session and never leaves the page. */
function PermitViewer({ screenId, name, onClose, onSeen }: { screenId: string; name: string; onClose: () => void; /** The document is really on the page. */ onSeen: () => void }) {
  const [file, setFile] = useState<{ url: string; mime: string } | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let url = '';
    setError(''); setFile(null);
    openPermitFile(screenId).then((f) => { url = f.url; setFile(f); }, (problem) => setError(problem instanceof Error ? problem.message : t('The file could not be opened')));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [screenId, tries]);
  return <div className="mt-3 overflow-hidden rounded-lg border border-border" data-testid={`permit-viewer-${screenId}`}>
    <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2 text-[13px]">
      <span className="truncate font-medium">{name}</span>
      <span className="flex shrink-0 items-center gap-3">
        {file ? <a href={file.url} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-foreground">{t('Open in a new tab')}</a> : null}
        <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onClose}>{t('Close')}</button>
      </span>
    </div>
    {error ? <div className="p-3"><Problem text={t(error)} onRetry={() => setTries(tries + 1)} /></div>
      : !file ? <div className="grid h-40 place-items-center text-muted-foreground"><Loader2 className="animate-spin" size={18} /></div>
      : file.mime === 'application/pdf' ? (canShowPdf() ? <iframe title={tf('Permit document {name}', { name })} src={file.url} onLoad={onSeen} className="h-[420px] w-full bg-white" />
        : <div className="p-4 text-center"><p className="mb-3 text-[14px] text-muted-foreground">{t('This phone opens the document in its own page.')}</p><a href={file.url} target="_blank" rel="noreferrer" onClick={onSeen} className={primary}>{t('Open the document')}</a></div>)
      : <img src={file.url} alt={tf('Permit document {name}', { name })} onLoad={onSeen} onError={() => setError('The file could not be opened')} className="max-h-[420px] w-full bg-white object-contain" />}
  </div>;
}

/** What the automatic permit checks found: problems and things to check by eye are counted apart, so the line agrees with the list below it. */
function PermitFlags({ checks }: { checks: PermitToCheck['checks'] }) {
  const problems = checks.filter((c) => c.ok === false).length;
  const look = checks.filter((c) => c.ok === null).length;
  if (!problems && !look) return <span className="text-[13px] text-emerald-600">{t('Automatic checks found nothing wrong')}</span>;
  const parts = [
    problems ? (problems === 1 ? t('1 problem') : tf('{n} problems', { n: problems })) : '',
    look ? (look === 1 ? t('1 thing to check') : tf('{n} things to check', { n: look })) : '',
  ].filter(Boolean);
  return <span className={`text-[13px] font-medium ${problems ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'}`}>{parts.join(siteLang() === 'ar' ? '، ' : ', ')}</span>;
}

function PermitsToCheck() {
  // The government reviewer, or ORKIVA's administrators and compliance staff while ORKIVA Verification is on.
  const { canAct: reviewer } = useReviewRights();
  const permits = useLoad(() => (reviewer ? getPermitsToCheck().then((r) => r.permits) : Promise.resolve([] as PermitToCheck[])), [reviewer]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState('');
  const [needNote, setNeedNote] = useState('');
  const [confirmRefuse, setConfirmRefuse] = useState('');
  // Documents that were really shown here. A permit with a document can be accepted only after it was.
  const [seen, setSeen] = useState<Record<string, true>>({});
  // Reached from "Permits waiting" on Live view (#permits): bring the list into view once it has loaded.
  const hasPermits = Boolean(permits.data?.length);
  useEffect(() => {
    if (hasPermits && window.location.hash === '#permits') document.getElementById('permits')?.scrollIntoView({ block: 'start' });
  }, [hasPermits]);
  if (!reviewer || !permits.data || permits.data.length === 0) return permits.error ? <Problem text={permits.error} onRetry={permits.refresh} /> : null;
  const act = async (id: string, decision: 'accept' | 'refuse') => {
    // A refusal tells the owner why, and asks once more before it goes.
    if (decision === 'refuse' && !(notes[id] ?? '').trim()) { setNeedNote(id); return; }
    if (decision === 'refuse' && confirmRefuse !== id) { setNeedNote(''); setConfirmRefuse(id); return; }
    setNeedNote(''); setConfirmRefuse('');
    setBusy(id);
    try { await reviewPermit(id, decision, notes[id] ?? ''); setOpen(''); await permits.refresh(); } catch (problem) { permits.setError(problem instanceof Error ? problem.message : t('That did not work')); } finally { setBusy(''); }
  };
  return <section className={`${card} scroll-mt-24`} id="permits" data-testid="permits-to-check">
    <h2 className="text-[17px] font-semibold tracking-[-.02em]">{tf('Permits to check ({n})', { n: permits.data.length })}</h2>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Open each document here. Automatic checks point things out; you decide, and the owner gets an email.')}</p>
    <div className="mt-3 space-y-3">
      {permits.data.map((p) => <div key={p.id} className="rounded-lg border border-border p-3 text-[14px]" data-testid={`permit-${p.id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <b className="text-[14px]">{placeName(p.name, p.nameAr)}</b>
          <span className="text-muted-foreground">{p.ownerOrganizationName} · {placeName(p.area, p.areaAr)} <span className="ms-1 inline-block whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[12px] font-medium text-foreground">{t(p.countryName)}</span></span>
        </div>
        <div className="mt-1">{p.renewal && <span className="me-2 rounded-full bg-primary/10 px-2 py-0.5 text-[12px] font-semibold text-primary" data-testid={`permit-renewal-tag-${p.id}`}>{t('Renewal')}</span>}{t('Permit')} <b>{p.permitRef}</b>, {tf('valid until {date}', { date: permitDay(p.permitExpiresOn) })}{p.renewal && p.acceptedUntil ? <span className="text-muted-foreground"> · {tf('the current permit runs to {date}, so bookings continue until then', { date: permitDay(p.acceptedUntil) })}</span> : null}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {p.file
            ? <button type="button" className={quiet} onClick={() => setOpen(open === p.id ? '' : p.id)} data-testid={`permit-open-${p.id}`}>{open === p.id ? t('Hide permit') : t('Open permit')}</button>
            : <span className="text-amber-600">{t('No document attached')}</span>}
          <PermitFlags checks={p.checks} />
        </div>
        {open === p.id && p.file && <PermitViewer screenId={p.id} name={p.file.name} onClose={() => setOpen('')} onSeen={() => setSeen((now) => ({ ...now, [p.id]: true }))} />}
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2" data-testid={`permit-checks-${p.id}`}>
          {p.checks.map((c) => <li key={c.id} className="flex gap-2">
            {c.ok === true ? <CheckCircle2 size={15} className={`mt-0.5 shrink-0 ${checkTone(c.ok)}`} /> : c.ok === false ? <XCircle size={15} className={`mt-0.5 shrink-0 ${checkTone(c.ok)}`} /> : <AlertTriangle size={15} className={`mt-0.5 shrink-0 ${checkTone(c.ok)}`} />}
            <span><span className="font-medium">{c.title}</span><span className="block text-[13px] text-muted-foreground">{c.detail}</span></span>
          </li>)}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input aria-label={t('Note for the owner (needed to refuse)')} className={`${field} basis-full sm:basis-auto sm:min-w-[220px] sm:flex-1`} placeholder={t('Note for the owner (needed to refuse)')} value={notes[p.id] ?? ''} onChange={(e) => { setNotes({ ...notes, [p.id]: e.target.value }); if (needNote === p.id) setNeedNote(''); }} maxLength={400} aria-invalid={needNote === p.id || undefined} data-testid={`permit-note-${p.id}`} />
          {needNote === p.id && <p className="basis-full text-[13px] font-semibold text-destructive" role="alert">{t('Say why the permit is refused, so the owner can fix it')}</p>}
          {confirmRefuse === p.id ? <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3" role="alertdialog" aria-label={t('Refuse this permit?')} data-testid={`permit-refuse-confirm-${p.id}`}>
            <span className="basis-full text-[14px]">{t('Refuse this permit? The owner gets your note, and brands still can\'t book the screen.')}</span>
            <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy === p.id} onClick={() => void act(p.id, 'refuse')} data-testid={`permit-refuse-yes-${p.id}`}><XCircle size={14} aria-hidden /> {t('Refuse the permit')}</button>
            <button className={quiet} onClick={() => setConfirmRefuse('')}>{t('Cancel')}</button>
          </div> : <>
          <button className={primary} disabled={busy === p.id || Boolean(p.file && !seen[p.id])} onClick={() => void act(p.id, 'accept')} data-testid={`permit-accept-${p.id}`}><CheckCircle2 size={14} aria-hidden /> {t('Accept')}</button>
          <button className={`${button} border border-destructive/50 bg-card text-destructive hover:bg-destructive/10`} disabled={busy === p.id} onClick={() => void act(p.id, 'refuse')} data-testid={`permit-refuse-${p.id}`}><XCircle size={14} aria-hidden /> {t('Refuse')}</button>
          {p.file && !seen[p.id] && <p className="basis-full text-[14px] font-medium text-amber-700 dark:text-amber-400" data-testid={`permit-why-${p.id}`}>{t('Open the permit document first. Then you can accept it.')}</p>}
          </>}
        </div>
      </div>)}
    </div>
  </section>;
}

// ------------------------------------------------------------------ government: emergency messages

const emptyAlert = { headline: '', message: '', headlineAr: '', messageAr: '', severity: 'emergency', minutes: 60 };
const forHowLong = (minutes: number) => (minutes < 60 ? tf('{n} minutes', { n: minutes }) : minutes === 1440 ? t('24 hours') : minutes === 60 ? t('1 hour') : tf('{n} hours', { n: minutes / 60 }));

export function EmergencyPage() {
  const uid = useId();
  const { canAct } = useReviewRights();
  const alerts = useLoad(() => listAlerts().then((r) => r.alerts));
  // Digital screens by area, permit or not: an emergency message reaches them all. A printed billboard can't show one.
  const places = useLoad(() => marketMap().then((r) => r.screens.filter((s) => s.details?.format !== 'printed')));
  const areas = useMemo(() => [...new Set((places.data ?? []).map((s) => s.area))].sort(), [places.data]);
  const [form, setForm] = useState(emptyAlert);
  // Where it shows is always picked: every screen, or some areas. Nothing is picked to begin with.
  const [where, setWhere] = useState<'' | 'every' | 'areas'>('');
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [ending, setEnding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const count = (places.data ?? []).filter((s) => where === 'every' || picked.includes(s.area)).length;
  const missing = [
    form.headline.trim() && form.message.trim() ? '' : t('the English headline and message'),
    form.headlineAr.trim() && form.messageAr.trim() ? '' : t('the Arabic headline and message'),
    where === 'every' || (where === 'areas' && picked.length) ? '' : t('where it shows'),
  ].filter(Boolean);
  const send = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const sent = await sendAlert({ ...form, everyScreen: where === 'every', areas: where === 'areas' ? picked : [] });
      const n = sent.data.claims.screens.length;
      const now = sent.data.reachedNow ?? 0;
      setDone(`${tf('Sent. It shows on {screens} until {time}.', { screens: screensCounted(n), time: when(sent.data.claims.validTo) })}${now < n ? ` ${tf('Connected right now: {n}. A screen that is offline shows it as soon as it reconnects.', { n: now })}` : ''}`);
      setForm(emptyAlert); setPicked([]); setWhere(''); setConfirm(false);
      await alerts.refresh();
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('The message could not be sent')); } finally { setBusy(false); }
  };
  const stop = async (id: string) => {
    setBusy(true); setDone('');
    try { await endAlert(id); setEnding(''); setDone(t('Ended. Screens that are connected go back to their ads now.')); await alerts.refresh(); }
    catch (problem) { alerts.setError(problem instanceof Error ? problem.message : t('Could not end it')); } finally { setBusy(false); }
  };
  const live = (alerts.data ?? []).filter((a) => a.status === 'live');

  // While ORKIVA Verification reviews this office's countries the server refuses the list; say why instead of a form that can't send.
  if (isReviewOff(alerts.error)) return <Page testId="emergency" title={t('Emergency messages')}><ReviewOffNotice /></Page>;
  return <Page testId="emergency" title={t('Emergency messages')} intro={t('Show a signed message on every screen, or chosen areas, in seconds.')}>
    <ReviewerNotice testId="emergency-reviewer-notice" what="messages" />
    {done && <p role="status" className="rounded-lg bg-emerald-500/10 px-4 py-3 text-[14px] font-medium text-emerald-800 dark:text-emerald-300" data-testid="alert-done">{done}</p>}
    {canAct && !confirm && <section className={`${card} space-y-4 border-destructive/30`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`${uid}-type`} className={label}>{t('Type')}</label><select id={`${uid}-type`} className={field} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}><option value="emergency">{t('Emergency (red)')}</option><option value="warning">{t('Warning (amber)')}</option><option value="information">{t('Information (blue)')}</option></select></div>
        <div><label htmlFor={`${uid}-show-for`} className={label}>{t('Show for')}</label><select id={`${uid}-show-for`} className={field} value={form.minutes} onChange={(e) => setForm({ ...form, minutes: Number(e.target.value) })}>{[15, 30, 60, 120, 240, 480, 1440].map((m) => <option key={m} value={m}>{forHowLong(m)}</option>)}</select></div>
        <div className="space-y-3">
          <div><label htmlFor={`${uid}-headline`} className={label}>{t('Headline in English (up to 80 characters)')}</label><input id={`${uid}-headline`} className={field} dir="ltr" lang="en" value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} maxLength={80} data-testid="input-alert-headline" /></div>
          <div><label htmlFor={`${uid}-message`} className={label}>{t('Message in English (up to 280)')}</label><textarea id={`${uid}-message`} className={field} dir="ltr" lang="en" rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} maxLength={280} data-testid="input-alert-message" /></div>
        </div>
        <div className="space-y-3">
          <div><label htmlFor={`${uid}-headline-ar`} className={label}>{t('Headline in Arabic (up to 80 characters)')}</label><input id={`${uid}-headline-ar`} className={field} dir="rtl" lang="ar" value={form.headlineAr} onChange={(e) => setForm({ ...form, headlineAr: e.target.value })} maxLength={80} data-testid="input-alert-headline-ar" /></div>
          <div><label htmlFor={`${uid}-message-ar`} className={label}>{t('Message in Arabic (up to 280)')}</label><textarea id={`${uid}-message-ar`} className={field} dir="rtl" lang="ar" rows={3} value={form.messageAr} onChange={(e) => setForm({ ...form, messageAr: e.target.value })} maxLength={280} data-testid="input-alert-message-ar" /></div>
        </div>
      </div>
      <fieldset>
        <legend className={label}>{t('Where it shows')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">{([['every', 'Every screen'], ['areas', 'Only some areas']] as const).map(([id, name]) => <label key={id} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-[14px] font-medium ${where === id ? 'border-destructive bg-destructive/10' : 'border-border'}`}>
          <input type="radio" name={`${uid}-where`} className="h-4 w-4" checked={where === id} onChange={() => setWhere(id)} data-testid={`alert-where-${id}`} /> {t(name)}</label>)}</div>
        {where === 'areas' && <div className="mt-3">
          {places.error ? <Problem text={`${t('The areas could not be loaded, so you can\'t pick one.')} ${t(places.error)}`} onRetry={places.refresh} /> : !places.data ? <Loading />
            : areas.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No digital screens are registered yet.')}</p>
              : <div className="flex flex-wrap gap-2">{areas.map((a) => <button key={a} type="button" aria-pressed={picked.includes(a)} onClick={() => setPicked(picked.includes(a) ? picked.filter((x) => x !== a) : [...picked, a])} className={`min-h-[44px] rounded-full border px-3.5 py-2 text-[14px] font-medium ${picked.includes(a) ? 'border-destructive bg-destructive/10 text-destructive' : 'border-border text-muted-foreground'}`}>{placeName(a)}</button>)}</div>}
        </div>}
      </fieldset>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button className={`${button} bg-destructive text-destructive-foreground`} disabled={missing.length > 0} onClick={() => { setError(''); setDone(''); setConfirm(true); }} data-testid="button-alert-review"><Siren size={14} aria-hidden /> {t('Review and send')}</button>
        {missing.length > 0 && <span className="text-[14px] text-muted-foreground">{tf('Still needed: {items}.', { items: missing.join(listSep()) })}</span>}
      </div>
    </section>}
    {canAct && confirm && <section className={`${card} space-y-4 border-destructive/50`} role="alertdialog" aria-label={t('Send this message?')} data-testid="alert-confirm">
      <h2 className="text-[17px] font-semibold tracking-[-.02em]">{t('Send this message?')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div dir="ltr" lang="en" className="rounded-lg bg-muted p-3 text-[14px]"><b className="block text-[16px]">{form.headline}</b>{form.message}</div>
        <div dir="rtl" lang="ar" className="rounded-lg bg-muted p-3 text-[14px]"><b className="block text-[16px]">{form.headlineAr}</b>{form.messageAr}</div>
      </div>
      <p className="text-[14px]">{tf('It covers the ads on {where} for {duration}.', { where: where === 'every' ? t('every screen') : tf('screens in {areas}', { areas: placeList(picked.map((area) => placeName(area))) }), duration: forHowLong(form.minutes) })}{places.data ? ` ${tf('Screens: {n}.', { n: count })}` : ''}</p>
      <Problem text={error} />
      <div className="flex flex-wrap gap-2">
        <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy} onClick={() => void send()} data-testid="button-alert-send">{busy ? <Loader2 size={14} className="animate-spin" /> : <Siren size={14} />} {t('Send now')}</button>
        <button className={quiet} disabled={busy} onClick={() => setConfirm(false)}>{t('Go back')}</button>
      </div>
    </section>}
    <section className={card}>
      <div className="text-[17px] font-semibold tracking-[-.02em]">{live.length ? tf('On screens now: {n}', { n: live.length }) : t('On screens now')}</div>
      {alerts.data && !live.length && <p className="mt-1 text-[14px] text-muted-foreground" data-testid="no-live-alert">{alerts.data.length ? t('No message is showing right now. Earlier messages are listed below.') : t('No message is showing, and none has been sent yet.')}</p>}
      <Problem text={alerts.error} onRetry={alerts.refresh} />
      {!alerts.data ? (alerts.error ? null : <Loading />) : <div className="mt-3 divide-y divide-border">{alerts.data.slice(0, 30).map((a: Stored<AlertRecord>) => <div key={a.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[14px]">
        <span className={`h-2 w-2 rounded-full ${a.status === 'live' ? 'animate-pulse bg-destructive' : 'bg-muted-foreground/40'}`} />
        <span className="min-w-0 flex-1"><b>{siteLang() === 'ar' && a.data.claims.headlineAr ? a.data.claims.headlineAr : a.data.claims.headline}</b> · {screensCounted(a.data.claims.screens.length)} · {a.data.claims.areas.length ? placeList(a.data.claims.areas.map((area) => placeName(area))) : t('all areas')}</span>
        <span className="text-muted-foreground">{a.status === 'live' ? tf('until {date}', { date: when(a.data.claims.validTo) }) : tf('ended {date}', { date: when(a.data.endedBy?.at ?? a.data.claims.validTo) })}</span>
        {a.status === 'live' && canAct && ending !== a.id && <button className={danger} onClick={() => setEnding(a.id)} data-testid={`alert-end-${a.id}`}>{t('End now')}</button>}
        {ending === a.id && <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3" role="alertdialog" aria-label={t('End this message?')} data-testid={`alert-end-confirm-${a.id}`}>
          <span className="basis-full">{t('End this message now? It comes off every screen it is on, and the ads carry on.')}</span>
          <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy} onClick={() => void stop(a.id)} data-testid={`alert-end-yes-${a.id}`}>{t('Yes, end it')}</button>
          <button className={quiet} disabled={busy} onClick={() => setEnding('')}>{t('Keep it on')}</button>
        </div>}
      </div>)}</div>}
    </section>
  </Page>;
}

// ------------------------------------------------------------------ government and team: reports

const amount = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });

export function AreaReportsPage() {
  const [days, setDays] = useState(30);
  const report = useLoad<GovernmentReport>(() => governmentReport(days), [days], { clear: true });
  const download = () => {
    if (!report.data) return;
    const rows = [['Area', 'Screens', 'Online', 'Permits valid', 'Ending in 30 days', 'Expired', 'Missing', 'Approved', 'Pulled', 'Plays', 'Plays without approval', 'Play hours', 'Emergency messages'],
      ...report.data.areas.map((r) => [r.area, r.screens, r.online, r.permits.valid, r.permits.expiringSoon, r.permits.expired, r.permits.missing, r.approvalsIssued, r.approvalsPulled, r.plays, r.violations, r.playHours, r.alerts])];
    const csv = csvText(rows);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `orkiva-report-${days}-days.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const totals = report.data?.totals;
  return <Page testId="area-reports" title={t('Reports')} intro={t('Screens, permits, approvals and plays by area.')}>
    {/* The period is picked from the group; the download is an action of its own, set apart from it. */}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('Period')}>{[7, 30, 90, 365].map((d) => <button key={d} className={days === d ? primary : quiet} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 365 ? t('Last year') : tf('Last {n} days', { n: d })}</button>)}</div>
      <button className={quiet} onClick={download} disabled={!report.data} data-testid="button-report-csv"><Download size={14} aria-hidden /> {t('Download CSV')}</button>
    </div>
    <Problem text={report.error} onRetry={report.refresh} />
    {!report.data || !totals ? (report.error ? null : <Loading />) : <>
      <Summary written={report.data} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat name={t('Screens')} value={tf('{online} of {total} online', { online: totals.online, total: totals.screens })} />
        <Stat name={t('Permits needing action')} value={totals.permitsExpired + totals.permitsMissing + totals.permitsExpiringSoon} tone={totals.permitsExpired + totals.permitsMissing ? 'bad' : totals.permitsExpiringSoon ? 'warn' : 'good'} />
        <Stat name={t('Ads approved / taken off')} value={`${totals.approvalsIssued} / ${totals.approvalsPulled}`} />
        <Stat name={t('Plays without approval')} value={totals.violations} tone={totals.violations ? 'bad' : 'good'} />
      </div>
      {(report.data.revenue ?? []).map((r) => <section key={r.country} className={card} data-testid={`government-revenue-${r.country}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-semibold tracking-[-.02em]">{tf('Revenue to government, {country}', { country: t(r.countryName) })}</h2>
          <span className="text-[13px] text-muted-foreground">{r.bookingsPaid === 1 ? t('1 paid booking in this period') : tf('{n} paid bookings in this period', { n: r.bookingsPaid })}</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat name={t('Government share')} value={`${r.currency} ${amount(r.governmentAed)}`} hint={tf('{pct}% of platform fees', { pct: r.governmentPercent })} tone="good" />
          <Stat name={t('VAT on these bookings')} value={`${r.currency} ${amount(r.vatAed)}`} hint={t('Collected on every invoice')} />
          <Stat name={t('Paid for screen time')} value={`${r.currency} ${amount(r.screenTimeAed)}`} hint={tf('Still owed: {amount}', { amount: `${r.currency} ${amount(r.dueAed)}` })} />
          <Stat name={t('To building owners')} value={`${r.currency} ${amount(r.toOwnersAed)}`} hint={tf('Owners keep {pct}% of each booking', { pct: r.ownersKeepPercent })} />
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">{t("Your share comes out of ORKIVA's fees, so brands and owners pay nothing extra for it. Each invoice keeps the share it was issued with.")}</p>
      </section>)}
      {report.data.fees && <div className={card}><span className="text-[14px] text-muted-foreground">{t('Approval fees in this period:')} </span><b>AED {report.data.fees.totalAed.toLocaleString()}</b> <span className="text-[13px] text-muted-foreground">{tf('(AED {n} per approval)', { n: report.data.fees.perApprovalAed })}</span></div>}
      <section className={`${card} overflow-x-auto`} data-testid="area-table">
        <table className="stack-table w-full min-w-[720px] text-start text-[14px] [&_th]:pe-3 [&_th]:text-start">
          <thead className="text-[13px] text-muted-foreground"><tr><th className="py-2">{t('Area')}</th><th>{t('Screens online')}</th><th>{t('Permits OK')}</th><th>{t('Ending soon')}</th><th>{t('No permit')}</th><th>{t('Approved')}</th><th>{t('Taken off')}</th><th>{t('Plays')}</th><th>{t('Without approval')}</th><th>{t('Hours played')}</th><th>{t('Alerts')}</th></tr></thead>
          <tbody className="divide-y divide-border">{report.data.areas.map((r) => <tr key={r.area}><td className="py-2 pe-3 font-semibold">{placeName(r.area)}</td><td data-label={t('Screens online')}>{tf('{online} of {total}', { online: r.online, total: r.screens })}</td><td data-label={t('Permits OK')}>{r.permits.valid}</td><td data-label={t('Ending soon')} data-empty={r.permits.expiringSoon ? undefined : 'true'} className={r.permits.expiringSoon ? 'text-amber-600' : ''}>{r.permits.expiringSoon}</td><td data-label={t('No permit')} className={r.permits.expired + r.permits.missing ? 'text-destructive' : ''}>{r.permits.expired + r.permits.missing}</td><td data-label={t('Approved')}>{r.approvalsIssued}</td><td data-label={t('Taken off')} data-empty={r.approvalsPulled ? undefined : 'true'}>{r.approvalsPulled}</td><td data-label={t('Plays')}>{r.plays}</td><td data-label={t('Without approval')} className={r.violations ? 'font-semibold text-destructive' : ''}>{r.violations}</td><td data-label={t('Hours played')} data-empty={r.playHours ? undefined : 'true'}>{r.playHours}</td><td data-label={t('Alerts')} data-empty={r.alerts ? undefined : 'true'}>{r.alerts}</td></tr>)}</tbody>
        </table>
      </section>
    </>}
  </Page>;
}

// ------------------------------------------------------------------ brands: results

const stateText = { running: 'Running', scheduled: 'Starts soon', finished: 'Finished', pulled: 'Taken off the screens', cancelled: 'Cancelled' } as const;

export function ResultsPage() {
  const [days, setDays] = useState(7);
  const results = useLoad<BrandResults>(() => brandResults(days), [days], { clear: true });
  const totals = results.data?.totals;
  return <Page testId="results" title={t('Results')} intro={t('Plays counted by the screens, not estimated.')}>
    {/* The period only matters once there is something to count. */}
    {totals?.ads !== 0 && <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap" role="group" aria-label={t('Period')}>{[7, 30, 90].map((d) => <button key={d} aria-pressed={days === d} className={`${days === d ? primary : quiet} px-1 sm:px-4`} onClick={() => setDays(d)}>{tf('Last {n} days', { n: d })}</button>)}</div>}
    <Problem text={results.error} onRetry={results.refresh} />
    {!results.data || !totals ? (results.error ? null : <Loading />) : <>
      {/* Before the first approved ad there is nothing to count: one clear next step instead of a row of zeros. */}
      {totals.ads > 0 && <Summary written={results.data} />}
      {totals.ads > 0 && <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
        <Stat name={t('Ads running')} value={tf('{running} of {ads} running', { running: totals.running, ads: totals.ads })} />
        <Stat name={t('Plays')} value={totals.plays.toLocaleString()} />
        <Stat name={t('Views (estimated)')} value={views(totals.views)} hint={totals.hours < 1 ? t('Under an hour on screen') : tf('{n} hours on screen', { n: Math.round(totals.hours) })} />
      </div>}
      {results.data.ads.length === 0 ? <div className={card} data-testid="results-empty"><p className="text-[15px] font-semibold">{t('No approved ads yet.')}</p><p className="mt-1 text-[14px] text-muted-foreground">{t('Once an ad is approved and starts playing, its plays and estimated views show here.')}</p><Link href="/send-ad" className={`${primary} mt-3`}><Send size={14} /> {t('Book screens')}</Link></div>
        : results.data.ads.map((ad) => <section key={ad.tid} className={card}>
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2"><h2 className="text-[17px] font-semibold tracking-[-.02em]">{ad.title}</h2><span className={`text-[14px] font-semibold ${ad.state === 'pulled' ? 'text-destructive' : ad.awaitingPayment ? 'text-amber-600' : ad.state === 'running' ? 'text-emerald-600' : 'text-muted-foreground'}`}>{ad.awaitingPayment ? t('Starts once paid') : ad.waitingForMoment ? t('Waiting for its moment') : t(stateText[ad.state])}</span></div>
          {/* Before the first play, one plain line instead of a row of zeros. */}
          <div className="mt-1 text-[14px] text-muted-foreground">{!ad.plays && !ad.lastPlayedAt ? (ad.awaitingPayment ? <>{t('Nothing has played yet. Plays start once the bill is paid.')} <Link href="/billing" className="font-semibold text-primary">{t('Open bills')}</Link></> : ad.waitingForMoment ? t('Nothing has played yet. It plays by itself when its moment comes.') : t('Nothing has played yet.')) : [
            ad.plays === 1 ? t('1 play') : tf('{n} plays', { n: ad.plays.toLocaleString() }),
            tf('about {views} views', { views: views(ad.views) }),
            ad.hours === 1 ? t('1 hour') : tf('{n} hours', { n: ad.hours }),
            ad.screensBooked === 1 ? tf('on {played} of 1 screen', { played: ad.screensPlayed }) : tf('on {played} of {booked} screens', { played: ad.screensPlayed, booked: ad.screensBooked }),
            ad.lastPlayedAt ? tf('last played {date}', { date: when(ad.lastPlayedAt) }) : t('not played yet'),
          ].join(' · ')}</div>
          {typeof ad.shareOfScreenTime === 'number' && <div className="mt-2 flex items-center gap-2 text-[13px]" data-testid={`share-of-time-${ad.tid}`}><div className="h-1.5 max-w-[220px] flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: pct(ad.shareOfScreenTime) }} /></div><span className="text-muted-foreground">{tf('{pct} of the play time on your screens', { pct: pct(ad.shareOfScreenTime) })}</span></div>}
          {ad.carbon && ad.carbon.kWh > 0 && <div className="mt-1 text-[13px] text-muted-foreground" data-testid={`carbon-${ad.tid}`}>{tf('Estimated footprint: {kg} CO₂e from {kwh}', { kg: kg(ad.carbon.kgCo2e), kwh: kwh(ad.carbon.kWh) })}{ad.carbon.gramsPerThousandViews !== null ? `, ${tf('{amount} per 1000 views', { amount: grams(ad.carbon.gramsPerThousandViews) })}` : ''}</div>}
          {ad.posters && <div className="mt-1 text-[14px] text-muted-foreground" data-testid={`posters-${ad.tid}`}>{tf('Printed billboards: {up} of {boards} up now · {days} poster-days so far, with photos under Your ads', { up: ad.posters.up, boards: ad.posters.boards, days: ad.posters.daysOnDisplay })}</div>}
          {ad.pullReason && <div className="mt-2 text-[14px] text-destructive">{tf('Reason: {reason}', { reason: ad.pullReason })}</div>}
          {ad.topScreens.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{ad.topScreens.map((s) => <span key={s.screenId} className="rounded-full bg-muted px-3 py-1 text-[13px]">{placeName(s.name, s.nameAr)}, {placeName(s.area, s.areaAr)}: {s.plays}</span>)}</div>}
        </section>)}
    </>}
  </Page>;
}

// ------------------------------------------------------------------ owners: suggested prices

function HourBars({ title, hours, currency }: { title: string; hours: HourPrice[]; currency: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const shown = hours.find((h) => h.hour === picked);
  const max = Math.max(...hours.map((h) => h.cpm), 1);
  const tone = { peak: 'bg-primary', normal: 'bg-primary/55', quiet: 'bg-primary/25' } as const;
  return <div>
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]"><span className="font-semibold">{title}</span><span className="text-muted-foreground" role="status">{shown ? <bdi dir="ltr">{`${String(shown.hour).padStart(2, '0')}:00 · ${currency} ${shown.cpm.toFixed(2)}`}</bdi> : t('Tap a bar for its price')}</span></div>
    <div className="flex h-32 items-end gap-[3px]">{hours.map((h) => <button key={h.hour} type="button" data-tap="small" aria-pressed={picked === h.hour} aria-label={`${String(h.hour).padStart(2, '0')}:00, ${currency} ${h.cpm.toFixed(2)}`} onClick={() => setPicked(h.hour)} onMouseEnter={() => setPicked(h.hour)} className="flex h-full min-w-0 flex-1 items-end">
      <span className={`${tone[h.band]} block w-full rounded-t ${picked === h.hour ? 'ring-2 ring-foreground' : ''}`} style={{ height: `${Math.max(6, (h.cpm / max) * 120)}px` }} />
    </button>)}</div>
    <div className="mt-1 flex justify-between text-[12px] text-muted-foreground"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
  </div>;
}

export function PricingAiPage() {
  const uid = useId();
  const [form, setForm] = useState({ category: 'Retail / Indoor', location: '', footfall: 15000, resolution: '1920x1080' });
  // The screen being priced, if it is one already listed: its bookings add a price idea.
  const [screens, setScreens] = useState<ListingRow[]>([]);
  const [screenId, setScreenId] = useState('');
  const fill = (row: ListingRow, onlyIfEmpty = false) => {
    const venue = (row.venue || '').toLowerCase();
    const category = /airport/.test(venue) ? 'Airport' : /metro|transit/.test(venue) ? 'Transit / Metro' : /mall/.test(venue) ? 'Mall' : /office/.test(venue) ? 'Office / Business' : /road|outdoor|plaza/.test(venue) ? 'Outdoor / Roadside' : 'Retail / Indoor';
    setForm((f) => (onlyIfEmpty && f.location ? f : { ...f, category, location: row.area, footfall: row.reach?.dailyViews ?? f.footfall }));
  };
  // "Suggest a price" on a screen opens with that screen; otherwise start from the owner's newest one.
  const [asked] = useState(() => new URLSearchParams(window.location.search).get('screen') ?? '');
  useEffect(() => {
    let live = true;
    listListings().then(({ screens: rows }) => {
      if (!live) return;
      const mine = rows.filter((row) => row.listing);
      setScreens(mine);
      const last = mine.find((row) => row.screenId === asked) ?? mine[mine.length - 1];
      if (last) setScreenId((id) => id || last.screenId);
      const start = last ?? rows[rows.length - 1];
      if (start) fill(start, true);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  // A screen that isn't listed yet has no country of its own, so the owner says it.
  const [country, setCountry] = useState<Country>('AE');
  const [result, setResult] = useState<Pricing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true); setError('');
    try { setResult(await hourlyPricing({ ...form, ...(screenId ? { screenId } : { country }) })); } catch (problem) { setError(problem instanceof Error ? problem.message : t('Pricing failed')); } finally { setBusy(false); }
  };
  const bands = (hours: HourPrice[], band: HourPrice['band']) => {
    const picked = hours.filter((h) => h.band === band);
    return picked.length ? `${result?.currency ?? 'AED'} ${Math.min(...picked.map((h) => h.cpm)).toFixed(2)}–${Math.max(...picked.map((h) => h.cpm)).toFixed(2)}` : '—';
  };
  const fridayOff = result?.weekendDays?.includes(5) ?? false;
  // The same sum the server does when a screen is priced by views: one ad's share of the day's audience.
  const listing = screens.find((s) => s.screenId === screenId)?.listing ?? null;
  const perDay = result?.floor.suggestedCpm ? Math.max(10, Math.round((result.floor.suggestedCpm * form.footfall) / Math.max(1, listing?.slots ?? 1) / 1000)) : 0;
  const byViews = listing?.audience?.cpmAed != null;
  return <Page testId="pricing-ai" title={t('Suggested prices')} intro={t('Get a fair price for every hour. You set the final price.')}>
    <section className={`${card} grid gap-3 sm:grid-cols-2 sm:items-end xl:grid-cols-[1fr_1fr_140px_140px_auto]`}>
      {screens.length > 0 && <div className="sm:col-span-full"><label className={label} htmlFor="pricing-screen">{t('Screen')}</label><select id="pricing-screen" className={field} value={screenId} onChange={(e) => { setScreenId(e.target.value); setResult(null); const row = screens.find((s) => s.screenId === e.target.value); if (row) fill(row); }} data-testid="select-pricing-screen">
        <option value="">{t('A new screen, not listed yet')}</option>
        {screens.map((s) => <option key={s.screenId} value={s.screenId}>{placeLine([s.name, s.nameAr], [s.area, s.areaAr])}</option>)}
      </select></div>}
      {!screenId && <div className="sm:col-span-full"><label className={label} htmlFor="pricing-country">{t('Country')}</label><select id="pricing-country" className={field} value={country} onChange={(e) => { setCountry(e.target.value as Country); setResult(null); }} data-testid="select-pricing-country">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}</select></div>}
      <div><span id={`${uid}-place-type`} className={label}>{t('Type of place')}</span><select aria-labelledby={`${uid}-place-type`} className={field} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{['Retail / Indoor', 'Mall', 'Transit / Metro', 'Airport', 'Office / Business', 'Fitness / Gym', 'Luxury / Premium', 'Outdoor / Roadside'].map((c) => <option key={c} value={c}>{t(c)}</option>)}</select></div>
      <div><span id={`${uid}-area`} className={label}>{t('Area')}</span><input aria-labelledby={`${uid}-area`} className={field} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} maxLength={80} /></div>
      <div><span id={`${uid}-people`} className={label}>{t('People per day')}</span><input aria-labelledby={`${uid}-people`} type="number" min={0} className={field} value={form.footfall} onChange={(e) => setForm({ ...form, footfall: Number(e.target.value) })} /></div>
      <div><span id={`${uid}-resolution`} className={label}>{t('Resolution')}</span><select aria-labelledby={`${uid}-resolution`} className={field} value={form.resolution} onChange={(e) => setForm({ ...form, resolution: e.target.value })}><option>1920x1080</option><option>3840x2160</option><option>1080x1920</option></select></div>
      <button className={primary} disabled={busy} onClick={() => void run()} data-testid="button-price">{busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {t('Suggest prices')}</button>
    </section>
    <Problem text={error} />
    {result && <>
      <div className={`grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 ${perDay > 0 && listing ? 'xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {perDay > 0 && listing && <Stat name={t('About this much a day, for each ad')} value={`${result.currency ?? 'AED'} ${perDay.toLocaleString('en-US')}`} hint={!byViews ? tf('Your price now: {amount} a day', { amount: aed(listing.dailyAed, result.currency ?? 'AED') }) : undefined} />}
        <Stat name={t('Lowest fair price per 1,000 views')} value={result.floor.suggestedCpm ? `${result.currency ?? 'AED'} ${result.floor.suggestedCpm.toFixed(2)}` : t('Set by hand')} />
        {result.floor.suggestedCpm > 0 && <Stat name={t('Busy hours (weekdays)')} value={<span className="text-[18px]">{bands(result.weekday, 'peak')}</span>} />}
        {result.floor.suggestedCpm > 0 && <Stat name={t('Quiet hours (weekdays)')} value={<span className="text-[18px]">{bands(result.weekday, 'quiet')}</span>} />}
      </div>
      {screenId && result.floor.suggestedCpm > 0 ? result.floor.basis !== 'own price' && <section className={`${card} flex flex-wrap items-center justify-between gap-3`} data-testid="pricing-use">
        <p className="min-w-0 flex-1 basis-[240px] text-[14px]">{byViews || !perDay ? tf('Use {price} per 1,000 views for this screen? You see it in the form first, and it changes only when you save.', { price: `${result.currency ?? 'AED'} ${result.floor.suggestedCpm.toFixed(2)}` }) : tf('Use {price} a day for this screen? You see it in the form first, and it changes only when you save.', { price: `${result.currency ?? 'AED'} ${perDay.toLocaleString('en-US')}` })}</p>
        <Link href={`/listings?screen=${encodeURIComponent(screenId)}${byViews || !perDay ? `&views-price=${result.floor.suggestedCpm}` : `&day-price=${perDay}`}`} className={primary} data-testid="button-use-price">{t('Use on this screen')}</Link>
      </section> : !screenId && <p className="text-[14px] text-muted-foreground">{t('Add the screen in My screens first, then come back to use this price.')} <Link href="/listings" className="inline-flex min-h-[44px] items-center font-medium text-primary hover:underline">{t('My screens')}</Link></p>}
      {result.floor.suggestedCpm > 0 && <section className={`${card} space-y-5`}>
        <HourBars title={fridayOff ? t('Sunday to Thursday') : t('Monday to Friday')} hours={result.weekday} currency={result.currency ?? 'AED'} />
        <HourBars title={fridayOff ? t('Friday and Saturday') : t('Saturday and Sunday')} hours={result.weekend} currency={result.currency ?? 'AED'} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground"><span><i className="me-1 inline-block h-2 w-3 rounded bg-primary" />{t('Busy')}</span><span><i className="me-1 inline-block h-2 w-3 rounded bg-primary/55" />{t('Normal')}</span><span><i className="me-1 inline-block h-2 w-3 rounded bg-primary/25" />{t('Quiet')}</span></div>
      </section>}
      {result.priceHint && <section className={`${card} flex items-start gap-3`} data-testid="pricing-hint">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <div className="text-[13px] font-medium text-muted-foreground">{t('Daily price, from this screen\'s bookings')}</div>
          <p className="text-[14px] leading-6">{result.priceHint.text}</p>
          <p className="text-[13px] text-muted-foreground">{t('This is a suggestion. Your price stays as it is until you change it.')}</p>
        </div>
      </section>}
      <section className={card}>
        {result.floor.suggestedCpm > 0 && <p className="text-[13px] leading-6">{result.explanation}</p>}
        <ul className="mt-3 space-y-1 text-[14px] text-muted-foreground">{result.floor.adjustments.map((a) => <li key={a}>• {a}</li>)}</ul>
        <div className="mt-3 text-[13px] text-muted-foreground">{result.note} {t(aiLabel(result.ai))}</div>
      </section>
    </>}
    <AiLearned />
  </Page>;
}

// ------------------------------------------------------------------ owners and team: screen health

export function ScreenHealthPage() {
  const health = useLoad<Health>(() => screenHealth());
  const keys = canGetPlayerKey(useWorkspace().session);
  useEffect(() => { const timer = window.setInterval(() => void health.refresh(), 30_000); return () => window.clearInterval(timer); }, [health.refresh]);
  const tone = { good: 'text-emerald-600', attention: 'text-amber-600', problem: 'text-destructive' } as const;
  const word = { good: 'Fine', attention: 'Needs a look', problem: 'Fix now' } as const;
  return <Page testId="screen-health" title={t('Screen health')} intro={t('Which screens need a look. Updates every 30 seconds.')}>
    <Problem text={health.error} onRetry={health.refresh} />
    <GetHelpLink topic="screens" label="A screen still offline after checking power and internet? Get help" />
    {!health.data ? (health.error ? null : <Loading />) : <>
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Stat name={t('Fine')} value={health.data.counts.good} tone="good" />
        <Stat name={t('Need a look')} value={health.data.counts.attention} tone={health.data.counts.attention ? 'warn' : undefined} />
        <Stat name={t('Fix now')} value={health.data.counts.problem} tone={health.data.counts.problem ? 'bad' : undefined} />
      </div>
      <Summary written={health.data} />
      {/* The fix for a screen that never connected or went offline is on the screen itself: say how, once, with the way there. */}
      {health.data.screens.some((s) => s.reasons.some((r) => r.code === 'never_connected' || r.code === 'offline')) && <section className={`${card} flex flex-wrap items-center justify-between gap-3`} data-testid="connect-help">
        <p className="min-w-0 flex-1 basis-[240px] text-[14px]"><b>{t('To connect a screen')}</b> <span className="text-muted-foreground">{t('open the player page in the browser on the screen itself, then enter that screen\'s player key.')}</span>{keys && <span className="text-muted-foreground"> {t('Lost the key? Get a new one on the screen below.')}</span>}</p>
        <Link href="/screen-player" className={quiet}>{t('Open the player page')}</Link>
      </section>}
      <section className={card}><div className="divide-y divide-border">{health.data.screens.map((s) => <div key={s.id} className="py-3 text-[14px]">
        {/* Name and state on one line, the details under it: side by side the name was squeezed on a phone. */}
        <div className="flex items-start justify-between gap-3"><b className="min-w-0 break-words">{placeName(s.name, s.nameAr)}</b><span className={`shrink-0 font-semibold ${tone[s.state]}`}>{t(word[s.state])}</span></div>
        <div className="mt-0.5 text-muted-foreground">{s.format === 'printed' ? <>{placeName(s.area, s.areaAr)} · {t('printed billboard')} · <Link href="/print-jobs" className="font-semibold text-primary">{t('print jobs')}</Link></> : `${placeName(s.area, s.areaAr)} · ${s.lastSeenAt ? (s.playsThisWeek === 1 ? tf('1 play this week · seen {date}', { date: when(s.lastSeenAt) }) : tf('{n} plays this week · seen {date}', { n: s.playsThisWeek, date: when(s.lastSeenAt) })) : t('never connected yet')}`}</div>
        {s.reasons.map((r) => <div key={r.code} className="mt-1.5 flex gap-2 text-muted-foreground">{r.level === 'info' ? <Info size={13} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden /> : <AlertTriangle size={13} className={`mt-0.5 shrink-0 ${r.level === 'problem' ? 'text-destructive' : 'text-amber-500'}`} />}<span>{r.text} <span className="text-foreground">{r.fix}</span></span></div>)}
        {/* A screen that never connected or went offline may have lost its key: a new one is a tap away. */}
        {keys && s.format !== 'printed' && (isSandboxBuild || s.reasons.some((r) => r.code === 'never_connected' || r.code === 'offline')) && <div className="mt-2"><PlayerKeyButton screenId={s.id} screenName={placeName(s.name, s.nameAr)} /></div>}
      </div>)}</div></section>
    </>}
  </Page>;
}

// Help and the support inbox are in support-desk.tsx.

/** Tells a brand before it starts that ads wait for the company check, and where to send it. */
// The company check form opens right here in the booking, so nobody leaves their picks to go to Bills.
const CompanyCheckCard = lazy(() => import('@/pages/company-check').then((m) => ({ default: m.CompanyCheckCard })));

function CompanyCheckNotice() {
  const check = useLoad(() => myCompanyCheck().catch(() => null));
  const [open, setOpen] = useState(false);
  const view = check.data;
  if (open) return <div className="space-y-2" data-testid="company-check-inline">
    <Suspense fallback={<Loading />}><CompanyCheckCard onChanged={() => check.refresh()} /></Suspense>
    <button type="button" className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-primary" onClick={() => setOpen(false)} data-testid="button-company-check-close">{view?.status === 'waiting' ? t('Back to the booking') : t('Close')}</button>
  </div>;
  if (!view || !view.required || view.status === 'verified') return null;
  const text = view.status === 'waiting'
    ? t("The ORKIVA team is still checking your company. You can prepare the ad now and send it once it's verified.")
    : view.status === 'refused' ? t("Your company document wasn't accepted. Send it again before you send ads.")
    : view.status === 'expired' ? t('Your company document has expired. Send the renewed one before you send ads.')
    : t('Before your first ad, send your trade licence or commercial registration. The ORKIVA team checks it once.');
  return <p className="rounded-lg bg-amber-500/10 px-3 py-2.5 text-[14px]" data-testid="company-check-notice">{text} {view.status !== 'waiting' && <button type="button" className="inline-flex min-h-[44px] items-center font-semibold text-primary underline-offset-2 hover:underline" onClick={() => setOpen(true)} data-testid="button-company-check-open">{t('Send it now')}</button>}</p>;
}
