import type { SessionClaims } from "../auth/session";
import { arabicOf } from "./place-names";
import { governanceStore, type ApprovalRecord, type GovernanceStore, type PlayTotal, type ScreenRecord } from "../governance/store";
import { clean, GovernanceError, permitStatus } from "../governance/service";
import type { DailyHours } from "../governance/token";
import { estimateViews, loadCounts, openShare } from "./audience";
import { detailsOf, hoursShareOf, isPrinted, type Booking, type Invoice, type Listing } from "./commerce";
import { countryOr, currencyOf, type Country } from "./countries";
import { recordStore, type RecordStore, type StoredRecord } from "./records";
import { regulatorCountries } from "./regulators";
import { spaceOf } from "./spaces";

/**
 * What ORKIVA's own AI learns from real bookings and plays, screen by screen.
 *
 * Over the last 90 days it looks at each screen's confirmed bookings (how many,
 * by how many brands, how many came back, how many days were booked), at the
 * plays the screen recorded for the ads it was paid to play against the plays
 * those bookings should have had, at plays with no valid approval, and at a
 * people counter's figure against the figure used before. Everything comes
 * from ORKIVA's own database; no outside service is used.
 *
 * The result is a "track record" with a confidence level and a score that is
 * pulled toward neutral when there is little data, so one good booking can't
 * lift a screen to the top. The planner, the forecast and the owners' price
 * help read it. The AI only suggests and explains: it never changes a price,
 * a booking or an approval.
 *
 * Privacy: brands' names and ids never leave this module. Only counts and
 * rates cross organisations.
 */

export const WINDOW_DAYS = 90;
const DAY = 86_400_000;
/** Results are reused for a few minutes, since several features read them. */
export const CACHE_MS = 5 * 60_000;
/** How much evidence it takes to move halfway from neutral to what the data says. */
export const SHRINK_K = 5;

export type Confidence = "none" | "low" | "medium" | "high";
const RANK: Record<Confidence, number> = { none: 0, low: 1, medium: 2, high: 3 };
export const atLeast = (confidence: Confidence, wanted: Confidence) => RANK[confidence] >= RANK[wanted];

/** One screen as the learning needs it. */
export type LearningScreen = {
  id: string;
  ownerOrganizationId: string;
  country: Country;
  printed: boolean;
  slots: number;
  spotSeconds: number;
  openHours: DailyHours | null;
  /** When the screen was first listed; booked days are counted from then (or from its first booking, if earlier). */
  listedAt: string | null;
  /** A people counter's average and how many days it covers, when there is one. */
  counted: number | null;
  countedDays: number;
  /** The figure used before the counter: the owner's own, else ORKIVA's estimate. */
  prior: number;
};

/** One confirmed booking. brandId only tells bookings of the same brand apart; it never leaves this module. */
export type LearningBooking = {
  brandId: string;
  from: string;
  to: string;
  dayShare: number;
  /** Approval ids the booking's ad played under. */
  tids: string[];
  /** playFrom is when the ad could start playing (paid), null if it never could; playTo is when it was paused, if it was. */
  lines: Array<{ screenId: string; playFrom: string | null; playTo: string | null }>;
};

export type TrackRecord = {
  screenId: string;
  /** Days looked at: up to 90, fewer for a screen listed more recently. */
  days: number;
  bookings: number;
  brands: number;
  /** Brands that booked the screen more than once. */
  rebookers: number;
  rebookRate: number | null;
  bookedDays: number;
  bookedShare: number | null;
  /** Bookings that were paid and so should have played. */
  playedBookings: number;
  expectedPlays: number;
  deliveredPlays: number;
  /** Days the screen should have been playing a booked ad. */
  deliveryDays: number;
  deliveryRate: number | null;
  violations: number;
  audienceRatio: number | null;
  countedDays: number;
  confidence: Confidence;
  deliveryConfidence: Confidence;
  /** 0 to 1, where 0.5 is neutral (no data, or data that says nothing either way). */
  score: number;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const percent = (share: number) => Math.round(share * 100);
const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY;

// ------------------------------------------------------------------ pure parts

/** Overall confidence, from bookings and days of plays together. */
export function confidenceOf(bookings: number, deliveryDays: number): Confidence {
  const evidence = evidenceOf(bookings, deliveryDays);
  if (evidence <= 0) return "none";
  if (evidence < 3) return "low";
  if (evidence < 10) return "medium";
  return "high";
}

/** How sure the delivery figure is: it needs several bookings and at least a week of plays. */
export function deliveryConfidenceOf(playedBookings: number, deliveryDays: number): Confidence {
  if (playedBookings <= 0 || deliveryDays <= 0) return "none";
  if (playedBookings < 2 || deliveryDays < 7) return "low";
  if (playedBookings >= 5 && deliveryDays >= 30) return "high";
  return "medium";
}

/** A booking counts as one piece of evidence; so does a week of plays. */
export const evidenceOf = (bookings: number, deliveryDays: number) => Math.max(0, bookings) + Math.max(0, deliveryDays) / 7;

/** Pulls a raw 0 to 1 signal toward neutral (0.5) when there is little evidence. */
export function shrink(raw: number, evidence: number, k = SHRINK_K): number {
  if (!(evidence > 0)) return 0.5;
  const weight = evidence / (evidence + k);
  return 0.5 + (clamp(raw, 0, 1) - 0.5) * weight;
}

/** Delivered plays as a share of the plays booked. Null when nothing was due to play. */
export function deliveryRate(expected: number, delivered: number): number | null {
  return expected > 0 ? round2(delivered / expected) : null;
}

/** Plays one booked ad should get each day: its share of the rotation in the hours booked. */
export function playsPerDay(screen: Pick<LearningScreen, "openHours" | "slots" | "spotSeconds" | "printed">, dayShare: number): number {
  if (screen.printed) return 0;
  const seconds = Math.min(openShare(screen.openHours) * 86_400, clamp(dayShare, 0, 1) * 86_400);
  return Math.floor(seconds / (Math.max(1, screen.slots) * Math.max(1, screen.spotSeconds)));
}

/** Blends what the data says into one 0 to 1 score, then pulls it toward neutral by how much data there is. */
export function blendedScore(record: Pick<TrackRecord, "deliveryRate" | "bookedShare" | "rebookRate" | "violations" | "bookings" | "deliveryDays">): number {
  const signals: Array<[number, number]> = [];
  // 100% of booked plays or more is full marks, 80% is neutral, 60% or less is the bottom.
  if (record.deliveryRate !== null) signals.push([clamp((Math.min(1, record.deliveryRate) - 0.6) / 0.4, 0, 1), 0.6]);
  if (record.rebookRate !== null) signals.push([record.rebookRate, 0.25]);
  if (record.bookedShare !== null && record.bookings > 0) signals.push([record.bookedShare, 0.15]);
  if (!signals.length) return 0.5;
  let raw = signals.reduce((sum, [value, weight]) => sum + value * weight, 0) / signals.reduce((sum, [, weight]) => sum + weight, 0);
  if (record.violations > 0) raw = Math.max(0, raw - 0.1);
  return round3(shrink(raw, evidenceOf(record.bookings, record.deliveryDays)));
}

/** A screen's track record from its bookings and plays. Pure: give it rows, get the record. */
export function trackRecord(screen: LearningScreen, bookings: LearningBooking[], plays: PlayTotal[], now = new Date()): TrackRecord {
  const end = now.getTime();
  const windowStart = end - WINDOW_DAYS * DAY;
  const mine = bookings.filter((booking) => booking.lines.some((line) => line.screenId === screen.id)
    && Date.parse(booking.from) < end && Date.parse(booking.to) > windowStart);
  // Booked days count from when the screen was listed, or its first booking if that came first.
  const firstBooking = Math.min(...mine.map((booking) => Date.parse(booking.from)), Infinity);
  const since = Math.max(windowStart, Math.min(screen.listedAt ? Date.parse(screen.listedAt) : windowStart, firstBooking));
  const days = Math.max(1, Math.round((end - since) / DAY));
  const booked = new Set<number>();
  for (const booking of mine) {
    for (let day = dayStart(Math.max(since, Date.parse(booking.from))); day < Math.min(end, Date.parse(booking.to)); day += DAY) {
      if (day + DAY > since) booked.add(day);
    }
  }
  const perBrand = new Map<string, number>();
  for (const booking of mine) perBrand.set(booking.brandId, (perBrand.get(booking.brandId) ?? 0) + 1);
  const rebookers = [...perBrand.values()].filter((count) => count > 1).length;

  // Delivery: the plays the screen recorded for the ads it was paid to play, against the plays booked.
  let expectedPlays = 0;
  let deliveryDays = 0;
  let playedBookings = 0;
  const tids = new Set<string>();
  const perDay = (dayShare: number) => playsPerDay(screen, dayShare);
  for (const booking of mine) {
    const line = booking.lines.find((row) => row.screenId === screen.id)!;
    if (!line.playFrom || screen.printed) continue;
    const start = Math.max(windowStart, Date.parse(booking.from), Date.parse(line.playFrom));
    const stop = Math.min(end, Date.parse(booking.to), line.playTo ? Date.parse(line.playTo) : Infinity);
    const span = (stop - start) / DAY;
    if (!(span > 0)) continue;
    playedBookings += 1;
    deliveryDays += span;
    expectedPlays += perDay(booking.dayShare) * span;
    booking.tids.forEach((tid) => tids.add(tid));
  }
  const own = plays.filter((total) => total.screenId === screen.id);
  const deliveredPlays = own.filter((total) => total.outcome === "played" && total.tid !== null && tids.has(total.tid)).reduce((sum, total) => sum + total.plays, 0);
  const violations = own.filter((total) => total.outcome === "violation").reduce((sum, total) => sum + total.plays, 0);
  expectedPlays = Math.round(expectedPlays);
  deliveryDays = Math.round(deliveryDays * 10) / 10;
  const record: TrackRecord = {
    screenId: screen.id,
    days,
    bookings: mine.length,
    brands: perBrand.size,
    rebookers,
    rebookRate: perBrand.size ? round2(rebookers / perBrand.size) : null,
    bookedDays: booked.size,
    // A screen listed less than a week ago hasn't had time to be booked.
    bookedShare: days >= 7 ? round2(Math.min(1, booked.size / days)) : null,
    playedBookings,
    expectedPlays,
    deliveredPlays,
    deliveryDays,
    deliveryRate: deliveryRate(expectedPlays, deliveredPlays),
    violations,
    audienceRatio: screen.counted !== null && screen.countedDays >= 3 && screen.prior > 0 ? round2(screen.counted / screen.prior) : null,
    countedDays: screen.countedDays,
    confidence: confidenceOf(mine.length, deliveryDays),
    deliveryConfidence: deliveryConfidenceOf(playedBookings, deliveryDays),
    score: 0.5,
  };
  record.score = blendedScore(record);
  return record;
}

// ------------------------------------------------------------------ plain words

/** What the owner reads about one of their screens. Whole sentences, so each has its Arabic. */
export function ownerLessons(record: TrackRecord): string[] {
  const lessons: string[] = [];
  if (record.confidence === "none") {
    lessons.push("No bookings in the last 90 days yet, so the AI uses the usual estimate for this screen.");
  }
  if (record.deliveryRate !== null) {
    const n = record.playedBookings;
    if (record.deliveryRate >= 0.995) lessons.push(n === 1 ? "Played all of its booked plays in 1 booking." : `Played all of its booked plays across ${n} bookings.`);
    else lessons.push(n === 1 ? `Played ${percent(record.deliveryRate)}% of booked plays in 1 booking.` : `Played ${percent(record.deliveryRate)}% of booked plays across ${n} bookings.`);
  } else if (record.bookings > 0) {
    lessons.push("No plays to judge yet. Delivery is learned once booked ads are paid and playing.");
  }
  if (record.rebookers === 1) lessons.push("Booked again by 1 brand.");
  else if (record.rebookers > 1) lessons.push(`Booked again by ${record.rebookers} brands.`);
  if (record.bookedShare !== null && record.bookings > 0) {
    lessons.push(record.days >= WINDOW_DAYS - 1 ? `Booked on ${percent(record.bookedShare)}% of days in the last 90 days.` : `Booked on ${percent(record.bookedShare)}% of days since it was listed.`);
  }
  if (record.violations === 1) lessons.push("1 play had no valid approval in the last 90 days.");
  else if (record.violations > 1) lessons.push(`${record.violations} plays had no valid approval in the last 90 days.`);
  if (record.audienceRatio !== null) {
    if (record.audienceRatio >= 1.05) lessons.push(`The people counter shows ${percent(record.audienceRatio - 1)}% more people than the figure used before.`);
    else if (record.audienceRatio <= 0.95) lessons.push(`The people counter shows ${percent(1 - record.audienceRatio)}% fewer people than the figure used before.`);
    else lessons.push("The people counter matches the figure used before.");
  }
  if (record.deliveryRate !== null && record.deliveryRate < 0.8 && atLeast(record.deliveryConfidence, "medium")) {
    lessons.push("Some booked plays did not happen. Keep the player on and online during open hours.");
  }
  if (record.confidence === "low") lessons.push("This is based on little data so far, so the AI still leans on the usual estimate.");
  return lessons;
}

/** Planner points (scores run 0 to 100): at most 10 up or down, and none without data. */
export const MAX_PLANNER_POINTS = 10;
export function plannerPoints(record: TrackRecord | undefined): number {
  if (!record || record.confidence === "none") return 0;
  return Math.round((record.score - 0.5) * 2 * MAX_PLANNER_POINTS * 10) / 10;
}

/** The one line a brand sees in its plan when the track record mattered. Neutral words; never names anyone. */
export function plannerLine(record: TrackRecord | undefined): string | null {
  if (!record || record.confidence === "none") return null;
  const delivery = record.deliveryRate;
  if (delivery !== null && delivery < 0.8 && atLeast(record.deliveryConfidence, "medium")) return "Ranked lower because recent bookings here played fewer ads than planned.";
  if (delivery !== null && delivery >= 0.95 && atLeast(record.deliveryConfidence, "medium")) {
    return delivery >= 0.995 ? `Played all of its booked plays across ${record.playedBookings} bookings.` : `Played ${percent(delivery)}% of booked plays across ${record.playedBookings} bookings.`;
  }
  if (record.rebookers > 1) return `Booked again by ${record.rebookers} brands.`;
  if (Math.abs(plannerPoints(record)) >= 2 && record.bookedShare !== null && record.bookedShare >= 0.5) return `Booked on ${percent(record.bookedShare)}% of days in the last 90 days.`;
  return null;
}

export type PriceHint = { kind: "raise" | "lower" | "keep" | "wait"; low: number | null; high: number | null; currency: string; text: string };

const roundPrice = (value: number) => (value >= 100 ? Math.round(value / 10) * 10 : Math.round(value));
const money = (value: number) => value.toLocaleString("en-US");

/** Price help from demand. A suggestion only: the owner sets the price. */
export function priceHint(record: TrackRecord, dailyPrice: number | null, currency: string): PriceHint | null {
  if (dailyPrice === null || !(dailyPrice > 0)) return null;
  if (record.bookedShare === null || record.days < 14) {
    return { kind: "wait", low: null, high: null, currency, text: "Too early to judge the price. Give it a few more weeks of bookings." };
  }
  if (record.bookedShare >= 0.8 && record.bookings >= 3) {
    const low = Math.max(10, roundPrice(dailyPrice * 1.1));
    const high = Math.max(low, roundPrice(dailyPrice * 1.25));
    return { kind: "raise", low, high, currency, text: `You could ask more: ${currency} ${money(low)} to ${money(high)} a day.` };
  }
  if (record.bookedShare <= 0.2 && record.days >= 30) {
    const low = Math.max(10, roundPrice(dailyPrice * 0.8));
    const high = Math.max(low, roundPrice(dailyPrice * 0.9));
    return { kind: "lower", low, high, currency, text: `A lower price could fill more days: ${currency} ${money(low)} to ${money(high)} a day.` };
  }
  return { kind: "keep", low: null, high: null, currency, text: "The price looks right for how often it is booked." };
}

/** Platform-wide figures: counts and averages only. */
export function platformSummary(records: TrackRecord[]) {
  const byConfidence = { none: 0, low: 0, medium: 0, high: 0 } as Record<Confidence, number>;
  for (const record of records) byConfidence[record.confidence] += 1;
  const delivered = records.filter((record) => record.deliveryRate !== null);
  const expected = delivered.reduce((sum, record) => sum + record.expectedPlays, 0);
  const played = delivered.reduce((sum, record) => sum + record.deliveredPlays, 0);
  const counted = records.filter((record) => record.audienceRatio !== null);
  const ratio = counted.length ? round2(counted.reduce((sum, record) => sum + record.audienceRatio!, 0) / counted.length) : null;
  const busy = records.filter((record) => record.bookedShare !== null && record.bookedShare >= 0.8 && record.bookings >= 3).length;
  const quiet = records.filter((record) => record.bookedShare !== null && record.bookedShare <= 0.2 && record.days >= 30).length;
  const violations = records.reduce((sum, record) => sum + record.violations, 0);
  const enough = byConfidence.medium + byConfidence.high;
  const averageDelivery = expected > 0 ? round2(played / expected) : null;

  const lessons: string[] = [];
  if (!records.length) lessons.push("No screens yet, so there is nothing to learn from.");
  else if (!enough) lessons.push("No screen has enough data yet, so the AI uses the usual estimates everywhere.");
  else lessons.push(enough === 1 ? `1 of ${records.length} screens has enough data for the AI to use its past results.` : `${enough} of ${records.length} screens have enough data for the AI to use their past results.`);
  if (averageDelivery !== null) lessons.push(`Screens with bookings played ${percent(Math.min(1, averageDelivery))}% of their booked plays on average.`);
  if (ratio !== null) {
    const where = counted.length === 1 ? "across 1 screen" : `across ${counted.length} screens`;
    if (ratio >= 1.05) lessons.push(`People counters show ${percent(ratio - 1)}% more people than the figures used before, ${where}.`);
    else if (ratio <= 0.95) lessons.push(`People counters show ${percent(1 - ratio)}% fewer people than the figures used before, ${where}.`);
    else lessons.push(`People counters match the figures used before, ${where}.`);
  }
  // Brands see the lines above: how much the AI knows and how screens delivered. The rest is for staff.
  const shared = [...lessons];
  if (busy) lessons.push(busy === 1 ? "1 screen was booked on most days. Its owner sees a hint that they could ask more." : `${busy} screens were booked on most days. Their owners see a hint that they could ask more.`);
  if (quiet) lessons.push(quiet === 1 ? "1 screen was rarely booked. Its owner sees a hint that a lower price could fill more days." : `${quiet} screens were rarely booked. Their owners see a hint that a lower price could fill more days.`);
  if (violations === 1) lessons.push("1 play had no valid approval in the last 90 days.");
  else if (violations > 1) lessons.push(`${violations} plays had no valid approval in the last 90 days.`);
  return { screens: records.length, byConfidence, enoughData: enough, averageDelivery, counters: { screens: counted.length, ratio }, busy, quiet, violations, lessons, shared };
}

// ------------------------------------------------------------------ reading the store

type Learned = { at: number; gov: GovernanceStore; rec: RecordStore; records: Map<string, TrackRecord>; screens: Map<string, { screen: ScreenRecord; listing: Listing | null }> };
let cache: Learned | null = null;
let loading: { gov: GovernanceStore; rec: RecordStore; promise: Promise<Learned> } | null = null;

export function clearLearningCache() { cache = null; loading = null; }

/** The ad's approvals, found by the submission they were issued for. */
function tidsBySubmission(approvals: ApprovalRecord[]) {
  const map = new Map<string, string[]>();
  for (const approval of approvals) {
    const ref = approval.claims.permitRef;
    if (ref) map.set(ref, [...(map.get(ref) ?? []), approval.tid]);
  }
  return map;
}

/** Turns stored bookings and their paid invoices into the rows the pure part reads. */
/**
 * Share of each day a booking's ad really plays. The booking's dayShare is the
 * priced share, raised to at least a quarter, so it overstates short bookings;
 * the real share comes from the booking itself, or else the ad's daily hours.
 */
export function playShareOf(booking: Pick<Booking, "dayShare" | "hoursShare" | "submissionId">, hoursBySubmission?: Map<string, DailyHours | undefined>): number {
  if (typeof booking.hoursShare === "number" && booking.hoursShare > 0) return Math.min(1, booking.hoursShare);
  if (booking.submissionId && hoursBySubmission?.has(booking.submissionId)) return hoursShareOf(hoursBySubmission.get(booking.submissionId));
  return booking.dayShare ?? 1;
}

export function learningBookings(bookings: Array<StoredRecord<Booking>>, invoices: Array<StoredRecord<Invoice>>, approvals: ApprovalRecord[], hoursBySubmission?: Map<string, DailyHours | undefined>): LearningBooking[] {
  const paid = new Map(invoices.filter((row) => row.status === "paid").map((row) => [row.data.bookingId, row]));
  const tids = tidsBySubmission(approvals);
  return bookings.filter((row) => row.status === "confirmed").map((row) => {
    const invoice = paid.get(row.id);
    const paidAt = invoice ? invoice.data.payment?.at ?? invoice.updatedAt : null;
    return {
      brandId: row.organizationId,
      from: row.data.from, to: row.data.to, dayShare: playShareOf(row.data, hoursBySubmission),
      tids: row.data.submissionId ? tids.get(row.data.submissionId) ?? [] : [],
      lines: row.data.lines.map((line) => ({ screenId: line.screenId, playFrom: paidAt, playTo: invoice?.data.paused?.[line.screenId]?.at ?? null })),
    };
  });
}

async function learnNow(gov: GovernanceStore, rec: RecordStore, now: Date): Promise<Learned> {
  const since = new Date(now.getTime() - WINDOW_DAYS * DAY).toISOString();
  const [screens, listingRows, bookingRows, invoiceRows, approvals, plays, counts] = await Promise.all([
    gov.listScreens(),
    rec.list<Listing>("listing", { limit: "all" }),
    rec.list<Booking>("booking", { statuses: ["confirmed"], limit: "all" }),
    rec.list<Invoice>("invoice", { statuses: ["paid"], limit: "all" }),
    gov.listApprovals(),
    gov.playTotals({ from: since, to: now.toISOString() }),
    loadCounts(now),
  ]);
  const listings = new Map(listingRows.map((row) => [row.id, row]));
  // Older bookings did not keep their real daily hours, so read them from the ads they were booked for.
  const needHours = [...new Set(bookingRows.filter((row) => typeof row.data.hoursShare !== "number" && row.data.submissionId).map((row) => row.data.submissionId!))];
  const hoursBySubmission = new Map<string, DailyHours | undefined>();
  if (needHours.length) {
    const ads = await rec.list<{ dailyHours?: DailyHours }>("submission", { limit: "all" });
    const wanted = new Set(needHours);
    for (const ad of ads) if (wanted.has(ad.id)) hoursBySubmission.set(ad.id, ad.data.dailyHours);
  }
  const bookings = learningBookings(bookingRows, invoiceRows, approvals, hoursBySubmission);
  const records = new Map<string, TrackRecord>();
  const byId = new Map<string, { screen: ScreenRecord; listing: Listing | null }>();
  for (const screen of screens) {
    const row = listings.get(screen.id);
    const details = detailsOf(row?.data);
    const views = counts.get(screen.id) ?? [];
    const counted = views.length >= 3 ? Math.round(views.reduce((sum, value) => sum + value, 0) / views.length) : null;
    const learning: LearningScreen = {
      id: screen.id, ownerOrganizationId: screen.ownerOrganizationId, country: countryOr(row?.data.country ?? screen.country),
      printed: isPrinted(details), slots: row?.data.slots ?? 6, spotSeconds: details.spotSeconds, openHours: details.openHours,
      listedAt: row?.createdAt ?? screen.registeredAt ?? null,
      counted, countedDays: views.length,
      prior: row?.data.audience?.dailyViews ?? estimateViews(screen, details.openHours),
    };
    records.set(screen.id, trackRecord(learning, bookings, plays, now));
    byId.set(screen.id, { screen, listing: row?.data ?? null });
  }
  return { at: now.getTime(), gov, rec, records, screens: byId };
}

async function learned(now = new Date()): Promise<Learned> {
  const gov = governanceStore();
  const rec = recordStore();
  if (cache && cache.gov === gov && cache.rec === rec && now.getTime() - cache.at < CACHE_MS && now.getTime() >= cache.at) return cache;
  if (loading && loading.gov === gov && loading.rec === rec) return loading.promise;
  const promise = learnNow(gov, rec, now).then((result) => { cache = result; return result; }).finally(() => { if (loading?.promise === promise) loading = null; });
  loading = { gov, rec, promise };
  return promise;
}

/** Every screen's track record, cached for a few minutes. */
export async function trackRecords(now = new Date()): Promise<Map<string, TrackRecord>> {
  return (await learned(now)).records;
}

/** Same, but never throws: features that only use the learning as a nudge keep working without it. */
export async function trackRecordsSafe(now = new Date()): Promise<Map<string, TrackRecord>> {
  try { return await trackRecords(now); } catch { return new Map(); }
}

// ------------------------------------------------------------------ what each space sees

const HOW_USED = [
  "The planner ranks screens a little higher or lower by their past results, never by more than a tenth of the score.",
  "Forecasts use a screen's past delivery once it has enough data, and say so.",
  "Owners get price hints from how often their screens are booked. Nobody's price changes by itself.",
];

function ownerView(record: TrackRecord, entry: { screen: ScreenRecord; listing: Listing | null }) {
  const currency = currencyOf(entry.listing?.country ?? entry.screen.country);
  const { screenId: _id, score, ...figures } = record;
  return {
    id: entry.screen.id, name: entry.screen.name, area: entry.screen.area,
    ...figures, score,
    dailyPrice: entry.listing?.dailyAed ?? null, currency,
    lessons: ownerLessons(record),
    priceHint: priceHint(record, entry.listing?.dailyAed ?? null, currency),
  };
}

/**
 * What the AI has learned, for the person asking:
 * - owners: each of their own screens in detail, with lessons and a price hint;
 * - brands: lessons on screens they can book, as counts and rates only;
 * - the ORKIVA team and regulators: a platform summary (regulators for their own countries).
 */
export async function learningFor(session: SessionClaims, query: Record<string, unknown> = {}, now = new Date()) {
  const space = spaceOf(session);
  let screenId: string | null = null;
  if (query.screenId !== undefined && query.screenId !== "") {
    if (typeof query.screenId !== "string" || !/^[\w-]{1,40}$/.test(query.screenId)) throw new GovernanceError(422, "SCREEN_INVALID", "That screen id is not valid. Pick a screen from the list.");
    screenId = clean(query.screenId, 40);
    if (space !== "owners" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "One screen's detail is for its owner and the ORKIVA team");
  }
  const data = await learned(now);
  const base = { space, windowDays: WINDOW_DAYS, updatedAt: new Date(data.at).toISOString(), howUsed: HOW_USED, note: "The AI suggests and explains. People decide prices, bookings and approvals." };

  if (space === "owners" || (space === "team" && screenId)) {
    const entries = [...data.screens.values()].filter(({ screen }) => (space === "team" || screen.ownerOrganizationId === session.organizationId) && (!screenId || screen.id === screenId));
    if (screenId && !entries.length) throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
    const screens = entries.map((entry) => ownerView(data.records.get(entry.screen.id)!, entry))
      .sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || a.name.localeCompare(b.name));
    const withData = screens.filter((row) => row.confidence !== "none").length;
    const summary = !screens.length ? "No screens yet. Add a screen and the AI starts learning from its bookings."
      : !withData ? "None of your screens has bookings in the last 90 days yet, so the AI uses the usual estimates."
        : withData === screens.length ? (screens.length === 1 ? "The AI has learned from your screen's bookings in the last 90 days." : `The AI has learned from bookings on all ${screens.length} of your screens in the last 90 days.`)
          : `The AI has learned from bookings on ${withData} of your ${screens.length} screens in the last 90 days.`;
    return { ...base, summary, screens };
  }

  if (space === "brands") {
    // Screens the brand can book now. Only counts and rates: no brand, owner or booking is named.
    const open = [...data.screens.values()].filter(({ screen, listing }) => listing && !listing.paused && permitStatus(screen, now) === "valid");
    const records = open.map(({ screen }) => data.records.get(screen.id)!);
    const summary = platformSummary(records);
    const screens = open
      .map(({ screen }) => ({ id: screen.id, name: screen.name, area: screen.area, ...(({ nameAr, areaAr }) => ({ nameAr, areaAr }))(arabicOf(screen)), confidence: data.records.get(screen.id)!.confidence, points: plannerPoints(data.records.get(screen.id)), line: plannerLine(data.records.get(screen.id)) }))
      .filter((row) => row.line !== null)
      .sort((a, b) => Math.abs(b.points) - Math.abs(a.points) || a.name.localeCompare(b.name))
      .slice(0, 20);
    return {
      ...base,
      summary: screens.length ? (screens.length === 1 ? "Past results moved 1 screen up or down in your plans." : `Past results moved ${screens.length} screens up or down in your plans.`) : "No screen has enough past results to change your plans yet.",
      lessons: summary.shared, screens,
      platform: { screens: summary.screens, enoughData: summary.enoughData, averageDelivery: summary.averageDelivery },
    };
  }

  if (space === "team" || space === "government") {
    const countries = space === "government" ? await regulatorCountries(session.organizationId) : null;
    const entries = [...data.screens.values()].filter(({ screen, listing }) => !countries || countries.includes(countryOr(listing?.country ?? screen.country)));
    const { lessons, shared: _shared, ...platform } = platformSummary(entries.map(({ screen }) => data.records.get(screen.id)!));
    return { ...base, summary: lessons[0]!, platform, lessons };
  }
  throw new GovernanceError(403, "ROLE_FORBIDDEN", "What the AI learned is for signed-in people");
}
