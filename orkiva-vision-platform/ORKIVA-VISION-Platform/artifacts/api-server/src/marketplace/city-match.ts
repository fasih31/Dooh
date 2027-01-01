import { plainText } from "../ai/plain-text";
import { allCountries, areasIn, citiesIn } from "./country-registry";

/**
 * Which city a brief names, and which city a screen is in, from the countries,
 * cities and areas ORKIVA has on record. A screen is never placed by a city's
 * name inside its own name: "Dubai Street, Sharjah" is in Sharjah.
 */

export type NamedCity = { id: string; country: string; name: string };
export type NamedPlaces = { cities: NamedCity[]; areas: string[] };

/** Other spellings people use, on top of the names on record. */
const SPELLINGS: Record<string, string[]> = {
  "sa-jeddah": ["jiddah"], "sa-makkah": ["mecca", "مكه"], "sa-madinah": ["medina", "المدينه المنوره"], "sa-eastern-province": ["al khobar", "الدمام", "الخبر", "الظهران"],
  "ae-ras-al-khaimah": ["rak", "راس الخيمه"], "ae-abu-dhabi": ["ابو ظبي"], "ae-al-ain": ["al-ain", "مدينه العين", "في العين"], "qa-al-wakrah": ["wakrah", "al wakra"],
};
/** Arabic city names that are also everyday words, so they count only in the spellings above. */
const EVERYDAY = new Set(["العين"]);

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wholeWord = (word: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:[وف]?[بل]?)${escape(word)}(?![\\p{L}\\p{N}])`, "u");
const has = (text: string, word: string) => Boolean(word) && wholeWord(word).test(text);
const capital = (words: string) => words.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());

/** The cities and areas a brief names, in every country unless one is given. */
export function placesIn(raw: string, country?: string): NamedPlaces {
  const text = plainText(raw);
  const cities = new Map<string, NamedCity>();
  const areas: string[] = [];
  for (const { code } of allCountries()) {
    if (country && code !== country) continue;
    for (const city of citiesIn(code)) {
      const own = [city.nameEn, city.nameAr].map(plainText).filter((word) => !EVERYDAY.has(word));
      const other = [...city.otherNames, ...(SPELLINGS[city.id] ?? [])].map(plainText);
      const found = own.find((word) => has(text, word)) ?? other.find((word) => has(text, word));
      // Arabic areas of one word are often everyday words ("السلامة" is safety), so only longer names count.
      const named = areasIn(city.id).filter((area) => (area.nameEn.length >= 5 && area.nameEn !== "The Pearl" && has(text, plainText(area.nameEn))) || (area.nameAr.includes(" ") && has(text, plainText(area.nameAr))));
      if (!found && !named.length) continue;
      // A group of cities ("Eastern Province") reads as the one the brief names.
      const single = found && !own.includes(found) && !own.some((word) => has(text, word)) && /^[a-z ]+$/.test(found) && areasIn(city.id).find((area) => plainText(area.nameEn) === found || plainText(area.nameEn) === `al ${found}`);
      cities.set(city.id, { id: city.id, country: code, name: single && city.latitude !== null && city.nameEn === "Eastern Province" ? single.nameEn : city.nameEn });
      areas.push(...named.map((area) => area.nameEn));
    }
  }
  return { cities: [...cities.values()], areas: [...new Set(areas)] };
}

const km = (a: number, b: number, c: number, d: number) => {
  const r = Math.PI / 180;
  const x = (d - b) * r * Math.cos(((a + c) / 2) * r);
  const y = (c - a) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

type PlacedScreen = { country?: string; area: string; latitude?: number | null; longitude?: number | null; details?: { building?: string; street?: string } };

/** The id of the city a screen is in, or null: from its area's name, then its pin, then its address. */
export function cityOfScreen(screen: PlacedScreen): string | null {
  const cities = citiesIn(screen.country ?? "AE", true);
  const words = (city: (typeof cities)[number]) => [city.nameEn, city.nameAr, ...city.otherNames, ...(SPELLINGS[city.id] ?? [])].map(plainText);
  const named = (text: string) => cities.flatMap((city) => words(city).filter((word) => has(text, word)).map((word) => ({ id: city.id, length: word.length }))).sort((a, b) => b.length - a.length)[0]?.id ?? null;
  const area = plainText(screen.area);
  const byName = named(area);
  if (byName) return byName;
  const pinned = typeof screen.latitude === "number" && typeof screen.longitude === "number" && Number.isFinite(screen.latitude) && Number.isFinite(screen.longitude);
  const reach = (city: (typeof cities)[number]) => (pinned && city.latitude !== null && city.longitude !== null && city.radiusKm ? km(city.latitude, city.longitude, screen.latitude!, screen.longitude!) / city.radiusKm : null);
  const byArea = cities.find((city) => areasIn(city.id, true).some((item) => plainText(item.nameEn) === area || plainText(item.nameAr) === area)) ?? null;
  // An area's name can be in two cities (Al Nahda), so a pin far from the one on record wins.
  const areaReach = byArea ? reach(byArea) : null;
  if (byArea && (areaReach === null || areaReach <= 1)) return byArea.id;
  const nearest = cities.map((city) => ({ id: city.id, share: reach(city) })).filter((item): item is { id: string; share: number } => item.share !== null && item.share <= 1).sort((a, b) => a.share - b.share)[0];
  return nearest?.id ?? byArea?.id ?? named(plainText(`${screen.details?.building ?? ""} ${screen.details?.street ?? ""}`));
}
