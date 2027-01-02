import { arabicDates } from "@/lib/date-text";

/**
 * The public website in English and Arabic. Arabic pages live under /ar
 * (for example /ar/pricing), so each language has its own address for search
 * engines and for sharing. Text is written in English in the pages and looked
 * up here; anything without an Arabic version yet stays in English.
 */
export type SiteLang = "en" | "ar";

/** The website's Arabic, loaded only on a visit in Arabic (loadSiteArabic), so English readers never download it. */
let dictionary: Record<string, string> = {};
/** The signed-in app's Arabic, loaded only when someone picks Arabic there. */
let appDictionary: Record<string, string> = {};
const LANG_KEY = "orkiva-language";
let appPreference: SiteLang | null = null;

/** The language picked inside the signed-in app (the switch in its header). */
export function appLang(): SiteLang {
  if (appPreference) return appPreference;
  try { appPreference = typeof window !== "undefined" && window.localStorage.getItem(LANG_KEY) === "ar" ? "ar" : "en"; } catch { appPreference = "en"; }
  return appPreference;
}

export function setAppLang(lang: SiteLang) {
  appPreference = lang;
  try { window.localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
}

let siteLoaded: Promise<void> | null = null;
let siteReady = false;
/** True once the website's Arabic is here. */
export const siteArabicReady = () => siteReady;
/** Loads the website's Arabic once. Call before showing any page in Arabic. A failed load is tried again next time. */
export function loadSiteArabic(): Promise<void> {
  siteLoaded ??= import("./site-ar.json").then((file) => {
    dictionary = file.default as Record<string, string>;
    siteReady = true;
    patterns = buildPatterns({ ...appDictionary, ...dictionary });
    shownCache.clear();
  }).catch((problem: unknown) => { siteLoaded = null; throw problem; });
  return siteLoaded;
}

let appLoaded: Promise<void> | null = null;
/** Loads the app's Arabic once, with the website's. Call before showing the app in Arabic. */
export function loadAppArabic(): Promise<void> {
  appLoaded ??= (async () => {
    const files = import.meta.glob<{ default: Record<string, string> }>("./app-ar/*.json");
    const [parts] = await Promise.all([Promise.all(Object.values(files).map((load) => load())), loadSiteArabic()]);
    appDictionary = Object.assign({}, ...parts.map((part) => part.default));
    patterns = buildPatterns({ ...appDictionary, ...dictionary });
    shownCache.clear();
  })().catch((problem: unknown) => { appLoaded = null; throw problem; });
  return appLoaded;
}

/** Someone who signs in or signs up on an Arabic page gets the app in Arabic too. They can still switch it there. */
export async function carrySiteLanguageIntoApp(): Promise<void> {
  if (siteLang() !== "ar") return;
  await loadAppArabic().catch(() => undefined);
  setAppLang("ar");
}

/** Pages that exist in both languages. Everything else (the signed-in app, files) has one address. */
const LOCALIZED = [
  /^\/$/, /^\/product$/, /^\/solutions\/(advertisers|agencies|publishers)$/, /^\/security$/,
  /^\/government\/(uae|saudi)$/, /^\/government$/, /^\/support$/, /^\/guides(\/[a-z-]+)?$/, /^\/legal\/[a-z-]+$/,
  /^\/legal$/, /^\/accessibility$/, /^\/product\/ai$/, /^\/integrations$/, /^\/developers$/, /^\/partners$/, /^\/methodology\/[a-z-]+$/,
  /^\/trust-center$/, /^\/pricing$/, /^\/contact$/, /^\/marketplace$/, /^\/demo$/, /^\/sign-in$/, /^\/create-account$/,
];

export function isArabicPath(pathname: string): boolean {
  return pathname === "/ar" || pathname.startsWith("/ar/");
}

/**
 * The account pages (/auth/forgot-password and the links in emails) have one address. Someone who
 * reached them from the Arabic website keeps Arabic there, for this visit only.
 */
const VISIT_KEY = "orkiva-site-language";
let visitLang: SiteLang | null | undefined;
function rememberVisit(lang: SiteLang): void {
  if (visitLang === lang) return;
  visitLang = lang;
  try { window.sessionStorage.setItem(VISIT_KEY, lang); } catch { /* private mode */ }
}
function visitLanguage(): SiteLang | null {
  if (visitLang === undefined) {
    try { const value = window.sessionStorage.getItem(VISIT_KEY); visitLang = value === "ar" || value === "en" ? value : null; } catch { visitLang = null; }
  }
  return visitLang;
}

export function siteLang(): SiteLang {
  if (typeof window === "undefined") return "en";
  const path = window.location.pathname;
  if (isArabicPath(path)) { rememberVisit("ar"); return "ar"; }
  // Public pages have an address per language; inside the app, the person's own choice counts.
  if (isLocalized(path)) { rememberVisit("en"); return "en"; }
  if (path.startsWith("/auth/")) return visitLanguage() ?? appLang();
  return appLang();
}

/** The path without its language prefix: /ar/pricing becomes /pricing. */
export function basePath(pathname: string): string {
  return isArabicPath(pathname) ? pathname.slice(3) || "/" : pathname;
}

export function isLocalized(path: string): boolean {
  const bare = path.split(/[?#]/)[0] || "/";
  return LOCALIZED.some((pattern) => pattern.test(bare));
}

/** The same page in the given language. */
export function pathIn(lang: SiteLang, path: string): string {
  const bare = basePath(path);
  if (lang === "en" || !bare.startsWith("/") || !isLocalized(bare)) return bare;
  return bare === "/" ? "/ar" : bare.startsWith("/?") || bare.startsWith("/#") ? `/ar${bare.slice(1)}` : `/ar${bare}`;
}

/** A link on the public website: keeps the reader in their language. */
export function lh<T extends string | undefined | null>(href: T): T {
  if (!href || siteLang() !== "ar" || !href.startsWith("/") || href.startsWith("/ar/") || href === "/ar") return href;
  return pathIn("ar", href) as T;
}

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const missing = new Set<string>();

/**
 * Screen names, areas and venues that came with an Arabic version. Text on the page that
 * matches one exactly is shown in Arabic too, so a spot that shows a place name without
 * asking for its Arabic still reads right. Pairs from the server (the owner's own Arabic)
 * are looked at before the app's words; ORKIVA's built-in list of Gulf places only after
 * them, so a venue word like "Indoor" keeps the app's own Arabic. Kept small, and only
 * Arabic values are taken.
 */
const MAX_PLACES = 5000;
const places = new Map<string, string>();
const builtInPlaces = new Map<string, string>();
const ARABIC_LETTER = /[\u0621-\u064A\u0671-\u06D3\u06FA-\u06FF]/;
export function rememberPlaces(pairs: Iterable<readonly [string | null | undefined, string | null | undefined]>, builtIn = false): void {
  const target = builtIn ? builtInPlaces : places;
  let added = false;
  for (const [en, ar] of pairs) {
    if (!en || !ar) continue;
    const key = normalize(en);
    const value = normalize(ar);
    if (!key || !value || key === value || !ARABIC_LETTER.test(value) || ARABIC_LETTER.test(key)) continue;
    if (target.get(key) === value) continue;
    if (!target.has(key) && target.size >= MAX_PLACES) {
      const oldest = target.keys().next().value;
      if (oldest !== undefined) target.delete(oldest);
    }
    target.set(key, value);
    added = true;
  }
  if (added) shownCache.clear();
}
/** The Arabic remembered for a place name, if any. */
export function placeArabic(text: string | null | undefined): string | undefined {
  return text ? places.get(normalize(text)) ?? builtInPlaces.get(normalize(text)) : undefined;
}

/**
 * Keys with {placeholders} match text that has values in it, so
 * "{n} screens open for booking" also covers "12 screens open for booking".
 * Each value is looked up too, so a city name inside a sentence is translated.
 */
const buildPatterns = (entries: Record<string, string>) => Object.entries(entries)
  .filter(([key]) => /\{\w+\}/.test(key))
  .map(([key, value]) => {
    const names: string[] = [];
    const fixed = key.replace(/\{\w+\}/g, " ");
    const source = key
      .split(/(\{\w+\})/)
      .map((part) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        if (name) {
          names.push(name);
          return "(.+?)";
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    // How much fixed text the key has: the longest, most specific key wins, and only keys
    // with at least three fixed words are used on text from the server.
    const words = (fixed.match(/[A-Za-z]{2,}/g) ?? []).length;
    return { regex: new RegExp(`^${source}$`), names, value, length: fixed.replace(/\s+/g, "").length, words };
  })
  .sort((a, b) => b.length - a.length);
let patterns: ReturnType<typeof buildPatterns> = [];

function lookup(key: string, shown = false): string | undefined {
  // Text on the page (shown) takes an owner's own Arabic for a screen, area or venue first;
  // words the code asks for with t() keep the app's own Arabic first.
  const place = places.get(key);
  if (shown && place !== undefined) return place;
  // Text from the server prefers the app's own words ("Open" as a status, not the verb).
  const exact = shown ? appDictionary[key] ?? dictionary[key] : dictionary[key] ?? appDictionary[key];
  if (exact !== undefined) return exact;
  const known = place ?? builtInPlaces.get(key);
  if (known !== undefined) return known;
  for (const { regex, names, value, words } of patterns) {
    if (shown && words < 3) continue;
    const match = regex.exec(key);
    if (!match) continue;
    return value.replace(/\{(\w+)\}/g, (whole, name: string) => {
      const index = names.indexOf(name);
      if (index < 0) return whole;
      const part = match[index + 1] ?? "";
      // A value with no Arabic of its own may be a date ("valid until 20 Dec 2026"): shown in Arabic.
      return (shown ? appDictionary[part] ?? dictionary[part] : dictionary[part] ?? appDictionary[part]) ?? places.get(part) ?? builtInPlaces.get(part) ?? arabicDates(part);
    });
  }
  return undefined;
}

/**
 * The Arabic for a piece of text shown on the page, or undefined when there is none.
 * Used to translate text that comes from the server (summaries, check results, errors)
 * when the app is in Arabic. Results are cached, since the same text repeats.
 */
const shownCache = new Map<string, string | null>();
export function arabicFor(text: string): string | undefined {
  const key = normalize(text);
  if (!key) return undefined;
  let found = shownCache.get(key);
  if (found === undefined) {
    found = lookup(key, true) ?? null;
    if (shownCache.size > 5000) shownCache.clear();
    shownCache.set(key, found);
  }
  return found ?? undefined;
}

/** Text in the reader's language. */
export function t<T extends string | undefined | null>(text: T): T {
  if (!text || siteLang() !== "ar") return text;
  const key = normalize(text);
  if (!key) return text;
  const found = lookup(key);
  if (found !== undefined) return (/^\s/.test(text) ? ` ${found}` : found) as T;
  if (import.meta.env.DEV && !missing.has(key)) {
    missing.add(key);
    console.warn(`[site-lang] no Arabic for: ${key}`);
  }
  return text;
}

/** Text with values: tf("{n} screens free", { n: 12 }). */
export function tf(text: string, values: Record<string, string | number>): string {
  return t(text).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

/** Numbers are shown with Western digits in both languages, as most Gulf business sites do. */
export function dirOf(lang: SiteLang): "rtl" | "ltr" {
  return lang === "ar" ? "rtl" : "ltr";
}
