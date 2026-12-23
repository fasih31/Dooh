import type { SessionClaims } from "../auth/session";
import { governanceStore, type ScreenRecord } from "../governance/store";
import { clean, GovernanceError, logAction, registerScreen, uaeToday } from "../governance/service";
import { notifyPermitsWaiting } from "../governance/permit-notices";
import { checkListingInput, setListing } from "./commerce";
import { COUNTRIES, isCountry, type Country } from "./countries";
import { openCountries } from "./country-registry";
import {
  countryFromPlace, findLayout, normaliseHeader, parseDelimited, readCoordinates, readCount, readCountry, readDate, readFormat,
  readHours, readLength, readNumber, readPrice, readResolution, readSize, readTime, readUpload, type Field, type Layout,
} from "./file-reader";
import { withLock } from "./records";
import { readArabicNames } from "./place-names";
import { spaceOf } from "./spaces";

/**
 * Bulk screen upload: an owner with many screens adds them from one CSV file.
 *
 * The file is checked first and nothing is added until every row passes, so a
 * file is never half imported and can be fixed and sent again. Each screen is
 * then registered and listed exactly as if the owner had typed it in: it gets
 * its own player key, its permit waits for the country's reviewer, and its
 * price shows to brands once the permit is accepted.
 */

export const MAX_ROWS = 200;

export const TEMPLATE_HEADER = ["name", "area", "venue", "country", "building", "street", "latitude", "longitude", "price per day", "slots", "format", "width m", "height m", "resolution", "on from", "off at", "spot seconds", "permit number", "permit expiry"];

/** Kept for the tests and older callers: comma-separated text as rows. */
export const parseCsv = (text: string) => parseDelimited(text, ",");

type RowResult = { row: number; name: string; area: string; problems: string[]; warnings: string[]; read: string[] };
type Checked = RowResult & { register: Record<string, unknown>; listing: Record<string, unknown> };

const problemOf = (error: unknown) => (error instanceof GovernanceError ? error.message : "This row could not be read");
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const money = (amount: number) => Math.round(amount).toLocaleString("en-US");

/** Reads the upload into rows and works out which column is which. */
function readRows(input: Record<string, unknown>) {
  const table = readUpload(input);
  const rows = table.rows;
  const layout = findLayout(rows);
  const { index } = layout;
  const has = (field: Field) => index[field] !== undefined;
  const missing: string[] = [];
  if (!has("name")) missing.push("name");
  if (!has("area")) missing.push("area");
  if (!has("dailyAed") && !has("weeklyPrice") && !has("monthlyPrice")) missing.push("price per day");
  if (rows.length < 2 || (rows.length - layout.headerRow < 2 && !missing.length)) throw new GovernanceError(422, "CSV_EMPTY", "The file needs a header row and at least one screen. Download the template to start.");
  if (missing.length) throw new GovernanceError(422, "CSV_COLUMNS", `The header row needs the ${plural(missing.length, "column", "columns")} ${missing.join(", ")}. Download the template to see them all.`);
  const body = rows.slice(layout.headerRow + 1);
  if (body.length > MAX_ROWS) throw new GovernanceError(422, "CSV_TOO_MANY", `Upload at most ${MAX_ROWS} screens at a time. This file has ${body.length}.`);
  const hints = Object.fromEntries((Object.keys(index) as Field[]).map((field) => [field, normaliseHeader(rows[layout.headerRow]![index[field]!] ?? "").hint])) as Partial<Record<Field, string>>;
  return { body, layout, hints, readAs: table.readAs };
}

function checkRow(cells: string[], layout: Layout, hints: Partial<Record<Field, string>>, row: number, today: string): Checked {
  const { index } = layout;
  const get = (field: Field) => (index[field] === undefined ? "" : (cells[index[field]!] ?? "").trim());
  const name = clean(get("name"), 120);
  const area = clean(get("area"), 80);
  const problems: string[] = [];
  const warnings: string[] = [];
  const read: string[] = [];

  // Country: its name or code, a city in it, or a Saudi or Qatari city named in the area or address.
  const countryText = get("country");
  let country: Country | null = "AE";
  if (countryText) {
    const found = readCountry(countryText) ?? (isCountry(countryText.toUpperCase()) ? { country: countryText.toUpperCase() as Country, fromCity: false } : null);
    country = found?.country ?? null;
    if (!found) problems.push(`Country "${countryText.slice(0, 30)}" isn't one ORKIVA sells in. Use one of: ${openCountries().map((c) => c.nameEn).join(", ")}.`);
    else if (found.fromCity) read.push(`${countryText} read as ${COUNTRIES[found.country].name}`);
  } else {
    const fromPlace = countryFromPlace(area, get("building"), get("street"));
    if (fromPlace) { country = fromPlace; read.push(`Country read as ${COUNTRIES[fromPlace].name} from the area`); }
  }

  if (!name || name.length < 2) problems.push("Give the screen a name");
  if (!area || area.length < 2) problems.push("Give the area the screen is in");

  // Price, in the screen's own currency, per day.
  const priceField: Field = get("dailyAed") ? "dailyAed" : get("weeklyPrice") ? "weeklyPrice" : "monthlyPrice";
  const priceText = get(priceField);
  const price = readPrice(priceText, priceField, hints[priceField] ?? "");
  let dailyAed = "";
  if (priceText && !price) problems.push(`Price "${priceText.slice(0, 30)}" isn't a number`);
  if (price) {
    dailyAed = String(price.perDay);
    if (price.currency === "OTHER") problems.push("Give the price in the screen's own currency: AED in the UAE, SAR in Saudi Arabia, QAR in Qatar");
    else if (price.currency && country && price.currency !== COUNTRIES[country].currency) {
      if (!countryText && price.currency !== "AED") {
        const guess = (Object.keys(COUNTRIES) as Country[]).find((code) => COUNTRIES[code].currency === price.currency) ?? null;
        if (guess) { country = guess; read.push(`Country read as ${COUNTRIES[guess].name} from the price in ${price.currency}`); }
      } else problems.push(`The price is in ${price.currency}, but screens in ${COUNTRIES[country].name} are priced in ${COUNTRIES[country].currency}`);
    }
    if (price.changed) read.push(`Price ${priceText} read as ${money(price.perDay)} a day`);
  }

  // Place on the map: two columns, or both in one.
  let latitude = get("latitude");
  let longitude = get("longitude");
  if ((!latitude || !longitude) && get("coordinates")) {
    const both = readCoordinates(get("coordinates"));
    if (both) { latitude = String(both.latitude); longitude = String(both.longitude); }
    else problems.push(`Couldn't read "${get("coordinates").slice(0, 40)}" as a latitude and longitude`);
  }
  latitude = latitude ? String(readNumber(latitude) ?? latitude) : "";
  longitude = longitude ? String(readNumber(longitude) ?? longitude) : "";

  // Size in metres, from two columns or one.
  let widthM = "";
  let heightM = "";
  let resolution = get("resolution") ? readResolution(get("resolution")) : "";
  const lengthOf = (field: "widthM" | "heightM") => {
    const text = get(field);
    if (!text) return "";
    const length = readLength(text, hints[field] ?? "");
    if (!length) { problems.push(`${field === "widthM" ? "Width" : "Height"} "${text.slice(0, 20)}" isn't a size`); return ""; }
    if (length.from) read.push(`${field === "widthM" ? "Width" : "Height"} ${text} read as ${length.metres} m`);
    return String(length.metres);
  };
  widthM = lengthOf("widthM");
  heightM = lengthOf("heightM");
  if (get("size") && !widthM && !heightM) {
    const size = readSize(get("size"), hints.size ?? "");
    if (!size) problems.push(`Couldn't read the size "${get("size").slice(0, 30)}". Write it like 6 x 3 m.`);
    else if ("resolution" in size) { if (!resolution) resolution = size.resolution; read.push(`Size ${get("size")} read as a resolution`); }
    else {
      widthM = String(size.width.metres); heightM = String(size.height.metres);
      if (size.width.from || size.height.from) read.push(`Size ${get("size")} read as ${widthM} x ${heightM} m`);
    }
  }

  // Daily hours on.
  let openFrom = "";
  let openTo = "";
  if (get("openFrom") || get("openTo")) {
    openFrom = readTime(get("openFrom")) ?? get("openFrom");
    openTo = readTime(get("openTo")) ?? get("openTo");
  } else if (get("hours")) {
    const hours = readHours(get("hours"));
    if (hours === "all_day") read.push(`Hours ${get("hours")} read as all day`);
    else if (hours) { openFrom = hours.from; openTo = hours.to; if (!/^\d{2}:\d{2}\s*-\s*\d{2}:\d{2}$/u.test(get("hours"))) read.push(`Hours ${get("hours")} read as ${openFrom} to ${openTo}`); }
    else problems.push(`Couldn't read the hours "${get("hours").slice(0, 30)}". Write them like 08:00 - 23:00, or 24/7.`);
  }

  // Permit and its expiry date.
  const permitRef = clean(get("permitRef"), 80);
  const expiryText = get("permitExpiresOn");
  const expiry = expiryText ? readDate(expiryText) : null;
  const permitExpiresOn = expiry?.iso ?? "";
  if (expiryText && !expiry) problems.push(`Couldn't read the permit expiry "${expiryText.slice(0, 20)}". Write it like 2027-06-30.`);
  else if (expiry?.note) read.push(`Permit expiry ${expiryText} ${expiry.note}, as ${expiry.iso}`);
  if (Boolean(permitRef) !== Boolean(expiryText)) problems.push("Give both the permit number and its expiry, or neither");
  else if (permitExpiresOn && permitExpiresOn < today) problems.push("That permit has already expired");
  if (!permitRef) warnings.push("No permit yet, so brands can't book it until you add one");

  // The owner's own Arabic, when the file has those columns. An empty cell leaves it out.
  const arabic: Record<string, string> = {};
  try {
    for (const [field, value] of Object.entries(readArabicNames({ nameAr: get("nameAr") || undefined, areaAr: get("areaAr") || undefined, venueAr: get("venueAr") || undefined })))
      if (value) arabic[field] = value;
  } catch (error) { problems.push(problemOf(error)); }

  const format = readFormat(get("format"));
  if (format === null) problems.push("Format is either digital or printed");
  else if (format && get("format").trim().toLowerCase() !== format) read.push(`Format ${get("format")} read as ${format}`);

  const slots = get("slots") ? String(readCount(get("slots")) ?? get("slots")) : "";
  const spot = get("spotSeconds") ? readCount(get("spotSeconds")) : null;

  const listing: Record<string, unknown> = {
    country: country ?? "AE", latitude, longitude, dailyAed, slots,
    building: get("building"), street: get("street"), widthM, heightM, resolution, format: format === "printed" ? "printed" : "digital",
    ...(spot !== null ? { spotSeconds: spot } : {}),
    ...(openFrom || openTo ? { openFrom, openTo } : {}),
  };
  if (country) {
    try {
      // The import sends the checked values, so it can't fail on a row the check passed.
      const checked = checkListingInput(listing);
      Object.assign(listing, { dailyAed: checked.dailyAed, slots: checked.slots });
    } catch (error) { problems.push(problemOf(error)); }
    for (const key of Object.keys(listing)) if (listing[key] === "") delete listing[key];
  }
  if (country && country !== "AE" && !latitude) warnings.push(`Screens in ${COUNTRIES[country].name} show on the map from their latitude and longitude`);
  return {
    row, name, area, problems, warnings, read, listing,
    register: { name, area, venue: get("venue"), country: country ?? "AE", permitRef: permitRef || undefined, permitExpiresOn: permitExpiresOn || undefined, ...arabic },
  };
}

/** Checks every row, and adds them all only when every row passes and dryRun is false. */
export async function bulkScreens(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Bulk upload is for screen owners");
  const dryRun = input.dryRun !== false;
  return withLock(`bulk-screens:${session.organizationId}`, async () => {
    const { body, layout, hints, readAs } = readRows(input);
    const today = uaeToday();
    const mine = (await governanceStore().listScreens()).filter((screen) => screen.ownerOrganizationId === session.organizationId);
    const taken = new Set(mine.map((screen) => `${screen.name.toLowerCase()}|${screen.area.toLowerCase()}`));
    const seen = new Map<string, number>();
    const rows = body.map((cells, i) => {
      const checked = checkRow(cells, layout, hints, layout.headerRow + 2 + i, today);
      const key = `${checked.name.toLowerCase()}|${checked.area.toLowerCase()}`;
      if (checked.name && taken.has(key)) checked.problems.push(`You already have a screen called ${checked.name} in ${checked.area}`);
      if (checked.name && seen.has(key)) checked.problems.push(`Same name and area as row ${seen.get(key)}`);
      else seen.set(key, checked.row);
      return checked;
    });
    const view = rows.map(({ row, name, area, problems, warnings, read }) => ({ row, name, area, problems, warnings, read }));
    const ready = rows.every((row) => row.problems.length === 0);
    const ignored = layout.ignored.length ? `These columns were ignored: ${layout.ignored.slice(0, 6).join(", ")}` : null;
    // What the reader understood, so the owner can check it before anything is added.
    const understood = {
      readAs, headerRow: layout.headerRow + 1, skippedRows: layout.headerRow,
      columns: layout.mapping.map(({ column, label, how }) => ({ column, label, how })),
    };
    if (dryRun || !ready) return { rows: view, ready, ignored, understood, added: [] as Array<{ row: number; screenId: string; name: string; deviceKey: string }> };
    const added: Array<{ row: number; screenId: string; name: string; deviceKey: string }> = [];
    const waiting: ScreenRecord[] = [];
    for (const row of rows) {
      const result = await registerScreen(session, row.register, false, { notify: false });
      await setListing(session, result.screen.id, row.listing);
      added.push({ row: row.row, screenId: result.screen.id, name: result.screen.name, deviceKey: result.deviceKey });
      if (row.register.permitRef) {
        const screen = await governanceStore().getScreen(result.screen.id);
        if (screen) waiting.push(screen);
      }
    }
    if (waiting.length) await notifyPermitsWaiting(waiting);
    await logAction(session, "screens.bulk_added", session.organizationId, { count: added.length });
    return { rows: view, ready, ignored, understood, added };
  });
}
