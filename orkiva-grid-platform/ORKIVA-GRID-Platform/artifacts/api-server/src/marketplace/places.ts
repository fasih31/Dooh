/**
 * What is around a screen. Owners tick these on the listing, and ORKIVA also
 * reads them from the screen's venue, name, area, building and street, so a
 * screen counts even when its owner ticked nothing. The AI planner matches a
 * brand's audience to these places.
 */
export const NEARBY = [
  { id: "school", label: "Schools or a school route", words: /\bschools?\b|academy|nursery|kindergarten|madrasa|مدرس/i },
  { id: "university", label: "University or college", words: /universit|college|campus|academic city|knowledge park|جامع/i },
  { id: "kids", label: "Kids play area or family fun", words: /\bkids?\b|children|kidzania|magic planet|fun ?city|play ?(area|land|zone)|trampoline|toy|sparky|cartoon|أطفال/i },
  { id: "mall", label: "Shopping mall", words: /\bmall\b|shopping|souk|outlet|مول/i },
  { id: "cinema", label: "Cinema or gaming", words: /cinema|\bvox\b|reel|novo|imax|arcade|gaming|e-?sports?|bowling|سينما/i },
  { id: "gym", label: "Gym or sports club", words: /\bgym\b|fitness|sports?|stadium|arena|club house|padel|football|نادي/i },
  { id: "metro", label: "Metro, bus or tram stop", words: /metro|station|\btram\b|\bbus\b|مترو/i },
  { id: "airport", label: "Airport", words: /airport|terminal|\bdxb\b|\bauh\b|\bruh\b|\bjed\b|\bdoh\b|مطار/i },
  { id: "office", label: "Office towers", words: /business|office|difc|adgm|tecom|internet city|media city|\bjlt\b|world trade|financial|kafd|west bay/i },
  { id: "hotel", label: "Hotels or tourist spot", words: /hotel|resort|museum|louvre|burj|souk|old town|global village|tourist|فندق/i },
  { id: "beach", label: "Beach or park", words: /beach|park|corniche|\bjbr\b|la mer|promenade|kite|شاطئ|حديقة/i },
  { id: "hospital", label: "Hospital or clinic", words: /hospital|clinic|medical|health ?care|pharmacy|مستشفى/i },
  { id: "dining", label: "Restaurants and cafés", words: /restaurant|caf[eé]|dining|food court|eatery|مطعم/i },
  { id: "homes", label: "Homes and residential community", words: /residen|community|villa|compound|apartments?|\bjvc\b|springs|meadows|ranches|سكن/i },
  { id: "road", label: "Main road or highway", words: /highway|motorway|\broad\b|street|\bszr\b|sheikh zayed|e11|e311|interchange|bridge|طريق|شارع/i },
] as const;

export type NearbyTag = (typeof NEARBY)[number]["id"];

export const NEARBY_IDS: NearbyTag[] = NEARBY.map((place) => place.id);
export const isNearbyTag = (value: unknown): value is NearbyTag => typeof value === "string" && (NEARBY_IDS as string[]).includes(value);
export const nearbyLabel = (tag: NearbyTag) => NEARBY.find((place) => place.id === tag)!.label;

/** Keeps the known tags an owner sent, once each, in the list's order. */
export function readNearby(value: unknown): NearbyTag[] {
  const wanted = new Set(Array.isArray(value) ? value.filter(isNearbyTag) : []);
  return NEARBY_IDS.filter((id) => wanted.has(id));
}

/** Places around a screen: what its owner ticked, plus what its names say. */
export function placesOf(screen: { venue: string; name: string; area: string; details: { building: string; street: string; nearby?: NearbyTag[] } }): Set<NearbyTag> {
  const text = `${screen.venue} ${screen.name} ${screen.area} ${screen.details.building} ${screen.details.street}`;
  const found = new Set<NearbyTag>(screen.details.nearby ?? []);
  for (const place of NEARBY) if (place.words.test(text)) found.add(place.id);
  return found;
}
