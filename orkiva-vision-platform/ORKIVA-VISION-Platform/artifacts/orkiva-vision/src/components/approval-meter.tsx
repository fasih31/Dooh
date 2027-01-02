import { fromDubai } from '@/lib/booking-time';
import { useEffect, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { quiet } from '@/components/app-ui';
import { approvalTimes, type ApprovalTimes } from '@/lib/market-client';
import { counted } from '@/lib/counted';
import { t, tf } from '@/lib/site-lang';
import { fmtDateTime } from '@/lib/dates';

/**
 * The approval-time meter: how long the regulator in a country is taking right
 * now, from real decisions on ORKIVA. Shown while booking, so an ad isn't set
 * to start before it is likely to be approved, and on ads that are waiting.
 */

/** In Arabic these words always follow "within" or "waiting", so the word for two takes that form there. */
export function hoursText(hours: number): string {
  if (hours < 1) return t('under an hour');
  if (hours < 36) return counted(hours < 10 ? Math.max(0.5, Math.round(hours * 2) / 2) : Math.round(hours), { one: '1 hour', two: '2 hours', few: '{n} hours, 3 to 10', many: '{n} hours' });
  return counted(Math.round(hours / 24), { one: '1 day', two: 'For 2 days', few: '{n} days, 3 to 10', many: '{n} days' });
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
  const measured = times.typicalHours !== null && times.mostHours !== null;
  return <div className={`space-y-2 rounded-lg p-3 text-[15px] ${tooSoon ? 'bg-amber-500/10' : 'bg-muted/50'}`} data-testid="approval-meter">
    <p className="flex items-start gap-2"><Clock3 size={15} className={`mt-[3px] shrink-0 ${times.slowerThanUsual || tooSoon ? 'text-amber-600' : 'text-muted-foreground'}`} aria-hidden />
      <span className="min-w-0" data-testid="approval-meter-times"><span className="font-medium">{tf('Approval time in {country}', { country: t(times.countryName) })}</span><span className="block text-muted-foreground">{measured
        ? `${tf('Most ads are decided within {most}.', { most: withinText(times.mostHours!) })} ${tf('Based on {n} decisions in the last {days} days.', { n: times.decided, days: times.days })}`
        : t('Too few recent decisions to measure. Reviewers aim to decide within a working day.')}</span></span></p>
    {times.slowerThanUsual && <p className="text-amber-700 dark:text-amber-400" data-testid="approval-meter-slow">{tf('The queue is slower than usual: the oldest ad has waited {hours}.', { hours: hoursText(times.oldestWaitingHours ?? 0) })}</p>}
    {tooSoon && <div className="flex flex-wrap items-center gap-2" data-testid="approval-meter-too-soon">
      <span className="text-amber-800 dark:text-amber-300">{tf('Your start may come before approval. We suggest {when} or later.', { when: dayAndTime(times.suggestedStart) })}</span>
      {onUseStart && <button type="button" className={quiet} onClick={() => onUseStart(times.suggestedStart)} data-testid="button-use-suggested-start">{t('Use that start')}</button>}
    </div>}
  </div>;
}

/** On an ad that's waiting: how long it has waited, against the usual time. */
export function ApprovalEta({ country, sentAt }: { country: string | undefined; sentAt: string }) {
  const times = useApprovalTimes(country);
  if (!times) return null;
  const waited = (Date.now() - Date.parse(sentAt)) / 3_600_000;
  const usual = times.mostHours;
  const late = usual !== null && waited > usual * 1.25 && waited > 2;
  return <p className={`text-[14px] ${late ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`} data-testid="approval-eta">
    {usual !== null
      ? (late ? tf('Waiting {waited}, longer than usual. Most ads in {country} are decided within {most}.', { waited: hoursText(waited), country: t(times.countryName), most: withinText(usual) })
        : tf('Waiting {waited}. Most ads in {country} are decided within {most}.', { waited: hoursText(waited), country: t(times.countryName), most: withinText(usual) }))
      : tf('Waiting {waited}. Reviewers aim to decide within a working day.', { waited: hoursText(waited) })}
  </p>;
}
