import { useState } from 'react';
import { Lightbulb, TrendingUp } from 'lucide-react';
import { aiLearning, aed, type AiLearning, type Confidence, type LearnedScreen } from '@/lib/market-client';
import { card, Loading, Problem, Stat, useLoad } from '@/components/app-ui';
import { t, tf } from '@/lib/site-lang';
import { placeName } from '@/lib/place-names';

/**
 * "What past bookings show": figures counted from the last 90 days of
 * bookings and plays. No outside AI model writes any of it. Owners see their own screens; the ORKIVA team and
 * regulators see a summary; brands see counts and rates only. The server
 * decides what each person may see. Every figure says how much data it rests on.
 */

function confidenceWord(confidence: Confidence) {
  if (confidence === 'high') return t('Plenty of data');
  if (confidence === 'medium') return t('Some data');
  if (confidence === 'low') return t('Little data');
  return t('No data yet');
}

function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  const tone = confidence === 'high' || confidence === 'medium'
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : confidence === 'low' ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-border bg-muted text-muted-foreground';
  return <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[12px] font-medium ${tone}`}>{confidenceWord(confidence)}</span>;
}

const percentOf = (share: number | null) => (share === null ? null : `${Math.round(Math.min(1, share) * 100)}%`);

function ScreenRow({ screen }: { screen: LearnedScreen }) {
  const played = percentOf(screen.deliveryRate);
  const booked = screen.bookings > 0 ? percentOf(screen.bookedShare) : null;
  const hint = screen.priceHint;
  return <li className="py-4 first:pt-0 last:pb-0" data-testid={`learned-screen-${screen.id}`}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><b className="block truncate text-[14px]">{placeName(screen.name, screen.nameAr)}</b><span className="text-[13px] text-muted-foreground">{placeName(screen.area, screen.areaAr)}</span></div>
      <ConfidenceBadge confidence={screen.confidence} />
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] min-[480px]:grid-cols-4">
      <div className="min-w-0"><dt className="text-muted-foreground">{t('Bookings')}</dt><dd className="font-semibold tabular-nums">{screen.bookings}</dd></div>
      <div className="min-w-0"><dt className="text-muted-foreground">{t('Brands that came back')}</dt><dd className="font-semibold tabular-nums">{screen.brands ? tf('{n} of {total}', { n: screen.rebookers, total: screen.brands }) : '0'}</dd></div>
      <div className="min-w-0"><dt className="text-muted-foreground">{t('Days booked')}</dt><dd className="font-semibold tabular-nums">{booked ?? t('Not yet')}</dd></div>
      <div className="min-w-0"><dt className="text-muted-foreground">{t('Booked plays played')}</dt><dd className="font-semibold tabular-nums">{played ?? t('Not yet')}</dd></div>
    </dl>
    {screen.lessons.length > 0 && <ul className="mt-3 space-y-1 text-[13px] leading-5 text-muted-foreground">{screen.lessons.map((lesson) => <li key={lesson} className="flex gap-1.5"><span aria-hidden="true">•</span><span>{lesson}</span></li>)}</ul>}
    {hint && hint.kind !== 'wait' && <div className="mt-3 flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-[13px] leading-5" data-testid={`learned-price-${screen.id}`}>
      <Lightbulb size={14} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0">
        <div><span>{hint.text}</span></div>
        {screen.dailyPrice !== null && <div className="text-muted-foreground">{tf('Your price now: {amount} a day.', { amount: aed(screen.dailyPrice, screen.currency) })} {t('Only you can change it.')}</div>}
      </div>
    </div>}
  </li>;
}

function Screens({ screens }: { screens: LearnedScreen[] }) {
  const [all, setAll] = useState(false);
  // With nothing counted yet the line above says it once, instead of a row of zeros for every screen.
  if (!screens.some((screen) => screen.confidence !== 'none')) return null;
  const shown = all ? screens : screens.slice(0, 5);
  return <div>
    <ul className="divide-y divide-border">{shown.map((screen) => <ScreenRow key={screen.id} screen={screen} />)}</ul>
    {screens.length > shown.length && <button type="button" className="mt-3 min-h-[44px] text-[14px] font-semibold text-primary hover:underline sm:min-h-0 sm:text-[13px]" onClick={() => setAll(true)}>{tf('Show all {n} screens', { n: screens.length })}</button>}
  </div>;
}

function Platform({ data }: { data: Extract<AiLearning, { platform: object }> }) {
  const average = percentOf(data.platform.averageDelivery);
  const full = 'byConfidence' in data.platform ? data.platform : null;
  return <div className="grid grid-cols-2 gap-4 min-[640px]:grid-cols-4">
    <Stat name={t('Screens looked at')} value={data.platform.screens} />
    <Stat name={t('With enough data')} value={data.platform.enoughData} hint={t('Some or plenty of data')} />
    <Stat name={t('Booked plays played')} value={average ?? t('Not yet')} hint={t('Average across screens with bookings')} />
    {full ? <Stat name={t('Plays with no approval')} value={full.violations} tone={full.violations ? 'warn' : undefined} hint={t('Last 90 days')} />
      : <Stat name={t('Little or no data')} value={data.platform.screens - data.platform.enoughData} hint={t('The usual estimate is used')} />}
  </div>;
}

export function AiLearned({ screenId, testId = 'ai-learned' }: { screenId?: string; testId?: string }) {
  const learning = useLoad<AiLearning>(() => aiLearning(screenId), [screenId]);
  const data = learning.data;
  return <section className={`${card} space-y-4`} data-testid={testId} aria-labelledby={`${testId}-title`}>
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 id={`${testId}-title`} className="flex items-center gap-2 text-[17px] font-semibold tracking-[-.02em]"><TrendingUp size={16} className="text-accent" aria-hidden="true" /> {t('What past bookings show')}</h2>
      {data && <span className="text-[12px] text-muted-foreground">{tf('From the last {n} days of bookings and plays', { n: data.windowDays })}</span>}
    </div>
    <Problem text={learning.error} onRetry={learning.refresh} />
    {!data ? (learning.error ? null : <Loading />) : <>
      <p className="text-[14px] leading-6">{data.summary}</p>
      {data.platform && <Platform data={data} />}
      {data.lessons && data.lessons.length > 0 && data.space !== 'brands' && <ul className="space-y-1 text-[13px] leading-5 text-muted-foreground">{data.lessons.slice(data.platform ? 1 : 0).map((lesson) => <li key={lesson} className="flex gap-1.5"><span aria-hidden="true">•</span><span>{lesson}</span></li>)}</ul>}
      {data.space === 'brands' && <>
        {data.lessons.length > 0 && <ul className="space-y-1 text-[13px] leading-5 text-muted-foreground">{data.lessons.map((lesson) => <li key={lesson} className="flex gap-1.5"><span aria-hidden="true">•</span><span>{lesson}</span></li>)}</ul>}
        {data.screens.length > 0 && <ul className="divide-y divide-border text-[14px]">{data.screens.slice(0, 8).map((screen) => <li key={screen.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
          <div className="min-w-0"><b className="block truncate">{placeName(screen.name, screen.nameAr)}</b><span className="text-[13px] text-muted-foreground">{screen.line}</span></div>
          <ConfidenceBadge confidence={screen.confidence} />
        </li>)}</ul>}
      </>}
      {data.space !== 'brands' && data.screens && <Screens screens={data.screens} />}
      <details className="rounded-lg bg-muted/40 p-3 text-[14px] leading-5 sm:text-[13px]">
        <summary className="cursor-pointer py-3 font-medium sm:py-0">{t('How this is used')}</summary>
        <ul className="mt-2 space-y-1 text-muted-foreground">{data.howUsed.map((line) => <li key={line} className="flex gap-1.5"><span aria-hidden="true">•</span><span>{line}</span></li>)}</ul>
        <p className="mt-2 text-muted-foreground">{t('Each booking counts once and each week of plays counts once. Under 3 in total is little data, and then the usual estimate is used.')}</p>
      </details>
      <p className="text-[12px] text-muted-foreground">{data.note} {t('Automatic suggestion')}</p>
    </>}
  </section>;
}
