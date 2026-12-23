import builtIn from "../../../api-server/src/marketplace/place-names-ar.json";
import { placeArabic, rememberPlaces, siteLang, t } from "@/lib/site-lang";

/**
 * Screen names, areas and venues in the reader's language. Owners can give each
 * screen an Arabic name, area and address; ORKIVA also knows the Arabic for the
 * usual Gulf areas, cities and venue types (one shared list, place-names-ar.json,
 * which the server uses too). English stays the default; Arabic shows only on
 * Arabic pages.
 */

const squash = (text: string) => text.toLowerCase().replace(/[’']/g, "'").replace(/[-_,.·]+/g, " ").replace(/\s+/g, " ").trim();
const AREAS = new Map(Object.entries(builtIn.areas).map(([en, ar]) => [squash(en), ar]));
const VENUES = new Map(Object.entries(builtIn.venues).map(([en, ar]) => [squash(en), ar]));
const CITIES = ["abu dhabi", "dubai", "sharjah", "ajman", "umm al quwain", "ras al khaimah", "fujairah", "al ain", "riyadh", "jeddah", "dammam", "al khobar", "khobar", "makkah", "madinah", "doha"];

// The built-in pairs are known before anything loads, so exact matches on the page read right at once.
rememberPlaces([...Object.entries(builtIn.areas), ...Object.entries(builtIn.venues)], true);

/** ORKIVA's own Arabic for an area, city or venue type, or undefined. Same rules as the server. */
export function builtInArabic(text: string | null | undefined): string | undefined {
  const key = squash(text ?? "");
  if (!key) return undefined;
  const exact = AREAS.get(key) ?? VENUES.get(key);
  if (exact) return exact;
  for (const city of CITIES) {
    const cityAr = AREAS.get(city);
    if (!cityAr) continue;
    const rest = key.startsWith(`${city} `) ? key.slice(city.length + 1) : key.endsWith(` ${city}`) ? key.slice(0, -city.length - 1) : null;
    const restAr = rest ? AREAS.get(rest) : undefined;
    if (restAr) return restAr === cityAr ? cityAr : `${restAr}، ${cityAr}`;
  }
  return undefined;
}

/**
 * A screen name, area or venue for the reader: the Arabic when the page is in
 * Arabic and there is one (the owner's own first, then anything already known
 * for that exact English), else the English.
 */
export function placeName(en: string | null | undefined, ar?: string | null): string {
  const english = en ?? "";
  if (siteLang() !== "ar") return english;
  // Last, any Arabic the site already has for that exact English (older demo names).
  return ar?.trim() || placeArabic(english) || builtInArabic(english) || t(english);
}

/** "Name · Area" and the like, built from parts already in the reader's language. */
export function placeLine(...parts: Array<[string | null | undefined, (string | null)?] | string | null | undefined>): string {
  return parts
    .map((part) => (Array.isArray(part) ? placeName(part[0], part[1]) : part ?? ""))
    .filter((part) => part.trim())
    .join(" · ");
}

/** English field and the field that carries its Arabic, as the server sends them. */
const PAIRS: Array<[string, string]> = [
  ["name", "nameAr"], ["area", "areaAr"], ["venue", "venueAr"], ["location", "locationAr"],
  ["screenName", "screenNameAr"], ["address", "addressAr"],
];
const MAX_VISITS = 20000;

/**
 * Remembers every English and Arabic pair in a server reply, so the Arabic app
 * also shows the Arabic in spots that print only the English name.
 */
export function rememberPlacesIn(body: unknown): void {
  const found: Array<[string, string]> = [];
  let visits = 0;
  const walk = (value: unknown, depth: number) => {
    if (!value || typeof value !== "object" || depth > 8 || ++visits > MAX_VISITS) return;
    if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return; }
    const row = value as Record<string, unknown>;
    for (const [en, ar] of PAIRS) {
      const english = row[en];
      const arabic = row[ar];
      if (typeof english === "string" && typeof arabic === "string" && english && arabic) found.push([english, arabic]);
    }
    for (const key in row) {
      const next = row[key];
      if (next && typeof next === "object") walk(next, depth + 1);
    }
  };
  try { walk(body, 0); } catch { /* never break a reply over names */ }
  if (found.length) rememberPlaces(found);
}

/** A list of names with the reader's comma. */
export function placeList(names: string[]): string {
  return names.join(siteLang() === "ar" ? "، " : ", ");
}

/** Text for search: lower case, Arabic letter forms made the same, marks and extra spaces dropped. */
export function placeSearchText(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[\s,،.·-]+/g, " ")
    .trim();
}

/** True when every word typed is in the given English or Arabic texts. */
export function placeMatches(query: string, texts: Array<string | null | undefined>): boolean {
  const words = placeSearchText(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const hay = placeSearchText(texts.filter(Boolean).join(" "));
  return words.every((word) => hay.includes(word));
}

const HAS_ARABIC = /[\u0621-\u064A]/;
/**
 * Where a screen is, for a card: the owner's Arabic address on Arabic pages, else the building and
 * the area. A building name with no Arabic is left out of Arabic pages, so no English shows there.
 */
export function wherePlace(site: { building?: string | null; location?: string | null; locationAr?: string | null; addressAr?: string | null }): string {
  if (siteLang() === "ar" && site.addressAr) return site.addressAr;
  const area = placeName(site.location, site.locationAr);
  const building = site.building ? placeName(site.building) : "";
  const parts = [siteLang() === "ar" && !HAS_ARABIC.test(building) ? "" : building, area].filter((part): part is string => Boolean(part));
  return placeList(parts);
}
