import { CITIES, cityOf } from "@/lib/cities";
import { placeMatches, placeName } from "@/lib/place-names";
import { siteLang, t, tf } from "@/lib/site-lang";
import { countText } from "@/lib/site-count";

/**
 * One way to filter and sort screens, shared by the Screen map, the public
 * marketplace and the "pick screens yourself" part of Book screens. Each page
 * turns its own screens into FilterItems; the filters live in the address, so a
 * shared link or the back button brings them back.
 */

export type ScreenShape = "landscape" | "portrait";
export type ScreenFormat = "digital" | "printed";
export type SizeBand = "small" | "medium" | "large";
export type SortKey = "recommended" | "price-asc" | "price-desc" | "people" | "free";

export type FilterItem = {
  id: string;
  /** Every text a search may match: names, street, venue, area, city, in English and Arabic. */
  search: Array<string | null | undefined>;
  country: string;
  /** English city name from lib/cities, when the screen is in one. */
  city?: string;
  area?: string;
  areaAr?: string | null;
  /** The kind of place in English, like Mall or Roadside. */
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
  /** The page's own order, used for "Recommended". */
  rank: number;
};

export type FilterState = {
  q: string;
  country: string;
  city: string;
  area: string;
  types: string[];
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
  sort: SortKey;
};

export const EMPTY_FILTERS: FilterState = {
  q: "", country: "", city: "", area: "", types: [], near: [], min: null, max: null,
  shape: "", format: "", size: "", free: false, from: "", to: "", pkg: "", sort: "recommended",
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
  return {
    q: clip(p.get("q"), 80),
    country: /^[A-Z]{2}$/.test(p.get("country") ?? "") ? p.get("country")! : "",
    city: CITIES.some((c) => c.name === city) ? city : "",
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
    sort: sort && SORTS.includes(sort) ? sort : "recommended",
  };
}

const KEYS = ["q", "country", "city", "area", "type", "near", "min", "max", "shape", "format", "size", "free", "from", "to", "pkg", "sort"];

/** The query for these filters, keeping any other values the page already has in its address. */
export function writeFilters(state: FilterState, current: string): string {
  const p = new URLSearchParams(current);
  for (const key of KEYS) p.delete(key);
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
  if (state.sort !== "recommended") p.set("sort", state.sort);
  // Commas stay readable in a shared link (?type=Mall,Airport).
  const text = p.toString().replace(/%2C/g, ",");
  return text ? `?${text}` : "";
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
  const scope = items.filter((i) => (!state.country || i.country === state.country) && i.price !== null && i.price !== undefined);
  const currencies = [...new Set(scope.map((i) => i.currency ?? "AED"))];
  return currencies.length === 1 ? currencies[0]! : null;
}

function matchesPlace(item: FilterItem, state: FilterState): boolean {
  return (!state.country || item.country === state.country)
    && (!state.city || item.city === state.city)
    && (!state.area || item.area === state.area);
}

function matchesRest(item: FilterItem, state: FilterState, ctx: FilterContext, currency: string | null): boolean {
  if (state.q.trim() && !placeMatches(state.q, item.search)) return false;
  if (state.types.length && !state.types.includes(item.type ?? "")) return false;
  if (state.near.length && !state.near.some((n) => item.nearby?.includes(n))) return false;
  if (state.min !== null || state.max !== null) {
    if (item.price === null || item.price === undefined || !currency || (item.currency ?? "AED") !== currency) return false;
    if (state.min !== null && item.price < state.min) return false;
    if (state.max !== null && item.price > state.max) return false;
  }
  if (state.shape && item.shape !== state.shape) return false;
  if (state.format && (item.format ?? "digital") !== state.format) return false;
  if (state.size && sizeOf(item.areaM2) !== state.size) return false;
  if (state.free && !((item.freeSlots ?? 0) > 0)) return false;
  if (state.from && state.to && ctx.busy && ctx.busy.has(item.id)) return false;
  if (state.pkg && ctx.packages && !ctx.packages.get(state.pkg)?.includes(item.id)) return false;
  return true;
}

/** The screens that pass every filter, in the order picked. */
export function applyFilters<T extends FilterItem>(items: T[], state: FilterState, ctx: FilterContext = {}): T[] {
  const currency = priceCurrency(items, state);
  const shown = items.filter((item) => matchesPlace(item, state) && matchesRest(item, state, ctx, currency));
  const priceKey = (i: FilterItem, high: boolean) => (i.price === null || i.price === undefined ? (high ? -Infinity : Infinity) : i.price);
  const byCurrency = (a: FilterItem, b: FilterItem) => (a.currency ?? "AED").localeCompare(b.currency ?? "AED");
  const sorted = [...shown];
  switch (state.sort) {
    // Prices in different currencies are kept apart, so AED and SAR never mix in one order.
    case "price-asc": sorted.sort((a, b) => byCurrency(a, b) || priceKey(a, false) - priceKey(b, false) || a.rank - b.rank); break;
    case "price-desc": sorted.sort((a, b) => byCurrency(a, b) || priceKey(b, true) - priceKey(a, true) || a.rank - b.rank); break;
    case "people": sorted.sort((a, b) => (b.people ?? 0) - (a.people ?? 0) || a.rank - b.rank); break;
    case "free": sorted.sort((a, b) => (b.freeSlots ?? -1) - (a.freeSlots ?? -1) || a.rank - b.rank); break;
    default: sorted.sort((a, b) => a.rank - b.rank);
  }
  return sorted;
}

export type Option = { value: string; label: string; count: number };
export type Facets = {
  countries: Option[];
  cities: Option[];
  areas: Option[];
  types: Option[];
  near: Option[];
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

/** Country names, short enough for a filter. */
export const COUNTRY_WORDS: Record<string, string> = { AE: "United Arab Emirates", SA: "Saudi Arabia", QA: "Qatar" };
export const countryLabel = (code: string) => t(COUNTRY_WORDS[code] ?? code);
export const SHAPE_WORDS: Record<ScreenShape, string> = { landscape: "Landscape", portrait: "Portrait" };
export const FORMAT_WORDS: Record<ScreenFormat, string> = { digital: "Digital screen", printed: "Printed billboard" };
export const SIZE_WORDS: Record<SizeBand, string> = { small: "Small, under 10 m²", medium: "Medium, 10 to 30 m²", large: "Large, over 30 m²" };
export const SORT_WORDS: Record<SortKey, string> = {
  recommended: "Recommended", "price-asc": "Price: low to high", "price-desc": "Price: high to low",
  people: "Most people a day (estimate)", free: "Most free slots",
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
  return {
    countries: countBy(items, (i) => i.country, countryLabel),
    cities: countBy(inCountry, (i) => i.city, (v) => t(v)),
    areas: countBy(inCity, (i) => i.area, (v) => placeName(v, areaAr.get(v))),
    // The app's own word for a kind of place first ("Mall"), not an owner's Arabic for their venue.
    types: countBy(scope, (i) => i.type, (v) => t(v)),
    near: countBy(scope.flatMap((i) => (i.nearby ?? []).map((n) => ({ ...i, type: n }))), (i) => i.type, (v) => t(nearWords[v] ?? v)),
    shapes: countBy(scope, (i) => i.shape, (v) => t(SHAPE_WORDS[v as ScreenShape]), false),
    formats: countBy(scope, (i) => i.format ?? "digital", (v) => t(FORMAT_WORDS[v as ScreenFormat]), false),
    sizes: (["small", "medium", "large"] as SizeBand[]).map((v) => ({ value: v, label: t(SIZE_WORDS[v]), count: scope.filter((i) => sizeOf(i.areaM2) === v).length })).filter((o) => o.count > 0),
    prices: [...prices].map(([currency, range]) => ({ currency, ...range })).sort((a, b) => a.currency.localeCompare(b.currency)),
    hasFree: items.some((i) => i.freeSlots !== null && i.freeSlots !== undefined),
    hasPeople: items.some((i) => (i.people ?? 0) > 0),
  };
}

/** Money as the pages show it: "AED 1,200". */
export const money = (value: number, currency: string) => `${currency}\u00a0${Math.round(value).toLocaleString("en-US")}`;

/** A short date for a chip: "24 Dec". */
export function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(siteLang() === "ar" ? "ar-AE-u-nu-latn" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export type Chip = { key: string; label: string; clear: (s: FilterState) => FilterState; /** Words the person typed, shown as they are. */ typed?: string };

/** Every filter that is on, as a removable chip. */
export function activeChips(state: FilterState, items: FilterItem[], extra: { packages?: Array<{ id: string; name: string }>; nearWords?: Record<string, string>; freeNow?: boolean } = {}): Chip[] {
  const chips: Chip[] = [];
  const areaAr = new Map(items.map((i) => [i.area, i.areaAr]));
  const currency = priceCurrency(items, state);
  if (state.q.trim()) chips.push({ key: "q", label: t("Search:"), typed: state.q.trim(), clear: (s) => ({ ...s, q: "" }) });
  if (state.country) chips.push({ key: "country", label: countryLabel(state.country), clear: (s) => ({ ...s, country: "", city: "", area: "", min: null, max: null }) });
  if (state.city) chips.push({ key: "city", label: t(state.city), clear: (s) => ({ ...s, city: "", area: "" }) });
  if (state.area) chips.push({ key: "area", label: placeName(state.area, areaAr.get(state.area)), clear: (s) => ({ ...s, area: "" }) });
  for (const type of state.types) chips.push({ key: `type-${type}`, label: t(type), clear: (s) => ({ ...s, types: s.types.filter((x) => x !== type) }) });
  for (const near of state.near) chips.push({ key: `near-${near}`, label: t(extra.nearWords?.[near] ?? near), clear: (s) => ({ ...s, near: s.near.filter((x) => x !== near) }) });
  if (state.min !== null || state.max !== null) {
    const c = currency ?? "";
    const label = state.min !== null && state.max !== null ? tf("Price {low} to {high}", { low: money(state.min, c), high: money(state.max, c) })
      : state.min !== null ? tf("Price from {price}", { price: money(state.min, c) }) : tf("Price up to {price}", { price: money(state.max!, c) });
    chips.push({ key: "price", label, clear: (s) => ({ ...s, min: null, max: null }) });
  }
  if (state.shape) chips.push({ key: "shape", label: t(SHAPE_WORDS[state.shape]), clear: (s) => ({ ...s, shape: "" }) });
  if (state.format) chips.push({ key: "format", label: t(FORMAT_WORDS[state.format]), clear: (s) => ({ ...s, format: "" }) });
  if (state.size) chips.push({ key: "size", label: t(SIZE_WORDS[state.size]), clear: (s) => ({ ...s, size: "" }) });
  if (state.free) chips.push({ key: "free", label: extra.freeNow ? t("Free to book now") : t("Free slots today"), clear: (s) => ({ ...s, free: false }) });
  if (state.from && state.to) chips.push({ key: "dates", label: tf("Free from {from} to {to}", { from: shortDate(state.from), to: shortDate(state.to) }), clear: (s) => ({ ...s, from: "", to: "" }) });
  if (state.pkg) { const name = extra.packages?.find((p) => p.id === state.pkg)?.name ?? state.pkg; chips.push({ key: "pkg", label: t(name), clear: (s) => ({ ...s, pkg: "" }) }); }
  return chips;
}

/** How many filters are on (the sort and the search are not counted on the Filters button). */
export function activeCount(state: FilterState): number {
  return [state.country, state.city, state.area, state.min !== null || state.max !== null, state.shape, state.format, state.size, state.free, state.from && state.to, state.pkg]
    .filter(Boolean).length + state.types.length + state.near.length;
}

/** "Show 12 screens", right in both languages. */
export function showText(n: number): string {
  if (n === 0) return t("No screens match");
  if (siteLang() === "ar") return tf("Show {n} screens", { n });
  return n === 1 ? t("Show 1 screen") : tf("Show {n} screens", { n });
}

/** "12 screens", right in both languages. */
export const resultText = (n: number) => countText(n, "screen");

/** The city a screen is in, from its area, name and position. */
export const cityFor = (place: { area?: string | null; name?: string | null; latitude?: number | null; longitude?: number | null }) =>
  cityOf({ location: place.area ?? undefined, name: place.name ?? undefined, latitude: place.latitude ?? undefined, longitude: place.longitude ?? undefined });

/** The words a search matches for a city, in both languages. */
export const cityWords = (city: string | undefined) => (city ? [city, t(city)] : []);
