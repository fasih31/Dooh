import { dubaiInput, fromDubai } from './booking-time.ts';

/**
 * Whole days for a booking. Most ads run from the morning of one day to the night of another, so the booking
 * keeps its start and end as Dubai date and time ("2027-01-05T00:00" to "2027-01-18T23:59") and the calendar
 * only ever changes the days. Exact times are still possible under the optional fold.
 */
const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

export const dayOf = (local: string): string => local.slice(0, 10);
export const todayInDubai = (now = new Date()): string => dayOf(dubaiInput(now));
export const addDays = (day: string, n: number): string => new Date(at(day) + n * DAY_MS).toISOString().slice(0, 10);
/** Days from the first to the last, counting both. */
export const daysInRange = (from: string, to: string): number => Math.round((at(to) - at(from)) / DAY_MS) + 1;
export const startOfDay = (day: string): string => (day ? `${day}T00:00` : '');
export const endOfDay = (day: string): string => (day ? `${day}T23:59` : '');
/** True when the booking runs for whole days, so only its days need showing. */
export const isWholeDays = (from: string, to: string): boolean => (!from || from.endsWith('T00:00')) && (!to || to.endsWith('T23:59'));
/** The first day that begins at or after this moment. */
export const firstWholeDay = (moment: string | number | Date): string => {
  const local = dubaiInput(new Date(moment));
  return local.endsWith('T00:00') ? dayOf(local) : addDays(dayOf(local), 1);
};
/** A booking that starts today starts now: the hours that have gone aren't sent or paid for. */
export const startInstant = (from: string, now = new Date()): Date => {
  const start = fromDubai(from);
  return dayOf(from) === todayInDubai(now) && start.getTime() < now.getTime() ? now : start;
};
/** True when a start can still be booked: today or later, and not an hour that has gone. */
export const stillAhead = (from: string, now = new Date()): boolean => Boolean(from) && (from.endsWith('T00:00') ? dayOf(from) >= todayInDubai(now) : fromDubai(from).getTime() > now.getTime());

/**
 * The day a booking may start on. Dates picked before the screens (from a link, the filter or a plan) can begin
 * sooner than the ad is likely to be approved: the start then moves, and the last day stays where the person put it.
 */
export function afterEarliest(from: string, to: string, earliest: string): { from: string; to: string } | null {
  if (!from || !to || !isWholeDays(from, to) || dayOf(from) >= earliest) return null;
  const length = daysInRange(dayOf(from), dayOf(to));
  const last = dayOf(to) >= earliest ? dayOf(to) : addDays(earliest, length - 1);
  return { from: startOfDay(earliest), to: endOfDay(last) };
}
