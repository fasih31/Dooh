import arabic from "@/lib/site-ar.json";

/**
 * The public website in English and Arabic. Arabic pages live under /ar
 * (for example /ar/pricing), so each language has its own address for search
 * engines and for sharing. Text is written in English in the pages and looked
 * up here; anything without an Arabic version yet stays in English.
 */
export type SiteLang = "en" | "ar";

const dictionary = arabic as Record<string, string>;

/** Pages that exist in both languages. Everything else (the signed-in app, files) has one address. */
const LOCALIZED = [
  /^\/$/, /^\/product$/, /^\/solutions\/(advertisers|agencies|publishers)$/, /^\/security$/,
  /^\/government\/(uae|saudi)$/, /^\/government$/, /^\/support$/, /^\/guides(\/[a-z-]+)?$/, /^\/legal\/[a-z-]+$/,
  /^\/trust-center$/, /^\/pricing$/, /^\/contact$/, /^\/marketplace$/, /^\/demo$/, /^\/sign-in$/, /^\/create-account$/,
];

export function isArabicPath(pathname: string): boolean {
  return pathname === "/ar" || pathname.startsWith("/ar/");
}

export function siteLang(): SiteLang {
  return typeof window !== "undefined" && isArabicPath(window.location.pathname) ? "ar" : "en";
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
 * Keys with {placeholders} match text that has values in it, so
 * "{n} screens open for booking" also covers "12 screens open for booking".
 * Each value is looked up too, so a city name inside a sentence is translated.
 */
const patterns = Object.entries(dictionary)
  .filter(([key]) => /\{\w+\}/.test(key))
  .map(([key, value]) => {
    const names: string[] = [];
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
    return { regex: new RegExp(`^${source}$`), names, value };
  });

function lookup(key: string): string | undefined {
  const exact = dictionary[key];
  if (exact !== undefined) return exact;
  for (const { regex, names, value } of patterns) {
    const match = regex.exec(key);
    if (!match) continue;
    return value.replace(/\{(\w+)\}/g, (whole, name: string) => {
      const index = names.indexOf(name);
      if (index < 0) return whole;
      const part = match[index + 1] ?? "";
      return dictionary[part] ?? part;
    });
  }
  return undefined;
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
