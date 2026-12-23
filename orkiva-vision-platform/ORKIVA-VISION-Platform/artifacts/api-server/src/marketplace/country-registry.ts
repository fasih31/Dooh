import { SEED_AREAS, SEED_CITIES, SEED_COUNTRIES, type AreaSettings, type CitySettings, type CountrySettings } from "./country-seed";

/**
 * The countries, cities and areas the platform runs on, kept in memory so
 * every part of the server can read them at once (prices, VAT, time zones,
 * e-invoices). country-settings.ts loads them from the database at start-up
 * and after every change, and reads them again every few seconds so all
 * servers follow a change made on one of them.
 *
 * It starts with the built-in seed, so nothing waits for the database.
 * This file imports nothing but the seed, so any module can use it.
 */

type State = { countries: Map<string, CountrySettings>; cities: Map<string, CitySettings>; areas: Map<string, AreaSettings> };

const seedState = (): State => ({
  countries: new Map(SEED_COUNTRIES.map((c) => [c.code, structuredClone(c)])),
  cities: new Map(SEED_CITIES.map((c) => [c.id, structuredClone(c)])),
  areas: new Map(SEED_AREAS.map((a) => [a.id, structuredClone(a)])),
});

let state: State = seedState();
const listeners = new Set<() => void>();

export function onCountriesChanged(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Replaces what the server knows, then tells every listener (countries.ts rebuilds its tables). */
export function applyCountryState(countries: CountrySettings[], cities: CitySettings[], areas: AreaSettings[]) {
  state = {
    countries: new Map(countries.map((c) => [c.code, c])),
    cities: new Map(cities.map((c) => [c.id, c])),
    areas: new Map(areas.map((a) => [a.id, a])),
  };
  for (const listener of listeners) listener();
}

export function resetCountryStateToSeed() {
  const fresh = seedState();
  applyCountryState([...fresh.countries.values()], [...fresh.cities.values()], [...fresh.areas.values()]);
}

const byName = <T extends { nameEn: string }>(a: T, b: T) => a.nameEn.localeCompare(b.nameEn);

/** Every country ORKIVA has onboarded, whatever its status, in a steady order: the first three first, then by name. */
export function allCountries(): CountrySettings[] {
  const order = ["AE", "SA", "QA"];
  return [...state.countries.values()].sort((a, b) => {
    const ia = order.indexOf(a.code); const ib = order.indexOf(b.code);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return byName(a, b);
  });
}

export const countrySettings = (code: unknown): CountrySettings | undefined => (typeof code === "string" ? state.countries.get(code) : undefined);
export const knownCountry = (code: unknown): code is string => typeof code === "string" && state.countries.has(code);
/** Live countries take new screens and sign-ups; pilot countries only from the ORKIVA team; off countries none. */
export const openCountries = (withPilot = false) => allCountries().filter((c) => c.status === "live" || (withPilot && c.status === "pilot"));

export function citiesIn(code: string, includeOff = false): CitySettings[] {
  return [...state.cities.values()].filter((c) => c.country === code && (includeOff || c.status === "active")).sort((a, b) => a.sort - b.sort || byName(a, b));
}
export const allCities = (): CitySettings[] => [...state.cities.values()].sort((a, b) => a.sort - b.sort || byName(a, b));
export const citySettings = (id: string) => state.cities.get(id);

export function areasIn(cityId: string, includeOff = false): AreaSettings[] {
  return [...state.areas.values()].filter((a) => a.cityId === cityId && (includeOff || a.status === "active")).sort(byName);
}
export const allAreas = (): AreaSettings[] => [...state.areas.values()].sort(byName);
export const areaSettings = (id: string) => state.areas.get(id);

/** The UTC offset of a time zone today, in minutes. The Gulf has no daylight saving, so this holds all year. */
export function offsetMinutesOf(timeZone: string, fallback = 240): number {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? "";
    const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/u.exec(part);
    if (!match) return part === "GMT" ? 0 : fallback;
    return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0));
  } catch {
    return fallback;
  }
}

/** Whether a tax number matches the country's rule. An empty rule accepts any number of 3 to 30 letters and digits. */
export function taxIdMatches(country: CountrySettings | undefined, value: string): boolean {
  const number = value.replace(/[\s-]/gu, "");
  if (!country) return false;
  if (!country.taxIdPattern) return /^[A-Za-z0-9]{3,30}$/u.test(number);
  try { return new RegExp(country.taxIdPattern, "u").test(number); } catch { return false; }
}
