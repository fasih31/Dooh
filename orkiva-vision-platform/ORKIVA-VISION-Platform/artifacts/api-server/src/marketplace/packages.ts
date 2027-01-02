import { matchesPlace } from "./place-names";
import { bookableScreens } from "./submissions";

/**
 * Audience packages: ready-made screen bundles for a kind of audience, so a
 * brand can buy "commuters" or "tourists" instead of picking screens one by
 * one. A screen joins a package from where it is (venue, area, building and
 * street) and, for some packages, when it's on. These are ORKIVA's own
 * groupings from screen locations, not measured audience profiles.
 */

type Bookable = Awaited<ReturnType<typeof bookableScreens>>[number];

type PackageRule = {
  id: string;
  name: string;
  description: string;
  places: RegExp;
  /** Hours the audience is about, offered as the daily hours for the booking. */
  hours?: { start: string; end: string };
  /** A screen must be on for at least part of these hours to count. */
  needsHours?: boolean;
};

export const PACKAGES: PackageRule[] = [
  { id: "tourists", name: "Tourists and visitors", description: "Airports, hotels, beaches, souks and the big sights", places: /airport|terminal|hotel|resort|beach|jbr|marina|palm|corniche|souk|burj|downtown|museum|louvre|expo|global village|old town|creek/i },
  { id: "commuters", name: "Commuters", description: "Metro, bus and tram stations and main roads, at rush hours", places: /metro|station|tram|bus|highway|motorway|road|street|bridge|szr|sheikh zayed|e11|e311|interchange/i, hours: { start: "06:30", end: "10:00" } },
  { id: "shoppers", name: "Shoppers", description: "Malls, souks, outlets and shopping streets", places: /mall|shopping|souk|market|outlet|retail|boulevard|city walk/i },
  { id: "families", name: "Families", description: "Malls, parks, beaches and family attractions on evenings and weekends", places: /mall|park|beach|family|kids|aquarium|zoo|global village|community|villa/i, hours: { start: "16:00", end: "22:00" } },
  { id: "business", name: "Business and office workers", description: "Business districts, office towers and airports in working hours", places: /business|office|tower|difc|adgm|tecom|internet city|media city|jlt|world trade|financial|airport/i, hours: { start: "07:00", end: "19:00" }, needsHours: true },
  { id: "nightlife", name: "Evenings and nightlife", description: "Marinas, beaches, hotels and dining spots after dark", places: /marina|jbr|beach|hotel|resort|restaurant|cafe|café|lounge|club|walk|promenade|corniche|la mer|bluewaters/i, hours: { start: "19:00", end: "02:00" }, needsHours: true },
];

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** True when the screen is on for part of the window (both may run past midnight). */
function overlaps(open: { start: string; end: string } | null, want: { start: string; end: string }): boolean {
  if (!open) return true;
  const span = (h: { start: string; end: string }) => {
    const s = minutes(h.start), e = minutes(h.end);
    return e > s ? [[s, e]] : [[s, 1440], [0, e]];
  };
  return span(open).some(([a, b]) => span(want).some(([c, d]) => a! < d! && c! < b!));
}

export function screensInPackage(rule: PackageRule, screens: Bookable[]): Bookable[] {
  return screens.filter((screen) => {
    const text = `${screen.venue} ${screen.area} ${screen.name} ${screen.details.building} ${screen.details.street}`;
    if (!rule.places.test(text)) return false;
    return !rule.needsHours || !rule.hours || overlaps(screen.details.openHours, rule.hours);
  });
}

/**
 * Everything the booking page shows in one answer: the screens a brand may book, each with the ids of the packages it
 * belongs to, and the packages themselves. A search narrows the screens, never the packages.
 */
export async function bookingScreens(query?: unknown) {
  const all = await bookableScreens();
  const packages = packagesOf(all);
  const packagesFor = (id: string) => packages.filter((pack) => pack.screens.includes(id)).map((pack) => pack.id);
  return { screens: all.filter((screen) => matchesPlace(query, screen)).map((screen) => ({ ...screen, packages: packagesFor(screen.id) })), packages };
}

export async function audiencePackages() {
  return packagesOf(await bookableScreens());
}

function packagesOf(screens: Bookable[]) {
  return PACKAGES.map((rule) => {
    const matched = screensInPackage(rule, screens);
    return {
      id: rule.id,
      name: rule.name,
      description: rule.description,
      hours: rule.hours ?? null,
      screens: matched.map((screen) => screen.id),
      areas: [...new Set(matched.map((screen) => screen.area))].sort(),
      dailyViews: matched.reduce((sum, screen) => sum + (screen.dailyViews ?? 0), 0),
      dailyAed: Math.round(matched.reduce((sum, screen) => sum + screen.dailyAed, 0) * 100) / 100,
    };
  }).filter((pack) => pack.screens.length > 0);
}
