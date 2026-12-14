import builtIn from "./place-names-ar.json";
import { GovernanceError } from "../governance/service";

/**
 * Arabic names for screens. Each screen can carry its owner's own Arabic for
 * its name, its area and its venue or address. Areas and venue types are a
 * known set, so ORKIVA also has its own Arabic for them (place-names-ar.json);
 * an owner's own Arabic always wins. English stays the default everywhere.
 */

export type ArabicNames = { nameAr: string | null; areaAr: string | null; venueAr: string | null };
export type ArabicField = "nameAr" | "areaAr" | "venueAr" | "addressAr";

const lowerKeys = (table: Record<string, string>) => new Map(Object.entries(table).map(([en, ar]) => [squash(en), ar]));
function squash(text: string) {
  return text.toLowerCase().replace(/[’']/g, "'").replace(/[-_,.·]+/g, " ").replace(/\s+/g, " ").trim();
}
const AREAS = lowerKeys(builtIn.areas);
const VENUES = lowerKeys(builtIn.venues);
/** Cities that owners put before or after an area: "Riyadh Al Malqa", "Al Nahda Sharjah". */
const CITIES = ["abu dhabi", "dubai", "sharjah", "ajman", "umm al quwain", "ras al khaimah", "fujairah", "al ain", "riyadh", "jeddah", "dammam", "al khobar", "khobar", "makkah", "madinah", "doha"];

/** ORKIVA's own Arabic for an area, city, emirate or region, or null when it has none. */
export function builtInAreaArabic(area: string | null | undefined): string | null {
  const key = squash(area ?? "");
  if (!key) return null;
  const exact = AREAS.get(key);
  if (exact) return exact;
  // A city and an area together: "Riyadh Al Malqa" and "Al Nahda Sharjah" read "الملقا، الرياض".
  for (const city of CITIES) {
    const cityAr = AREAS.get(city);
    if (!cityAr) continue;
    const rest = key.startsWith(`${city} `) ? key.slice(city.length + 1) : key.endsWith(` ${city}`) ? key.slice(0, -city.length - 1) : null;
    const restAr = rest ? AREAS.get(rest) : undefined;
    if (restAr) return restAr === cityAr ? cityAr : `${restAr}، ${cityAr}`;
  }
  return null;
}

/** ORKIVA's own Arabic for a venue type such as "Mall" or "Roadside", or null. */
export function builtInVenueArabic(venue: string | null | undefined): string | null {
  return VENUES.get(squash(venue ?? "")) ?? null;
}

/** Every built-in English and Arabic pair, for search and for the website. */
export function builtInPairs(): Array<[string, string]> {
  return [...Object.entries(builtIn.areas), ...Object.entries(builtIn.venues)];
}

/** A screen's Arabic, as shown to readers: the owner's own, else ORKIVA's built-in area and venue. */
export function arabicOf(screen: { area?: string | null; venue?: string | null; nameAr?: string | null; areaAr?: string | null; venueAr?: string | null }): ArabicNames {
  return {
    nameAr: screen.nameAr || null,
    areaAr: screen.areaAr || builtInAreaArabic(screen.area),
    venueAr: screen.venueAr || builtInVenueArabic(screen.venue),
  };
}

// ------------------------------------------------------------------ what owners type

const ARABIC_LETTER = /(?=\p{Script=Arabic})\p{L}/u;
// Control characters, and the invisible marks that turn text around (they can make a name read as something else).
const HIDDEN = /[\p{Cc}‪-‮⁦-⁩‎‏؜]/u;
export const MAX_ARABIC_NAME = 120;

const LABELS: Record<ArabicField, string> = {
  nameAr: "The Arabic name",
  areaAr: "The Arabic area",
  venueAr: "The Arabic address or venue",
  addressAr: "The Arabic address",
};
const CODES: Record<ArabicField, string> = { nameAr: "NAME_AR", areaAr: "AREA_AR", venueAr: "VENUE_AR", addressAr: "ADDRESS_AR" };

/**
 * Reads one Arabic name an owner sent. Undefined: not sent, keep what is there.
 * Null: an empty value, which clears it. Otherwise the trimmed text, which
 * must have Arabic letters, be at most 120 characters, and have no < or > or
 * hidden control characters.
 */
export function readArabicName(value: unknown, field: ArabicField): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const label = LABELS[field];
  if (typeof value !== "string") throw new GovernanceError(422, `${CODES[field]}_INVALID`, `${label} must be written as text`);
  if (HIDDEN.test(value.replace(/[\t\n\r]/g, " "))) throw new GovernanceError(422, `${CODES[field]}_CHARACTERS`, `${label} can't have < or > or hidden control characters in it`);
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (/[<>]/.test(text)) throw new GovernanceError(422, `${CODES[field]}_CHARACTERS`, `${label} can't have < or > or hidden control characters in it`);
  if ([...text].length > MAX_ARABIC_NAME) throw new GovernanceError(422, `${CODES[field]}_TOO_LONG`, `${label} can be up to 120 characters`);
  if (!ARABIC_LETTER.test(text)) throw new GovernanceError(422, `${CODES[field]}_NOT_ARABIC`, `${label} needs Arabic letters. Leave it empty if there isn't one.`);
  return text;
}

/** Reads nameAr, areaAr and venueAr from a form. Only the ones sent are returned. */
export function readArabicNames(input: Record<string, unknown>): Partial<ArabicNames> {
  const out: Partial<ArabicNames> = {};
  for (const field of ["nameAr", "areaAr", "venueAr"] as const) {
    const value = readArabicName(input[field], field);
    if (value !== undefined) out[field] = value;
  }
  return out;
}

// ------------------------------------------------------------------ search

/**
 * Text made easy to match: lower case, and Arabic without its short vowels,
 * stretching or letter variants (أ إ آ are ا, ى is ي, ة is ه), so a search
 * finds a name however it was typed.
 */
export function searchable(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[\s,،.·-]+/g, " ")
    .trim();
}

/** True when every word of the search is in the screen's English or Arabic name, area or venue. */
export function matchesPlace(query: unknown, screen: { name?: string | null; area?: string | null; venue?: string | null; nameAr?: string | null; areaAr?: string | null; venueAr?: string | null }): boolean {
  const words = searchable(typeof query === "string" ? query.slice(0, 120) : "").split(" ").filter(Boolean);
  if (!words.length) return true;
  const ar = arabicOf(screen);
  const haystack = searchable([screen.name, screen.area, screen.venue, ar.nameAr, ar.areaAr, ar.venueAr].filter(Boolean).join(" "));
  return words.every((word) => haystack.includes(word));
}
