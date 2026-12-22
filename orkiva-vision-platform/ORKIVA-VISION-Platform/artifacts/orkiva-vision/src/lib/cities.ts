/**
 * The cities the public website groups screens by. A screen belongs to a city
 * when it sits within the city's radius, unless its area names another city
 * (Al Nahda Sharjah sits next to Dubai, but it is Sharjah).
 */
export type City = { name: string; country: "AE" | "SA" | "QA"; lat: number; lng: number; km: number; words: string[] };

export const CITIES: City[] = [
  // Well-known Dubai districts too, so a screen without a map point still counts as Dubai.
  { name: "Dubai", country: "AE", lat: 25.13, lng: 55.22, km: 26, words: ["dubai", "business bay", "jlt", "jbr", "difc", "al wasl", "jumeirah", "al quoz", "deira", "mirdif", "silicon oasis", "expo city", "al barsha", "creek harbour", "city walk", "bluewaters", "motor city", "arabian ranches", "world trade centre"] },
  { name: "Abu Dhabi", country: "AE", lat: 24.45, lng: 54.45, km: 45, words: ["abu dhabi"] },
  { name: "Sharjah", country: "AE", lat: 25.33, lng: 55.42, km: 14, words: ["sharjah"] },
  { name: "Riyadh", country: "SA", lat: 24.75, lng: 46.68, km: 45, words: ["riyadh"] },
  { name: "Jeddah", country: "SA", lat: 21.55, lng: 39.17, km: 35, words: ["jeddah"] },
  { name: "Eastern Province", country: "SA", lat: 26.36, lng: 50.12, km: 45, words: ["dammam", "khobar", "dhahran"] },
  { name: "Doha", country: "QA", lat: 25.29, lng: 51.53, km: 30, words: ["doha"] },
];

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
