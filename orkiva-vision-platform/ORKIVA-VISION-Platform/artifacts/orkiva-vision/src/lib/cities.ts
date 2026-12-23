/**
 * The cities the public website groups screens by. A screen belongs to a city
 * when it sits within the city's radius, unless its area names another city
 * (Al Nahda Sharjah sits next to Dubai, but it is Sharjah).
 */
import { countries, onCountriesChange } from "@/lib/countries";

export type City = { name: string; country: string; lat: number; lng: number; km: number; words: string[] };

/**
 * The cities screens are grouped by: each active city with a map centre, from the countries the
 * ORKIVA Super Admin onboarded (lib/countries). Rebuilt in place when that list changes, so every
 * page that imported it sees the new cities.
 */
export const CITIES: City[] = [];
function rebuild() {
  CITIES.splice(0, CITIES.length, ...countries().flatMap((country) => country.cities
    .filter((c) => c.latitude !== null && c.longitude !== null && c.radiusKm !== null)
    .map((c) => ({ name: c.nameEn, country: country.code, lat: c.latitude!, lng: c.longitude!, km: c.radiusKm!, words: c.otherNames.length ? c.otherNames : [c.nameEn.toLowerCase()] }))));
}
rebuild();
onCountriesChange(rebuild);

type Placed = { location?: string; name?: string; latitude?: number; longitude?: number };

const km = (a: number, b: number, c: number, d: number) => {
  const r = Math.PI / 180;
  const x = (d - b) * r * Math.cos(((a + c) / 2) * r);
  const y = (c - a) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

export function cityOf(site: Placed): string | undefined {
  const text = `${site.location ?? ""} ${site.name ?? ""}`.toLowerCase();
  const named = CITIES.find((city) => city.words.some((word) => text.includes(word)));
  if (named) return named.name;
  if (typeof site.latitude !== "number" || typeof site.longitude !== "number") return undefined;
  const near = CITIES.find((city) => km(city.lat, city.lng, site.latitude!, site.longitude!) <= city.km);
  return near?.name;
}
