/**
 * Countries ORKIVA sells screens in. Each has its own currency, VAT and
 * advertising regulator, so a booking stays inside one country.
 *
 * Qatar has no VAT today; Saudi Arabia's standard VAT is 15%. Check both
 * with a tax adviser before invoicing there, and update this table if the
 * law changes.
 */
export type Country = "AE" | "SA" | "QA";

export const COUNTRIES: Record<Country, { name: string; iso3: string; currency: string; vatRate: number; lat: [number, number]; lng: [number, number] }> = {
  AE: { name: "United Arab Emirates", iso3: "ARE", currency: "AED", vatRate: 0.05, lat: [22, 27], lng: [51, 57] },
  SA: { name: "Saudi Arabia", iso3: "SAU", currency: "SAR", vatRate: 0.15, lat: [16, 32.5], lng: [34.4, 55.7] },
  QA: { name: "Qatar", iso3: "QAT", currency: "QAR", vatRate: 0, lat: [24.4, 26.3], lng: [50.7, 51.7] },
};

export const isCountry = (value: unknown): value is Country => typeof value === "string" && value in COUNTRIES;

/** How each country reads in a message to a person: "outside the UAE", "in Saudi Arabia". */
export const COUNTRY_IN_TEXT: Record<Country, string> = { AE: "the UAE", SA: "Saudi Arabia", QA: "Qatar" };
/** The word before a noun: "a UAE number", "a Saudi number". */
export const COUNTRY_ADJECTIVE: Record<Country, string> = { AE: "UAE", SA: "Saudi", QA: "Qatari" };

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
  const inBox = lat >= c.lat[0] && lat <= c.lat[1] && lng >= c.lng[0] && lng <= c.lng[1];
  return inBox && !inOutline(OUTLINES.AE!, lat, lng) && !inOutline(OUTLINES.QA!, lat, lng);
}

/** Old listings, bookings and invoices were all in the UAE. */
export const countryOr = (value: unknown): Country => (isCountry(value) ? value : "AE");
export const currencyOf = (country: unknown) => COUNTRIES[countryOr(country)].currency;
export const vatOf = (country: unknown) => COUNTRIES[countryOr(country)].vatRate;
/** Screen hours are local time: UAE is UTC+4, Saudi Arabia and Qatar UTC+3, with no daylight saving. */
export const utcOffsetMinutesOf = (country: unknown) => (countryOr(country) === "AE" ? 240 : 180);

/** Each country's time zone and a central point, for moment rules on a screen with no pin. */
export const PLACES: Record<Country, { timeZone: string; label: string; latitude: number; longitude: number }> = {
  AE: { timeZone: "Asia/Dubai", label: "Dubai", latitude: 25.2048, longitude: 55.2708 },
  SA: { timeZone: "Asia/Riyadh", label: "Riyadh", latitude: 24.7136, longitude: 46.6753 },
  QA: { timeZone: "Asia/Qatar", label: "Doha", latitude: 25.2854, longitude: 51.531 },
};

/** Where to read a screen's time and weather: its pin, in its country's time zone. */
export function signalPlaceOf(listing: { country?: unknown; latitude?: number | null; longitude?: number | null; area?: string } | null | undefined) {
  const country = countryOr(listing?.country);
  const base = PLACES[country];
  const pinned = typeof listing?.latitude === "number" && typeof listing?.longitude === "number" && Number.isFinite(listing.latitude) && Number.isFinite(listing.longitude);
  return pinned
    ? { timeZone: base.timeZone, label: listing?.area || base.label, latitude: listing!.latitude as number, longitude: listing!.longitude as number }
    : { ...base };
}
