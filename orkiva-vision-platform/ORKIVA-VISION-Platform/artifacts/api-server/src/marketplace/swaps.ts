import type { SessionClaims } from "../auth/session";
import { arabicOf } from "./place-names";
import { governanceStore } from "../governance/store";
import { clean, GovernanceError } from "../governance/service";
import type { DailyHours } from "../governance/token";
import { detailsOf, getListing, placeFor, quoteBooking, quoteData, type Quote, type QuoteData } from "./commerce";
import { currencyOf, type Country } from "./countries";
import { bookableScreens } from "./submissions";
import { spaceOf } from "./spaces";

/**
 * Busy-day swaps.
 *
 * When a brand picks dates on which a screen is full, closed or paused, this
 * finds what would work instead: the nearest dates of the same length on which
 * every picked screen is free, and, for each screen that can't run, a few
 * similar screens nearby that are free on the brand's own dates.
 *
 * It runs inside ORKIVA on the marketplace's own data, with plain rules and
 * arithmetic, and calls no outside service. It shows brands only what they can
 * already see when booking: the screen's name, area, price and views. It never
 * shows who else booked a screen or why an owner closed a day.
 */

type Bookable = Awaited<ReturnType<typeof bookableScreens>>[number];

/** Reasons a screen can't run on the picked dates that another date or screen can fix. */
const SWAPPABLE = new Set(["SCREEN_FULL", "SCREEN_CLOSED", "SCREEN_PAUSED", "SCREEN_NOT_LISTED", "PRINTED_LEAD_TIME", "SCREEN_PERMIT", "SCREEN_PERMIT_ENDS", "SCREEN_PERMIT_RENEWING"]);
const DAY = 86_400_000;
const MAX_SHIFT_DAYS = 45;
const MAX_DATE_OPTIONS = 3;
const MAX_SCREEN_OPTIONS = 3;
const MAX_DISTANCE_KM = 25;
/** Screens that get suggestions in one answer, and how many similar screens are priced for each. */
const MAX_SWAPPED = 10;
const MAX_PRICED = 15;

export type DateOption = { validFrom: string; validTo: string; shiftDays: number; totalAed: number; currency: string; views: number };
export type ScreenOption = {
  id: string; name: string; area: string; venue: string; dailyAed: number; currency: string;
  distanceKm: number; dailyViews: number; reasons: string[]; totalAed: number;
};
export type Swap = { screenId: string; screenName: string; screenNameAr?: string | null; problem: string; code: string; options: ScreenOption[] };
export type SwapResult = { fits: boolean; problem: string | null; dates: DateOption[]; swaps: Swap[] };

async function tryQuote(screens: string[], from: Date, to: Date, hours: DailyHours | undefined, org: string, data: QuoteData): Promise<{ quote: Quote } | { code: string; message: string }> {
  try {
    return { quote: await quoteBooking(screens, from, to, hours, org, data) };
  } catch (error) {
    if (error instanceof GovernanceError) return { code: error.code, message: error.message };
    throw error;
  }
}

/** Distance in km between two points on the Earth. */
export function kmBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const money = (amount: number, currency: string) => `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
const where = (row: Pick<Bookable, "id" | "area" | "latitude" | "longitude">) => placeFor({ id: row.id, area: row.area }, { latitude: row.latitude, longitude: row.longitude });

/**
 * How alike two screens are, lower is closer: distance counts most, then the
 * price and the daily views. A screen of the other kind (printed or digital) is
 * never offered, because it needs other artwork and other lead times.
 */
export function likeness(picked: Bookable, other: Bookable) {
  if (picked.details.format !== other.details.format) return null;
  const km = kmBetween(where(picked), where(other));
  const sameArea = picked.area.trim().toLowerCase() === other.area.trim().toLowerCase();
  if (!sameArea && km > MAX_DISTANCE_KM) return null;
  const price = Math.abs(Math.log(Math.max(1, other.dailyAed) / Math.max(1, picked.dailyAed)));
  const views = picked.dailyViews > 0 && other.dailyViews > 0 ? Math.abs(Math.log(other.dailyViews / picked.dailyViews)) : 0.5;
  const venue = picked.venue.trim().toLowerCase() === other.venue.trim().toLowerCase() ? 0 : 0.3;
  return { score: km / 4 + (sameArea ? 0 : 0.6) + price * 2 + views + venue, km, sameArea };
}

function reasonsFor(picked: Bookable, other: Bookable, km: number, sameArea: boolean) {
  const reasons: string[] = [];
  reasons.push(sameArea ? (km < 0.5 ? "Same area, a short walk away" : `Same area, ${round1(km)} km away`) : `${round1(km)} km away in ${other.area}`);
  const diff = other.dailyAed - picked.dailyAed;
  if (Math.abs(diff) < Math.max(1, picked.dailyAed * 0.05)) reasons.push("About the same price a day");
  else reasons.push(`Costs ${money(Math.abs(diff), other.currency)} ${diff < 0 ? "less" : "more"} a day`);
  if (picked.dailyViews > 0 && other.dailyViews > 0) {
    const ratio = other.dailyViews / picked.dailyViews;
    reasons.push(ratio > 1.1 ? `About ${Math.round((ratio - 1) * 100)}% more views a day` : ratio < 0.9 ? `About ${Math.round((1 - ratio) * 100)}% fewer views a day` : "About the same views a day");
  }
  if (picked.venue.trim().toLowerCase() === other.venue.trim().toLowerCase()) reasons.push(`Same type of venue: ${other.venue.trim()}`);
  return reasons;
}

/** Shifts tried in order of how close they are: +1, -1, +2, -2 and so on. */
function shiftsNearestFirst(max: number) {
  const out: number[] = [];
  for (let step = 1; step <= max; step += 1) out.push(step, -step);
  return out;
}

export async function swapsFor(session: SessionClaims, input: Record<string, unknown>): Promise<SwapResult> {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Swaps are for brands booking screens");
  const screens = Array.isArray(input.screens) ? [...new Set(input.screens.map((id) => clean(id, 20)).filter(Boolean))].slice(0, 50) : [];
  if (!screens.length) throw new GovernanceError(422, "SCREENS_REQUIRED", "Pick at least one screen");
  const from = new Date(clean(input.validFrom, 40));
  const to = new Date(clean(input.validTo, 40));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new GovernanceError(422, "WINDOW_INVALID", "Give a start and an end after it");
  if (to.getTime() - from.getTime() > 366 * DAY) throw new GovernanceError(422, "WINDOW_TOO_LONG", "An ad can run for at most one year per approval");
  const raw = input.dailyHours as Partial<DailyHours> | undefined;
  const hours = raw?.start && raw.end ? { start: clean(raw.start, 5), end: clean(raw.end, 5) } : undefined;
  const org = session.organizationId;

  // Screens, prices, bookings and closed days are read once for the whole answer; every try below works on them in memory.
  const pickedData = await quoteData(screens);
  const first = await tryQuote(screens, from, to, hours, org, pickedData);
  if ("quote" in first) return { fits: true, problem: null, dates: [], swaps: [] };

  // 1. The nearest dates of the same length on which every picked screen is free.
  const dates: DateOption[] = [];
  const today = Date.now() - DAY / 2;
  for (const shift of shiftsNearestFirst(MAX_SHIFT_DAYS)) {
    if (dates.length >= MAX_DATE_OPTIONS) break;
    const start = new Date(from.getTime() + shift * DAY);
    if (start.getTime() < today) continue;
    const end = new Date(to.getTime() + shift * DAY);
    const tried = await tryQuote(screens, start, end, hours, org, pickedData);
    if ("quote" in tried) {
      dates.push({ validFrom: start.toISOString(), validTo: end.toISOString(), shiftDays: shift, totalAed: tried.quote.totalAed, currency: tried.quote.currency, views: tried.quote.views });
    } else if (!SWAPPABLE.has(tried.code)) {
      // Something other than busy days is wrong, like daily hours outside a screen's hours. Moving the dates won't fix it.
      break;
    }
  }
  dates.sort((a, b) => Math.abs(a.shiftDays) - Math.abs(b.shiftDays) || a.shiftDays - b.shiftDays);

  // 2. For each screen that can't run on the brand's own dates, similar free screens nearby.
  const pool = await bookableScreens();
  const byId = new Map(pool.map((row) => [row.id, row]));
  const swaps: Swap[] = [];
  const similar = new Map<string, Array<{ other: Bookable; like: NonNullable<ReturnType<typeof likeness>>; picked: Bookable }>>();
  for (const id of screens) {
    if (swaps.length >= MAX_SWAPPED) break;
    const alone = await tryQuote([id], from, to, hours, org, pickedData);
    if ("quote" in alone || !SWAPPABLE.has(alone.code)) continue;
    const screen = pickedData.screens.get(id);
    const picked = byId.get(id) ?? (screen ? await describeUnlisted(id) : null);
    const swap: Swap = { screenId: id, screenName: screen?.name ?? id, screenNameAr: screen?.nameAr ?? null, problem: alone.message, code: alone.code, options: [] };
    swaps.push(swap);
    if (!picked) continue;
    similar.set(id, pool
      .filter((other) => other.id !== id && !screens.includes(other.id) && other.country === picked.country)
      .map((other) => ({ other, like: likeness(picked, other) }))
      .filter((row): row is { other: Bookable; like: NonNullable<ReturnType<typeof likeness>> } => row.like !== null)
      .sort((a, b) => a.like.score - b.like.score)
      .slice(0, MAX_PRICED)
      .map((row) => ({ ...row, picked })));
  }
  const otherData = await quoteData([...new Set([...similar.values()].flatMap((rows) => rows.map((row) => row.other.id)))]);
  for (const swap of swaps) {
    for (const { other, like, picked } of similar.get(swap.screenId) ?? []) {
      if (swap.options.length >= MAX_SCREEN_OPTIONS) break;
      const free = await tryQuote([other.id], from, to, hours, org, otherData);
      if (!("quote" in free)) continue;
      swap.options.push({
        id: other.id, name: other.name, area: other.area, venue: other.venue, dailyAed: other.dailyAed, currency: other.currency,
        distanceKm: round1(like.km), dailyViews: other.dailyViews, reasons: reasonsFor(picked, other, like.km, like.sameArea), totalAed: free.quote.totalAed,
      });
    }
  }
  return { fits: false, problem: first.message, dates, swaps };
}

/**
 * A picked screen that dropped out of the bookable list (paused, or its price
 * removed) is still compared by where it is and what it was last listed at.
 */
async function describeUnlisted(id: string): Promise<Bookable | null> {
  const screen = await governanceStore().getScreen(id);
  if (!screen) return null;
  const listing = (await getListing(id))?.data ?? null;
  const country = (listing?.country ?? screen.country ?? "AE") as Country;
  return {
    id, name: screen.name, area: screen.area, venue: screen.venue, ...arabicOf(screen), owner: screen.ownerOrganizationName, dailyAed: listing?.dailyAed ?? 0,
    slots: listing?.slots ?? 1, latitude: listing?.latitude ?? null, longitude: listing?.longitude ?? null, country, currency: currencyOf(country),
    details: detailsOf(listing), dailyViews: 0, audienceSource: "estimate", cpmAed: null, pricedByViews: false,
  } as unknown as Bookable;
}
