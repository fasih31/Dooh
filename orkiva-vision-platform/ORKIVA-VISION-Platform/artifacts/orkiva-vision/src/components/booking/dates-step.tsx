import { useId, useState } from 'react';
import { CalendarCheck2, ChevronDown, Plus } from 'lucide-react';
import { field, h2Class, label, Problem, quiet } from '@/components/app-ui';
import { ChosenRow, mainButton, Row, Rows, Sheet } from '@/components/rows';
import { Over } from '@/components/booking/over';
import { PlacePhoto } from '@/components/booking/place-photo';
import { daysCounted, fmtDay, screensCounted } from '@/components/booking/words';
import { DateRangePicker } from '@/components/date-range-picker';
import { useNarrow } from '@/components/screen-filters';
import { dayOf, endOfDay, isWholeDays, startOfDay, todayInDubai } from '@/lib/booking-dates';
import { fmtDate } from '@/lib/dates';
import { freeDays, isPrinted, type BookableScreen } from '@/lib/market-client';
import { placeKind } from '@/lib/kinds';
import { placeList, placeName } from '@/lib/place-names';
import { useDayCounts } from '@/lib/screen-filter-dates';
import { t, tf } from '@/lib/site-lang';
import { SwapSuggestions } from '@/pages/market-extras';

export type MomentAction = 'always' | 'show' | 'pause' | 'boost';
export type Moment = { action: MomentAction; text: string };
export type LiveText = { text: string; position: 'top' | 'bottom' };
export type DailyHours = { start: string; end: string };

const longDay = (day: string) => fmtDate(`${day}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }, 'en-GB');

/** The screens in this booking in one row, so the calendar comes first. Change opens them all, to take one out or go back for more. */
export function PickedScreens({ screens, onRemove, onAdd }: { screens: BookableScreen[]; onRemove: (id: string) => void; onAdd: () => void }) {
  const [open, setOpen] = useState(false);
  if (!screens.length) return null;
  const names = screens.map((s) => placeName(s.name, s.nameAr));
  return <>
    <ChosenRow testId="picked-screens" kind={placeKind(screens[0]!.venue, screens[0]!.name)} title={screensCounted(screens.length)} line={`${placeList(names.slice(0, 2))}${names.length > 2 ? ` ${tf('and {n} more', { n: names.length - 2 })}` : ''}`} onChange={() => setOpen(true)} />
    {open && <Over><Sheet title={t('Screens in this booking')} onClose={() => setOpen(false)} testId="picked-sheet"
      footer={<button type="button" className={`${mainButton} sm:!w-full`} onClick={() => { setOpen(false); onAdd(); }} data-testid="button-add-screens"><Plus size={18} aria-hidden /> {t('Add screens')}</button>}>
      <Rows>{screens.map((s, index) => <Row key={s.id} testId={`picked-${s.id}`} lead={<PlacePhoto src={s.photos?.[0]} venue={s.venue} name={s.name} className="h-12 w-16 rounded-lg" />} title={names[index]} line={placeName(s.area, s.areaAr)}
        end={<button type="button" className="inline-flex min-h-[44px] items-center px-1 text-[15px] font-semibold text-destructive hover:underline" onClick={() => { if (screens.length === 1) setOpen(false); onRemove(s.id); }} aria-label={tf('Remove {name}', { name: names[index]! })} data-testid={`remove-${s.id}`}>{t('Remove')}</button>} />)}</Rows>
    </Sheet></Over>}
  </>;
}

/**
 * Step 2, the dates. The calendar is the whole step for most people: it strikes the days a picked screen is taken,
 * starts at the first day an ad can be approved for, and works in whole days. Exact times, daily hours, moments
 * and live text sit together in one fold.
 */
export function DatesStep({ screens, from, to, onDates, earliest, earliestWhy, moved, soon, onUseEarliest, hours, onHours, moment, onMoment, live, onLive, problem, onSwap }: {
  screens: BookableScreen[]; from: string; to: string; onDates: (from: string, to: string) => void;
  /** The first day that leaves time for approval (and printing), and which of the two holds it back. */ earliest: string; earliestWhy: 'approval' | 'print' | null;
  /** The start was moved to that day. */ moved: boolean;
  /** An exact start that comes before approval is likely. */ soon: boolean; onUseEarliest: () => void;
  hours: DailyHours; onHours: (hours: DailyHours) => void; moment: Moment; onMoment: (moment: Moment) => void; live: LiveText; onLive: (live: LiveText) => void;
  problem: string; onSwap: (oldId: string, newId: string) => void;
}) {
  const uid = useId();
  const narrow = useNarrow();
  const [months, setMonths] = useState<string[]>([]);
  const ids = screens.map((s) => s.id);
  const counts = useDayCounts(freeDays, 'brand', ids, months, ids.length > 0);
  const printed = screens.filter((s) => isPrinted(s.details));
  const whole = isWholeDays(from, to);
  const dailyHours = !printed.length && hours.start && hours.end ? hours : undefined;
  const extras = [
    !whole && from && to ? tf('from {from} to {to}', { from: fmtDay(from), to: fmtDay(to) }) : '',
    dailyHours ? tf('{start} to {end} daily', { start: hours.start, end: hours.end }) : '',
    moment.action !== 'always' && moment.text.trim() ? moment.text.trim() : '',
    live.text.trim() ? t('Live text over the ad') : '',
  ].filter(Boolean);
  const [more, setMore] = useState(extras.length > 0);

  return <section className="space-y-4">
    <h2 className={h2Class}>{t('When should it play?')}</h2>
    <div className="sf-vars" data-testid="booking-calendar">
      <DateRangePicker from={dayOf(from)} to={dayOf(to)} min={earliest} today={todayInDubai()} months={narrow ? 1 : 2} every lengths counts={counts} onMonths={setMonths}
        onChange={(a, b) => onDates(startOfDay(a), endOfDay(b))} />
    </div>
    {soon ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-amber-700 dark:text-amber-400" data-testid="start-too-soon">
      <span>{t('This start may come before the ad is approved.')}</span>
      <button type="button" className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4" onClick={onUseEarliest} data-testid="button-use-suggested-start">{tf('Start on {date}', { date: longDay(earliest) })}</button>
    </div> : earliestWhy && <p className="flex items-start gap-2 text-[15px] text-muted-foreground" role={moved ? 'status' : undefined} data-testid="earliest-start">
      <CalendarCheck2 size={16} className="mt-[3px] shrink-0" aria-hidden />
      {earliestWhy === 'print' ? tf('First day: {date}, so there is time to print and put it up.', { date: longDay(earliest) })
        : moved ? tf('Your start moved to {date}, to leave time for approval.', { date: longDay(earliest) }) : tf('First day: {date}, to leave time for approval.', { date: longDay(earliest) })}
    </p>}
    {printed.length > 0 && <p className="text-[15px] text-muted-foreground" data-testid="printed-dates-note">{tf('A printed billboard shows your poster all day, for at least {days}.', { days: daysCounted(Math.max(...printed.map((s) => s.details.minDays ?? 7))) })}</p>}
    <Problem text={problem} />
    <SwapSuggestions screens={ids} from={from} to={to} dailyHours={dailyHours} problem={problem} onDates={(a, b) => onDates(a, b)} onSwap={onSwap} />
    {!printed.length && <details className="group border-t border-border pt-1 text-[15px]" open={more} onToggle={(event) => setMore(event.currentTarget.open)} data-testid="moment-options">
      <summary className="flex min-h-[64px] cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0"><span className="block text-[16px] font-semibold">{t('Exact times, daily hours and moments')}</span><span className="block text-muted-foreground">{extras.length ? extras.join(' · ') : t('(optional)')}</span></span>
        <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 pb-1 pt-2">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><span id={`${uid}-from`} className={label}>{t('From')}</span><input aria-labelledby={`${uid}-from`} type="datetime-local" className={field} value={from} onChange={(e) => onDates(e.target.value, to)} data-testid="input-exact-from" /></div>
          <div><span id={`${uid}-to`} className={label}>{t('To')}</span><input aria-labelledby={`${uid}-to`} type="datetime-local" className={field} value={to} onChange={(e) => onDates(from, e.target.value)} data-testid="input-exact-to" /></div>
          <p className="text-[14px] text-muted-foreground sm:col-span-2">{t('Dates and times are in Dubai time.')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><span id={`${uid}-daily-start`} className={label}>{t("Daily start (screen's local time)")}</span><input aria-labelledby={`${uid}-daily-start`} type="time" className={field} value={hours.start} onChange={(e) => onHours({ ...hours, start: e.target.value })} /></div>
          <div><span id={`${uid}-daily-end`} className={label}>{t('Daily end')}</span><input aria-labelledby={`${uid}-daily-end`} type="time" className={field} value={hours.end} onChange={(e) => onHours({ ...hours, end: e.target.value })} /></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
          <div><span id={`${uid}-moment-action`} className={label}>{t('The ad')}</span><select aria-labelledby={`${uid}-moment-action`} className={field} value={moment.action} onChange={(e) => onMoment({ ...moment, action: e.target.value as MomentAction })} data-testid="select-moment-action">
            <option value="always">{t('Plays all the time')}</option>
            <option value="show">{t('Plays only when…')}</option>
            <option value="pause">{t('Pauses when…')}</option>
            <option value="boost">{t('Plays twice as often when…')}</option>
          </select></div>
          <div><span id={`${uid}-moment-text`} className={label}>{t('Moment, in plain words')}</span><input aria-labelledby={`${uid}-moment-text`} className={field} value={moment.text} onChange={(e) => onMoment({ ...moment, text: e.target.value })} disabled={moment.action === 'always'} maxLength={300} placeholder={t('e.g. in the evening, on weekends, after iftar, between 6pm and 10pm')} data-testid="input-moment" /></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
          <div><span id={`${uid}-live-text`} className={label}>{t('Live text over the ad')}</span><input aria-labelledby={`${uid}-live-text`} className={field} value={live.text} onChange={(e) => onLive({ ...live, text: e.target.value })} maxLength={90} placeholder={t('e.g. Sale ends in {countdown:2027-12-31T23:59}')} data-testid="input-live-line" /></div>
          <div><span id={`${uid}-live-where`} className={label}>{t('Where')}</span><select aria-labelledby={`${uid}-live-where`} className={field} value={live.position} onChange={(e) => onLive({ ...live, position: e.target.value as 'top' | 'bottom' })}><option value="bottom">{t('Bottom')}</option><option value="top">{t('Top')}</option></select></div>
        </div>
        <p className="text-[14px] text-muted-foreground [overflow-wrap:anywhere]">{t('Iftar and prayer times are worked out for the screen\'s city. A prayer time lasts 30 minutes.')} {t('Live values:')} {'{time}'}, {'{iftar}'} ({t('time to iftar')}), {'{countdown:2027-12-31T23:59}'}, {'{days_to:2027-12-31}'}. {t('The reviewer approves the wording and the moment with the ad; the screen fills in only the values.')}</p>
      </div>
    </details>}
  </section>;
}
