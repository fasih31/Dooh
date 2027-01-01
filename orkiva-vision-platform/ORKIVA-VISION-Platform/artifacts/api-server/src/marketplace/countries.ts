import { allCountries, countrySettings, knownCountry, offsetMinutesOf, onCountriesChanged } from "./country-registry";

/**
 * Countries ORKIVA sells screens in. Each has its own currency, VAT and
 * advertising regulator, so a booking stays inside one country.
 *
 * The ORKIVA Super Admin onboards countries under Admin settings, Countries
 * (country-settings.ts). The tables below follow those settings: they are
 * rebuilt in place whenever a setting changes, so every part of the server
 * reads the current currency, VAT rate and time zone.
 */
export type Country = string;

export type CountryFacts = { name: string; nameAr: string; iso3: string; currency: string; vatRate: number; lat: [number, number]; lng: [number, number] };

export const COUNTRIES: Record<Country, CountryFacts> = {};

/** How each country reads in a message to a person: "outside the UAE", "in Saudi Arabia". */
export const COUNTRY_IN_TEXT: Record<Country, string> = {};
/** The word before a noun: "a UAE number", "a Saudi number". */
export const COUNTRY_ADJECTIVE: Record<Country, string> = {};

/** Each country's time zone and a central point, for moment rules on a screen with no pin. */
export const PLACES: Record<Country, { timeZone: string; label: string; latitude: number; longitude: number }> = {};

function rebuild() {
  for (const table of [COUNTRIES, COUNTRY_IN_TEXT, COUNTRY_ADJECTIVE, PLACES] as Array<Record<string, unknown>>) for (const key of Object.keys(table)) delete table[key];
  for (const c of allCountries()) {
    COUNTRIES[c.code] = { name: c.nameEn, nameAr: c.nameAr, iso3: c.iso3, currency: c.currency, vatRate: c.vatRate, lat: c.bounds.lat, lng: c.bounds.lng };
    COUNTRY_IN_TEXT[c.code] = c.inTextEn || c.nameEn;
    COUNTRY_ADJECTIVE[c.code] = c.adjectiveEn || c.nameEn;
    PLACES[c.code] = { timeZone: c.timeZone, label: c.centre.label, latitude: c.centre.latitude, longitude: c.centre.longitude };
  }
}
rebuild();
onCountriesChanged(rebuild);

/** A country ORKIVA has onboarded (any status: old records stay readable after a country is switched off). */
export const isCountry = (value: unknown): value is Country => knownCountry(value);

/**
 * Rough outlines of the UAE and Qatar, as [latitude, longitude] points. They
 * follow the land borders closely and run out to sea along the coast, so any
 * real screen falls inside. Saudi Arabia is its box less these two.
 */
const OUTLINES: Partial<Record<Country, Array<[number, number]>>> = {
  AE: [[24.30, 51.55], [22.90, 52.55], [22.62, 55.15], [23.50, 55.50], [24.25, 55.82], [24.65, 56.00], [24.80, 56.22], [25.00, 56.50], [25.65, 56.50], [26.10, 56.15], [26.30, 55.90], [25.60, 54.90], [24.90, 53.80], [24.60, 52.20], [24.45, 51.90]],
  QA: [[24.72, 50.82], [24.50, 51.20], [24.60, 51.55], [25.00, 51.75], [25.50, 51.75], [26.25, 51.45], [26.25, 51.00], [25.50, 50.70], [24.90, 50.78]],
};

function inOutline(points: Array<[number, number]>, lat: number, lng: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ai, oi] = points[i]!;
    const [aj, oj] = points[j]!;
    if ((oi > lng) !== (oj > lng) && lat < ((aj - ai) * (lng - oi)) / (oj - oi) + ai) inside = !inside;
  }
  return inside;
}

export function insideCountry(country: Country, lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const outline = OUTLINES[country];
  if (outline) return inOutline(outline, lat, lng);
  const c = COUNTRIES[country];
  if (!c) return false;
  const inBox = lat >= c.lat[0] && lat <= c.lat[1] && lng >= c.lng[0] && lng <= c.lng[1];
  // A country without its own outline is its box, less the outlined countries that sit inside it.
  return inBox && Object.entries(OUTLINES).every(([code, points]) => code === country || !points || !inOutline(points, lat, lng));
}

/** Old listings, bookings and invoices were all in the UAE. */
export const countryOr = (value: unknown): Country => (isCountry(value) ? value : "AE");
export const currencyOf = (country: unknown) => COUNTRIES[countryOr(country)]?.currency ?? "AED";
export const vatOf = (country: unknown) => COUNTRIES[countryOr(country)]?.vatRate ?? 0;
/** Screen hours are local time: UAE is UTC+4, Saudi Arabia and Qatar UTC+3, with no daylight saving. */
export const utcOffsetMinutesOf = (country: unknown) => {
  const c = countrySettings(countryOr(country));
  return c ? offsetMinutesOf(c.timeZone) : 240;
};
/** Weekend days in the country (0 = Sunday). */
export const weekendDaysOf = (country: unknown): number[] => countrySettings(countryOr(country))?.weekendDays ?? [0, 6];


/** Where to read a screen's time and weather: its pin, in its country's time zone. */
export function signalPlaceOf(listing: { country?: unknown; latitude?: number | null; longitude?: number | null; area?: string } | null | undefined) {
  const country = countryOr(listing?.country);
  const base = PLACES[country] ?? PLACES.AE ?? { timeZone: "Asia/Dubai", label: "Dubai", latitude: 25.2048, longitude: 55.2708 };
  const pinned = typeof listing?.latitude === "number" && typeof listing?.longitude === "number" && Number.isFinite(listing.latitude) && Number.isFinite(listing.longitude);
  return pinned
    ? { timeZone: base.timeZone, label: listing?.area || base.label, latitude: listing!.latitude as number, longitude: listing!.longitude as number, country }
    : { ...base, country };
}
