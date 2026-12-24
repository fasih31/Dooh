import { countryCurrency, countryName, countryRank, countryShortName, cityCountry, knownCity, screenCity } from "@/lib/place-catalog";
import { placeMatches, placeName, placeSearchText } from "@/lib/place-names";
import { siteLang, t, tf } from "@/lib/site-lang";
import { countText } from "@/lib/site-count";

/**
 * One way to filter and sort screens, shared by the Screen map, the public
 * marketplace and the "pick screens yourself" part of Book screens. Each page
 * turns its own screens into FilterItems; the filters live in the address, so a
 * shared link or the back button brings them back, and they carry from the public
 * marketplace through sign-in to Book screens and the Screen map.
 */

export type ScreenShape = "landscape" | "portrait";
export type ScreenFormat = "digital" | "printed";
export type SizeBand = "small" | "medium" | "large";
export type SortKey = "recommended" | "price-asc" | "price-desc" | "people" | "free";

export type FilterItem = {
  id: string;
  /** The screen's name in the reader's language, for search suggestions. */
  name?: string;
  /** Every text a search may match: names, street, venue, area, city, in English and Arabic. */
  search: Array<string | null | undefined>;
  country: string;
  /** English city name from the place catalog, when the screen is in one. */
  city?: string;
  area?: string;
  areaAr?: string | null;
  /** The kind of place the screen is in, in English, like Mall or Roadside. */
  type?: string;
  /** Kinds of place nearby (school, mall, office...). */
  nearby?: string[];
  price?: number | null;
  currency?: string;
  shape?: ScreenShape | null;
  format?: ScreenFormat;
  /** Screen face in square metres, when the owner gave the size. */
  areaM2?: number | null;
  freeSlots?: number | null;
  /** Estimated people a day. */
  people?: number;
  /** Map position (rounded on the public site), for "Search this area". */
  lat?: number;
  lng?: number;
  /** The page's own order, used for "Recommended". */
  rank: number;
};

export type FilterState = {
  q: string;
  country: string;
  city: string;
  area: string;
  /** "The screen is in": kinds of place. */
  types: string[];
  /** "Close to": kinds of place nearby that are not already a kind of place above. */
  near: string[];
  min: number | null;
  max: number | null;
  shape: "" | ScreenShape;
  format: "" | ScreenFormat;
  size: "" | SizeBand;
  free: boolean;
  from: string;
  to: string;
  pkg: string;
  /** The map area searched with "Search this area": south,west,north,east. */
  box: string;
  sort: SortKey;
};

export const EMPTY_FILTERS: FilterState = {
  q: "", country: "", city: "", area: "", types: [], near: [], min: null, max: null,
  shape: "", format: "", size: "", free: false, from: "", to: "", pkg: "", box: "", sort: "recommended",
};

const SORTS: SortKey[] = ["recommended", "price-asc", "price-desc", "people", "free"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clip = (value: string | null, n: number) => (value ?? "").trim().slice(0, n);
const list = (value: string | null) => clip(value, 400).split(",").map((v) => v.trim()).filter(Boolean).slice(0, 20);
const num = (value: string | null) => {
  if (value === null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n < 10_000_000 ? Math.round(n) : null;
};
const BOX = /^-?\d{1,3}(\.\d{1,4})?(,-?\d{1,3}(\.\d{1,4})?){3}$/;

/** The filters in an address's query. Unknown or broken values are left out. */
export function readFilters(search: string): FilterState {
  const p = new URLSearchParams(search);
  const sort = p.get("sort") as SortKey | null;
  const shape = p.get("shape");
  const format = p.get("format");
  const size = p.get("size");
  const from = clip(p.get("from"), 10);
  const to = clip(p.get("to"), 10);
  // The public site's city links use the English city name (?city=Dubai); anything else is dropped.
  const city = clip(p.get("city"), 60);
  const box = clip(p.get("box"), 80);
  const known = knownCity(city) ? city : "";
  return {
    q: clip(p.get("q"), 80),
    // A link with only a city (?city=Dubai from the home page) is in that city's country too.
    country: /^[A-Z]{2}$/.test(p.get("country") ?? "") ? p.get("country")! : known ? cityCountry(known) ?? "" : "",
    city: known,
    area: clip(p.get("area"), 80),
    types: list(p.get("type")),
    near: list(p.get("near")),
    min: num(p.get("min")),
    max: num(p.get("max")),
    shape: shape === "landscape" || shape === "portrait" ? shape : "",
    format: format === "digital" || format === "printed" ? format : "",
    size: size === "small" || size === "medium" || size === "large" ? size : "",
    free: p.get("free") === "1",
    from: DATE.test(from) ? from : "",
    to: DATE.test(to) ? to : "",
    pkg: clip(p.get("pkg"), 40),
    box: BOX.test(box) ? box : "",
    sort: sort && SORTS.includes(sort) ? sort : "recommended",
  };
}

export const FILTER_KEYS = ["q", "country", "city", "area", "type", "near", "min", "max", "shape", "format", "size", "free", "from", "to", "pkg", "box", "sort"];

/** The query for these filters, keeping any other values the page already has in its address. */
export function writeFilters(state: FilterState, current: string): string {
  const p = new URLSearchParams(current);
  for (const key of FILTER_KEYS) p.delete(key);
  const set = (key: string, value: string | number | null | undefined) => { if (value !== null && value !== undefined && value !== "") p.set(key, String(value)); };
  set("q", state.q.trim());
  set("country", state.country);
  set("city", state.city);
  set("area", state.area);
  set("type", state.types.join(","));
  set("near", state.near.join(","));
  set("min", state.min);
  set("max", state.max);
  set("shape", state.shape);
  set("format", state.format);
  set("size", state.size);
  if (state.free) p.set("free", "1");
  set("from", state.from);
  set("to", state.to);
  set("pkg", state.pkg);
  set("box", state.box);
  if (state.sort !== "recommended") p.set("sort", state.sort);
  // Commas stay readable in a shared link (?type=Mall,Airport).
  const text = p.toString().replace(/%2C/g, ",");
  return text ? `?${text}` : "";
}

/** True when the address carries any screen filter. */
export const hasFilterQuery = (search: string) => { const p = new URLSearchParams(search); return FILTER_KEYS.some((key) => p.has(key)); };

const CARRY_KEY = "orkiva.screen-filters";
const CARRY_HOURS = 24;
/** Remember the filters, so they come along from the public marketplace through sign-in to Book screens and the Screen map. */
export function carryFilters(state: FilterState): void {
  try {
    // Prices differ by page and role, and a map area belongs to the map it was drawn on: neither is carried.
    const query = writeFilters({ ...state, min: null, max: null, box: "", pkg: "" }, "");
    if (query) localStorage.setItem(CARRY_KEY, JSON.stringify({ query, at: Date.now() }));
    else localStorage.removeItem(CARRY_KEY);
  } catch { /* private mode */ }
}
/** Filters remembered from another page in the last day, if any. */
export function carriedFilters(): FilterState | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CARRY_KEY) ?? "null") as { query?: string; at?: number } | null;
    if (!saved?.query || !saved.at || Date.now() - saved.at > CARRY_HOURS * 3_600_000) return null;
    return readFilters(saved.query);
  } catch { return null; }
}

export const sizeOf = (m2: number | null | undefined): SizeBand | null => (!m2 ? null : m2 < 10 ? "small" : m2 <= 30 ? "medium" : "large");
/** "12 m x 5 m" (public site) or width and height in metres. */
export function faceArea(width?: number | null, height?: number | null, text?: string | null): number | null {
  if (width && height) return width * height;
  const m = /([\d.]+)\s*m?\s*[x×]\s*([\d.]+)/i.exec(text ?? "");
  return m ? Number(m[1]) * Number(m[2]) : null;
}

export type FilterContext = {
  /** Screens not free on the picked dates, when the dates could be checked. */
  busy?: Set<string> | null;
  /** Audience packages: id to screen ids. */
  packages?: Map<string, string[]>;
};

/** The currency the price filter is in: the picked country's, or the only one shown. */
export function priceCurrency(items: FilterItem[], state: FilterState): string | null {
  if (state.country) return countryCurrency(state.country);
  const currencies = [...new Set(items.filter((i) => i.price !== null && i.price !== undefined).map((i) => i.currency ?? "AED"))];
  return currencies.length === 1 ? currencies[0]! : null;
}

const inBox = (item: FilterItem, box: string) => {
  if (!box) return true;
  if (typeof item.lat !== "number" || typeof item.lng !== "number") return false;
  const [s, w, n, e] = box.split(",").map(Number) as [number, number, number, number];
  return item.lat >= s && item.lat <= n && item.lng >= w && item.lng <= e;
};

type Check = (item: FilterItem) => boolean;
/** Each filter that is on, as one test, so the empty state can say which one removed the screens. */
function checks(items: FilterItem[], state: FilterState, ctx: FilterContext): Check[] {
  const currency = priceCurrency(items, state);
  const out: Check[] = [];
  if (state.q.trim()) out.push((i) => placeMatches(state.q, i.search));
  if (state.country) out.push((i) => i.country === state.country);
  if (state.city) out.push((i) => i.city === state.city);
  if (state.area) out.push((i) => i.area === state.area);
  if (state.types.length) out.push((i) => state.types.includes(i.type ?? ""));
  if (state.near.length) out.push((i) => state.near.some((n) => i.nearby?.includes(n)));
  if (state.min !== null || state.max !== null) out.push((i) => {
    if (i.price === null || i.price === undefined || !currency || (i.currency ?? "AED") !== currency) return false;
    return (state.min === null || i.price >= state.min) && (state.max === null || i.price <= state.max);
  });
  if (state.shape) out.push((i) => i.shape === state.shape);
  if (state.format) out.push((i) => (i.format ?? "digital") === state.format);
  if (state.size) out.push((i) => sizeOf(i.areaM2) === state.size);
  if (state.free) out.push((i) => (i.freeSlots ?? 0) > 0);
  if (state.from && state.to && ctx.busy) out.push((i) => !ctx.busy!.has(i.id));
  if (state.pkg && ctx.packages) out.push((i) => !!ctx.packages!.get(state.pkg)?.includes(i.id));
  if (state.box) out.push((i) => inBox(i, state.box));
  return out;
}

function sortItems<T extends FilterItem>(shown: T[], sort: SortKey): T[] {
  const priceKey = (i: FilterItem, high: boolean) => (i.price === null || i.price === undefined ? (high ? -Infinity : Infinity) : i.price);
  const byCurrency = (a: FilterItem, b: FilterItem) => (a.currency ?? "AED").localeCompare(b.currency ?? "AED");
  const sorted = [...shown];
  switch (sort) {
    // Prices in different currencies are kept apart, so AED and SAR never mix in one order.
    case "price-asc": sorted.sort((a, b) => byCurrency(a, b) || priceKey(a, false) - priceKey(b, false) || a.rank - b.rank); break;
    case "price-desc": sorted.sort((a, b) => byCurrency(a, b) || priceKey(b, true) - priceKey(a, true) || a.rank - b.rank); break;
    case "people": sorted.sort((a, b) => (b.people ?? 0) - (a.people ?? 0) || a.rank - b.rank); break;
    case "free": sorted.sort((a, b) => (b.freeSlots ?? -1) - (a.freeSlots ?? -1) || a.rank - b.rank); break;
    default: sorted.sort((a, b) => a.rank - b.rank);
  }
  return sorted;
}

/** The screens that pass every filter, in the order picked. */
export function applyFilters<T extends FilterItem>(items: T[], state: FilterState, ctx: FilterContext = {}): T[] {
  const tests = checks(items, state, ctx);
  return sortItems(items.filter((item) => tests.every((test) => test(item))), state.sort);
}

/** How many screens would show with these filters, for the "Show N screens" buttons and the one-tap fixes. */
export function countWith(items: FilterItem[], state: FilterState, ctx: FilterContext = {}): number {
  const tests = checks(items, state, ctx);
  return items.filter((item) => tests.every((test) => test(item))).length;
}

export type Option = { value: string; label: string; count: number };
export type CityGroup = { country: string; label: string; count: number; cities: Option[] };
export type Facets = {
  countries: Option[];
  /** Cities with screens, grouped by country (only the picked country's when one is picked). */
  cityGroups: CityGroup[];
  cities: Option[];
  areas: Option[];
  /** The kinds of place a screen is in. */
  inside: Option[];
  /** Kinds of place nearby, only those that are not already a kind of place above. */
  close: Option[];
  shapes: Option[];
  formats: Option[];
  sizes: Option[];
  /** Lowest and highest price a day per currency, for the screens in the picked place. */
  prices: Array<{ currency: string; low: number; high: number }>;
  hasFree: boolean;
  hasPeople: boolean;
};

const countBy = (items: FilterItem[], key: (i: FilterItem) => string | undefined | null, label: (v: string) => string, sort = true): Option[] => {
  const counts = new Map<string, number>();
  for (const item of items) { const v = key(item); if (v) counts.set(v, (counts.get(v) ?? 0) + 1); }
  const rows = [...counts].map(([value, count]) => ({ value, count, label: label(value) }));
  return sort ? rows.sort((a, b) => a.label.localeCompare(b.label, siteLang())) : rows;
};

export const countryLabel = (code: string) => countryName(code);
export const SHAPE_WORDS: Record<ScreenShape, string> = { landscape: "Landscape", portrait: "Portrait" };
export const FORMAT_WORDS: Record<ScreenFormat, string> = { digital: "Digital screen", printed: "Printed billboard" };
export const SIZE_WORDS: Record<SizeBand, string> = { small: "Small, under 10 m²", medium: "Medium, 10 to 30 m²", large: "Large, over 30 m²" };
export const SORT_WORDS: Record<SortKey, string> = {
  recommended: "Recommended", "price-asc": "Price: low to high", "price-desc": "Price: high to low",
  people: "Most people a day (estimate)", free: "Most free slots",
};

/**
 * A kind of place nearby that is the same thing as a kind of place a screen is in
 * ("Shopping mall" nearby and "Mall"). Those show once, under "The screen is in".
 */
const NEAR_TWINS: Record<string, string[]> = {
  mall: ["mall", "shopping mall"], airport: ["airport"], metro: ["metro", "metro station", "bus stop", "tram stop"],
  road: ["roadside", "highway", "main road"], office: ["office tower", "office", "business tower"], kids: ["kids play area", "family entertainment"],
  school: ["school"], university: ["university", "college"], hotel: ["hotel"], gym: ["gym", "sports club"], hospital: ["hospital", "clinic"],
  cinema: ["cinema"], beach: ["beach", "park"], dining: ["restaurant", "cafe", "food court"], homes: ["residential"],
};

/** Which choices each filter offers, with counts. Country, then city, then area: each list shows only places with screens. */
export function facets(items: FilterItem[], state: FilterState, nearWords: Record<string, string> = {}): Facets {
  const inCountry = items.filter((i) => !state.country || i.country === state.country);
  const inCity = inCountry.filter((i) => !state.city || i.city === state.city);
  const scope = inCity.filter((i) => !state.area || i.area === state.area);
  const areaAr = new Map(items.map((i) => [i.area, i.areaAr]));
  const prices = new Map<string, { low: number; high: number }>();
  for (const item of scope) {
    if (item.price === null || item.price === undefined) continue;
    const c = item.currency ?? "AED";
    const now = prices.get(c);
    prices.set(c, now ? { low: Math.min(now.low, item.price), high: Math.max(now.high, item.price) } : { low: item.price, high: item.price });
  }
  const countries = countBy(items, (i) => i.country, countryLabel, false).sort((a, b) => countryRank(a.value) - countryRank(b.value));
  const cities = countBy(inCountry, (i) => i.city, (v) => t(v));
  const cityGroups = countries.filter((c) => !state.country || c.value === state.country).map((c) => {
    const rows = cities.filter((city) => (cityCountry(city.value) ?? items.find((i) => i.city === city.value)?.country) === c.value);
    return { country: c.value, label: c.label, count: c.count, cities: rows };
  }).filter((g) => g.cities.length > 0);
  // Kinds of place across every screen, so a pick never vanishes from its own list.
  const kinds = new Set(items.map((i) => (i.type ?? "").toLowerCase()).filter(Boolean));
  const twin = (key: string) => (NEAR_TWINS[key] ?? []).some((word) => kinds.has(word));
  const closeScope = scope.flatMap((i) => (i.nearby ?? []).filter((n) => !twin(n)).map((n) => ({ ...i, type: n })));
  return {
    countries,
    cityGroups,
    cities,
    areas: countBy(inCity, (i) => i.area, (v) => placeName(v, areaAr.get(v))),
    // The app's own word for a kind of place first ("Mall"), not an owner's Arabic for their venue.
    inside: countBy(scope, (i) => i.type, (v) => t(v)),
    close: countBy(closeScope, (i) => i.type, (v) => t(nearWords[v] ?? v)),
    shapes: countBy(scope, (i) => i.shape, (v) => t(SHAPE_WORDS[v as ScreenShape]), false),
    formats: countBy(scope, (i) => i.format ?? "digital", (v) => t(FORMAT_WORDS[v as ScreenFormat]), false),
    sizes: (["small", "medium", "large"] as SizeBand[]).map((v) => ({ value: v, label: t(SIZE_WORDS[v]), count: scope.filter((i) => sizeOf(i.areaM2) === v).length })).filter((o) => o.count > 0),
    prices: [...prices].map(([currency, range]) => ({ currency, ...range })).sort((a, b) => a.currency.localeCompare(b.currency)),
    hasFree: items.some((i) => i.freeSlots !== null && i.freeSlots !== undefined),
    hasPeople: items.some((i) => (i.people ?? 0) > 0),
  };
}

/** Money as the pages show it: "AED 1,200"; zero with its currency, "AED 0", like every other amount (market-client aed). */
export const money = (value: number, currency: string) => (Math.round(value) === 0 ? `${currency}\u00a00` : `${currency}\u00a0${Math.round(value).toLocaleString("en-US")}`);

/** A short date for a chip: "24 Dec". */
export function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(siteLang() === "ar" ? "ar-AE-u-nu-latn" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
/** "12 to 18 Jan" or "28 Jan to 3 Feb". */
export function dateRangeText(from: string, to: string): string {
  if (!from) return "";
  if (!to || to === from) return shortDate(from);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return tf("{from} to {to}", { from: sameMonth ? String(Number(from.slice(8, 10))) : shortDate(from), to: shortDate(to) });
}

export type Chip = { key: string; label: string; clear: (s: FilterState) => FilterState; /** Words the person typed, shown as they are. */ typed?: string };

const areaLabel = (items: FilterItem[], area: string) => placeName(area, items.find((i) => i.area === area)?.areaAr);

/** Every filter that is on, as a removable chip. */
export function activeChips(state: FilterState, items: FilterItem[], extra: { packages?: Array<{ id: string; name: string }>; nearWords?: Record<string, string>; freeNow?: boolean } = {}): Chip[] {
  const chips: Chip[] = [];
  const currency = priceCurrency(items, state);
  if (state.q.trim()) chips.push({ key: "q", label: t("Search:"), typed: state.q.trim(), clear: (s) => ({ ...s, q: "" }) });
  if (state.country) chips.push({ key: "country", label: countryLabel(state.country), clear: (s) => ({ ...s, country: "", min: null, max: null }) });
  if (state.city) chips.push({ key: "city", label: t(state.city), clear: (s) => ({ ...s, city: "", area: "" }) });
  if (state.area) chips.push({ key: "area", label: areaLabel(items, state.area), clear: (s) => ({ ...s, area: "" }) });
  for (const type of state.types) chips.push({ key: `type-${type}`, label: t(type), clear: (s) => ({ ...s, types: s.types.filter((x) => x !== type) }) });
  for (const near of state.near) chips.push({ key: `near-${near}`, label: tf("Close to {place}", { place: t(extra.nearWords?.[near] ?? near) }), clear: (s) => ({ ...s, near: s.near.filter((x) => x !== near) }) });
  if (state.from && state.to) chips.push({ key: "dates", label: dateRangeText(state.from, state.to), clear: (s) => ({ ...s, from: "", to: "" }) });
  if (state.min !== null || state.max !== null) chips.push({ key: "price", label: priceText(state, currency ?? ""), clear: (s) => ({ ...s, min: null, max: null }) });
  if (state.shape) chips.push({ key: "shape", label: t(SHAPE_WORDS[state.shape]), clear: (s) => ({ ...s, shape: "" }) });
  if (state.format) chips.push({ key: "format", label: t(FORMAT_WORDS[state.format]), clear: (s) => ({ ...s, format: "" }) });
  if (state.size) chips.push({ key: "size", label: t(SIZE_WORDS[state.size]), clear: (s) => ({ ...s, size: "" }) });
  if (state.free) chips.push({ key: "free", label: extra.freeNow ? t("Free to book now") : t("Free slots today"), clear: (s) => ({ ...s, free: false }) });
  if (state.pkg) { const name = extra.packages?.find((p) => p.id === state.pkg)?.name ?? state.pkg; chips.push({ key: "pkg", label: t(name), clear: (s) => ({ ...s, pkg: "" }) }); }
  if (state.box) chips.push({ key: "box", label: t("Map area"), clear: (s) => ({ ...s, box: "" }) });
  return chips;
}

/** "AED 500 to AED 1,200", "From AED 500" or "Up to AED 1,200". */
export function priceText(state: FilterState, currency: string): string {
  if (state.min !== null && state.max !== null) return tf("{low} to {high}", { low: money(state.min, currency), high: money(state.max, currency) });
  if (state.min !== null) return tf("From {price}", { price: money(state.min, currency) });
  if (state.max !== null) return tf("Up to {price}", { price: money(state.max, currency) });
  return "";
}

/** How many filters are on inside "More filters". */
export const moreCount = (state: FilterState) => [state.shape, state.format, state.size, state.free, state.pkg].filter(Boolean).length;

/** "Show 12 screens", right in both languages. */
export function showText(n: number): string {
  if (n === 0) return t("No screens match");
  if (n === 1) return t("Show 1 screen");
  if (n === 2 && siteLang() === "ar") return t("Show 2 screens");
  return tf("Show {screens}", { screens: resultText(n) });
}

/** "12 screens", right in both languages. */
export const resultText = (n: number) => countText(n, "screen");

/** The city a screen is in, from its area, name and position. */
export const cityFor = screenCity;

/** The words a search matches for a city, in both languages. */
export const cityWords = (city: string | undefined) => (city ? [city, t(city)] : []);

export type Fix = { key: string; label: string; next: FilterState; count: number };

/**
 * When nothing matches: which filter removed the screens, and one-tap ways out,
 * the ones that bring back most screens first ("Remove Dates to see 5 screens",
 * "Show all of United Arab Emirates").
 */
export function emptyFixes(items: FilterItem[], state: FilterState, ctx: FilterContext, names: { dates: string; price: string; more: string; search: string; kinds: string; box: string }): Fix[] {
  const fixes: Fix[] = [];
  const add = (key: string, label: (n: number) => string, next: FilterState) => {
    const count = countWith(items, next, ctx);
    if (count > 0) fixes.push({ key, label: label(count), next, count });
  };
  const remove = (name: string) => (n: number) => tf("Remove {filter} to see {count}", { filter: name, count: resultText(n) });
  if (state.city || state.area) {
    const country = state.country || cityCountry(state.city) || "";
    add("place", () => (country ? tf("Show all of {country}", { country: countryShortName(country) }) : t("Show every city")), { ...state, city: "", area: "", country });
    if (country && !fixes.some((f) => f.key === "place")) add("everywhere", () => t("Show every country"), { ...state, city: "", area: "", country: "", min: null, max: null });
  }
  if (state.from && state.to) add("dates", remove(names.dates), { ...state, from: "", to: "" });
  if (state.types.length || state.near.length) add("kinds", remove(names.kinds), { ...state, types: [], near: [] });
  if (state.min !== null || state.max !== null) add("price", remove(names.price), { ...state, min: null, max: null });
  if (moreCount(state)) add("more", remove(names.more), { ...state, shape: "", format: "", size: "", free: false, pkg: "" });
  if (state.q.trim()) add("q", remove(names.search), { ...state, q: "" });
  if (state.box) add("box", remove(names.box), { ...state, box: "" });
  if (state.country && !state.city && !state.area) add("country", () => t("Show every country"), { ...state, country: "", min: null, max: null });
  return fixes.sort((a, b) => b.count - a.count).slice(0, 3);
}

export type Suggestion = { group: "countries" | "cities" | "areas" | "places" | "screens"; key: string; label: string; detail: string; apply: (s: FilterState) => FilterState; screenId?: string };
export const SUGGESTION_GROUPS: Record<Suggestion["group"], string> = { countries: "Countries", cities: "Cities", areas: "Areas", places: "Places", screens: "Screens" };

/** Other names people type for a country. */
const COUNTRY_ALIASES: Record<string, string> = { AE: "UAE Emirates الإمارات", SA: "KSA Saudi السعودية", QA: "Qatar قطر" };

/** Search suggestions for what was typed, grouped like the best map apps: countries, cities, areas, places, screens. */
export function suggestions(items: FilterItem[], query: string, nearWords: Record<string, string> = {}): Suggestion[] {
  const q = placeSearchText(query);
  const all = facets(items, EMPTY_FILTERS, nearWords);
  const hit = (...texts: Array<string | null | undefined>) => !q || texts.some((text) => text && placeSearchText(text).includes(q));
  const out: Suggestion[] = [];
  if (all.countries.length > 1) for (const c of all.countries) if (hit(c.label, c.value, COUNTRY_ALIASES[c.value])) {
    out.push({ group: "countries", key: `country-${c.value}`, label: c.label, detail: resultText(c.count), apply: (s) => ({ ...s, q: "", country: c.value, city: "", area: "", min: null, max: null }) });
  }
  for (const c of all.cities) if (hit(c.value, c.label)) {
    const country = cityCountry(c.value) ?? items.find((i) => i.city === c.value)?.country ?? "";
    out.push({ group: "cities", key: `city-${c.value}`, label: c.label, detail: `${countryShortName(country)} · ${resultText(c.count)}`, apply: (s) => ({ ...s, q: "", country, city: c.value, area: "" }) });
  }
  if (q) {
    for (const a of all.areas) {
      const item = items.find((i) => i.area === a.value);
      if (!hit(a.value, item?.areaAr)) continue;
      out.push({ group: "areas", key: `area-${a.value}`, label: a.label, detail: resultText(a.count), apply: (s) => ({ ...s, q: "", country: item?.country ?? s.country, city: item?.city ?? "", area: a.value }) });
    }
    for (const k of all.inside) if (hit(k.value, k.label)) {
      out.push({ group: "places", key: `type-${k.value}`, label: k.label, detail: resultText(k.count), apply: (s) => ({ ...s, q: "", types: s.types.includes(k.value) ? s.types : [...s.types, k.value] }) });
    }
    for (const k of all.close) if (hit(k.value, k.label)) {
      out.push({ group: "places", key: `near-${k.value}`, label: tf("Close to {place}", { place: k.label }), detail: resultText(k.count), apply: (s) => ({ ...s, q: "", near: s.near.includes(k.value) ? s.near : [...s.near, k.value] }) });
    }
    for (const item of items) {
      if (!placeMatches(query, item.search)) continue;
      const where = [item.area ? placeName(item.area, item.areaAr) : "", item.type ? t(item.type) : ""].filter(Boolean).join(" · ");
      out.push({ group: "screens", key: `screen-${item.id}`, label: item.name ?? item.id, detail: where, screenId: item.id, apply: (s) => ({ ...s, q: item.name ?? s.q }) });
    }
  }
  const limits = { countries: 3, cities: q ? 5 : 8, areas: 4, places: 4, screens: 5 } as const;
  const groups: Suggestion["group"][] = ["countries", "cities", "areas", "places", "screens"];
  return groups.flatMap((g) => out.filter((s) => s.group === g).slice(0, limits[g]));
}
