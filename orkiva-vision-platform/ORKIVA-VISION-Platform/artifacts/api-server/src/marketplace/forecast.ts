import type { SessionClaims } from "../auth/session";
import { governanceStore } from "../governance/store";
import type { DailyHours } from "../governance/token";
import { reachFor, type Reach } from "./audience";
import { adsBookedOn, detailsOf, getListing, isPrinted, quoteFor } from "./commerce";
import { audienceDays, audienceDayTotal, bookedSeconds, hourCover, profileFor } from "./footfall";
import { carbonOf, gramsPerThousand, gridFactor, LIT_HOURS, powerOf, type Power } from "./carbon";
import { atLeast, trackRecordsSafe, type TrackRecord } from "./learning";

/**
 * A forecast for a booking before the brand pays: views each day, a range that
 * says how sure the audience figure is, each screen's share of screen time and
 * plays a day, and the busiest hours. Everything is worked out from ORKIVA's
 * own data: screen counters, owners' figures, the price list and the busy-hours
 * curves. No outside service is used.
 *
 * Once a screen has enough past bookings and plays (see learning.ts), its
 * views are scaled by the share of booked plays it actually played, and the
 * range narrows as the data grows. A note says when that happened.
 */

/** How far the real figure may fall from the forecast, by where the audience number comes from. */
const SPREAD: Record<Reach["source"], number> = { counter: 0.1, owner: 0.25, estimate: 0.4 };
/** More past data, a narrower range. */
const SPREAD_BY_CONFIDENCE: Record<TrackRecord["deliveryConfidence"], number> = { none: 1, low: 1, medium: 0.9, high: 0.8 };

/**
 * How past delivery changes a screen's forecast: views scale by the share of booked plays it played
 * (never above what was booked, never below half), only once the delivery figure is at least medium confidence.
 */
export function pastDelivery(record: Pick<TrackRecord, "deliveryRate" | "deliveryConfidence"> | undefined): { factor: number; spread: number; used: boolean } {
  if (!record || record.deliveryRate === null || !atLeast(record.deliveryConfidence, "medium")) return { factor: 1, spread: 1, used: false };
  return { factor: Math.max(0.5, Math.min(1, record.deliveryRate)), spread: SPREAD_BY_CONFIDENCE[record.deliveryConfidence], used: true };
}

export type ForecastScreen = {
  id: string; name: string; area: string; format: "digital" | "printed"; source: Reach["source"];
  /** People passing in the booked hours on an average day. */
  peopleInHours: number;
  /** The brand's share of the screen's time: one slot of the rotation, and what it is if no more ads book. */
  share: number; shareIfNoMoreBook: number; otherAds: number; slots: number;
  playsPerDay: number | null; spotSeconds: number | null;
  viewsPerDay: number; views: number;
  /** The screen's average power and where that figure came from, then this booking's share of its energy and CO2. */
  watts: number; powerBasis: Power["basis"]; kWh: number; kgCo2e: number;
  /** The share of booked plays the screen played before, when the forecast used it; null otherwise. */
  pastDelivery: number | null;
};
export type Forecast = {
  days: number; country: string; currency: string;
  views: { expected: number; low: number; high: number; ifNoMoreBook: number };
  cpmAed: number | null;
  /** All in (screen time, ORKIVA fee and VAT) per 1000 expected views, the basis the booking's total uses. */
  cpmAllInAed: number | null;
  daily: Array<{ date: string; views: number; weekend: boolean }>;
  busiestHours: { start: string; end: string } | null;
  screens: ForecastScreen[];
  /** Estimated energy and CO2 for the brand's share of the screens' time. */
  carbon: { kWh: number; kgCo2e: number; gramsPerThousandViews: number | null; gridKgPerKwh: number; gridSource: "set" | "default" };
  notes: string[];
};

const hh = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;

export async function forecastFor(session: SessionClaims, input: Record<string, unknown>): Promise<Forecast> {
  const quote = await quoteFor(session, input);
  const raw = input.dailyHours as Partial<DailyHours> | undefined;
  const booked: DailyHours | undefined = raw?.start && raw.end ? { start: String(raw.start).slice(0, 5), end: String(raw.end).slice(0, 5) } : undefined;
  const from = new Date(quote.from);
  const to = new Date(quote.to);
  const taken = await adsBookedOn(quote.lines.map((line) => line.screenId), from, to);
  let daily: Array<{ date: string; views: number; weekend: boolean }> = [];
  const busyByHour = new Array<number>(24).fill(0);
  const screens: ForecastScreen[] = [];
  let low = 0; let high = 0; let ifNoMoreBook = 0;
  const track = await trackRecordsSafe();

  for (const line of quote.lines) {
    const screen = await governanceStore().getScreen(line.screenId);
    const listing = (await getListing(line.screenId))?.data;
    if (!screen || !listing) continue;
    const details = detailsOf(listing);
    const printed = isPrinted(details);
    const open = printed ? null : details.openHours;
    const hours = printed ? undefined : booked;
    const reach = await reachFor(screen, listing.audience, open);
    const profile = profileFor(screen);
    const slots = printed ? 1 : Math.max(1, listing.slots);
    const others = taken.get(line.screenId) ?? 0;
    const share = 1 / slots;
    const shareNow = printed ? 1 : 1 / Math.min(slots, others + 1);
    // People in the booked hours, day by day, then this ad's share of them. Printed boards show all day, every day.
    const days = printed
      ? audienceDays(profile, null, undefined, from, quote.days, quote.country).map((day) => ({ ...day, share: 1 }))
      : audienceDays(profile, open, hours, from, quote.days, quote.country);
    // A printed board has no plays to learn from; a digital screen's past delivery scales its views.
    const past = printed ? { factor: 1, spread: 1, used: false } : pastDelivery(track.get(line.screenId));
    if (!daily.length) daily = days.map((day) => ({ date: day.date, views: 0, weekend: day.weekend }));
    days.forEach((day, index) => { daily[index]!.views += reach.dailyViews * day.share * share * past.factor; });
    const total = reach.dailyViews * audienceDayTotal(days, quote.days) * share * past.factor;
    const perDay = quote.days ? total / quote.days : 0;
    const people = perDay / share;
    const spot = printed ? null : details.spotSeconds;
    const seconds = printed ? 0 : bookedSeconds(open, hours);
    const spread = SPREAD[reach.source] * past.spread;
    const power = powerOf(screen, details);
    const hoursOn = (printed ? LIT_HOURS : seconds / 3600) * quote.days;
    const footprint = carbonOf(power.watts, hoursOn, share, quote.country);
    screens.push({
      id: line.screenId, name: line.screenName, area: line.area, format: printed ? "printed" : "digital", source: reach.source,
      peopleInHours: Math.round(people), share: Math.round(share * 1000) / 1000, shareIfNoMoreBook: Math.round(shareNow * 1000) / 1000, otherAds: others, slots,
      playsPerDay: spot ? Math.floor(seconds / (slots * spot)) : null, spotSeconds: spot,
      viewsPerDay: Math.round(perDay), views: Math.round(total),
      watts: power.watts, powerBasis: power.basis, kWh: footprint.kWh, kgCo2e: footprint.kgCo2e,
      pastDelivery: past.used ? Math.round(past.factor * 100) / 100 : null,
    });
    low += total * (1 - spread); high += total * (1 + spread); ifNoMoreBook += total * (shareNow / share);
    // Where the busy hours are, weighted by how many people each screen has.
    if (printed) continue;
    const wanted = hourCover(hours);
    const cover = hourCover(open).map((value, hour) => Math.min(value, wanted[hour]!));
    profile.weekday.forEach((busy, hour) => { busyByHour[hour]! += busy * cover[hour]! * reach.dailyViews; });
  }

  const expected = screens.reduce((sum, row) => sum + row.views, 0);
  let busiest: { start: string; end: string } | null = null;
  if (busyByHour.some((value) => value > 0)) {
    let best = -1; let at = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      const sum = busyByHour[hour]! + busyByHour[(hour + 1) % 24]! + busyByHour[(hour + 2) % 24]!;
      if (sum > best) { best = sum; at = hour; }
    }
    busiest = { start: hh(at), end: hh(at + 3) };
  }
  const notes: string[] = [];
  const estimated = screens.filter((row) => row.source === "estimate").length;
  if (estimated) {
    notes.push(screens.length === 1
      ? "The screen has no figure from its owner, so its views are ORKIVA estimates from the kind of place. The range is wider for it."
      : estimated === screens.length
        ? "None of the screens has a figure from its owner, so their views are ORKIVA estimates from the kind of place. The range is wider for them."
        : estimated === 1
          ? `1 of ${screens.length} screens has no figure from its owner, so its views are ORKIVA estimates from the kind of place. The range is wider for it.`
          : `${estimated} of ${screens.length} screens have no figure from their owner, so their views are ORKIVA estimates from the kind of place. The range is wider for them.`);
  }
  const learned = screens.filter((row) => row.pastDelivery !== null).length;
  if (learned) {
    notes.push(screens.length === 1
      ? "The forecast used the screen's past results. Its views are adjusted by how much it played before."
      : learned === screens.length
        ? "The forecast used past results for every screen. Their views are adjusted by how much they played before."
        : learned === 1
          ? `The forecast used past results for 1 of ${screens.length} screens. Its views are adjusted by how much it played before.`
          : `The forecast used past results for ${learned} of ${screens.length} screens. Their views are adjusted by how much they played before.`);
  }
  if (screens.some((row) => row.shareIfNoMoreBook > row.share)) notes.push("Fewer ads are booked on some screens than they have slots. You're promised one slot; you get more screen time while the others stay free.");
  const kWh = Math.round(screens.reduce((sum, row) => sum + row.kWh, 0) * 100) / 100;
  const kgCo2e = Math.round(screens.reduce((sum, row) => sum + row.kgCo2e, 0) * 100) / 100;
  const grid = gridFactor(quote.country);
  const guessed = screens.filter((row) => row.powerBasis === "typical").length;
  if (guessed) notes.push(`${guessed === screens.length ? "No screen has a size" : `${guessed} of ${screens.length} screens ${guessed === 1 ? "has" : "have"} no size`} or measured power yet, so the carbon figure uses a typical screen for the kind of place.`);
  if (quote.days > daily.length) notes.push(`The chart shows the first ${daily.length} days.`);
  return {
    days: quote.days, country: quote.country, currency: quote.currency,
    views: { expected, low: Math.round(low), high: Math.round(high), ifNoMoreBook: Math.round(ifNoMoreBook) },
    cpmAed: expected > 0 ? Math.round((quote.subtotalAed / expected) * 1000 * 100) / 100 : null,
    cpmAllInAed: expected > 0 ? Math.round((quote.totalAed / expected) * 1000 * 100) / 100 : null,
    daily: daily.map((day) => ({ ...day, views: Math.round(day.views) })),
    busiestHours: busiest,
    screens,
    carbon: { kWh, kgCo2e, gramsPerThousandViews: gramsPerThousand(kgCo2e, expected), gridKgPerKwh: grid.kgPerKwh, gridSource: grid.source },
    notes,
  };
}
