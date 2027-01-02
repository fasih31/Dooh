import { fromDubai } from '@/lib/booking-time';
import { useEffect, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { approvalTimes, type ApprovalTimes } from '@/lib/market-client';
import { t, tf } from '@/lib/site-lang';
import { fmtDateTime } from '@/lib/dates';

/**
 * The approval-time meter: how long the regulator in a country is taking right
 * now, from real decisions on ORKIVA. Shown while booking, so an ad isn't set
 * to start before it is likely to be approved, and on ads that are waiting.
 */

export function hoursText(hours: number): string {
  if (hours < 1) return t('under an hour');
  if (hours < 36) { const h = hours < 10 ? Math.max(0.5, Math.round(hours * 2) / 2) : Math.round(hours); return h === 1 ? t('1 hour') : tf('{n} hours', { n: h }); }
  const days = Math.round(hours / 24);
  return days === 1 ? t('1 day') : tf('{n} days', { n: days });
}

const cache = new Map<string, Promise<ApprovalTimes | null>>();
/** One request per country per page view; the numbers change slowly. */
function timesFor(country: string): Promise<ApprovalTimes | null> {
  if (!cache.has(country)) cache.set(country, approvalTimes(country).then((r) => r.countries[0] ?? null).catch(() => { cache.delete(country); return null; }));
  return cache.get(country)!;
}

export function useApprovalTimes(country: string | undefined) {
  const [times, setTimes] = useState<ApprovalTimes | null>(null);
  useEffect(() => {
    if (!country) { setTimes(null); return; }
    let live = true;
    void timesFor(country).then((next) => { if (live) setTimes(next); });
    return () => { live = false; };
  }, [country]);
  return times;
}

const dayAndTime = (iso: string) => fmtDateTime(iso, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, 'en-GB');
/** "within an hour", never "within under an hour". */
const withinText = (hours: number) => (hours < 1 ? t('an hour') : hoursText(hours));

/** While booking: how long approval takes now, and a later start if the chosen one is too soon. */
export function ApprovalMeter({ country, from, onUseStart }: { country: string | undefined; from: string; onUseStart?: (iso: string) => void }) {
  const times = useApprovalTimes(country);
  if (!times) return null;
  const start = from ? fromDubai(from).getTime() : NaN;
  const tooSoon = Number.isFinite(start) && start < Date.parse(times.suggestedStart);
  return <div className={`rounded-lg border p-3 text-[14px] ${tooSoon ? 'border-amber-500/40 bg-amber-500/5' : 'border-border'}`} data-testid="approval-meter">
    <div className="flex items-start gap-2.5">
      <Clock3 size={16} className={`mt-0.5 shrink-0 ${times.slowerThanUsual || tooSoon ? 'text-amber-600' : 'text-primary'}`} aria-hidden />
      <div className="min-w-0 space-y-1">
        <div className="font-semibold">{tf('Approval time in {country}', { country: t(times.countryName) })}</div>
        {times.typicalHours !== null && times.mostHours !== null
          ? <p className="text-muted-foreground" data-testid="approval-meter-times">{withinText(times.typicalHours) === withinText(times.mostHours)
            ? tf('Most ads are decided within {most}.', { most: withinText(times.mostHours) })
            : tf('Half of ads are decided within {typical}, and most within {most}.', { typical: withinText(times.typicalHours), most: withinText(times.mostHours) })} <span>{tf('Based on {n} decisions in the last {days} days.', { n: times.decided, days: times.days })}</span></p>
          : <p className="text-muted-foreground" data-testid="approval-meter-times">{t('Too few recent decisions to measure. Reviewers aim to decide within a working day.')}</p>}
        {times.slowerThanUsual && <p className="text-amber-700 dark:text-amber-400" data-testid="approval-meter-slow">{tf('The queue is slower than usual: the oldest ad has waited {hours}.', { hours: hoursText(times.oldestWaitingHours ?? 0) })}</p>}
        {tooSoon && <div className="flex flex-wrap items-center gap-2 pt-0.5" data-testid="approval-meter-too-soon">
          <span className="text-amber-800 dark:text-amber-300">{tf('Your start may come before approval. We suggest {when} or later.', { when: dayAndTime(times.suggestedStart) })}</span>
          {onUseStart && <button type="button" className="inline-flex min-h-[44px] items-center rounded-full border border-amber-500/50 px-3.5 text-[14px] font-semibold text-amber-800 hover:bg-amber-500/10 dark:text-amber-200" onClick={() => onUseStart(times.suggestedStart)} data-testid="button-use-suggested-start">{t('Use that start')}</button>}
        </div>}
      </div>
    </div>
  </div>;
}

/** On an ad that's waiting: how long it has waited, against the usual time. */
export function ApprovalEta({ country, sentAt }: { country: string | undefined; sentAt: string }) {
  const times = useApprovalTimes(country);
  if (!times) return null;
  const waited = (Date.now() - Date.parse(sentAt)) / 3_600_000;
  const usual = times.mostHours;
  const late = usual !== null && waited > usual * 1.25 && waited > 2;
  return <p className={`text-[13px] ${late ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`} data-testid="approval-eta">
    {usual !== null
      ? (late ? tf('Waiting {waited}, longer than usual. Most ads in {country} are decided within {most}.', { waited: hoursText(waited), country: t(times.countryName), most: withinText(usual) })
        : tf('Waiting {waited}. Most ads in {country} are decided within {most}.', { waited: hoursText(waited), country: t(times.countryName), most: withinText(usual) }))
      : tf('Waiting {waited}. Reviewers aim to decide within a working day.', { waited: hoursText(waited) })}
  </p>;
}
