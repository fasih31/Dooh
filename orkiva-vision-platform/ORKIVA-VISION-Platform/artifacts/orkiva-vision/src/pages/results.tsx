import { useMemo, useState } from 'react';
import { BarChart3, Loader2, Monitor } from 'lucide-react';
import { Link } from 'wouter';
import { h2Class, Loading, Page, Problem, quiet, Segmented, useLoad } from '@/components/app-ui';
import { Empty, mainButton, Row, Rows, Sheet, Tile } from '@/components/rows';
import { AdThumb } from '@/components/booking/ad-picture';
import { Over } from '@/components/booking/over';
import { hoursText } from '@/components/approval-meter';
import { DayBars } from '@/components/booking/forecast';
import { daysCounted, grams, kg, kwh, pct } from '@/components/booking/words';
import { addDays } from '@/lib/booking-dates';
import { dubaiInput } from '@/lib/booking-time';
import { brandResults, exposureLog, listSubmissions, views, when, type AdResult, type BrandResults } from '@/lib/market-client';
import { THINGS } from '@/lib/kinds';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/**
 * Results for a brand. The question people come with is "did it play, and how much?", so the plays the screens counted
 * come first and large. Then each ad as a row; its days, best screens, share and footprint open on a tap.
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
      <button type="button" className="inline-flex min-h-[44px] items-center gap-2 text-[15px] font-semibold text-accent" disabled={busy} onClick={() => void load()} data-testid={`button-days-${ad.tid}`}>{busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <BarChart3 size={16} aria-hidden />} {t('Show plays by day')}</button>
      <Problem text={problem} />
    </div>;
  }
  const days = daysOf(ad, period, plays);
  if (days.length < 2) return null;
  return <div className="mt-4"><DayBars tall days={days} name={tf('Plays by day for {title}', { title: ad.title })} dayName={t('Day')} valueName={t('Plays')} testId={`days-${ad.tid}`}
    foot={tf('Busiest day: {n}', { n: views(Math.max(...days.map((d) => d.value))) })} /></div>;
}

function stateOf(ad: AdResult): { text: string; tone: string } {
  if (ad.awaitingPayment) return { text: t('Starts once paid'), tone: 'text-amber-700 dark:text-amber-400' };
  if (ad.waitingForMoment) return { text: t('Waiting for its moment'), tone: '' };
  return { text: t(stateText[ad.state]), tone: ad.state === 'pulled' ? 'text-destructive' : ad.state === 'running' ? 'text-emerald-700 dark:text-emerald-400' : '' };
}
const playsText = (n: number) => (n === 1 ? t('1 play') : tf('{n} plays', { n: n.toLocaleString() }));
type Known = { id: string; creativeId: string; mime: string };

/** Everything counted for one ad. Before the first play it is one plain line instead of a row of zeros. */
function AdResultBody({ ad, period, known }: { ad: AdResult; period: Period; known?: Known }) {
  const state = stateOf(ad);
  const facts: Array<[string, string, string?]> = !ad.plays ? [] : [
    [t('Views (estimated)'), views(ad.views)],
    [t('Time on screen'), hoursText(ad.hours)],
    [t('Screens'), ad.screensBooked === 1 ? tf('on {played} of 1 screen', { played: ad.screensPlayed }) : tf('on {played} of {booked} screens', { played: ad.screensPlayed, booked: ad.screensBooked })],
    ...(ad.lastPlayedAt ? [[t('Last played'), when(ad.lastPlayedAt)] as [string, string]] : []),
    ...(typeof ad.shareOfScreenTime === 'number' ? [[t('Share of play time'), tf('{pct} of the play time on your screens', { pct: pct(ad.shareOfScreenTime) }), `share-of-time-${ad.tid}`] as [string, string, string]] : []),
    ...(ad.carbon && ad.carbon.kWh > 0 ? [[t('Estimated footprint'), `${tf('{kg} CO₂e from {kwh}', { kg: kg(ad.carbon.kgCo2e), kwh: kwh(ad.carbon.kWh) })}${ad.carbon.gramsPerThousandViews !== null ? `, ${tf('{amount} per 1000 views', { amount: grams(ad.carbon.gramsPerThousandViews) })}` : ''}`, `carbon-${ad.tid}`] as [string, string, string]] : []),
  ];
  return <div className="space-y-6 text-[16px]">
    <div>
      {ad.plays > 0 && <p className="text-[32px] font-semibold leading-tight tracking-[-.03em] tabular-nums">{playsText(ad.plays)}</p>}
      <p className={`text-[15px] font-medium ${state.tone}`}>{state.text}</p>
      {!ad.plays && <p className="mt-1 leading-6 text-muted-foreground">{ad.awaitingPayment ? t('Nothing has played yet. Plays start once the bill is paid.') : ad.waitingForMoment ? t('Nothing has played yet. It plays by itself when its moment comes.') : t('Nothing has played yet.')}</p>}
      {ad.awaitingPayment && <Link href="/billing" className={`${mainButton} mt-4`}>{t('Open bills')}</Link>}
      {ad.pullReason && <p className="mt-1 text-destructive">{tf('Reason: {reason}', { reason: ad.pullReason })}</p>}
      {ad.posters && <p className="mt-2 text-[15px] leading-6 text-muted-foreground" data-testid={`posters-${ad.tid}`}>{tf('Printed billboards: {up} of {boards} up now · {days} poster-days so far, with photos under Your ads', { up: ad.posters.up, boards: ad.posters.boards, days: ad.posters.daysOnDisplay })}</p>}
      <PlaysByDay ad={ad} period={period} />
    </div>
    {facts.length > 0 && <dl className="m-0 divide-y divide-border border-y border-border">{facts.map(([name, value, testId]) => <div key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-3" data-testid={testId}><dt className="text-[15px] text-muted-foreground">{name}</dt><dd className="m-0 min-w-0 font-medium [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>}
    {ad.plays > 0 && ad.topScreens.length > 0 && <div className="space-y-2"><h3 className={h2Class}>{t('Where it played most')}</h3>
      <ul className="m-0 list-none divide-y divide-border border-y border-border p-0">{ad.topScreens.map((s) => <li key={s.screenId} className="flex items-baseline justify-between gap-3 py-3"><span className="min-w-0 [overflow-wrap:anywhere]"><span className="block font-medium">{placeName(s.name, s.nameAr)}</span><span className="block text-[14px] text-muted-foreground">{placeName(s.area, s.areaAr)}</span></span><span className="shrink-0 tabular-nums">{playsText(s.plays)}</span></li>)}</ul></div>}
    {known && <Link href={`/campaigns/${encodeURIComponent(known.id)}`} className={`${quiet} max-sm:w-full`}>{t('See your ad')}</Link>}
  </div>;
}

export function ResultsPage() {
  const [days, setDays] = useState(7);
  const [open, setOpen] = useState('');
  const results = useLoad<BrandResults>(() => brandResults(days), [days], { clear: true });
  // The results name an ad by its permit, so its picture and its own page are looked up beside them. Without them the rows still work.
  const sent = useLoad(() => listSubmissions('approved,cancelled').then((r) => r.submissions).catch(() => []));
  const known = useMemo(() => new Map((sent.data ?? []).flatMap((row) => (row.data.decision?.tid ? [[row.data.decision.tid, { id: row.id, creativeId: row.data.creativeId, mime: row.data.mime }] as const] : []))), [sent.data]);
  const totals = results.data?.totals;
  const advice = results.data?.tips[0];
  const ads = results.data?.ads ?? [];
  const shown = ads.find((ad) => ad.tid === open);
  return <Page testId="results" title={t('Results')}>
    <Problem text={results.error} onRetry={results.refresh} />
    {totals?.ads !== 0 && <Segmented<number> name={t('Period')} value={days} options={[7, 30, 90].map((d) => [d, daysCounted(d)] as const)} onChange={setDays} testId="results-period" />}
    {!results.data || !totals ? (results.error ? null : <Loading />) : ads.length === 0
      // Before the first approved ad there is nothing to count: one clear next step instead of a row of zeros.
      ? <Empty testId="results-empty" kind={THINGS.ad} title={t('No results yet')} line={t('Once an ad is approved and starts playing, its plays and estimated views show here.')}><Link href="/send-ad" className={mainButton}><Monitor size={18} aria-hidden /> {t('Book screens')}</Link></Empty>
      : <>
        <section data-testid="results-plays">
          <h2 className="text-[15px] text-muted-foreground">{t('Plays')}</h2>
          <p className="mt-1 text-[44px] font-semibold leading-none tracking-[-.035em] tabular-nums">{totals.plays.toLocaleString()}</p>
          <p className="mt-3 text-[16px] leading-6">{[totals.plays ? tf('about {views} views (estimated)', { views: views(totals.views) }) : '', totals.plays ? tf('{time} on screen', { time: hoursText(totals.hours) }) : '', tf('{n} of {total} ads playing', { n: totals.running, total: totals.ads })].filter(Boolean).join(' · ')}</p>
          <p className="mt-1 text-[14px] text-muted-foreground">{t('The screens count the plays. Views are an estimate.')}</p>
        </section>
        {advice && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl bg-muted/60 p-4 text-[16px] leading-6"><p className="min-w-0" data-testid="results-advice">{advice}</p>{ads.some((ad) => ad.awaitingPayment) && <Link href="/billing" className={quiet} data-testid="link-results-bills">{t('Open bills')}</Link>}</div>}
        {ads.length === 1 ? <section className="space-y-3" data-testid={`result-${ads[0]!.tid}`}><h2 className={`${h2Class} [overflow-wrap:anywhere]`}>{ads[0]!.title}</h2><AdResultBody ad={ads[0]!} period={results.data.period} known={known.get(ads[0]!.tid)} /></section>
          : <section className="space-y-3"><h2 className={h2Class}>{t('Each ad')}</h2>
            <Rows>{ads.map((ad) => { const file = known.get(ad.tid); const state = stateOf(ad); return <Row key={ad.tid} testId={`result-${ad.tid}`} opens="dialog" onClick={() => setOpen(ad.tid)} lead={file ? <AdThumb creativeId={file.creativeId} mime={file.mime} /> : <Tile kind={THINGS.ad} />} title={ad.title}
              line={<><span className={state.tone}>{state.text}</span>{ad.plays ? <> · {playsText(ad.plays)}</> : null}</>} />; })}</Rows></section>}
      </>}
    {shown && results.data && <Over><Sheet title={shown.title} onClose={() => setOpen('')} testId="result-sheet"><AdResultBody ad={shown} period={results.data.period} known={known.get(shown.tid)} /></Sheet></Over>}
  </Page>;
}
