import { fromDubai } from '@/lib/booking-time';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import type { TargetAge } from '@/lib/market-client';
import { countText } from '@/lib/site-count';
import { siteLang, t, tf } from '@/lib/site-lang';

/**
 * Small words the booking pages, the results page and the review queue share: counts, ages, sizes
 * and times, each right in both languages.
 */

/** On a phone a step's card gives its room to the text: no frame, no inner padding, so nothing sits three boxes deep. */
export const flatOnPhone = 'max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0';
export const verdictText = { clear: 'Looks fine', needs_changes: 'Needs changes', likely_refused: 'Likely to be refused' } as const;
export const verdictTone = { clear: 'text-emerald-700 dark:text-emerald-400', needs_changes: 'text-amber-700 dark:text-amber-400', likely_refused: 'text-destructive' } as const;
/** A booking's date and time as people read it, in Dubai time. */
export const fmtDay = (local: string) => { const d = fromDubai(local); return Number.isNaN(d.getTime()) ? local.replace('T', ' ') : fmtDateTime(d, { timeZone: 'Asia/Dubai', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, 'en-GB'); };
/** A comma between items in the reader's language. */
export const listSep = () => (siteLang() === 'ar' ? '، ' : ', ');
/** "(estimate)" stays on the line with the words before it, so it never wraps onto a line of its own. */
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
export const daysCounted = (n: number) => countText(n, 'day');
/** Planned for anyone under 18, in part or in whole. */
export const aimedAtMinors = (age: TargetAge | undefined) => Boolean(age && ((age.min !== null && age.min < 18) || (age.max !== null && age.max < 18)));
export const ageWords = (min: number | null, max: number | null) => min === null && max === null ? t('Anyone') : max === null ? tf('{min} and over', { min: min ?? 0 }) : `${min ?? 0}–${max}`;

export const pct = (share: number) => `${Math.round(share * 1000) / 10}%`;
export const shortDay = (date: string) => fmtDate(`${date}T12:00:00Z`, { weekday: 'short', day: 'numeric', timeZone: 'UTC' }, 'en-GB');
export const kg = (value: number) => (value >= 1000 ? `${(value / 1000).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${t('tonnes')}` : `${value.toLocaleString('en-US', { maximumFractionDigits: value < 10 ? 2 : 0 })} ${t('kg')}`);
export const grams = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: value < 100 ? 1 : 0 })} ${t('g')}`;
export const kwh = (value: number) => `${value.toLocaleString('en-US', { maximumFractionDigits: value < 10 ? 2 : 0 })} ${t('kWh')}`;
export const sourceText = { counter: "from a people counter the owner fitted", owner: "the owner's own figure", estimate: 'ORKIVA estimate from the type of venue' } as const;

const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** True when every minute of the wanted daily hours is inside the screen's own hours (either may run past midnight). Mirrors hoursFit on the server. */
export function hoursFit(open: { start: string; end: string } | null, wanted: { start: string; end: string } | null | undefined): boolean {
  if (!open || !wanted) return true;
  const from = minuteOf(open.start), to = minuteOf(open.end), start = minuteOf(wanted.start);
  const inside = (m: number) => (from < to ? m >= from && m < to : m >= from || m < to);
  const length = (minuteOf(wanted.end) - start + 1440) % 1440;
  for (let step = 0; step < length; step += 5) if (!inside((start + step) % 1440)) return false;
  return true;
}
