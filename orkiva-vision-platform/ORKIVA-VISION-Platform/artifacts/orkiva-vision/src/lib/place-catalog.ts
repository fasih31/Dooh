import { CITIES, cityOf } from "@/lib/cities";
import { COUNTRIES } from "@/lib/market-client";
import { t } from "@/lib/site-lang";

/**
 * The countries and cities the screen filters know, in one place. They come from the
 * app's own lists (lib/cities and the country list in market-client, both kept in step
 * with the countries the ORKIVA team onboards); if that source changes, only this file
 * needs to change. Nothing else in the filters names a country or a city.
 */
export type CatalogCity = { name: string; country: string };
export type CatalogCountry = { code: string; name: string; currency: string; cities: CatalogCity[] };

export function placeCatalog(): CatalogCountry[] {
  return COUNTRIES.map((country) => ({
    code: country.code,
    name: country.name,
    currency: country.currency,
    cities: CITIES.filter((city) => city.country === country.code).map((city) => ({ name: city.name, country: city.country })),
  }));
}

// Read fresh each time: the lists underneath are refilled in place when the server's list of countries arrives.
const catalog = () => placeCatalog();

/** The country's name in the reader's language. */
export const countryName = (code: string) => t(catalog().find((c) => c.code === code)?.name ?? code);
/** A short name for a filter button: "UAE" rather than "United Arab Emirates". */
const SHORT: Record<string, string> = { AE: "UAE", SA: "Saudi Arabia", QA: "Qatar" };
export const countryShortName = (code: string) => t(SHORT[code] ?? catalog().find((c) => c.code === code)?.name ?? code);
/** The currency prices are in for a country. */
export const countryCurrency = (code: string) => catalog().find((c) => c.code === code)?.currency ?? "AED";
/** The country a city is in. */
export const cityCountry = (city: string) => catalog().find((c) => c.cities.some((x) => x.name === city))?.code;
/** True when the city is one the filters know (links carry the English name: ?city=Dubai). */
export const knownCity = (city: string) => catalog().some((c) => c.cities.some((x) => x.name === city));
/** The order countries are listed in. */
export const countryRank = (code: string) => { const i = catalog().findIndex((c) => c.code === code); return i < 0 ? 99 : i; };

/** The city a screen is in, from its area, name and map position. */
export const screenCity = (place: { area?: string | null; name?: string | null; latitude?: number | null; longitude?: number | null }) =>
  cityOf({ location: place.area ?? undefined, name: place.name ?? undefined, latitude: place.latitude ?? undefined, longitude: place.longitude ?? undefined });
