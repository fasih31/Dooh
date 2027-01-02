import type { ScreenRecord } from "../governance/store";
import { GovernanceError } from "../governance/service";
import type { DailyHours } from "../governance/token";
import { recordStore, type StoredRecord } from "./records";

/**
 * How many people see a screen, so brands can compare screens by audience and
 * price per 1000 views, the way the big DOOH exchanges sell.
 *
 * Three sources, best first:
 * - counter: a people counter or camera at the screen reports daily counts
 *   through the player API (counts only, no images or personal data). The
 *   average of the last 14 days is used once 3 days are in.
 * - owner: the owner gives a daily figure, from their own footfall data.
 * - estimate: ORKIVA estimates from the kind of venue and the opening hours,
 *   and says so wherever the number shows.
 */

export type AudienceSource = "counter" | "owner" | "estimate";
export type Reach = { dailyViews: number; source: AudienceSource; countedDays?: number };

/** Kept on the listing. */
export type ListingAudience = { dailyViews: number | null; cpmAed: number | null };

export type AudienceCount = { screenId: string; date: string; views: number; reportedAt: string };

/** Rough people per day passing a screen in each kind of UAE venue, for a screen on all day. */
const VENUE_VIEWS: Array<[RegExp, number]> = [
  [/airport|terminal/i, 40_000],
  [/highway|motorway|road|street|billboard|bridge|roadside|szr|e11|e311/i, 60_000],
  [/metro|station|tram|bus/i, 30_000],
  [/mall|shopping|souk|market|outlet/i, 25_000],
  [/stadium|arena|event|expo/i, 20_000],
  [/beach|walk|promenade|jbr|marina walk|corniche/i, 15_000],
  [/university|college|school|campus/i, 6_000],
  [/office|tower|business|tecom|difc|adgm/i, 5_000],
  [/hotel|resort/i, 3_000],
  [/hospital|clinic|pharmacy/i, 2_500],
  [/gym|fitness|club/i, 1_500],
  [/restaurant|cafe|café|coffee|food/i, 1_200],
];
const DEFAULT_VIEWS = 8_000;
const COUNTER_DAYS = 14;
const COUNTER_MINIMUM = 3;

const minutes = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number) as [number, number]; return h * 60 + m; };
/** Share of the day a screen is switched on: 1 when all day. */
export function openShare(open: DailyHours | null | undefined): number {
  if (!open) return 1;
  const length = (minutes(open.end) - minutes(open.start) + 1_440) % 1_440 || 1_440;
  return length / 1_440;
}

/** ORKIVA's estimate from the venue and area names and the opening hours. */
export function estimateViews(screen: Pick<ScreenRecord, "venue" | "area" | "name">, open: DailyHours | null | undefined): number {
  const text = `${screen.venue} ${screen.name} ${screen.area}`;
  const base = VENUE_VIEWS.find(([pattern]) => pattern.test(text))?.[1] ?? DEFAULT_VIEWS;
  // Most of a day's footfall falls in the busy hours, so a screen on for half the day still sees most of it.
  const share = Math.min(1, 0.25 + 0.85 * openShare(open));
  return Math.round((base * share) / 100) * 100;
}

/** Reads an owner's daily views and price per 1000 views from a listing form. */
export function readAudience(input: Record<string, unknown>, existing: ListingAudience | undefined): ListingAudience {
  const keep = existing ?? { dailyViews: null, cpmAed: null };
  const number = (key: "dailyViews" | "cpmAed", min: number, max: number, message: string) => {
    if (input[key] === undefined) return keep[key];
    if (input[key] === null || input[key] === "") return null;
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max) throw new GovernanceError(422, key === "dailyViews" ? "VIEWS_INVALID" : "CPM_INVALID", message);
    return key === "dailyViews" ? Math.round(value) : Math.round(value * 100) / 100;
  };
  return {
    dailyViews: number("dailyViews", 50, 2_000_000, "Give the people who see the screen each day as a number between 50 and 2,000,000"),
    cpmAed: number("cpmAed", 1, 1_000, "Give the price per 1000 views between AED 1 and AED 1,000"),
  };
}

/**
 * The daily price that matches a price per 1000 views: each ad gets its share
 * of the audience (one slot of the rotation).
 */
export function dailyFromCpm(cpmAed: number, dailyViews: number, slots: number): number {
  return Math.max(10, Math.round((cpmAed * dailyViews) / Math.max(1, slots) / 1000));
}

/** Counted days per screen, loaded once for a page that shows many screens. */
export type CountedDays = Map<string, number[]>;

/** With screen ids, only theirs are read. */
export async function loadCounts(now = new Date(), screenIds?: string[]): Promise<CountedDays> {
  const since = new Date(now.getTime() - COUNTER_DAYS * 86_400_000).toISOString().slice(0, 10);
  const counts: CountedDays = new Map();
  for (const row of await recordStore().list<AudienceCount>("audience", {
    // A day is never counted before it happens, so a count from the last days was also saved in them.
    createdFrom: `${since}T00:00:00.000Z`, organizationIds: screenIds, limit: "all",
  })) {
    if (row.data.date < since) continue;
    counts.set(row.data.screenId, [...(counts.get(row.data.screenId) ?? []), row.data.views]);
  }
  return counts;
}

export async function countedAverage(screenId: string, now = new Date(), counts?: CountedDays): Promise<{ average: number; days: number } | null> {
  let views: number[];
  if (counts) views = counts.get(screenId) ?? [];
  else {
    const since = new Date(now.getTime() - COUNTER_DAYS * 86_400_000).toISOString().slice(0, 10);
    views = (await recordStore().list<AudienceCount>("audience", { organizationId: screenId, limit: 60 }))
      .filter((row) => row.data.date >= since).map((row) => row.data.views);
  }
  if (views.length < COUNTER_MINIMUM) return null;
  return { average: Math.round(views.reduce((sum, value) => sum + value, 0) / views.length), days: views.length };
}

/** The best audience figure for a screen. Pass counts from loadCounts when showing many screens. */
export async function reachFor(screen: Pick<ScreenRecord, "id" | "venue" | "area" | "name">, audience: ListingAudience | undefined, open: DailyHours | null | undefined, now = new Date(), counts?: CountedDays): Promise<Reach> {
  const counted = await countedAverage(screen.id, now, counts);
  if (counted) return { dailyViews: counted.average, source: "counter", countedDays: counted.days };
  if (audience?.dailyViews) return { dailyViews: audience.dailyViews, source: "owner" };
  return { dailyViews: estimateViews(screen, open), source: "estimate" };
}

/**
 * Views one ad gets: its slot's share of the audience, for the days and the
 * share of each day booked.
 */
export function viewsFor(reach: Reach, days: number, dayShare: number, slots: number): number {
  return Math.round((reach.dailyViews * days * dayShare) / Math.max(1, slots));
}

export const cpmOf = (amountAed: number, views: number) => (views > 0 ? Math.round((amountAed / views) * 1000 * 100) / 100 : null);

/**
 * Views delivered by actual plays: the people passing while the ad was on
 * screen, which is the daily audience times the seconds it showed over the
 * hours on. The seconds come from what the player reported; only plays with no
 * reported length fall back to the listing's spot length.
 */
export function viewsFromPlays(reach: Reach, plays: number, durationMs: number, spotSeconds: number, open: DailyHours | null | undefined): number {
  const secondsOn = 86_400 * openShare(open);
  const secondsShown = durationMs > 0 ? durationMs / 1000 : plays * spotSeconds;
  return Math.round((reach.dailyViews * secondsShown) / secondsOn);
}

/** A people counter at the screen reports one day's count. Counts only; no images or personal data are accepted. */
export async function recordAudienceCount(screen: ScreenRecord, input: Record<string, unknown>, now = new Date()): Promise<StoredRecord<AudienceCount>> {
  const date = typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : now.toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const oldest = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  if (date > today || date < oldest) throw new GovernanceError(422, "DATE_INVALID", "Report a day from the last 30 days");
  const views = Number(input.views);
  if (!Number.isInteger(views) || views < 0 || views > 2_000_000) throw new GovernanceError(422, "VIEWS_INVALID", "The view count must be a whole number from 0 to 2,000,000");
  const at = now.toISOString();
  const id = `${screen.id}:${date}`;
  const existing = await recordStore().get<AudienceCount>("audience", id);
  const record: StoredRecord<AudienceCount> = {
    kind: "audience", id, organizationId: screen.id, status: "counted", createdAt: existing?.createdAt ?? at, updatedAt: at,
    data: { screenId: screen.id, date, views, reportedAt: at },
  };
  await recordStore().put(record);
  return record;
}
