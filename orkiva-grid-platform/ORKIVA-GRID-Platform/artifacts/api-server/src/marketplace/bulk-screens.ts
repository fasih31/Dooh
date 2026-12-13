import type { SessionClaims } from "../auth/session";
import { governanceStore, type ScreenRecord } from "../governance/store";
import { clean, GovernanceError, logAction, registerScreen, uaeToday } from "../governance/service";
import { notifyPermitsWaiting } from "../governance/permit-notices";
import { checkListingInput, setListing } from "./commerce";
import { COUNTRIES, isCountry, type Country } from "./countries";
import { withLock } from "./records";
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
const MAX_BYTES = 1_000_000;

/** CSV columns, with the other names owners often use for them. */
const COLUMNS: Record<string, string[]> = {
  name: ["name", "screen name", "screen"],
  area: ["area", "district", "neighbourhood", "neighborhood"],
  venue: ["venue", "venue type", "type"],
  country: ["country"],
  building: ["building", "building or mall", "mall"],
  street: ["street", "road"],
  latitude: ["latitude", "lat"],
  longitude: ["longitude", "lng", "lon", "long"],
  dailyAed: ["price per day", "price", "daily price", "price_per_day", "daily rate"],
  slots: ["slots", "ads at once"],
  format: ["format", "kind", "board"],
  widthM: ["width m", "width", "width_m", "width (m)", "width (metres)"],
  heightM: ["height m", "height", "height_m", "height (m)", "height (metres)"],
  resolution: ["resolution", "pixels"],
  openFrom: ["on from", "open from", "on_from", "opens"],
  openTo: ["off at", "on to", "open to", "on_to", "closes"],
  spotSeconds: ["spot seconds", "ad length", "spot_seconds", "seconds"],
  permitRef: ["permit number", "permit", "permit_number", "permit ref"],
  permitExpiresOn: ["permit expiry", "permit expires", "permit_expiry", "permit expiry date"],
};

export const TEMPLATE_HEADER = ["name", "area", "venue", "country", "building", "street", "latitude", "longitude", "price per day", "slots", "format", "width m", "height m", "resolution", "on from", "off at", "spot seconds", "permit number", "permit expiry"];

const COUNTRY_NAMES: Record<string, Country> = { ae: "AE", uae: "AE", "united arab emirates": "AE", emirates: "AE", sa: "SA", ksa: "SA", "saudi arabia": "SA", saudi: "SA", qa: "QA", qatar: "QA" };

/** Splits CSV text into rows of cells: commas, double-quoted cells with "" for a quote, and any line ending. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^﻿/u, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (ch === ",") { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

type RowResult = { row: number; name: string; area: string; problems: string[]; warnings: string[] };
type Checked = RowResult & { register: Record<string, unknown>; listing: Record<string, unknown> };

const problemOf = (error: unknown) => (error instanceof GovernanceError ? error.message : "This row could not be read");

/** Reads the file into rows, matching the header row to the columns above. */
function readRows(csv: string) {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new GovernanceError(422, "CSV_EMPTY", "The file needs a header row and at least one screen. Download the template to start.");
  const header = rows[0]!.map((cell) => cell.toLowerCase().replace(/\s+/g, " ").trim());
  const index: Record<string, number> = {};
  const unknown: string[] = [];
  header.forEach((cell, i) => {
    const key = Object.entries(COLUMNS).find(([, names]) => names.includes(cell))?.[0];
    if (key && index[key] === undefined) index[key] = i;
    else if (cell) unknown.push(rows[0]![i]!);
  });
  const missing = ["name", "area", "dailyAed"].filter((key) => index[key] === undefined);
  if (missing.length) throw new GovernanceError(422, "CSV_COLUMNS", `The header row needs the columns ${missing.map((key) => COLUMNS[key]![0]).join(", ")}. Download the template to see them all.`);
  const body = rows.slice(1);
  if (body.length > MAX_ROWS) throw new GovernanceError(422, "CSV_TOO_MANY", `Upload at most ${MAX_ROWS} screens at a time. This file has ${body.length}.`);
  return { body, index, unknown };
}

function checkRow(cells: string[], index: Record<string, number>, row: number, today: string): Checked {
  const get = (key: string) => (index[key] === undefined ? "" : (cells[index[key]!] ?? "").trim());
  const name = clean(get("name"), 120);
  const area = clean(get("area"), 80);
  const problems: string[] = [];
  const warnings: string[] = [];
  const countryText = get("country").toLowerCase();
  const country = countryText === "" ? "AE" : COUNTRY_NAMES[countryText] ?? (isCountry(countryText.toUpperCase()) ? countryText.toUpperCase() as Country : null);
  if (!name || name.length < 2) problems.push("Give the screen a name");
  if (!area || area.length < 2) problems.push("Give the area");
  if (!country) problems.push(`Country "${get("country").slice(0, 30)}" isn't one ORKIVA sells in. Use UAE, Saudi Arabia or Qatar.`);
  const permitRef = clean(get("permitRef"), 80);
  const permitExpiresOn = get("permitExpiresOn");
  if (Boolean(permitRef) !== Boolean(permitExpiresOn)) problems.push("Give both the permit number and its expiry, or neither");
  else if (permitExpiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(permitExpiresOn)) problems.push("Write the permit expiry like 2027-06-30");
  else if (permitExpiresOn && permitExpiresOn < today) problems.push("That permit has already expired");
  if (!permitRef) warnings.push("No permit yet, so brands can't book it until you add one");
  const format = get("format").toLowerCase();
  const printed = format.startsWith("print") || format === "billboard" || format === "static";
  if (format && !printed && !format.startsWith("digit")) problems.push("Format is either digital or printed");
  const listing: Record<string, unknown> = {
    country: country ?? "AE", latitude: get("latitude"), longitude: get("longitude"),
    dailyAed: get("dailyAed").replace(/[, ]/g, "").replace(/^(aed|sar|qar)/i, ""), slots: get("slots"),
    building: get("building"), street: get("street"), widthM: get("widthM"), heightM: get("heightM"),
    resolution: get("resolution"), format: printed ? "printed" : "digital",
    ...(get("spotSeconds") ? { spotSeconds: Number(get("spotSeconds")) } : {}),
    ...(get("openFrom") || get("openTo") ? { openFrom: get("openFrom"), openTo: get("openTo") } : {}),
  };
  if (country) {
    try {
      // The import sends the checked values, so it can't fail on a row the check passed.
      const checked = checkListingInput(listing);
      Object.assign(listing, { dailyAed: checked.dailyAed, slots: checked.slots });
    } catch (error) { problems.push(problemOf(error)); }
    for (const key of Object.keys(listing)) if (listing[key] === "") delete listing[key];
  }
  if (country && country !== "AE" && !get("latitude")) warnings.push(`Screens in ${COUNTRIES[country].name} show on the map from their latitude and longitude`);
  return {
    row, name, area, problems, warnings, listing,
    register: { name, area, venue: get("venue"), country: country ?? "AE", permitRef: permitRef || undefined, permitExpiresOn: permitExpiresOn || undefined },
  };
}

/** Checks every row, and adds them all only when every row passes and dryRun is false. */
export async function bulkScreens(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Bulk upload is for screen owners");
  const csv = typeof input.csv === "string" ? input.csv : "";
  if (!csv.trim()) throw new GovernanceError(422, "CSV_EMPTY", "Choose a CSV file");
  if (Buffer.byteLength(csv) > MAX_BYTES) throw new GovernanceError(413, "CSV_TOO_BIG", "The file must be under 1 MB");
  const dryRun = input.dryRun !== false;
  return withLock(`bulk-screens:${session.organizationId}`, async () => {
    const { body, index, unknown } = readRows(csv);
    const today = uaeToday();
    const mine = (await governanceStore().listScreens()).filter((screen) => screen.ownerOrganizationId === session.organizationId);
    const taken = new Set(mine.map((screen) => `${screen.name.toLowerCase()}|${screen.area.toLowerCase()}`));
    const seen = new Map<string, number>();
    const rows = body.map((cells, i) => {
      const checked = checkRow(cells, index, i + 2, today);
      const key = `${checked.name.toLowerCase()}|${checked.area.toLowerCase()}`;
      if (checked.name && taken.has(key)) checked.problems.push(`You already have a screen called ${checked.name} in ${checked.area}`);
      if (checked.name && seen.has(key)) checked.problems.push(`Same name and area as row ${seen.get(key)}`);
      else seen.set(key, checked.row);
      return checked;
    });
    const view = rows.map(({ row, name, area, problems, warnings }) => ({ row, name, area, problems, warnings }));
    const ready = rows.every((row) => row.problems.length === 0);
    const ignored = unknown.length ? `These columns were ignored: ${unknown.slice(0, 6).join(", ")}` : null;
    if (dryRun || !ready) return { rows: view, ready, ignored, added: [] as Array<{ row: number; screenId: string; name: string; deviceKey: string }> };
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
    return { rows: view, ready, ignored, added };
  });
}
