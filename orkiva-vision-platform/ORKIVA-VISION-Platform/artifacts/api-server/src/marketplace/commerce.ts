import { notifyScreens } from "../governance/events";
import { createHash, randomBytes } from "node:crypto";
import { readNearby, type NearbyTag } from "./places";
import type { SessionClaims } from "../auth/session";
import { authorizePayment, transferSettlement } from "../integrations/payment-provider";
import { governanceStore, type ScreenRecord } from "../governance/store";
import { clean, GovernanceError, logAction, ONLINE_WINDOW_MS, permitStatus, renewalRefused, renewalWaiting, seesScreen } from "../governance/service";
import { validDailyHours, type DailyHours } from "../governance/token";
import { recordStore, type StoredRecord, withLock } from "./records";
import { shownStamp, stampInvoice, type BuyerAddress, type EInvoiceStamp } from "./einvoice";
import { creditedOf } from "./credit-notes";
import { accountNeedsCheck, payoutAccountTail, requirePayoutAccount } from "./payout-account";
import { buyerFieldsFor } from "./tax-details";
import { notifyPayment, notifyPayout } from "./notify";
import { installsPaid } from "./installs";
import { canConfirmFinancial, spaceOf } from "./spaces";
import { mediaView, screenMediaMap } from "./screen-media";
import { sampleOwners } from "./sample-screens";
import { requireCompanyCheck } from "./company-checks";
import { activeBlocks, blockOverlapping, dayStart, localDate } from "./availability";
import { COUNTRIES, COUNTRY_IN_TEXT, countryOr, currencyOf, insideCountry, isCountry, vatOf, type Country } from "./countries";
import { countrySettings } from "./country-registry";
import { brandRateFor, commissionSettings, governmentRateFor, ownerRateFor } from "./commission";
import { audienceDays, audienceDayTotal, profileFor } from "./footfall";
import { arabicOf, readArabicName, readArabicNames } from "./place-names";
import { firePaid } from "./workflows";
import { approvalModeFor } from "./approval-authority";
import { transferDetailsFor } from "./bank-details";
import { cpmOf, dailyFromCpm, loadCounts, reachFor, readAudience, viewsFor, type ListingAudience, type Reach } from "./audience";

/**
 * The money side of the simple marketplace, on real screens:
 *
 * - Screen owners list each screen with a price per day and how many ads it
 *   rotates (its slots). Unlisted or paused screens can't be booked.
 * - Sending an ad books the screens: the slots are held while the regulator
 *   decides, confirmed on approval and released on refusal. A screen that is
 *   full for those dates can't be booked again.
 * - Approval issues the brand an invoice: the screen time, the ORKIVA brand
 *   fee, and 5% UAE VAT on both. The brand pays it through the payment provider.
 * - Paid invoices become owner earnings, less the ORKIVA owner commission.
 *   They are on the way until the booked days have run, then ready to pay out.
 *   Owners ask for a payout and the ORKIVA team sends it.
 * - Both rates come from commission.ts and are kept on each booking, so a
 *   later change of rate never changes an existing bill.
 */

export const VAT_RATE = 0.05;
const DAY = 86_400_000;

const round2 = (value: number) => Math.round(value * 100) / 100;
const now = () => new Date();

// ------------------------------------------------------------------ listings

export type Listing = {
  screenId: string;
  screenName: string;
  area: string;
  venue: string;
  ownerOrganizationId: string;
  ownerName: string;
  dailyAed: number;
  slots: number;
  latitude: number | null;
  longitude: number | null;
  /** Country the screen is in; older listings are in the UAE. Its price is in that country's currency. */
  country?: Country;
  paused: boolean;
  pausedNote?: string;
  /** Where the screen is and what it is, so a brand knows exactly what they book. */
  details?: ScreenDetails;
  /** The owner's own audience figure and, when they price by views, their price per 1000 views. */
  audience?: ListingAudience;
  updatedBy: { name: string; at: string };
};

export type ScreenDetails = {
  building: string;
  street: string;
  /** Visible size in metres, when the owner knows it. */
  widthM: number | null;
  heightM: number | null;
  /** Pixels, like 1920x1080. */
  resolution: string;
  orientation: "landscape" | "portrait" | null;
  /** When the screen is switched on each day (UAE time). Empty means all day. */
  openHours: DailyHours | null;
  /** How long each ad shows before the next one, in seconds. */
  spotSeconds: number;
  /** What is around the screen (schools, malls, kids areas...), ticked by the owner. */
  nearby?: NearbyTag[];
  /** A digital screen plays ads from the player; a printed billboard shows one printed poster at a time. */
  format?: ScreenFormat;
  /** Printed boards: what the owner charges once per booking to print and put up the poster. 0 means the brand sends the print. */
  printAed?: number;
  /** Printed boards: the shortest booking, in days. */
  minDays?: number;
  /** Printed boards: days the owner needs, after payment, to print and put up the poster. */
  leadDays?: number;
  /** Printed boards: lit at night. */
  lit?: boolean;
  /** The screen's measured average power in watts, when the owner knows it. Used for carbon estimates. */
  powerW?: number | null;
  /** The owner's own Arabic for the building and street, shown on Arabic pages. */
  addressAr?: string | null;
};

export type ScreenFormat = "digital" | "printed";
export const isPrinted = (details: Pick<ScreenDetails, "format"> | null | undefined) => details?.format === "printed";

const SPOT_LENGTHS = [5, 10, 15, 20, 30, 60];
export const noDetails: ScreenDetails = { building: "", street: "", widthM: null, heightM: null, resolution: "", orientation: null, openHours: null, spotSeconds: 10, nearby: [], format: "digital" };
const PRINTED_DEFAULTS = { printAed: 0, minDays: 7, leadDays: 3, lit: false };
export const detailsOf = (listing: Pick<Listing, "details"> | null | undefined): ScreenDetails => ({ ...noDetails, ...(listing?.details ?? {}) });

function sizeOf(value: unknown, keep: number | null, name: string): number | null {
  if (value === undefined) return keep;
  if (value === null || value === "") return null;
  const metres = Number(value);
  if (!Number.isFinite(metres) || metres < 0.2 || metres > 100) throw new GovernanceError(422, "SIZE_INVALID", `Give the ${name} in metres, between 0.2 and 100`);
  return Math.round(metres * 100) / 100;
}

/** Portrait or landscape: the pixel size decides when it is known, since that is how an ad is shown; otherwise the owner's choice. */
export function shapeOf(details: Pick<ScreenDetails, "resolution" | "orientation">): ScreenDetails["orientation"] {
  const m = /^(\d{2,5})x(\d{2,5})$/.exec(details.resolution || "");
  if (m) return Number(m[1]) >= Number(m[2]) ? "landscape" : "portrait";
  return details.orientation;
}

/** Reads the screen details an owner sent, keeping what they didn't send. */
function readDetails(input: Record<string, unknown>, existing: ScreenDetails): ScreenDetails {
  const text = (key: string, keep: string, max: number) => (input[key] === undefined ? keep : clean(input[key], max));
  const widthM = sizeOf(input.widthM, existing.widthM, "width");
  const heightM = sizeOf(input.heightM, existing.heightM, "height");
  const resolution = text("resolution", existing.resolution, 20).replace(/\s+/g, "").replace(/[×X*]/g, "x");
  if (resolution && !/^\d{2,5}x\d{2,5}$/.test(resolution)) throw new GovernanceError(422, "RESOLUTION_INVALID", "Write the resolution like 1920x1080");
  let orientation = input.orientation === undefined ? existing.orientation
    : input.orientation === "landscape" || input.orientation === "portrait" ? input.orientation : null;
  if (!orientation && resolution) orientation = shapeOf({ resolution, orientation: null });
  if (!orientation && widthM && heightM) orientation = widthM >= heightM ? "landscape" : "portrait";
  let openHours = existing.openHours;
  if (input.openFrom !== undefined || input.openTo !== undefined) {
    const start = clean(input.openFrom, 5);
    const end = clean(input.openTo, 5);
    if (!start && !end) openHours = null;
    else {
      openHours = { start, end };
      if (!start || !end || !validDailyHours(openHours)) throw new GovernanceError(422, "OPEN_HOURS_INVALID", "Give the hours the screen is on like 08:00 and 23:00, or leave both empty for all day");
    }
  }
  const spotSeconds = input.spotSeconds === undefined ? existing.spotSeconds : Number(input.spotSeconds);
  if (!SPOT_LENGTHS.includes(spotSeconds)) throw new GovernanceError(422, "SPOT_INVALID", "An ad can show for 5, 10, 15, 20, 30 or 60 seconds at a time");
  const nearby = input.nearby === undefined ? existing.nearby ?? [] : readNearby(input.nearby);
  if (input.format !== undefined && input.format !== "digital" && input.format !== "printed") throw new GovernanceError(422, "FORMAT_INVALID", "A screen is either a digital screen or a printed billboard");
  const format: ScreenFormat = input.format === undefined ? existing.format ?? "digital" : (input.format as ScreenFormat);
  let powerW = existing.powerW ?? null;
  if (input.powerW !== undefined) {
    if (input.powerW === null || input.powerW === "") powerW = null;
    else {
      const watts = Number(input.powerW);
      if (!Number.isFinite(watts) || watts < 5 || watts > 200_000) throw new GovernanceError(422, "POWER_INVALID", "Give the average power in watts, between 5 and 200,000, or leave it empty");
      powerW = Math.round(watts);
    }
  }
  const addressAr = input.addressAr === undefined ? existing.addressAr ?? null : readArabicName(input.addressAr, "addressAr") ?? null;
  const base = { building: text("building", existing.building, 120), street: text("street", existing.street, 120), widthM, heightM, resolution, orientation, openHours, spotSeconds, nearby, format, ...(powerW ? { powerW } : {}), ...(addressAr ? { addressAr } : {}) };
  if (format !== "printed") return base;
  // A printed board is on all day and shows one poster: no hours, no rotation length.
  const whole = (key: "printAed" | "minDays" | "leadDays", min: number, max: number, problem: string) => {
    const value = input[key] === undefined || input[key] === "" ? existing[key] ?? PRINTED_DEFAULTS[key] : Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max) throw new GovernanceError(422, `${key.toUpperCase()}_INVALID`, problem);
    return Math.round(value);
  };
  return {
    ...base, openHours: null, resolution: "",
    printAed: whole("printAed", 0, 1_000_000, "Give the print and put-up charge as a number, or 0 if the brand sends the print"),
    minDays: whole("minDays", 1, 90, "The shortest booking can be 1 to 90 days"),
    leadDays: whole("leadDays", 0, 30, "Days to print and put up the poster can be 0 to 30"),
    lit: typeof input.lit === "boolean" ? input.lit : existing.lit ?? PRINTED_DEFAULTS.lit,
  };
}

const minuteOf = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number) as [number, number]; return h * 60 + m; };
const insideWindow = (t: number, from: number, to: number) => (from < to ? t >= from && t < to : t >= from || t < to);

/** True when every minute of the wanted daily hours falls while the screen is on. */
export function hoursFit(open: DailyHours | null, wanted: DailyHours | undefined): boolean {
  if (!open || !wanted) return true;
  const start = minuteOf(wanted.start);
  const length = (minuteOf(wanted.end) - start + 1_440) % 1_440;
  for (let step = 0; step < length; step += 5) if (!insideWindow((start + step) % 1_440, minuteOf(open.start), minuteOf(open.end))) return false;
  return true;
}

/** Rough centres of UAE areas, used when an owner hasn't pinned a screen. */
const AREA_CENTRES: Record<string, [number, number]> = {
  "dubai marina": [25.0805, 55.1403], "jbr": [25.0780, 55.1330], "jlt": [25.0700, 55.1400], "downtown dubai": [25.1972, 55.2744],
  "business bay": [25.1850, 55.2650], "difc": [25.2110, 55.2810], "deira": [25.2711, 55.3075], "bur dubai": [25.2532, 55.2970],
  "al barsha": [25.1130, 55.2000], "jumeirah": [25.2048, 55.2400], "dubai airport": [25.2532, 55.3657], "dubai mall": [25.1985, 55.2796],
  "city walk": [25.2070, 55.2620], "mall of the emirates": [25.1181, 55.2006], "dubai": [25.2048, 55.2708],
  "abu dhabi": [24.4539, 54.3773], "yas island": [24.4889, 54.6090], "sharjah": [25.3463, 55.4209], "ajman": [25.4052, 55.5136],
  "al ain": [24.2075, 55.7447], "ras al khaimah": [25.8007, 55.9762], "fujairah": [25.1288, 56.3265], "umm al quwain": [25.5647, 55.5552],
};

export function placeFor(screen: Pick<ScreenRecord, "id" | "area">, listing: Pick<Listing, "latitude" | "longitude"> | null): { latitude: number; longitude: number; pinned: boolean } {
  if (listing?.latitude != null && listing.longitude != null) return { latitude: listing.latitude, longitude: listing.longitude, pinned: true };
  const key = screen.area.toLowerCase().trim();
  const centre = AREA_CENTRES[key] ?? Object.entries(AREA_CENTRES).find(([name]) => key.includes(name))?.[1] ?? AREA_CENTRES["dubai"]!;
  // Spread unpinned screens a little so markers in one area don't sit on top of each other.
  const hash = createHash("sha256").update(screen.id).digest();
  const jitter = (byte: number) => ((byte / 255) - 0.5) * 0.008;
  return { latitude: round6(centre[0] + jitter(hash[0]!)), longitude: round6(centre[1] + jitter(hash[1]!)), pinned: false };
}
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

/**
 * Where a screen shows on the public website: rounded to about a kilometre, so
 * anyone can see which part of town it is in, but the exact spot stays behind
 * sign-in with the rest of the booking details.
 */
export function areaPlace(place: { latitude: number; longitude: number }): { latitude: number; longitude: number } {
  const round2 = (value: number) => Math.round(value * 100) / 100;
  return { latitude: round2(place.latitude), longitude: round2(place.longitude) };
}

function canManageScreen(session: SessionClaims, screen: ScreenRecord) {
  const space = spaceOf(session);
  return space === "team" || (space === "owners" && screen.ownerOrganizationId === session.organizationId);
}

/**
 * Checks a new listing the way setListing would, without a screen or saving
 * anything. Used to check every row of a bulk upload before any is added.
 */
/**
 * Whether new screens can go in this country: live countries for everyone, pilot countries
 * only for the ORKIVA team, never a country that is switched off (Admin settings, Countries).
 */
export function takesNewScreens(country: Country, team = false) {
  const status = countrySettings(country)?.status;
  return status === "live" || (team && status === "pilot");
}
const CLOSED_COUNTRY = "ORKIVA doesn't take new screens in that country right now";

export function checkListingInput(input: Record<string, unknown>, team = false) {
  if (input.country !== undefined && input.country !== "" && !isCountry(input.country)) throw new GovernanceError(422, "COUNTRY_INVALID", "ORKIVA sells screens in the UAE, Saudi Arabia and Qatar");
  const country: Country = isCountry(input.country) ? input.country : "AE";
  if (!takesNewScreens(country, team)) throw new GovernanceError(422, "COUNTRY_CLOSED", CLOSED_COUNTRY);
  const place = COUNTRIES[country];
  const lat = input.latitude === undefined || input.latitude === null || input.latitude === "" ? null : Number(input.latitude);
  const lng = input.longitude === undefined || input.longitude === null || input.longitude === "" ? null : Number(input.longitude);
  if ((lat === null) !== (lng === null)) throw new GovernanceError(422, "PLACE_INCOMPLETE", "Give both latitude and longitude, or neither");
  if (lat !== null && lng !== null && !insideCountry(country, lat, lng)) throw new GovernanceError(422, "PLACE_OUTSIDE_COUNTRY", `That point is outside ${COUNTRY_IN_TEXT[country]}`);
  if (country !== "AE" && lat === null) throw new GovernanceError(422, "PLACE_NEEDED", `Give the latitude and longitude for a screen in ${COUNTRY_IN_TEXT[country]}`);
  const details = readDetails(input, noDetails);
  const slots = isPrinted(details) ? 1 : input.slots === undefined || input.slots === "" ? 6 : Math.round(Number(input.slots));
  if (!Number.isFinite(slots) || slots < 1 || slots > 20) throw new GovernanceError(422, "SLOTS_INVALID", "A screen can rotate between 1 and 20 ads");
  const dailyAed = Math.round(Number(input.dailyAed));
  if (input.dailyAed === undefined || input.dailyAed === "" || !Number.isFinite(dailyAed) || dailyAed < 10 || dailyAed > 100_000) throw new GovernanceError(422, "PRICE_INVALID", `Set a price per day between ${place.currency} 10 and ${place.currency} 100,000`);
  return { country, dailyAed, slots, latitude: lat, longitude: lng, details };
}

export async function getListing(screenId: string) {
  return recordStore().get<Listing>("listing", screenId);
}

export async function setListing(session: SessionClaims, screenId: string, input: Record<string, unknown>): Promise<StoredRecord<Listing>> {
  const screen = await governanceStore().getScreen(clean(screenId, 20));
  if (!screen || !canManageScreen(session, screen)) throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
  // Arabic names sent with the listing are checked before anything is saved.
  const arabic = readArabicNames(input);
  const existing = await getListing(screen.id);
  let slots = input.slots === undefined ? existing?.data.slots ?? 6 : Math.round(Number(input.slots));
  if (!Number.isFinite(slots) || slots < 1 || slots > 20) throw new GovernanceError(422, "SLOTS_INVALID", "A screen can rotate between 1 and 20 ads");
  if (input.country !== undefined && !isCountry(input.country)) throw new GovernanceError(422, "COUNTRY_INVALID", "ORKIVA sells screens in the UAE, Saudi Arabia and Qatar");
  // The permit is checked by the country the screen is registered in, and its ads are reviewed there too: a listing can't say another.
  const country = countryOr(screen.country);
  if (isCountry(input.country) && input.country !== country) throw new GovernanceError(422, "COUNTRY_FIXED", `This screen is registered in ${COUNTRY_IN_TEXT[country]}, where its permit is checked. For a screen in another country, add it as a new screen.`);
  // A screen already listed keeps running in its country; a new listing, or a move, needs a country that takes screens.
  const before = existing ? countryOr(existing.data.country ?? screen.country) : null;
  if (before !== country && !takesNewScreens(country, spaceOf(session) === "team")) throw new GovernanceError(422, "COUNTRY_CLOSED", CLOSED_COUNTRY);
  const place = COUNTRIES[country]!;
  let latitude = existing?.data.latitude ?? null;
  let longitude = existing?.data.longitude ?? null;
  if (input.latitude !== undefined || input.longitude !== undefined) {
    const lat = input.latitude === null || input.latitude === "" ? null : Number(input.latitude);
    const lng = input.longitude === null || input.longitude === "" ? null : Number(input.longitude);
    if ((lat === null) !== (lng === null)) throw new GovernanceError(422, "PLACE_INCOMPLETE", "Give both latitude and longitude, or neither");
    if (lat !== null && lng !== null && !insideCountry(country, lat, lng)) throw new GovernanceError(422, country === "AE" ? "PLACE_OUTSIDE_UAE" : "PLACE_OUTSIDE_COUNTRY", `That point is outside ${COUNTRY_IN_TEXT[country]}`);
    latitude = lat === null ? null : round6(lat);
    longitude = lng === null ? null : round6(lng!);
  }
  const paused = typeof input.paused === "boolean" ? input.paused : existing?.data.paused ?? false;
  const details = readDetails(input, detailsOf(existing?.data));
  // A printed billboard shows one poster at a time.
  if (isPrinted(details)) slots = 1;
  if (existing && (detailsOf(existing.data).format ?? "digital") !== details.format) {
    const later = (await activeBookings()).filter((row) => Date.parse(row.data.to) > Date.now() && row.data.lines.some((line) => line.screenId === screen.id));
    if (later.length) throw new GovernanceError(409, "FORMAT_LOCKED", "This screen has bookings still to run, so it can't change between digital and printed until they end");
  }
  const audience = readAudience(input, existing?.data.audience);
  // A daily price sent on its own means the owner prices by day again.
  if (input.dailyAed !== undefined && input.cpmAed === undefined) audience.cpmAed = null;
  let dailyAed: number;
  if (audience.cpmAed && (input.cpmAed !== undefined || input.dailyViews !== undefined || input.slots !== undefined || input.openFrom !== undefined)) {
    // Priced per 1000 views: the daily price follows the audience and the slots.
    const reach = await reachFor(screen, audience, details.openHours);
    dailyAed = dailyFromCpm(audience.cpmAed, reach.dailyViews, slots);
  } else dailyAed = input.dailyAed === undefined && existing ? existing.data.dailyAed : Math.round(Number(input.dailyAed));
  if (!Number.isFinite(dailyAed) || dailyAed < 10 || dailyAed > 100_000) throw new GovernanceError(422, "PRICE_INVALID", `Set a price per day between ${place.currency} 10 and ${place.currency} 100,000`);
  if (latitude !== null && longitude !== null && !insideCountry(country, latitude, longitude))
    throw new GovernanceError(422, "PLACE_OUTSIDE_COUNTRY", `The pin on the map is outside ${COUNTRY_IN_TEXT[country]}. Move it, or clear it, when you change the country.`);
  // Area names are only known for the UAE, so a screen elsewhere needs its pin to show on the map.
  if (country !== "AE" && (latitude === null || longitude === null))
    throw new GovernanceError(422, "PLACE_NEEDED", `Put a pin on the map for a screen in ${COUNTRY_IN_TEXT[country]}`);
  const at = now().toISOString();
  const record: StoredRecord<Listing> = {
    kind: "listing", id: screen.id, organizationId: screen.ownerOrganizationId, status: paused ? "paused" : "active",
    createdAt: existing?.createdAt ?? at, updatedAt: at,
    data: {
      screenId: screen.id, screenName: screen.name, area: screen.area, venue: screen.venue,
      ownerOrganizationId: screen.ownerOrganizationId, ownerName: screen.ownerOrganizationName,
      dailyAed, slots, latitude, longitude, country, paused,
      pausedNote: paused ? clean(input.pausedNote, 200) || existing?.data.pausedNote || undefined : undefined,
      details, audience,
      updatedBy: { name: session.name, at },
    },
  };
  await recordStore().put(record);
  if (Object.keys(arabic).length) await saveArabicNames(session, screen.id, arabic);
  await logAction(session, "listing.saved", screen.id, { dailyAed, slots, paused, cpmAed: audience.cpmAed });
  return record;
}

async function saveArabicNames(session: SessionClaims, screenId: string, names: ReturnType<typeof readArabicNames>) {
  await governanceStore().setArabicNames(screenId, names);
  await logAction(session, "screen.arabic_names_saved", screenId, { ...names });
}

/**
 * The owner's own Arabic for a screen's name, area and venue or address. Only
 * the fields sent change; an empty one clears it. Owners change only their own
 * screens (the ORKIVA team can help with any).
 */
export async function setScreenNames(session: SessionClaims, screenId: string, input: Record<string, unknown>) {
  const screen = await governanceStore().getScreen(clean(screenId, 20));
  if (!screen || !canManageScreen(session, screen)) throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
  const names = readArabicNames(input);
  if (Object.keys(names).length) await saveArabicNames(session, screen.id, names);
  const updated = (await governanceStore().getScreen(screen.id))!;
  return { screenId: updated.id, name: updated.name, area: updated.area, venue: updated.venue, ...arabicOf(updated), ownArabic: ownArabicOf(updated) };
}

/** Only what the owner typed, for the edit form; Arabic pages use arabicOf, which adds ORKIVA's built-in Arabic. */
export const ownArabicOf = (screen: Pick<ScreenRecord, "nameAr" | "areaAr" | "venueAr">) => ({ nameAr: screen.nameAr ?? null, areaAr: screen.areaAr ?? null, venueAr: screen.venueAr ?? null });

/** Owners: each of their screens with its listing (or none yet). Team: every screen. */
export async function listListings(session: SessionClaims) {
  const space = spaceOf(session);
  if (space !== "owners" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Listings are for screen owners");
  const screens = (await governanceStore().listScreens()).filter((screen) => space === "team" || screen.ownerOrganizationId === session.organizationId);
  const listings = new Map((await recordStore().list<Listing>("listing", { limit: "all" })).map((row) => [row.id, row.data]));
  const active = await activeBookings();
  const at = now();
  const counts = await loadCounts(at);
  const files = new Map((await governanceStore().listPermitFiles()).map((f) => [f.screenId, { name: f.fileName, mime: f.mime, size: f.size, uploadedAt: f.uploadedAt }]));
  const media = await screenMediaMap();
  return Promise.all(screens.map(async (screen) => {
    const listing = listings.get(screen.id) ?? null;
    return {
      screenId: screen.id, name: screen.name, area: screen.area, venue: screen.venue, owner: screen.ownerOrganizationName,
      ...arabicOf(screen), ownArabic: ownArabicOf(screen),
      permitStatus: permitStatus(screen, at), permitRef: screen.permitRef, permitExpiresOn: screen.permitExpiresOn,
      permitReviewNote: screen.permitReview === "refused" ? screen.permitReviewNote ?? null : null, listing,
      country: screen.country, permitFile: files.get(screen.id) ?? null, ...mediaView(media.get(screen.id)),
      // A renewed permit waiting for the reviewer, while the screen runs on the current one until acceptedUntil.
      renewalWaiting: renewalWaiting(screen, at), renewalRefused: renewalRefused(screen, at), acceptedUntil: screen.acceptedUntil ?? null,
      bookedNow: slotsTaken(active, screen.id, at, new Date(at.getTime() + DAY)),
      // When the player last checked in, so the list can say which screens are connected (as Screen health does).
      lastSeenAt: screen.lastSeenAt ?? null,
      reach: await reachFor(screen, listing?.audience, detailsOf(listing).openHours, at, counts),
      ...placeFor(screen, listing),
    };
  }));
}

// ------------------------------------------------------------------ bookings

export type BookingLine = {
  screenId: string; screenName: string; area: string; ownerOrganizationId: string; ownerName: string;
  /** The screen's Arabic name and area when it was booked, for Arabic pages. Older lines have none. */
  screenNameAr?: string | null; areaAr?: string | null;
  dailyAed: number; days: number; amountAed: number;
  /** ORKIVA's share of this line, kept from when it was booked. Older bookings use the invoice's feeRate. */
  ownerFeeRate?: number;
  /** Views this ad should get on the screen, and where the audience figure came from. */
  views?: number;
  audienceSource?: Reach["source"];
  /** Printed billboards: the line includes this one-off print and put-up charge, and the owner needs leadDays to put the poster up. */
  format?: ScreenFormat;
  printAed?: number;
  leadDays?: number;
};
export type Booking = {
  submissionId: string | null;
  title: string;
  brandName: string;
  from: string;
  to: string;
  days: number;
  /** Share of each day booked for pricing: 1 for all day, less for set daily hours, never under a quarter. */
  dayShare: number;
  /** Share of each day the ad really plays, from its daily hours, with no minimum. Older bookings have none. */
  hoursShare?: number;
  lines: BookingLine[];
  subtotalAed: number;
  /** The ORKIVA brand fee on this booking and its rate. Older bookings have none. */
  serviceFeeAed?: number;
  brandFeeRate?: number;
  /** Country, currency and VAT of the booking. Amounts named ...Aed are in this currency; older bookings are AED. */
  country?: Country;
  currency?: string;
  vatRate?: number;
  invoiceId?: string;
  /** Held while the brand's sign-off or the ORKIVA team's check waits: the slots are taken, but owners don't see it yet. */
  inSignoff?: boolean;
  /** The reviewer took the ad off the screens: when, why, and the last day it had been booked to. */
  pulled?: { at: string; reason: string; bookedTo: string };
};
export type Quote = Omit<Booking, "submissionId" | "title" | "brandName" | "invoiceId"> & {
  serviceFeeAed: number; brandFeeRate: number; vatAed: number; totalAed: number;
  country: Country; currency: string; vatRate: number;
  /** Expected views across all screens, and the screen-time price per 1000 of them. */
  views: number; cpmAed: number | null;
  /** What the brand pays all in (screen time, ORKIVA fee and VAT) per 1000 expected views: the same basis as totalAed. */
  cpmAllInAed: number | null;
};

/**
 * What has gone back to the brand on a paid invoice, with fee and VAT: its credit notes, plus screens
 * stopped early whose money hasn't been given back or kept yet, so nobody counts it as income meanwhile.
 */
export function givenBackOn(invoice: Invoice): number {
  const byScreen = new Set((invoice.credits ?? []).map((row) => row.screenId).filter(Boolean));
  const waiting = Object.entries(invoice.paused ?? {})
    .filter(([screenId, row]) => !row.refunded && !row.kept && !byScreen.has(screenId))
    .reduce((sum, [, row]) => sum + row.refundAed, 0);
  return round2(Math.min(invoice.totalAed, creditedOf(invoice) + waiting));
}

/**
 * Who gets what from one paid invoice after refunds: owners, ORKIVA and the government, in the invoice's
 * currency. Screen time, fees and VAT shrink with the share of the bill given back. Owners keep what they
 * earned for the days that ran, so a refund that isn't for unused days comes out of ORKIVA's own part.
 */
export function splitOf(invoice: StoredRecord<Invoice>) {
  const data = invoice.data;
  const kept = data.totalAed > 0 ? 1 - givenBackOn(data) / data.totalAed : 1;
  const screenTime = data.subtotalAed * kept;
  const ownerFees = data.lines.reduce((s, line) => s + line.amountAed * (line.ownerFeeRate ?? data.feeRate), 0) * kept;
  const brandFees = (data.serviceFeeAed ?? 0) * kept;
  const owners = data.lines.reduce((s, line) => s + (line.amountAed - (data.paused?.[line.screenId]?.unusedAed ?? 0)) * (1 - (line.ownerFeeRate ?? data.feeRate)), 0);
  const platform = ownerFees + brandFees;
  const government = platform * (data.governmentShareRate ?? 0);
  const absorbed = owners - (screenTime - ownerFees);
  return {
    screenTimeAed: round2(screenTime), ownersAed: round2(owners), ownerFeesAed: round2(ownerFees), brandFeesAed: round2(brandFees),
    platformFeesAed: round2(platform), governmentAed: round2(government), orkivaNetAed: round2(platform - government - absorbed), vatAed: round2((data.vatAed ?? 0) * kept),
    fullyRefunded: kept < 0.0005,
  };
}

/** What the brand pays for a booking: screen time, the brand fee, and VAT on both. */
export function billFor(subtotalAed: number, brandFeeRate: number, vatRate = VAT_RATE) {
  const serviceFeeAed = round2(subtotalAed * brandFeeRate);
  const vatAed = round2((subtotalAed + serviceFeeAed) * vatRate);
  return { serviceFeeAed, vatAed, totalAed: round2(subtotalAed + serviceFeeAed + vatAed) };
}

async function activeBookings() {
  return recordStore().list<Booking>("booking", { statuses: ["held", "confirmed"], limit: "all" });
}

/** How many ads are already booked on each screen for those dates. */
export async function adsBookedOn(screenIds: string[], from: Date, to: Date): Promise<Map<string, number>> {
  const active = await activeBookings();
  return new Map(screenIds.map((id) => [id, slotsTaken(active, id, from, to)]));
}

function slotsTaken(bookings: Array<StoredRecord<Booking>>, screenId: string, from: Date, to: Date) {
  return bookings.filter((row) => row.data.lines.some((line) => line.screenId === screenId)
    && Date.parse(row.data.from) < to.getTime() && Date.parse(row.data.to) > from.getTime()).length;
}

/** Share of each day the daily hours cover, 1 when there are none. */
export const hoursShareOf = (hours?: DailyHours) => Math.min(1, hoursOf(hours) / 24);

function hoursOf(hours?: DailyHours) {
  if (!hours) return 24;
  const [sh, sm] = hours.start.split(":").map(Number) as [number, number];
  const [eh, em] = hours.end.split(":").map(Number) as [number, number];
  const minutes = ((eh * 60 + em) - (sh * 60 + sm) + 1_440) % 1_440;
  return minutes / 60;
}

/** The Arabic kept on a booking line, so the bill reads the same later. */
function lineArabic(screen: ScreenRecord) {
  const ar = arabicOf(screen);
  return { ...(ar.nameAr ? { screenNameAr: ar.nameAr } : {}), ...(ar.areaAr ? { areaAr: ar.areaAr } : {}) };
}

/**
 * Lines booked before screens had Arabic names take the screen's Arabic as it
 * is now (one read of the screens for the whole list), else stay in English.
 */
export async function withLineArabic<T extends { data: { lines: BookingLine[] } }>(rows: T[]): Promise<T[]> {
  if (!rows.some((row) => row.data.lines.some((line) => line.screenNameAr === undefined))) return rows;
  const screens = new Map((await governanceStore().listScreens()).map((screen) => [screen.id, screen]));
  return rows.map((row) => ({
    ...row,
    data: {
      ...row.data,
      lines: row.data.lines.map((line) => {
        if (line.screenNameAr !== undefined) return line;
        const screen = screens.get(line.screenId);
        const ar = screen ? arabicOf(screen) : arabicOf({ area: line.area });
        return { ...line, screenNameAr: ar.nameAr, areaAr: line.areaAr ?? ar.areaAr };
      }),
    },
  }));
}

/** A form opened just before midnight and sent just after still starts "now", not "yesterday". */
const LATE_FORM_MS = 2 * 3_600_000;

/**
 * When a booking really starts. A start before today, in the screens' own country, is refused. One from
 * earlier today starts now, and is priced from now, so nobody pays for hours that have gone.
 */
export async function bookingStart(screenIds: string[], wanted: Date, at = now()): Promise<Date> {
  if (wanted.getTime() >= at.getTime()) return wanted;
  const id = screenIds[0] ?? "";
  const country = countryOr((await getListing(id))?.data.country ?? (await governanceStore().getScreen(id))?.country);
  const today = dayStart(localDate(at.getTime(), country), country);
  if (wanted.getTime() < today && at.getTime() - wanted.getTime() > LATE_FORM_MS) throw new GovernanceError(422, "START_PAST", "The ad can't start before today. Pick today or a later day.");
  return at;
}

/** Prices the booking and checks every screen is listed, open and has a free slot for those dates. */
export async function quoteBooking(screenIds: string[], from: Date, to: Date, dailyHours?: DailyHours, brandOrganizationId?: string): Promise<Quote> {
  const store = governanceStore();
  const commission = await commissionSettings();
  // A part day counts as a whole day, but a few seconds over (clock drift between the two dates) doesn't.
  const days = Math.max(1, Math.ceil((to.getTime() - from.getTime() - 60_000) / DAY));
  const dayShare = Math.max(0.25, Math.min(1, hoursOf(dailyHours) / 24));
  const active = await activeBookings();
  const blocks = await activeBlocks();
  const lines: BookingLine[] = [];
  let country: Country | null = null;
  for (const id of screenIds) {
    const screen = await store.getScreen(id);
    if (!screen) throw new GovernanceError(422, "SCREEN_NOT_FOUND", "That screen is not registered");
    const listing = (await getListing(id))?.data;
    if (!listing) throw new GovernanceError(422, "SCREEN_NOT_LISTED", `${screen.name} has no price yet, so it can't be booked`);
    if (listing.paused) throw new GovernanceError(422, "SCREEN_PAUSED", `${screen.name} is not taking bookings right now`);
    const here = countryOr(listing.country);
    if (countrySettings(here)?.status === "off") throw new GovernanceError(422, "COUNTRY_CLOSED", `ORKIVA isn't taking bookings in ${COUNTRY_IN_TEXT[here]} right now`);
    if (country && here !== country) throw new GovernanceError(422, "MIXED_COUNTRIES", "Book screens in one country at a time. Each country has its own currency, VAT and ad review.");
    country = here;
    // The owner closed some of these days on the screen's calendar.
    if (blockOverlapping(blocks, id, here, from, to)) throw new GovernanceError(409, "SCREEN_CLOSED", `${screen.name} is closed on some of those days. Pick other dates or another screen.`);
    const details = detailsOf(listing);
    const open = details.openHours;
    if (isPrinted(details)) {
      const lead = details.leadDays ?? 0;
      if (dailyHours) throw new GovernanceError(422, "PRINTED_ALL_DAY", `${screen.name} is a printed billboard, so it shows your poster all day. Clear the daily hours.`);
      if (days < (details.minDays ?? 1)) throw new GovernanceError(422, "PRINTED_MIN_DAYS", `${screen.name} is a printed billboard and takes bookings of at least ${details.minDays ?? 1} ${(details.minDays ?? 1) === 1 ? "day" : "days"}`);
      // An hour of slack, so a start picked "today + lead days" in the morning still fits.
      if (from.getTime() < Date.now() + lead * DAY - 3_600_000) {
        const earliest = new Date(Date.now() + lead * DAY).toISOString().slice(0, 10);
        throw new GovernanceError(422, "PRINTED_LEAD_TIME", lead > 0
          ? `${screen.name} needs ${lead} ${lead === 1 ? "day" : "days"} to print and put up the poster, so start on ${earliest} or later`
          : `${screen.name} can't start in the past, so start on ${earliest} or later`);
      }
      if (slotsTaken(active, id, from, to) >= 1) throw new GovernanceError(409, "SCREEN_FULL", `${screen.name} is booked for some of those dates. Pick other dates or another board.`);
      const reach = await reachFor(screen, listing.audience, null);
      const printAed = details.printAed ?? 0;
      lines.push({
        screenId: id, screenName: screen.name, area: screen.area, ownerOrganizationId: screen.ownerOrganizationId, ownerName: screen.ownerOrganizationName,
        ...lineArabic(screen),
        dailyAed: listing.dailyAed, days, amountAed: round2(listing.dailyAed * days + printAed),
        ownerFeeRate: await ownerRateFor(screen.ownerOrganizationId, commission, here),
        views: viewsFor(reach, days, 1, 1), audienceSource: reach.source,
        format: "printed", printAed, leadDays: lead,
      });
      continue;
    }
    if (!hoursFit(open, dailyHours)) throw new GovernanceError(422, "OUTSIDE_SCREEN_HOURS", `${screen.name} is on from ${open!.start} to ${open!.end} each day. Pick daily hours inside that, or leave them empty.`);
    const reach = await reachFor(screen, listing.audience, open);
    if (slotsTaken(active, id, from, to) >= listing.slots) throw new GovernanceError(409, "SCREEN_FULL", `${screen.name} is fully booked for some of those dates. Pick other dates or another screen.`);
    lines.push({
      screenId: id, screenName: screen.name, area: screen.area, ownerOrganizationId: screen.ownerOrganizationId, ownerName: screen.ownerOrganizationName,
      ...lineArabic(screen),
      dailyAed: listing.dailyAed, days, amountAed: round2(listing.dailyAed * days * dayShare),
      ownerFeeRate: await ownerRateFor(screen.ownerOrganizationId, commission, here),
      // Views follow how busy the booked hours are, not just how long they are.
      views: viewsFor(reach, audienceDayTotal(audienceDays(profileFor(screen), open, dailyHours, from, days, here), days), 1, listing.slots), audienceSource: reach.source,
    });
  }
  const subtotalAed = round2(lines.reduce((sum, line) => sum + line.amountAed, 0));
  const where = country ?? "AE";
  // The country's own default fee, when the Super Admin set one, unless the brand has its own deal.
  const brandFeeRate = brandOrganizationId ? await brandRateFor(brandOrganizationId, commission, where) : (countrySettings(where)?.brandFeePercent ?? commission.brandPercent) / 100;
  const views = lines.reduce((sum, line) => sum + (line.views ?? 0), 0);
  const bill = billFor(subtotalAed, brandFeeRate, vatOf(where));
  return {
    from: from.toISOString(), to: to.toISOString(), days, dayShare: round2(dayShare), hoursShare: Math.round(hoursShareOf(dailyHours) * 1000) / 1000, lines, subtotalAed, brandFeeRate,
    country: where, currency: currencyOf(where), vatRate: vatOf(where), ...bill, views, cpmAed: cpmOf(subtotalAed, views), cpmAllInAed: cpmOf(bill.totalAed, views),
  };
}

export async function quoteFor(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Prices are for brands booking screens");
  const screens = Array.isArray(input.screens) ? [...new Set(input.screens.map((id) => clean(id, 20)).filter(Boolean))].slice(0, 500) : [];
  if (!screens.length) throw new GovernanceError(422, "SCREENS_REQUIRED", "Pick at least one screen");
  const wanted = new Date(clean(input.validFrom, 40) || now().toISOString());
  const from = Number.isNaN(wanted.getTime()) ? wanted : await bookingStart(screens, wanted);
  const to = new Date(clean(input.validTo, 40));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new GovernanceError(422, "WINDOW_INVALID", "Give a start and an end after it");
  const raw = input.dailyHours as Partial<DailyHours> | undefined;
  return quoteBooking(screens, from, to, raw?.start && raw.end ? { start: clean(raw.start, 5), end: clean(raw.end, 5) } : undefined, session.organizationId);
}

/** Holds the slots while the regulator decides. */
/**
 * Holds the slots. The price and the free slots are checked again inside one
 * lock, so two brands can't both take the last slot on a screen.
 */
export async function holdBooking(
  session: SessionClaims, submissionId: string, title: string,
  request: { screens: string[]; from: Date; to: Date; dailyHours?: DailyHours },
  options: { inSignoff?: boolean } = {},
): Promise<{ booking: StoredRecord<Booking>; quote: Quote }> {
  return withLock("bookings", async () => {
    const quote = await quoteBooking(request.screens, request.from, request.to, request.dailyHours, session.organizationId);
    const booking = await holdBookingNow(session, submissionId, title, quote, options.inSignoff === true);
    return { booking, quote };
  });
}

async function holdBookingNow(session: SessionClaims, submissionId: string, title: string, quote: Quote, inSignoff = false) {
  const at = now().toISOString();
  const record: StoredRecord<Booking> = {
    kind: "booking", id: `bk-${randomBytes(6).toString("hex")}`, organizationId: session.organizationId, status: "held", createdAt: at, updatedAt: at,
    data: { submissionId, title, brandName: session.organizationName, from: quote.from, to: quote.to, days: quote.days, dayShare: quote.dayShare, hoursShare: quote.hoursShare, lines: quote.lines, subtotalAed: quote.subtotalAed, serviceFeeAed: quote.serviceFeeAed, brandFeeRate: quote.brandFeeRate, country: quote.country, currency: quote.currency, vatRate: quote.vatRate, ...(inSignoff ? { inSignoff: true } : {}) },
  };
  await recordStore().put(record);
  return record;
}

/** On refusal the held slots go back on sale. */
export async function releaseBooking(bookingId: string | undefined) {
  if (!bookingId) return;
  const found = await recordStore().get<Booking>("booking", bookingId);
  if (!found || found.status !== "held") return;
  await recordStore().put({ ...found, status: "released", updatedAt: now().toISOString() });
}

/**
 * The reviewer took the ad off the screens. An ad that was running keeps the days it ran and is free from
 * then on; one that never played is released altogether. Returns the lines that were booked.
 */
export async function endBookingEarly(bookingId: string | undefined, pulled: { at: string; reason: string }, played: boolean): Promise<BookingLine[]> {
  if (!bookingId) return [];
  const found = await recordStore().get<Booking>("booking", bookingId);
  if (!found || (found.status !== "held" && found.status !== "confirmed")) return found?.data.lines ?? [];
  if (found.data.pulled) return found.data.lines;
  const running = played && pulled.at > found.data.from;
  await recordStore().put({
    ...found, status: running ? "confirmed" : "released", updatedAt: now().toISOString(),
    data: { ...found.data, ...(running && pulled.at < found.data.to ? { to: pulled.at } : {}), pulled: { ...pulled, bookedTo: found.data.to } },
  });
  return found.data.lines;
}

/** An ad cancelled before it was paid or before it started: the slots go back on sale. Returns the lines that were booked. */
export async function cancelBooking(bookingId: string | undefined): Promise<BookingLine[]> {
  if (!bookingId) return [];
  const found = await recordStore().get<Booking>("booking", bookingId);
  if (!found || (found.status !== "held" && found.status !== "confirmed")) return [];
  await recordStore().put({ ...found, status: "released", updatedAt: now().toISOString() });
  return found.data.lines;
}

/**
 * Cancels an unpaid invoice inside the invoice's own lock, so it can't be paid
 * at the same moment. Throws if it was paid first.
 */
export async function voidInvoice(session: SessionClaims, id: string | undefined): Promise<void> {
  if (!id) return;
  await withLock(`invoice:${clean(id, 40)}`, async () => {
    const found = await recordStore().get<Invoice>("invoice", id);
    if (found?.status === "paid") throw new GovernanceError(409, "INVOICE_PAID", "This ad is paid, so ask for a refund from Bills. The ORKIVA team checks it and cancels the ad.");
    if (found && found.status === "due") {
      const at = now().toISOString();
      await recordStore().put({ ...found, status: "void", updatedAt: at });
      await logAction(session, "invoice.voided", found.id, { totalAed: found.data.totalAed });
    }
  });
}

/** On approval: the booking is confirmed and the brand gets its invoice. */
export async function confirmBooking(session: SessionClaims, bookingId: string | undefined): Promise<StoredRecord<Invoice> | null> {
  if (!bookingId) return null;
  const records = recordStore();
  const found = await records.get<Booking>("booking", bookingId);
  // Done before, say the approval was pressed again after a crash part way: hand back the same invoice, never a second one.
  if (found?.status === "confirmed" && found.data.invoiceId) return records.get<Invoice>("invoice", found.data.invoiceId);
  if (!found || found.status !== "held") return null;
  const issued = now();
  const brandFeeRate = found.data.brandFeeRate ?? 0;
  const vatRate = found.data.vatRate ?? VAT_RATE;
  const bill = billFor(found.data.subtotalAed, brandFeeRate, vatRate);
  const start = Date.parse(found.data.from);
  // Paid before it starts: the ad doesn't play until the invoice is paid.
  // A printed board also needs its lead time to print and put the poster up.
  const lead = Math.max(0, ...found.data.lines.map((line) => line.leadDays ?? 0));
  // A day in the screens' own country; an ad that starts at midnight is due the day before.
  const dueMs = Math.max(issued.getTime(), Math.min(start - lead * DAY - 1, issued.getTime() + 7 * DAY));
  const dueOn = localDate(dueMs, countryOr(found.data.country));
  const invoice: StoredRecord<Invoice> = {
    kind: "invoice", id: `inv-${issued.getUTCFullYear()}-${randomBytes(8).toString("hex")}`, organizationId: found.organizationId, status: "due",
    createdAt: issued.toISOString(), updatedAt: issued.toISOString(),
    data: {
      bookingId: found.id, submissionId: found.data.submissionId, title: found.data.title, brandName: found.data.brandName,
      from: found.data.from, to: found.data.to, lines: found.data.lines,
      subtotalAed: found.data.subtotalAed, serviceFeeAed: bill.serviceFeeAed, brandFeeRate, vatAed: bill.vatAed, totalAed: bill.totalAed,
      country: countryOr(found.data.country), currency: found.data.currency ?? "AED", vatRate,
      feeRate: (await commissionSettings()).ownerPercent / 100, issuedAt: issued.toISOString(), dueOn,
      // While ORKIVA Verification reviews, no government reviews the ad, so no government share is charged.
      ...await governmentShareOf(countryOr(found.data.country)),
      // A business brand that saved its VAT number gets a full tax invoice.
      ...await buyerFieldsFor(found.organizationId, countryOr(found.data.country)),
    },
  };
  invoice.data.einvoice = await stampInvoice(invoice);
  if (!(await records.create(invoice))) throw new GovernanceError(409, "INVOICE_CLASH", "Something went wrong saving the invoice. Nothing was changed; try again.");
  await records.put({ ...found, status: "confirmed", updatedAt: issued.toISOString(), data: { ...found.data, invoiceId: invoice.id } });
  await logAction(session, "invoice.issued", invoice.id, { bookingId: found.id, totalAed: invoice.data.totalAed });
  return invoice;
}

/** The government's share on a new invoice, and who reviewed: none while ORKIVA Verification reviews. */
async function governmentShareOf(country: Country): Promise<Pick<Invoice, "governmentShareRate" | "reviewAuthority">> {
  // Who reviews follows the country's own setting, or the platform-wide switch.
  const mode = await approvalModeFor(country);
  return { governmentShareRate: mode === "orkiva" ? 0 : await governmentRateFor(country), reviewAuthority: mode };
}

/** A line as a brand sees it: never the screen owner's commission. */
const brandLine = <L extends BookingLine>({ ownerFeeRate: _fee, ...line }: L) => line;

export async function listBookings(session: SessionClaims) {
  const space = spaceOf(session);
  const all = await withLineArabic(await recordStore().list<Booking>("booking", { organizationId: space === "brands" ? session.organizationId : undefined, limit: 500 }));
  // Approved isn't paid: everyone sees which bookings still wait for the brand's money.
  const unpaid = new Set((await recordStore().list<Invoice>("invoice", { statuses: ["due"], limit: 500 })).map((row) => row.data.bookingId));
  const rows = all.map((row) => (row.status === "confirmed" && unpaid.has(row.id) ? { ...row, unpaid: true } : row));
  if (space === "brands") return rows.map((row) => ({ ...row, data: { ...row.data, lines: row.data.lines.map(brandLine) } }));
  if (space === "team") return rows;
  if (space === "owners") {
    // Owners see bookings on their own screens, and only their own lines, once the brand's sign-off is done.
    return rows
      .filter((row) => !row.data.inSignoff)
      .map((row) => ({ ...row, data: { ...row.data, lines: row.data.lines.filter((line) => line.ownerOrganizationId === session.organizationId) } }))
      .filter((row) => row.data.lines.length > 0);
  }
  throw new GovernanceError(403, "ROLE_FORBIDDEN", "Bookings are for brands, screen owners and the ORKIVA team");
}

// ------------------------------------------------------------------ invoices and payment

export type Invoice = {
  bookingId: string; submissionId: string | null; title: string; brandName: string; from: string; to: string;
  lines: BookingLine[]; subtotalAed: number; vatAed: number; totalAed: number;
  /** The standard owner commission when issued; each line's own ownerFeeRate wins. */
  feeRate: number;
  serviceFeeAed?: number; brandFeeRate?: number;
  /** Share of ORKIVA's fees on this invoice that goes to the country's regulator, kept from when it was issued. Only the ORKIVA team sees it. */
  governmentShareRate?: number;
  /** Who reviewed ads when it was issued; "orkiva" invoices carry no government share. */
  reviewAuthority?: "government" | "orkiva";
  /** Amounts are in this currency; older invoices are AED at 5% VAT. */
  country?: Country; currency?: string; vatRate?: number;
  issuedAt: string; dueOn: string;
  /** The buyer's VAT number, when they gave one: makes a Saudi invoice a standard tax invoice. */
  buyerVatNumber?: string;
  /** The buyer's registered name and address, from their tax details when the invoice was issued. */
  buyerLegalName?: string; buyerAddress?: BuyerAddress;
  /** Credit notes issued on this invoice, giving money back. See credit-notes.ts. */
  credits?: Array<{ id: string; number: string; totalAed: number; at: string; screenId?: string }>;
  /** E-invoice number, counter, hash chain and ZATCA QR, given when issued. */
  einvoice?: EInvoiceStamp;
  /** Screens paused part-way, with the unused days going back to the brand. See pacing.ts. */
  paused?: Record<string, { at: string; by: string; auto: boolean; unusedDays: number; unusedAed: number; refundAed: number; reason: string; ticketId?: string; refunded?: boolean; refundRequestId?: string; kept?: boolean }>;
  /** The brand asked for weak screens to be paused automatically. */
  autoPause?: boolean;
  payment?: { provider: string; reference: string; live: boolean; at: string; by: string };
};

/** Past due by the date in the bill's own country. The one rule every page and the customer list use. */
export const invoiceOverdue = (row: Pick<StoredRecord<Invoice>, "status" | "data">, at = now()) => row.status === "due" && localDate(at.getTime(), countryOr(row.data.country)) > row.data.dueOn;
const withState = (row: StoredRecord<Invoice>) => ({ ...row, data: { ...row.data, einvoice: shownStamp(row.data.einvoice) }, overdue: invoiceOverdue(row) });

/**
 * An invoice as a brand sees it. The government's share and ORKIVA's commission from the
 * screen owners are between ORKIVA, the government and the owners, so they never reach a brand.
 */
export function invoiceForBrand<T extends StoredRecord<Invoice>>(row: T): T {
  const { governmentShareRate: _share, feeRate: _fee, reviewAuthority: _who, ...data } = row.data;
  return { ...row, data: { ...data, lines: row.data.lines.map(brandLine) } as unknown as Invoice };
}

/** Whether a brand can pay online here. Without a payment provider, invoices are paid by bank transfer. */
export function paymentReady(): boolean {
  if (process.env["ORKIVA_REFERENCE_BUILD"] === "true") return true;
  return Boolean(process.env["PAYMENT_PROVIDER_URL"]?.trim() && process.env["PAYMENT_PROVIDER_API_KEY"]?.trim());
}

/** ORKIVA's bank details for each country with an unpaid bill here; null for a country where none are set yet. */
export function bankDetailsFor(invoices: Array<StoredRecord<Invoice>>): Record<string, string[] | null> {
  const countries = new Set(invoices.filter((row) => row.status === "due").map((row) => countryOr(row.data.country)));
  return Object.fromEntries([...countries].map((country) => [country, transferDetailsFor(country)]));
}

export async function listInvoices(session: SessionClaims) {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Invoices are for brands and the ORKIVA team");
  const rows = (await withLineArabic(await recordStore().list<Invoice>("invoice", { organizationId: space === "brands" ? session.organizationId : undefined, limit: 500 }))).map(withState);
  return space === "brands" ? rows.map(invoiceForBrand) : rows;
}

/** An ad the reviewer took off the screens has nothing left to pay for. */
async function refusePulledAd(invoice: StoredRecord<Invoice>) {
  if (invoice.status === "paid" || !invoice.data.submissionId) return;
  const ad = await recordStore().get<{ pulled?: unknown; decision?: { tid?: string } }>("submission", invoice.data.submissionId);
  const tid = ad?.data.decision?.tid;
  if (ad?.data.pulled || (ad?.status === "approved" && tid && (await governanceStore().getApproval(tid))?.status === "pulled"))
    throw new GovernanceError(409, "AD_PULLED", "The reviewer took this ad off the screens, so there is nothing to pay on this bill. If money was already sent, the ORKIVA team sends it back.");
}

export async function payInvoice(session: SessionClaims, id: string) {
  return withLock(`invoice:${clean(id, 40)}`, () => payInvoiceNow(session, id));
}

async function payInvoiceNow(session: SessionClaims, id: string) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the brand that booked can pay its invoice");
  const records = recordStore();
  const found = await records.get<Invoice>("invoice", clean(id, 40));
  if (!found || found.organizationId !== session.organizationId) throw new GovernanceError(404, "INVOICE_NOT_FOUND", "That invoice was not found");
  await refusePulledAd(found);
  if (found.status !== "due") throw new GovernanceError(409, "INVOICE_NOT_DUE", `This invoice is already ${found.status}`);
  let result;
  try {
    result = await authorizePayment({ orderId: found.id, amount: found.data.totalAed, currency: found.data.currency ?? "AED", organizationId: session.organizationId });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "PAYMENT_PROVIDER_NOT_CONFIGURED") throw new GovernanceError(503, code, "Online payment isn't switched on yet. The ORKIVA team can take a bank transfer for this invoice.");
    if (code === "PAYMENT_PROVIDER_REJECTED") throw new GovernanceError(402, code, "The payment was declined. Nothing was charged.");
    throw error;
  }
  const at = now().toISOString();
  const paid: StoredRecord<Invoice> = {
    ...found, status: "paid", updatedAt: at,
    data: { ...found.data, payment: { provider: result.provider, reference: result.reference, live: result.live, at, by: session.name } },
  };
  await records.put(paid);
  await logAction(session, "invoice.paid", found.id, { totalAed: found.data.totalAed, live: result.live });
  startPlaying(paid);
  await installsPaid(paid.data.submissionId);
  await notifyPayment(paid);
  await firePaid(paid);
  return invoiceForBrand(withState(paid));
}

/** Paid: tell the booked screens to fetch their playlist again, so the ad starts now. */
function startPlaying(invoice: StoredRecord<Invoice>) {
  notifyScreens([...new Set(invoice.data.lines.map((line) => line.screenId))], { type: "manifest", at: invoice.updatedAt });
}

/** The ORKIVA team records a bank transfer it received outside the card flow. */
export async function markInvoicePaid(session: SessionClaims, id: string, input: Record<string, unknown>) {
  return withLock(`invoice:${clean(id, 40)}`, () => markInvoicePaidNow(session, id, input));
}

async function markInvoicePaidNow(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (!canConfirmFinancial(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team's authorized finance or platform administrators may confirm money movement");
  const reference = clean(input.reference, 80);
  if (reference.length < 4) throw new GovernanceError(422, "REFERENCE_REQUIRED", "Give the bank transfer reference");
  const records = recordStore();
  const found = await records.get<Invoice>("invoice", clean(id, 40));
  if (!found) throw new GovernanceError(404, "INVOICE_NOT_FOUND", "That invoice was not found");
  await refusePulledAd(found);
  if (found.status !== "due") throw new GovernanceError(409, "INVOICE_NOT_DUE", `This invoice is already ${found.status}`);
  const at = now().toISOString();
  const paid: StoredRecord<Invoice> = { ...found, status: "paid", updatedAt: at, data: { ...found.data, payment: { provider: "Bank transfer", reference, live: true, at, by: session.name } } };
  await records.put(paid);
  await logAction(session, "invoice.marked_paid", found.id, { reference });
  startPlaying(paid);
  await installsPaid(paid.data.submissionId);
  await notifyPayment(paid);
  await firePaid(paid);
  return withState(paid);
}

// ------------------------------------------------------------------ owner earnings and payouts

export type Payout = {
  ownerOrganizationId: string; ownerName: string; amountAed: number; requestedBy: string; requestedAt: string;
  /** The payout's currency; amountAed is in it. Older payouts are AED. */
  currency?: string;
  /** The end of the bank account on file when it was asked for, and when that account was saved. Older payouts have none. */
  account?: { tail: string; savedAt: string };
  decision?: { by: string; at: string; note: string; provider?: string; reference?: string; live?: boolean };
};

/** How much of a line the owner has earned so far: its booked days that have fully run, or all of them once the booking ends. */
export function shareRun(line: Pick<BookingLine, "days">, from: string, to: string, unusedDays: number, at: number): number {
  const daysToRun = line.days - unusedDays;
  if (daysToRun <= 0 || at >= Date.parse(to)) return 1;
  return Math.min(1, Math.max(0, Math.floor((at - Date.parse(from)) / DAY)) / daysToRun);
}

type EarningsTotals = {
  grossAed: number; feeAed: number;
  /** The owner's whole share of paid bookings: what is ready and what is still on the way. */
  earnedAed: number;
  paidOutAed: number;
  /** Ready to ask for: earned for days that have run, less payouts asked for or sent. Never below zero. */
  availableAed: number;
  /** Comes in as the booked days run. Anything paid out ahead is taken from this first. */
  onTheWayAed: number;
  /** Paid out beyond what is left to earn, after refunds. It comes off the next bookings. */
  paidAheadAed: number;
};

async function earningsOf(organizationId: string, wanted?: string, at = Date.now()) {
  const paid = await withLineArabic(await recordStore().list<Invoice>("invoice", { statuses: ["paid"], limit: "all" }));
  const rows = paid.flatMap((invoice) => invoice.data.lines
    .filter((line) => line.ownerOrganizationId === organizationId)
    .map((line) => {
      const stopped = invoice.data.paused?.[line.screenId];
      // Days a screen didn't run because the ad was stopped aren't earned: they go back to the brand.
      const gross = round2(line.amountAed - (stopped?.unusedAed ?? 0));
      const fee = round2(gross * (line.ownerFeeRate ?? invoice.data.feeRate));
      const net = round2(gross - fee);
      const ready = round2(net * shareRun(line, invoice.data.from, invoice.data.to, stopped?.unusedDays ?? 0, at));
      return { invoiceId: invoice.id, title: invoice.data.title, brandName: invoice.data.brandName, screenName: line.screenName, screenNameAr: line.screenNameAr ?? null, from: invoice.data.from, to: invoice.data.to, paidAt: invoice.data.payment?.at ?? invoice.updatedAt, currency: invoice.data.currency ?? "AED", grossAed: gross, feeAed: fee, netAed: net, readyAed: ready, onTheWayAed: round2(net - ready) };
    }));
  const payouts = await recordStore().list<Payout>("payout", { organizationId, limit: "all" });
  // Money in each currency is kept apart: an owner with screens in two countries is paid in each currency.
  const currencies = [...new Set(["AED", ...rows.map((row) => row.currency), ...payouts.map((row) => row.data.currency ?? "AED")])];
  const byCurrency = Object.fromEntries(currencies.map((currency) => {
    const own = rows.filter((row) => row.currency === currency);
    const theirs = payouts.filter((row) => (row.data.currency ?? "AED") === currency);
    const earned = round2(own.reduce((sum, row) => sum + row.netAed, 0));
    const ready = round2(own.reduce((sum, row) => sum + row.readyAed, 0));
    const committed = round2(theirs.filter((row) => row.status === "requested" || row.status === "paid").reduce((sum, row) => sum + row.data.amountAed, 0));
    const paidOut = round2(theirs.filter((row) => row.status === "paid").reduce((sum, row) => sum + row.data.amountAed, 0));
    const totals: EarningsTotals = {
      grossAed: round2(own.reduce((s, r) => s + r.grossAed, 0)), feeAed: round2(own.reduce((s, r) => s + r.feeAed, 0)), earnedAed: earned, paidOutAed: paidOut,
      availableAed: round2(Math.max(0, ready - committed)), onTheWayAed: round2(Math.max(0, earned - Math.max(ready, committed))), paidAheadAed: round2(Math.max(0, committed - earned)),
    };
    return [currency, totals];
  })) as Record<string, EarningsTotals>;
  // The main currency is the one asked for, else the one with the most earned.
  const currency = wanted && byCurrency[wanted] ? wanted : currencies.reduce((best, c) => (byCurrency[c]!.earnedAed > byCurrency[best]!.earnedAed ? c : best), "AED");
  return {
    currency,
    totals: byCurrency[currency]!,
    byCurrency,
    feePercent: Math.round((await ownerRateFor(organizationId)) * 10_000) / 100,
    earnings: rows.sort((a, b) => b.paidAt.localeCompare(a.paidAt)),
    payouts,
  };
}

export async function ownerEarnings(session: SessionClaims) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Earnings are for screen owners");
  return earningsOf(session.organizationId);
}

export async function requestPayout(session: SessionClaims, input: Record<string, unknown>) {
  return withLock(`payouts:${session.organizationId}`, () => requestPayoutNow(session, input));
}

async function requestPayoutNow(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only screen owners ask for payouts");
  await requireCompanyCheck(session, "owner");
  const { totals, currency } = await earningsOf(session.organizationId, typeof input.currency === "string" ? clean(input.currency, 3).toUpperCase() : undefined);
  const amount = input.amountAed === undefined ? totals.availableAed : round2(Number(input.amountAed));
  if (!Number.isFinite(amount) || amount < 1) throw new GovernanceError(422, "AMOUNT_INVALID", "There's nothing ready to pay out yet. Your share gets ready as each booked day runs.");
  if (amount > totals.availableAed) throw new GovernanceError(422, "AMOUNT_TOO_HIGH", `You can ask for up to ${currency} ${totals.availableAed.toLocaleString("en-US")}`);
  // Money only goes out to a bank account the owner gave.
  const account = await requirePayoutAccount(session.organizationId);
  const at = now().toISOString();
  const record: StoredRecord<Payout> = {
    kind: "payout", id: `po-${randomBytes(6).toString("hex")}`, organizationId: session.organizationId, status: "requested", createdAt: at, updatedAt: at,
    data: { ownerOrganizationId: session.organizationId, ownerName: session.organizationName, amountAed: amount, currency, requestedBy: session.name, requestedAt: at, account },
  };
  await recordStore().put(record);
  await logAction(session, "payout.requested", record.id, { amountAed: amount });
  return record;
}

export async function decidePayout(session: SessionClaims, id: string, input: Record<string, unknown>) {
  return withLock(`payout:${clean(id, 40)}`, () => decidePayoutNow(session, id, input));
}

async function decidePayoutNow(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (!canConfirmFinancial(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team's authorized finance or platform administrators may confirm money movement");
  const decision = input.decision === "send" ? "send" : input.decision === "reject" ? "reject" : input.decision === "paid-by-transfer" ? "paid-by-transfer" : null;
  if (!decision) throw new GovernanceError(422, "DECISION_INVALID", "Choose send, paid by transfer, or reject");
  const note = clean(input.note, 300);
  if (decision === "reject" && note.length < 5) throw new GovernanceError(422, "NOTE_REQUIRED", "Say why, so the owner knows what to fix");
  const records = recordStore();
  const found = await records.get<Payout>("payout", clean(id, 40));
  if (!found) throw new GovernanceError(404, "PAYOUT_NOT_FOUND", "That payout was not found");
  if (found.status !== "requested") throw new GovernanceError(409, "PAYOUT_DECIDED", `This payout is already ${found.status}`);
  const at = now().toISOString();
  if (decision === "reject") {
    const rejected = { ...found, status: "rejected", updatedAt: at, data: { ...found.data, decision: { by: session.name, at, note } } };
    await records.put(rejected);
    await logAction(session, "payout.rejected", found.id, { note });
    await notifyPayout(rejected);
    return rejected;
  }
  // Money never goes to an account that just changed on one press: whoever sends it says that they checked with the owner.
  const accountNow = await payoutAccountTail(found.data.ownerOrganizationId);
  const changed = accountNeedsCheck(accountNow, found.data.account);
  if (changed && input.accountChecked !== true) throw new GovernanceError(409, "PAYOUT_ACCOUNT_CHANGED", "The owner's bank account changed lately. Check it with the owner by phone, tick that you did, then send.");
  if (changed) await logAction(session, "payout.account_checked", found.id, { ending: accountNow!.tail.slice(-4) });
  if (decision === "paid-by-transfer") {
    // The team paid the owner by bank transfer outside ORKIVA and records it here.
    const reference = clean(input.reference, 80);
    if (reference.length < 4) throw new GovernanceError(422, "REFERENCE_REQUIRED", "Give the bank transfer reference");
    const paid = { ...found, status: "paid", updatedAt: at, data: { ...found.data, decision: { by: session.name, at, note, provider: "Bank transfer", reference, live: true } } };
    await records.put(paid);
    await logAction(session, "payout.marked_paid", found.id, { amountAed: found.data.amountAed, reference });
    await notifyPayout(paid);
    return paid;
  }
  let result;
  try {
    result = await transferSettlement({ settlementId: found.id, amount: found.data.amountAed, currency: found.data.currency ?? "AED", organizationId: found.data.ownerOrganizationId });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "PAYMENT_PROVIDER_NOT_CONFIGURED") throw new GovernanceError(503, code, "Payouts aren't connected to a bank yet, so nothing was sent");
    if (code === "PAYMENT_PROVIDER_REJECTED") throw new GovernanceError(402, code, "The bank transfer was refused. Nothing was sent.");
    throw error;
  }
  const sent = { ...found, status: "paid", updatedAt: at, data: { ...found.data, decision: { by: session.name, at, note, provider: result.provider, reference: result.reference, live: result.live } } };
  await records.put(sent);
  await logAction(session, "payout.sent", found.id, { amountAed: found.data.amountAed, live: result.live });
  await notifyPayout(sent);
  return sent;
}

// ------------------------------------------------------------------ map and admin

/** The audience fields a screen shows: people a day, where that figure comes from, and the price per 1000 views. */
export function audienceView(reach: Reach, listing: Pick<Listing, "dailyAed" | "slots" | "audience"> | null) {
  const perAd = listing ? reach.dailyViews / Math.max(1, listing.slots) : 0;
  return {
    dailyViews: reach.dailyViews, audienceSource: reach.source,
    cpmAed: listing ? listing.audience?.cpmAed ?? cpmOf(listing.dailyAed, perAd) : null,
    pricedByViews: Boolean(listing?.audience?.cpmAed),
  };
}

export async function marketMap(session: SessionClaims) {
  const space = spaceOf(session);
  const at = now();
  const [screens, listingRows, active] = await Promise.all([governanceStore().listScreens(), recordStore().list<Listing>("listing", { limit: "all" }), activeBookings()]);
  const listings = new Map(listingRows.map((row) => [row.id, row.data]));
  const nextDay = new Date(at.getTime() + DAY);
  const counts = await loadCounts(at);
  // The first photo the owner added, for the list and the map card; the same picture the public marketplace shows.
  const media = await screenMediaMap();
  const samples = await sampleOwners(screens);
  // A government office sees only the screens in the countries it reviews, as on its other pages.
  const seen = space === "government" ? await Promise.all(screens.map((screen) => seesScreen(session, screen))) : null;
  const rows = await Promise.all(screens
      .filter((_screen, index) => !seen || seen[index])
      // Brands only see screens they could book; the rest see every screen they look after.
      .filter((screen) => space !== "owners" || screen.ownerOrganizationId === session.organizationId || listings.get(screen.id))
      .map(async (screen) => {
        const listing = listings.get(screen.id) ?? null;
        const permit = permitStatus(screen, at);
        const taken = slotsTaken(active, screen.id, at, nextDay);
        const bookable = Boolean(listing && !listing.paused && permit === "valid" && taken < listing.slots && countrySettings(countryOr(listing.country ?? screen.country))?.status !== "off");
        return {
          id: screen.id, name: screen.name, area: screen.area, venue: screen.venue, owner: screen.ownerOrganizationName, ...arabicOf(screen),
          mine: screen.ownerOrganizationId === session.organizationId, sample: samples.has(screen.ownerOrganizationId),
          dailyAed: listing?.dailyAed ?? null, slots: listing?.slots ?? null, freeSlots: listing ? Math.max(0, listing.slots - taken) : null,
          online: Boolean(screen.lastSeenAt && at.getTime() - Date.parse(screen.lastSeenAt) < ONLINE_WINDOW_MS),
          permitStatus: permit, paused: listing?.paused ?? false, bookable, details: detailsOf(listing),
          photo: mediaView(media.get(screen.id)).photos[0] ?? null,
          ...audienceView(await reachFor(screen, listing?.audience, detailsOf(listing).openHours, at, counts), listing),
          ...placeFor(screen, listing),
          country: countryOr(listing?.country), currency: currencyOf(listing?.country),
        };
      }));
  return { space, screens: rows.filter((screen) => space !== "brands" || screen.bookable) };
}

/**
 * Screens anyone can see on the public website: listed, not paused, and with a
 * permit the government accepted. Prices stay behind sign-in.
 */
export async function publicMarketScreens() {
  const at = now();
  const [screens, listingRows, active] = await Promise.all([governanceStore().listScreens(), recordStore().list<Listing>("listing", { statuses: ["active"], limit: "all" }), activeBookings()]);
  const listings = new Map(listingRows.map((row) => [row.id, row.data]));
  const nextDay = new Date(at.getTime() + DAY);
  const counts = await loadCounts(at);
  const media = await screenMediaMap();
  const samples = await sampleOwners(screens);
  const rows = await Promise.all(screens
    .filter((screen) => { const listing = listings.get(screen.id); return Boolean(listing && !listing.paused && permitStatus(screen, at) === "valid"); })
    .map(async (screen) => {
      const listing = listings.get(screen.id)!;
      const free = Math.max(0, listing.slots - slotsTaken(active, screen.id, at, nextDay));
      const online = Boolean(screen.lastSeenAt && at.getTime() - Date.parse(screen.lastSeenAt) < ONLINE_WINDOW_MS);
      const printed = isPrinted(detailsOf(listing));
      return {
        id: screen.id, name: screen.name, venue: screen.venue, location: screen.area, category: screen.venue || "Screen",
        ...(({ nameAr, areaAr, venueAr }) => ({ nameAr, locationAr: areaAr, venueAr }))(arabicOf(screen)), addressAr: null,
        ...(({ photos, videoUrl }) => ({ imageUrl: photos[0] ?? "/images/orkiva-grid-city-network-v1.jpg", photos, videoUrl }))(mediaView(media.get(screen.id))), status: printed ? "Printed" : online ? "Live" : "Available", score: 0, format: printed ? "printed" : "digital",
        orientation: printed ? "Printed billboard" : shapeOf(detailsOf(listing)) === "portrait" ? "Portrait" : shapeOf(detailsOf(listing)) === "landscape" ? "Landscape" : "Digital screen",
        resolution: printed ? "" : detailsOf(listing).resolution,
        // A sample screen shows how booking works. It has no real permit, so it is never called checked.
        sample: samples.has(screen.ownerOrganizationId), verified: !samples.has(screen.ownerOrganizationId),
        ...(printed ? { minDays: detailsOf(listing).minDays ?? 7 } : {}),
        // The exact spot, like the exact point on the map, shows after signing in.
        building: "", street: "",
        size: detailsOf(listing).widthM && detailsOf(listing).heightM ? `${detailsOf(listing).widthM} m x ${detailsOf(listing).heightM} m` : "",
        capabilities: samples.has(screen.ownerOrganizationId) ? ["Signed ad approvals"] : printed ? ["Permit checked by government", "Signed ad approvals", "Photo proof when the poster goes up"] : ["Permit checked by government", "Signed ad approvals", "Proof of play"],
        availability: free > 0 ? "Free to book" : "Fully booked", nextWindow: free > 0 ? `${free} of ${listing.slots} ${listing.slots === 1 ? "slot" : "slots"} free` : "Check availability",
        ...(({ dailyViews, audienceSource }) => ({ dailyViews, audienceSource }))(audienceView(await reachFor(screen, listing.audience, detailsOf(listing).openHours, at, counts), listing)),
        ...areaPlace(placeFor(screen, listing)),
        country: countryOr(listing.country),
      };
    }));
  return rows.sort((a, b) => a.location.localeCompare(b.location) || a.name.localeCompare(b.name));
}

export async function adminOverview(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "The admin page is for the ORKIVA team");
  const records = recordStore();
  const [screens, listings, bookings, invoices, payouts, submissions, tickets] = await Promise.all([
    governanceStore().listScreens(),
    records.list<Listing>("listing", { limit: "all" }),
    records.list<Booking>("booking", { limit: "all" }),
    records.list<Invoice>("invoice", { limit: "all" }),
    records.list<Payout>("payout", { limit: "all" }),
    records.list("submission", { statuses: ["waiting"], limit: "all" }),
    records.list("support", { statuses: ["open"], limit: "all" }),
  ]);
  const at = now();
  const inAed = (row: StoredRecord<Invoice>) => (row.data.currency ?? "AED") === "AED";
  const paidAll = invoices.filter((row) => row.status === "paid");
  const paid = paidAll.filter(inAed);
  const due = invoices.filter((row) => row.status === "due" && inAed(row));
  // Every total is after refunds: money given back is nobody's income.
  const splits = paid.map(splitOf);
  const add = (pick: (row: ReturnType<typeof splitOf>) => number) => round2(splits.reduce((sum, row) => sum + pick(row), 0));
  const ownerFees = add((row) => row.ownerFeesAed);
  const brandFees = add((row) => row.brandFeesAed);
  const governmentShare = add((row) => row.governmentAed);
  const keptOf = (row: StoredRecord<Invoice>) => row.data.totalAed - creditedOf(row.data);
  const commission = await commissionSettings();
  const sum = (rows: Array<StoredRecord<Invoice>>) => round2(rows.reduce((s, r) => s + r.data.totalAed, 0));
  const organizations = new Map<string, { name: string; kind: "owner" | "brand"; screens: number; bookings: number; spentAed: number }>();
  for (const screen of screens) {
    const org = organizations.get(screen.ownerOrganizationId) ?? { name: screen.ownerOrganizationName, kind: "owner" as const, screens: 0, bookings: 0, spentAed: 0 };
    org.screens += 1;
    organizations.set(screen.ownerOrganizationId, org);
  }
  for (const booking of bookings) {
    const org = organizations.get(booking.organizationId) ?? { name: booking.data.brandName, kind: "brand" as const, screens: 0, bookings: 0, spentAed: 0 };
    org.bookings += 1;
    organizations.set(booking.organizationId, org);
  }
  for (const invoice of paid) {
    const org = organizations.get(invoice.organizationId);
    if (org) org.spentAed = round2(org.spentAed + keptOf(invoice));
  }
  // Saudi and Qatari money is reported in its own currency, never added to AED.
  const otherCurrencies: Record<string, { paid: number; due: number; fees: number; government: number; net: number; refunded: number }> = {};
  for (const row of invoices.filter((r) => !inAed(r) && (r.status === "paid" || r.status === "due"))) {
    const entry = (otherCurrencies[row.data.currency!] ??= { paid: 0, due: 0, fees: 0, government: 0, net: 0, refunded: 0 });
    if (row.status === "due") entry.due = round2(entry.due + row.data.totalAed);
    else {
      const split = splitOf(row);
      entry.paid = round2(entry.paid + keptOf(row));
      entry.fees = round2(entry.fees + split.platformFeesAed);
      entry.government = round2(entry.government + split.governmentAed);
      entry.net = round2(entry.net + split.orkivaNetAed);
      entry.refunded = round2(entry.refunded + creditedOf(row.data));
    }
  }
  const payoutsAed = payouts.filter((row) => (row.data.currency ?? "AED") === "AED");
  return {
    totals: {
      screens: screens.length,
      online: screens.filter((s) => s.lastSeenAt && at.getTime() - Date.parse(s.lastSeenAt) < ONLINE_WINDOW_MS).length,
      listed: screens.filter((s) => permitStatus(s, at) === "valid" && listings.some((row) => row.id === s.id && !row.data.paused)).length,
      waitingPermit: screens.filter((s) => permitStatus(s, at) !== "valid" && listings.some((row) => row.id === s.id && !row.data.paused)).length,
      paused: listings.filter((row) => row.data.paused).length,
      unlisted: screens.filter((s) => !listings.some((row) => row.id === s.id)).length,
      bookingsHeld: bookings.filter((row) => row.status === "held").length,
      bookingsConfirmed: bookings.filter((row) => row.status === "confirmed").length,
      adsWaiting: submissions.length,
      invoicesDue: due.length, dueAed: sum(due),
      invoicesOverdue: due.filter((row) => invoiceOverdue(row, at)).length,
      paidAed: round2(paid.reduce((s, row) => s + keptOf(row), 0)), refundedAed: round2(paid.reduce((s, row) => s + creditedOf(row.data), 0)), feesAed: round2(ownerFees + brandFees), ownerFeesAed: ownerFees, brandFeesAed: brandFees,
      governmentShareAed: governmentShare, orkivaNetAed: add((row) => row.orkivaNetAed),
      payoutsRequested: payouts.filter((row) => row.status === "requested").length,
      payoutsRequestedAed: round2(payoutsAed.filter((row) => row.status === "requested").reduce((s, r) => s + r.data.amountAed, 0)),
      payoutsPaidAed: round2(payoutsAed.filter((row) => row.status === "paid").reduce((s, r) => s + r.data.amountAed, 0)),
      openTickets: tickets.length,
      feePercent: commission.ownerPercent, ownerPercent: commission.ownerPercent, brandPercent: commission.brandPercent,
      governmentPercent: commission.governmentPercent,
    },
    otherCurrencies,
    // With the end of each owner's bank account as it is now, and whether it changed since the payout was asked for.
    payouts: await Promise.all(payouts.slice(0, 50).map(async (row) => {
      if (row.status !== "requested") return row;
      const current = await payoutAccountTail(row.data.ownerOrganizationId);
      return { ...row, accountNow: current, accountChanged: accountNeedsCheck(current, row.data.account) };
    })),
    invoices: invoices.slice(0, 50).map(withState),
    organizations: [...organizations.entries()].map(([id, org]) => ({ id, ...org })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
