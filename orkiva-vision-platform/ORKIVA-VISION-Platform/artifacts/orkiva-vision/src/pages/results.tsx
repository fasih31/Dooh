import { useState } from 'react';
import { BarChart3, ChevronDown, Loader2, Send } from 'lucide-react';
import { Link } from 'wouter';
import { card, h2Class, Loading, Page, primary, Problem, Segmented, Stat, useLoad } from '@/components/app-ui';
import { hoursText } from '@/components/approval-meter';
import { DayBars } from '@/components/booking/forecast';
import { daysCounted, grams, kg, kwh, pct } from '@/components/booking/words';
import { addDays } from '@/lib/booking-dates';
import { dubaiInput } from '@/lib/booking-time';
import { brandResults, exposureLog, listSubmissions, views, when, type AdResult, type BrandResults } from '@/lib/market-client';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/**
 * Results for a brand: how each ad has played, counted by the screens themselves. One line of advice when there is
 * some, a few figures, then each ad with its plays by day; shares, footprint and the best screens are one tap away.
 */
const stateText = { running: 'Running', scheduled: 'Starts soon', finished: 'Finished', pulled: 'Taken off the screens', cancelled: 'Cancelled' } as const;
type Period = BrandResults['period'];
const dubaiDay = (iso: string) => dubaiInput(new Date(iso)).slice(0, 10);

/** Every day of the period the ad was booked for, up to today, with no plays shown as an empty day. */
function daysOf(ad: AdResult, period: Period, plays: Map<string, number>) {
  const first = [dubaiDay(period.from), dubaiDay(ad.validFrom)].sort().at(-1)!;
  const last = [dubaiDay(period.to), dubaiDay(ad.validTo), dubaiInput(new Date()).slice(0, 10)].sort()[0]!;
  const days: Array<{ date: string; value: number }> = [];
  for (let day = first; day <= last && days.length < 100; day = addDays(day, 1)) days.push({ date: day, value: plays.get(day) ?? 0 });
  return days;
}

/** An ad's plays by day. When the results don't hold them yet, they are read from the ad's own play log on request. */
function PlaysByDay({ ad, period }: { ad: AdResult; period: Period }) {
  const [log, setLog] = useState<Map<string, number> | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const plays = ad.daily ? new Map(ad.daily.map((d) => [d.date, d.plays])) : log;
  if (!ad.plays) return null;
  if (!plays) {
    const load = async () => {
      setBusy(true); setProblem('');
      try {
        const own = (await listSubmissions('approved,cancelled')).submissions.find((row) => row.data.decision?.tid === ad.tid);
        if (!own) throw new Error(t('Could not load the plays by day'));
        const found = new Map<string, number>();
        for (const row of (await exposureLog(own.id)).rows) { const day = row.hourStartUae.slice(0, 10); found.set(day, (found.get(day) ?? 0) + row.plays); }
        setLog(found);
      } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not load the plays by day')); } finally { setBusy(false); }
    };
    return <div className="mt-2 space-y-2">
      <button type="button" className="inline-flex min-h-[44px] items-center gap-2 text-[14px] font-semibold text-primary" disabled={busy} onClick={() => void load()} data-testid={`button-days-${ad.tid}`}>{busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <BarChart3 size={16} aria-hidden />} {t('Show plays by day')}</button>
      <Problem text={problem} />
    </div>;
  }
  const days = daysOf(ad, period, plays);
  if (days.length < 2) return null;
  return <div className="mt-4"><DayBars tall days={days} name={tf('Plays by day for {title}', { title: ad.title })} dayName={t('Day')} valueName={t('Plays')} testId={`days-${ad.tid}`}
    foot={tf('Busiest day: {n}', { n: views(Math.max(...days.map((d) => d.value))) })} /></div>;
}

function AdBlock({ ad, period }: { ad: AdResult; period: Period }) {
  const status = ad.awaitingPayment ? t('Starts once paid') : ad.waitingForMoment ? t('Waiting for its moment') : t(stateText[ad.state]);
  const tone = ad.state === 'pulled' ? 'bg-destructive/10 text-destructive' : ad.awaitingPayment ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : ad.state === 'running' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground';
  const more = typeof ad.shareOfScreenTime === 'number' || (ad.carbon && ad.carbon.kWh > 0) || ad.topScreens.length > 0;
  return <article className="p-4 text-[14px] sm:p-5" data-testid={`result-${ad.tid}`}>
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1"><h2 className={`${h2Class} min-w-0 [overflow-wrap:anywhere]`}>{ad.title}</h2><span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-medium ${tone}`}>{status}</span></div>
    {/* Before the first play, one plain line instead of a row of zeros. */}
    <p className="mt-1 text-muted-foreground">{!ad.plays && !ad.lastPlayedAt ? (ad.awaitingPayment ? <>{t('Nothing has played yet. Plays start once the bill is paid.')} <Link href="/billing" className="font-semibold text-primary">{t('Open bills')}</Link></> : ad.waitingForMoment ? t('Nothing has played yet. It plays by itself when its moment comes.') : t('Nothing has played yet.')) : [
      ad.plays === 1 ? t('1 play') : tf('{n} plays', { n: ad.plays.toLocaleString() }),
      tf('about {views} views', { views: views(ad.views) }),
      hoursText(ad.hours),
      ad.screensBooked === 1 ? tf('on {played} of 1 screen', { played: ad.screensPlayed }) : tf('on {played} of {booked} screens', { played: ad.screensPlayed, booked: ad.screensBooked }),
      ad.lastPlayedAt ? tf('last played {date}', { date: when(ad.lastPlayedAt) }) : t('not played yet'),
    ].join(' · ')}</p>
    {ad.posters && <p className="mt-1 text-muted-foreground" data-testid={`posters-${ad.tid}`}>{tf('Printed billboards: {up} of {boards} up now · {days} poster-days so far, with photos under Your ads', { up: ad.posters.up, boards: ad.posters.boards, days: ad.posters.daysOnDisplay })}</p>}
    {ad.pullReason && <p className="mt-1 text-destructive">{tf('Reason: {reason}', { reason: ad.pullReason })}</p>}
    <PlaysByDay ad={ad} period={period} />
    {more && ad.plays > 0 && <details className="group mt-1" data-testid={`result-more-${ad.tid}`}>
      <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">{t('Details')} <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden /></summary>
      <div className="space-y-3 pt-1 text-muted-foreground">
        {ad.topScreens.length > 0 && <dl className="m-0 divide-y divide-border border-y border-border">{ad.topScreens.map((s) => <div key={s.screenId} className="flex items-baseline justify-between gap-3 py-2"><dt className="min-w-0"><span className="text-foreground">{placeName(s.name, s.nameAr)}</span> · {placeName(s.area, s.areaAr)}</dt><dd className="m-0 shrink-0 tabular-nums">{s.plays === 1 ? t('1 play') : tf('{n} plays', { n: s.plays.toLocaleString() })}</dd></div>)}</dl>}
        {typeof ad.shareOfScreenTime === 'number' && <p data-testid={`share-of-time-${ad.tid}`}>{tf('{pct} of the play time on your screens', { pct: pct(ad.shareOfScreenTime) })}</p>}
        {ad.carbon && ad.carbon.kWh > 0 && <p data-testid={`carbon-${ad.tid}`}>{tf('Estimated footprint: {kg} CO₂e from {kwh}', { kg: kg(ad.carbon.kgCo2e), kwh: kwh(ad.carbon.kWh) })}{ad.carbon.gramsPerThousandViews !== null ? `, ${tf('{amount} per 1000 views', { amount: grams(ad.carbon.gramsPerThousandViews) })}` : ''}</p>}
      </div>
    </details>}
  </article>;
}

export function ResultsPage() {
  const [days, setDays] = useState(7);
  const results = useLoad<BrandResults>(() => brandResults(days), [days], { clear: true });
  const totals = results.data?.totals;
  const advice = results.data?.tips[0];
  return <Page testId="results" title={t('Results')} intro={t('Plays counted by the screens, not estimated.')}
    actions={totals?.ads !== 0 ? <Segmented<number> name={t('Period')} value={days} options={[7, 30, 90].map((d) => [d, daysCounted(d)] as const)} onChange={setDays} testId="results-period" /> : undefined}>
    <Problem text={results.error} onRetry={results.refresh} />
    {!results.data || !totals ? (results.error ? null : <Loading />) : results.data.ads.length === 0
      // Before the first approved ad there is nothing to count: one clear next step instead of a row of zeros.
      ? <div className={card} data-testid="results-empty"><p className="text-[15px] font-semibold">{t('No approved ads yet.')}</p><p className="mt-1 text-[14px] text-muted-foreground">{t('Once an ad is approved and starts playing, its plays and estimated views show here.')}</p><Link href="/send-ad" className={`${primary} mt-4`}><Send size={16} aria-hidden /> {t('Book screens')}</Link></div>
      : <>
        <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
          <Stat name={t('Ads running')} value={tf('{n} of {total}', { n: totals.running, total: totals.ads })} />
          <Stat name={t('Plays')} value={totals.plays.toLocaleString()} hint={totals.plays ? tf('{time} on screen', { time: hoursText(totals.hours) }) : undefined} />
          <Stat name={t('Views (estimated)')} value={views(totals.views)} />
        </div>
        {advice && <p className="text-[14px]" data-testid="results-advice">{advice}</p>}
        <div className="divide-y divide-border rounded-xl border border-card-border bg-card">{results.data.ads.map((ad) => <AdBlock key={ad.tid} ad={ad} period={results.data!.period} />)}</div>
      </>}
  </Page>;
}
