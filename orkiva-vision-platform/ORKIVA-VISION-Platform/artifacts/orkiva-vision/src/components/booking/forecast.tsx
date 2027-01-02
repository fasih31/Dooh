import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { card, h2Class } from '@/components/app-ui';
import { flatOnPhone, grams, kg, kwh, listSep, pct, sourceText } from '@/components/booking/words';
import { aed, views, type Forecast } from '@/lib/market-client';
import { fmtDate } from '@/lib/dates';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

const dayLabel = (date: string) => fmtDate(`${date}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }, 'en-GB');

/**
 * A figure for each day as bars, for the forecast while booking and the plays on the results page. The bars are
 * a picture of the table under them: a screen reader gets the table, and anyone can open it to read the numbers.
 */
export function DayBars({ days, name, dayName, valueName, foot, testId, tall }: {
  days: Array<{ date: string; value: number; strong?: boolean }>; name: string; dayName: string; valueName: string; foot?: ReactNode; testId?: string; tall?: boolean;
}) {
  const top = Math.max(...days.map((d) => d.value), 1);
  if (!days.length) return null;
  return <figure className="m-0" aria-label={name}>
    <div className={`flex ${tall ? 'h-24' : 'h-16'} items-end ${days.length > 31 ? 'gap-px' : 'gap-[2px]'} border-b border-border`} aria-hidden data-testid={testId}>
      {days.map((d) => <div key={d.date} title={`${dayLabel(d.date)}: ${views(d.value)}`} className={`min-w-0 flex-1 rounded-t-sm ${d.value ? (d.strong === false ? 'bg-accent/45' : 'bg-accent') : 'bg-border'}`} style={{ height: d.value ? `${Math.max(4, (d.value / top) * 100)}%` : '2px' }} />)}
    </div>
    <div className="mt-1 flex justify-between gap-2 text-[14px] text-muted-foreground" aria-hidden><span>{dayLabel(days[0]!.date)}</span>{foot && <span className="text-center">{foot}</span>}<span>{dayLabel(days[days.length - 1]!.date)}</span></div>
    <table className="sr-only"><caption>{name}</caption>
      <thead><tr><th scope="col">{dayName}</th><th scope="col">{valueName}</th></tr></thead>
      <tbody>{days.map((d) => <tr key={d.date}><th scope="row">{dayLabel(d.date)}</th><td>{views(d.value)}</td></tr>)}</tbody>
    </table>
  </figure>;
}

/** What a brand can expect before booking: views per day, the likely range, and its share of each screen's time. */
export function ForecastPanel({ outlook }: { outlook: Forecast }) {
  const { views: v, daily, screens: rows } = outlook;
  if (v.expected <= 0 && !rows.length) return null;
  return <section className={`${card} ${flatOnPhone} text-[15px]`} data-testid="view-forecast">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div><h2 className={h2Class}>{t('Estimated views')}</h2>
        <div className="mt-1 text-[22px] font-semibold tracking-[-.02em]" data-testid="forecast-expected">{views(v.expected)}</div></div>
      <div className="text-end text-[15px] text-muted-foreground max-sm:w-full max-sm:text-start" data-testid="forecast-range">{tf('Likely {low} to {high}', { low: views(v.low), high: views(v.high) })}{(outlook.cpmAllInAed ?? outlook.cpmAed) !== null ? <><br />{tf('{amount} per 1000 views, all in', { amount: aed((outlook.cpmAllInAed ?? outlook.cpmAed)!, outlook.currency) })}</> : null}</div>
    </div>
    <details className="group text-[15px]" data-testid="forecast-details">
    <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">{t('See how this is worked out')}<ChevronDown size={18} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden /></summary>
    <div className="space-y-3 pt-1">
    <p className="text-[14px] text-muted-foreground" data-testid="forecast-estimate-note">{t('Estimates, not measured. ORKIVA does not count the people who see a screen: these figures come from the type of venue and its usual busy hours, or from the owner.')}</p>
    {v.ifNoMoreBook > v.expected && <p className="text-[14px] text-emerald-600 dark:text-emerald-400" data-testid="forecast-upside">{tf('Up to {n} if no other brand books the free slots.', { n: views(v.ifNoMoreBook) })}</p>}
    {daily.length > 1 && <DayBars testId="forecast-days" days={daily.map((d) => ({ date: d.date, value: d.views, strong: d.weekend }))}
      name={t('Expected views each day')} dayName={t('Day')} valueName={t('Views')} foot={t('Darker bars are weekends')} />}
    {outlook.busiestHours && <p className="text-[14px] text-muted-foreground" data-testid="forecast-busiest">{t('Usually busiest hours on your screens (estimate):')} <b className="text-foreground">{`${outlook.busiestHours.start}–${outlook.busiestHours.end}`}</b>, {t('screen local time.')}</p>}
    <ul className="divide-y divide-border" data-testid="forecast-screens">
      {rows.map((row) => <li key={row.id} className="py-2 first:pt-0">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-2"><span className="font-semibold">{placeName(row.name, row.nameAr)}<span className="font-normal text-muted-foreground">{listSep()}{placeName(row.area, row.areaAr)}</span></span><span className="shrink-0 text-[15px]">{tf('{n} views a day', { n: views(row.viewsPerDay) })}</span></div>
        <div className="mt-1 flex items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-accent" style={{ width: pct(row.share) }} /></div><span className="shrink-0 whitespace-nowrap text-end text-[14px] text-muted-foreground" data-testid={`forecast-share-${row.id}`}>{tf('{pct} of screen time', { pct: pct(row.share) })}</span></div>
        <div className="mt-1 text-[14px] text-muted-foreground">{row.format === 'printed' ? t('Your poster is the only ad on this board.') : <>{row.playsPerDay !== null ? tf('About {n} plays a day', { n: row.playsPerDay.toLocaleString() }) : t('Plays in rotation')}. {row.otherAds === 0 ? tf('The screen takes turns between {slots} ads, and no other brand has booked these dates yet.', { slots: row.slots }) : row.otherAds === 1 ? tf('The screen takes turns between {slots} ads, and 1 other brand has booked these dates.', { slots: row.slots }) : tf('The screen takes turns between {slots} ads, and {n} other brands have booked these dates.', { slots: row.slots, n: row.otherAds })}</>} {tf('Views: {source}.', { source: t(sourceText[row.source]) })}</div>
      </li>)}
    </ul>
    {outlook.carbon.kWh > 0 && <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-muted/60 px-3 py-2" data-testid="forecast-carbon">
      <span><span className="text-muted-foreground">{t('Estimated footprint:')} </span><b>{kg(outlook.carbon.kgCo2e)} CO₂e</b><span className="text-muted-foreground"> {tf('from {kwh} of power', { kwh: kwh(outlook.carbon.kWh) })}</span></span>
      {outlook.carbon.gramsPerThousandViews !== null && <span className="text-[14px] text-muted-foreground">{tf('{amount} per 1000 views', { amount: grams(outlook.carbon.gramsPerThousandViews) })}</span>}
      <span className="w-full text-[14px] text-muted-foreground">{tf("Your share of the screens' power, at {rate} kg CO₂e per kWh", { rate: outlook.carbon.gridKgPerKwh })}{outlook.carbon.gridSource === 'default' ? `${listSep()}${t('the approximate grid average')}` : ''}.</span>
    </div>}
    {outlook.notes.length > 0 && <ul className="space-y-1 text-[14px] text-muted-foreground">{outlook.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
    </div>
    </details>
  </section>;
}
