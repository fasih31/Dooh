import type { DailyHours } from "../governance/token";
import { family } from "../ai/pricing";
import { utcOffsetMinutesOf, weekendDaysOf } from "./countries";

/**
 * How busy a place is hour by hour, used to forecast views for the hours a
 * brand books. The curves are ORKIVA's own, by kind of venue; nothing is
 * looked up outside.
 */

/** How busy each kind of venue is through the day, as a share of its busiest hour. */
export const PROFILES: Record<string, { weekday: number[]; weekend: number[] }> = {
  retail: { weekday: curve([[0, 0.1], [9, 0.3], [11, 0.55], [14, 0.65], [17, 0.85], [19, 1], [21, 0.9], [23, 0.35]]), weekend: curve([[0, 0.15], [9, 0.3], [11, 0.65], [14, 0.9], [17, 1], [20, 1], [22, 0.75], [23, 0.45]]) },
  transit: { weekday: curve([[0, 0.15], [5, 0.25], [7, 1], [9, 0.8], [12, 0.5], [16, 0.75], [18, 1], [20, 0.6], [23, 0.25]]), weekend: curve([[0, 0.2], [7, 0.3], [10, 0.6], [14, 0.7], [18, 0.75], [21, 0.55], [23, 0.3]]) },
  office: { weekday: curve([[0, 0.05], [6, 0.15], [8, 0.9], [9, 1], [12, 0.85], [13, 0.9], [17, 0.85], [19, 0.3], [23, 0.05]]), weekend: curve([[0, 0.05], [10, 0.15], [14, 0.2], [18, 0.15], [23, 0.05]]) },
  fitness: { weekday: curve([[0, 0.05], [5, 0.5], [7, 0.9], [9, 0.5], [12, 0.45], [17, 0.9], [19, 1], [21, 0.6], [23, 0.15]]), weekend: curve([[0, 0.05], [7, 0.5], [9, 0.9], [11, 0.8], [16, 0.6], [19, 0.6], [23, 0.15]]) },
  luxury: { weekday: curve([[0, 0.05], [10, 0.4], [13, 0.6], [17, 0.8], [20, 1], [22, 0.6], [23, 0.2]]), weekend: curve([[0, 0.1], [10, 0.5], [13, 0.8], [17, 1], [20, 1], [22, 0.7], [23, 0.3]]) },
  outdoor: { weekday: curve([[0, 0.2], [6, 0.45], [8, 0.95], [10, 0.7], [13, 0.65], [17, 1], [19, 0.9], [22, 0.5], [23, 0.3]]), weekend: curve([[0, 0.3], [8, 0.4], [11, 0.7], [16, 0.85], [19, 1], [22, 0.75], [23, 0.45]]) },
  indoor: { weekday: curve([[0, 0.1], [8, 0.4], [12, 0.7], [17, 0.85], [19, 1], [22, 0.6], [23, 0.25]]), weekend: curve([[0, 0.15], [10, 0.5], [14, 0.85], [18, 1], [21, 0.85], [23, 0.4]]) },
};

export function curve(points: Array<[number, number]>): number[] {
  const out: number[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const after = points.findIndex(([h]) => h >= hour);
    if (after === -1) { out.push(points.at(-1)![1]); continue; }
    const [h1, v1] = points[after]!;
    if (h1 === hour || after === 0) { out.push(v1); continue; }
    const [h0, v0] = points[after - 1]!;
    out.push(v0 + ((v1 - v0) * (hour - h0)) / (h1 - h0));
  }
  return out;
}


export type DayProfile = { weekday: number[]; weekend: number[] };

/** The busy-hours curve for a screen, from its venue and name. */
export function profileFor(screen: { venue?: string; name?: string; area?: string }): DayProfile {
  return PROFILES[family(`${screen.venue ?? ""} ${screen.name ?? ""}`)] ?? PROFILES["indoor"]!;
}

/** Weekend days (0 = Sunday), from the country's settings: Saturday and Sunday in the UAE, Friday and Saturday in Saudi Arabia and Qatar. */
export const weekendDays = (country: unknown): number[] => weekendDaysOf(country);

const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number) as [number, number]; return h * 60 + m; };

/** For each hour of the day, the share of it inside the hours given (all of it when none). */
export function hourCover(hours: DailyHours | null | undefined): number[] {
  if (!hours) return new Array<number>(24).fill(1);
  const start = mins(hours.start);
  const length = (mins(hours.end) - start + 1_440) % 1_440 || 1_440;
  // The booked minutes as one or two stretches inside a single day.
  const stretches: Array<[number, number]> = start + length <= 1_440 ? [[start, start + length]] : [[start, 1_440], [0, start + length - 1_440]];
  return Array.from({ length: 24 }, (_, hour) => stretches.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, hour * 60 + 60) - Math.max(a, hour * 60)), 0) / 60);
}

const both = (a: number[], b: number[]) => a.map((value, hour) => Math.min(value, b[hour]!));
const weigh = (profile: number[], cover: number[]) => profile.reduce((sum, busy, hour) => sum + busy * cover[hour]!, 0);

/**
 * Share of a screen's daily audience that passes in the booked hours, for a
 * day of the given kind. Busy hours count for more than quiet ones.
 */
export function bookedShare(profile: number[], open: DailyHours | null | undefined, booked: DailyHours | null | undefined): number {
  if (!booked) return 1;
  const on = hourCover(open);
  const all = weigh(profile, on);
  return all > 0 ? weigh(profile, both(on, hourCover(booked))) / all : 0;
}

/** The booked share over a whole week (five weekdays, two weekend days). */
export function weekShare(profile: DayProfile, open: DailyHours | null | undefined, booked: DailyHours | null | undefined): number {
  if (!booked) return 1;
  const on = hourCover(open);
  const slice = both(on, hourCover(booked));
  const all = 5 * weigh(profile.weekday, on) + 2 * weigh(profile.weekend, on);
  return all > 0 ? (5 * weigh(profile.weekday, slice) + 2 * weigh(profile.weekend, slice)) / all : 0;
}

/** How a weekday or weekend day compares with the average day of the week (1 = average). */
export function dayFactor(profile: DayProfile, open: DailyHours | null | undefined, weekend: boolean): number {
  const on = hourCover(open);
  const weekday = weigh(profile.weekday, on);
  const end = weigh(profile.weekend, on);
  const average = (5 * weekday + 2 * end) / 7;
  return average > 0 ? (weekend ? end : weekday) / average : 1;
}

/** Seconds a day the screen is on during the booked hours. */
export function bookedSeconds(open: DailyHours | null | undefined, booked: DailyHours | null | undefined): number {
  return Math.round(both(hourCover(open), hourCover(booked)).reduce((sum, value) => sum + value, 0) * 3_600);
}

const DAY_MS = 86_400_000;
const MAX_DAYS = 92;

/**
 * Each booked day as a share of an average full day's audience: weekdays and
 * weekends differ, and only the booked hours count. Summed, it's the number of
 * "average days" of audience the booking gets. Long bookings repeat the same weekly pattern.
 */
export function audienceDays(profile: DayProfile, open: DailyHours | null | undefined, booked: DailyHours | null | undefined, from: Date, days: number, country: unknown): Array<{ date: string; weekend: boolean; share: number }> {
  const offset = utcOffsetMinutesOf(country) * 60_000;
  const weekend = new Set(weekendDays(country));
  return Array.from({ length: Math.min(days, MAX_DAYS) }, (_, index) => {
    const local = new Date(from.getTime() + index * DAY_MS + offset);
    const isWeekend = weekend.has(local.getUTCDay());
    return { date: local.toISOString().slice(0, 10), weekend: isWeekend, share: dayFactor(profile, open, isWeekend) * bookedShare(isWeekend ? profile.weekend : profile.weekday, open, booked) };
  });
}

/** The sum of audienceDays, scaled up for bookings longer than the days worked out one by one. */
export function audienceDayTotal(list: Array<{ share: number }>, days: number): number {
  const sum = list.reduce((total, day) => total + day.share, 0);
  return list.length && days > list.length ? (sum / list.length) * days : sum;
}
