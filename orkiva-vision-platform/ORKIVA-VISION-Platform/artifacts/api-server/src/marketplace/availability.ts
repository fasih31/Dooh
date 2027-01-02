import { randomBytes } from "node:crypto";
import { suspendedOrganizations } from "../auth/organizations";
import type { SessionClaims } from "../auth/session";
import { governanceStore, type ScreenRecord } from "../governance/store";
import { clean, GovernanceError, logAction, permitCover, permitStatus } from "../governance/service";
import { countryOr, utcOffsetMinutesOf, type Country } from "./countries";
import { areasIn, citiesIn, countrySettings } from "./country-registry";
import { recordStore, type StoredRecord, withLock } from "./records";
import { spaceOf } from "./spaces";

/**
 * The availability calendar.
 *
 * Owners see, day by day, how many ads are booked on each screen, and close
 * days when the screen can't play ads (maintenance, a private event, works on
 * the building). A closed day can't be booked. Days a brand has already booked
 * can't be closed, so a paid booking is never broken from this page.
 *
 * Brands see the same days for the screens they pick, but only whether each day
 * is free, partly booked, full or closed. They never see who booked or why the
 * owner closed a day.
 *
 * Days are counted in the screen's own country. The Gulf countries ORKIVA sells
 * in have no daylight saving, so each has one fixed offset from UTC.
 */

export type ScreenBlock = { screenId: string; screenName: string; from: string; to: string; note: string; by: string };
type Booked = { from: string; to: string; lines: Array<{ screenId: string }> };
type ListingLite = { slots: number; paused: boolean; country?: Country };

const DAY = 86_400_000;
/** Hours ahead of UTC, from the country's time zone setting. */
const offsetHours = (country: Country) => utcOffsetMinutesOf(country) / 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

/** The instant a local date starts in the screen's country. */
export const dayStart = (date: string, country: Country) => Date.parse(`${date}T00:00:00Z`) - offsetHours(country) * 3_600_000;
/** The local date of an instant in the screen's country. */
export const localDate = (ms: number, country: Country) => new Date(ms + offsetHours(country) * 3_600_000).toISOString().slice(0, 10);
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const validDate = (date: string) => DATE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
const nice = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

export async function activeBlocks(): Promise<Array<StoredRecord<ScreenBlock>>> {
  return recordStore().list<ScreenBlock>("screen_block", { statuses: ["active"], limit: "all" });
}

/** A closed stretch on the screen that overlaps the booking, if any. */
export function blockOverlapping(blocks: Array<StoredRecord<ScreenBlock>>, screenId: string, country: Country, from: Date, to: Date) {
  return blocks.find((row) => row.data.screenId === screenId
    && dayStart(row.data.from, country) < to.getTime() && dayStart(addDays(row.data.to, 1), country) > from.getTime()) ?? null;
}

async function bookingsOn(screenIds: string[]) {
  const wanted = new Set(screenIds);
  return (await recordStore().list<Booked>("booking", { statuses: ["held", "confirmed"], limit: "all" }))
    .filter((row) => row.data.lines.some((line) => wanted.has(line.screenId)));
}

const bookedThatDay = (bookings: Array<StoredRecord<Booked>>, screenId: string, start: number) => bookings.filter((row) =>
  row.data.lines.some((line) => line.screenId === screenId) && Date.parse(row.data.from) < start + DAY && Date.parse(row.data.to) > start).length;

function monthOf(input: unknown, country: Country) {
  const month = clean(input, 7) || localDate(Date.now(), country).slice(0, 7);
  if (!MONTH.test(month) || Number(month.slice(5)) < 1 || Number(month.slice(5)) > 12) throw new GovernanceError(422, "MONTH_INVALID", "Give the month like 2027-01");
  const first = `${month}-01`;
  const next = Number(month.slice(5)) === 12 ? `${Number(month.slice(0, 4)) + 1}-01-01` : `${month.slice(0, 5)}${String(Number(month.slice(5)) + 1).padStart(2, "0")}-01`;
  const days: string[] = [];
  for (let date = first; date < next; date = addDays(date, 1)) days.push(date);
  return { month, days };
}

async function screenFor(session: SessionClaims, screenId: string) {
  const screen = await governanceStore().getScreen(clean(screenId, 20));
  const space = spaceOf(session);
  if (!screen || !(space === "team" || (space === "owners" && screen.ownerOrganizationId === session.organizationId)))
    throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
  return screen;
}

async function listingOf(screen: ScreenRecord) {
  return (await recordStore().get<ListingLite>("listing", screen.id))?.data ?? null;
}

/** Owners and the team: one screen's month, with booked ads and closed days. */
export async function screenCalendar(session: SessionClaims, screenId: string, monthInput: unknown) {
  const screen = await screenFor(session, screenId);
  const listing = await listingOf(screen);
  const country = countryOr(listing?.country ?? screen.country);
  const { month, days } = monthOf(monthInput, country);
  const slots = listing?.slots ?? 0;
  const bookings = await bookingsOn([screen.id]);
  const blocks = (await activeBlocks()).filter((row) => row.data.screenId === screen.id);
  const today = localDate(Date.now(), country);
  return {
    screenId: screen.id, name: screen.name, nameAr: screen.nameAr ?? null, country, month, today, slots, listed: Boolean(listing), paused: listing?.paused ?? false,
    days: days.map((date) => {
      const block = blocks.find((row) => row.data.from <= date && row.data.to >= date);
      const booked = bookedThatDay(bookings, screen.id, dayStart(date, country));
      return { date, booked, full: slots > 0 && booked >= slots, past: date < today, closed: block ? { id: block.id, note: block.data.note } : null };
    }),
    // Closed stretches that haven't ended yet, soonest first.
    blocks: blocks.filter((row) => row.data.to >= today).sort((a, b) => a.data.from.localeCompare(b.data.from))
      .map((row) => ({ id: row.id, from: row.data.from, to: row.data.to, note: row.data.note, by: row.data.by })),
  };
}

/** Owners: close a stretch of days on one screen. */
export async function closeDays(session: SessionClaims, screenId: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the screen's owner closes days on it");
  const screen = await screenFor(session, screenId);
  const listing = await listingOf(screen);
  const country = countryOr(listing?.country ?? screen.country);
  const from = clean(input.from, 10);
  const to = clean(input.to, 10) || from;
  const note = clean(input.note, 120).replace(/\s+/gu, " ");
  if (!validDate(from) || !validDate(to)) throw new GovernanceError(422, "DATES_INVALID", "Give the first and last day like 2027-01-20");
  if (to < from) throw new GovernanceError(422, "DATES_INVALID", "The last day must be on or after the first day");
  if (from < localDate(Date.now(), country)) throw new GovernanceError(422, "DATES_PAST", "Days that have passed can't be closed");
  if (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 365 * DAY) throw new GovernanceError(422, "DATES_TOO_LONG", "Close at most a year at a time. To stop all bookings, tick Stop taking new bookings instead.");
  // Inside the bookings lock, so a brand can't take one of these days at the same moment.
  const record = await withLock("bookings", async () => {
    const start = dayStart(from, country);
    const end = dayStart(addDays(to, 1), country);
    const clash = (await bookingsOn([screen.id])).filter((row) => Date.parse(row.data.from) < end && Date.parse(row.data.to) > start);
    if (clash.length) {
      const booked = new Set<string>();
      for (const row of clash)
        for (let date = from; date <= to; date = addDays(date, 1))
          if (Date.parse(row.data.from) < dayStart(date, country) + DAY && Date.parse(row.data.to) > dayStart(date, country)) booked.add(date);
      const list = [...booked].sort().slice(0, 5).map(nice).join(", ");
      throw new GovernanceError(409, "DAYS_BOOKED", `Brands have booked this screen on ${list}${booked.size > 5 ? " and more" : ""}. Close the days around them, or ask the ORKIVA team from Help.`);
    }
    const overlap = (await activeBlocks()).find((row) => row.data.screenId === screen.id && row.data.from <= to && row.data.to >= from);
    if (overlap) throw new GovernanceError(409, "DAYS_CLOSED", `Some of those days are already closed (${nice(overlap.data.from)} to ${nice(overlap.data.to)})`);
    const at = new Date().toISOString();
    const row: StoredRecord<ScreenBlock> = {
      kind: "screen_block", id: `blk-${randomBytes(6).toString("hex")}`, organizationId: screen.ownerOrganizationId, status: "active", createdAt: at, updatedAt: at,
      data: { screenId: screen.id, screenName: screen.name, from, to, note, by: session.name },
    };
    await recordStore().put(row);
    return row;
  });
  await logAction(session, "screen.days_closed", screen.id, { from, to });
  return record;
}

/** Owners: open closed days again. */
export async function openDays(session: SessionClaims, screenId: string, blockId: string) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the screen's owner opens days on it");
  const screen = await screenFor(session, screenId);
  const found = await recordStore().get<ScreenBlock>("screen_block", clean(blockId, 40));
  if (!found || found.data.screenId !== screen.id || found.status !== "active") throw new GovernanceError(404, "BLOCK_NOT_FOUND", "Those closed days were not found");
  await recordStore().put({ ...found, status: "removed", updatedAt: new Date().toISOString() });
  await logAction(session, "screen.days_opened", screen.id, { from: found.data.from, to: found.data.to });
  return { opened: found.id };
}

/**
 * Brands: for the screens they picked, whether each day of the month is free.
 * "some" means at least one screen is full or closed that day.
 */
export async function availabilityFor(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Free days are for brands booking screens");
  const ids = Array.isArray(input.screens) ? [...new Set(input.screens.map((id) => clean(id, 20)).filter(Boolean))].slice(0, 100) : [];
  if (!ids.length) throw new GovernanceError(422, "SCREENS_REQUIRED", "Pick at least one screen");
  const store = governanceStore();
  const screens: Array<{ screen: ScreenRecord; listing: ListingLite; country: Country }> = [];
  for (const id of ids) {
    const screen = await store.getScreen(id);
    const listing = screen ? await listingOf(screen) : null;
    if (screen && listing && !listing.paused) screens.push({ screen, listing, country: countryOr(listing.country ?? screen.country) });
  }
  if (!screens.length) throw new GovernanceError(422, "SCREENS_REQUIRED", "None of those screens is taking bookings");
  const country = screens[0]!.country;
  const { month, days } = monthOf(input.month, country);
  const bookings = await bookingsOn(screens.map((row) => row.screen.id));
  const blocks = await activeBlocks();
  const today = localDate(Date.now(), country);
  return {
    month, today, country,
    days: days.map((date) => {
      const busy: string[] = [];
      // The ids too, so a screen filter can tell apart two screens with the same name.
      const busyIds: string[] = [];
      for (const { screen, listing, country: here } of screens) {
        const start = dayStart(date, here);
        const closed = blocks.some((row) => row.data.screenId === screen.id && row.data.from <= date && row.data.to >= date);
        const cover = permitCover(screen);
        if (closed || (cover && start >= cover.until) || bookedThatDay(bookings, screen.id, start) >= listing.slots) { busy.push(screen.name); busyIds.push(screen.id); }
      }
      const state = date < today ? "past" : busy.length === 0 ? "free" : busy.length === screens.length ? "full" : "some";
      return { date, state, notFree: busy, notFreeIds: busyIds };
    }),
  };
}

// ------------------------------------------------------------------ free screens day by day, many at once

/** The longest stretch one free-days count covers: two months side by side in the date picker, with room to spare. */
export const MAX_FREE_RANGE_DAYS = 62;
/** How many screens one count may name. */
const MAX_FREE_SCREENS = 400;

type Bookable = { id: string; area: string; slots: number; country: Country; /** The screen's permit ends then, so no later day can be booked. */ until?: number };

/** Screens anyone may book: listed, not paused, with an accepted permit, in a country that is not switched off. */
async function bookableScreens(): Promise<Bookable[]> {
  const at = new Date();
  const [suspended, screens, listings] = await Promise.all([
    suspendedOrganizations(),
    governanceStore().listScreens(),
    recordStore().list<ListingLite>("listing", { statuses: ["active"], limit: "all" }),
  ]);
  const byId = new Map(listings.map((row) => [row.id, row.data]));
  const out: Bookable[] = [];
  for (const screen of screens) {
    const listing = byId.get(screen.id);
    if (!listing || listing.paused || suspended.has(screen.ownerOrganizationId) || permitStatus(screen, at) !== "valid") continue;
    const country = countryOr(listing.country ?? screen.country);
    if (countrySettings(country)?.status === "off") continue;
    out.push({ id: screen.id, area: screen.area, slots: listing.slots, country, until: permitCover(screen)?.until });
  }
  return out;
}

/** For each day from `from` to `to`, the screens with at least one free slot: not closed, and fewer ads booked than slots. One read of bookings and one of closed days, however many screens and days. */
export async function freeSetsByDay(screens: Array<Pick<Bookable, "id" | "slots" | "country" | "until">>, from: string, to: string): Promise<Array<{ date: string; free: Set<string> }>> {
  const ids = new Set(screens.map((s) => s.id));
  const [bookings, blocks] = await Promise.all([bookingsOn([...ids]), activeBlocks()]);
  const booked = new Map<string, Array<[number, number]>>();
  for (const row of bookings) {
    const span: [number, number] = [Date.parse(row.data.from), Date.parse(row.data.to)];
    for (const id of new Set(row.data.lines.map((line) => line.screenId))) if (ids.has(id)) booked.set(id, [...(booked.get(id) ?? []), span]);
  }
  const closed = new Map<string, Array<[string, string]>>();
  for (const row of blocks) if (ids.has(row.data.screenId)) closed.set(row.data.screenId, [...(closed.get(row.data.screenId) ?? []), [row.data.from, row.data.to]]);
  const days: Array<{ date: string; free: Set<string> }> = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const free = new Set<string>();
    for (const screen of screens) {
      if (screen.slots <= 0) continue;
      if (closed.get(screen.id)?.some(([a, b]) => a <= date && b >= date)) continue;
      const start = dayStart(date, screen.country);
      if (screen.until !== undefined && start >= screen.until) continue;
      const taken = (booked.get(screen.id) ?? []).filter(([a, b]) => a < start + DAY && b > start).length;
      if (taken < screen.slots) free.add(screen.id);
    }
    days.push({ date, free });
  }
  return days;
}

/** The first and last day asked for, checked: real dates, in order, at most MAX_FREE_RANGE_DAYS long and within two years. */
export function freeRangeOf(input: Record<string, unknown>, today: string) {
  const from = clean(input.from, 10);
  const to = clean(input.to, 10) || from;
  if (!validDate(from) || !validDate(to)) throw new GovernanceError(422, "DATES_INVALID", "Give the first and last day like 2027-01-20");
  if (to < from) throw new GovernanceError(422, "DATES_INVALID", "The last day must be on or after the first day");
  const length = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
  if (length > MAX_FREE_RANGE_DAYS) throw new GovernanceError(422, "DATES_TOO_LONG", `Check at most ${MAX_FREE_RANGE_DAYS} days at a time`);
  if (to < addDays(today, -31) || from > addDays(today, 730)) throw new GovernanceError(422, "DATES_OUT_OF_RANGE", "Check dates from last month up to two years ahead");
  return { from, to };
}

const listOf = (value: unknown) => (Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : []);

/**
 * How many screens have a free slot on each day of a stretch, and which screens
 * are free on every one of those days. The screens are the ones anyone can book,
 * narrowed by country, city and screen ids when given. Nothing about bookings,
 * owners or prices comes back: only screen ids and whole counts.
 */
export async function freeScreensByDay(input: Record<string, unknown>) {
  const country = typeof input.country === "string" && /^[A-Z]{2}$/.test(input.country) ? input.country : "";
  const city = clean(input.city, 60).toLowerCase();
  const asked = listOf(input.screens).map((id) => clean(id, 20)).filter(Boolean);
  if (asked.length > MAX_FREE_SCREENS) throw new GovernanceError(422, "SCREENS_TOO_MANY", `Ask about at most ${MAX_FREE_SCREENS} screens at a time`);
  const wanted = asked.length ? new Set(asked) : null;
  // A city matches its own name or one of its areas, from the country setup.
  const cityWords = city ? new Set([city, ...(country ? [country] : ["AE", "SA", "QA"]).flatMap((code) => citiesIn(code)
    .filter((c) => c.nameEn.toLowerCase() === city).flatMap((c) => areasIn(c.id).map((a) => a.nameEn.toLowerCase())))]) : null;
  const inCity = (area: string) => !cityWords || [...cityWords].some((word) => area.toLowerCase() === word || area.toLowerCase().includes(word));
  const screens = (await bookableScreens()).filter((s) => (!wanted || wanted.has(s.id)) && (!country || s.country === country) && inCity(s.area));
  const today = localDate(Date.now(), countryOr(country || screens[0]?.country || "AE"));
  const { from, to } = freeRangeOf(input, today);
  const days = await freeSetsByDay(screens, from, to);
  const everyDay = screens.filter((s) => days.every((d) => d.free.has(s.id))).map((s) => s.id);
  const free = new Set(everyDay);
  return {
    from, to, today, total: screens.length,
    days: days.map((d) => ({ date: d.date, free: d.free.size, past: d.date < today })),
    free: everyDay,
    full: screens.filter((s) => !free.has(s.id)).map((s) => s.id),
  };
}

/** Brands: the same count for the screens they are looking at, for the date picker and the date filter. */
export async function freeDaysFor(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Free days are for brands booking screens");
  return freeScreensByDay(input);
}
