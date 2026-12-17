/**
 * Dates and times in the reader's language. Kept free of app imports so it can be
 * tested with plain node (scripts/dates.test.mjs); lib/dates.ts adds the language
 * the page is in.
 *
 * English output is exactly what Date's toLocale*String gives for the same locale
 * and options, so English pages read as before. Arabic uses Gulf month names, the
 * Gregorian calendar and Western digits (0-9), like the prices in the Arabic app,
 * and keeps the 12- or 24-hour clock the English text would use.
 */
export type DateLang = "en" | "ar";
export type DateValue = Date | string | number;
/** The locale for English text: a locale like "en-GB", or undefined / [] for the browser's own. */
export type EnglishLocale = string | string[] | undefined;

export const ARABIC_LOCALE = "ar-AE-u-ca-gregory-nu-latn";

type Kind = "date" | "time" | "any";
const toDate = (value: DateValue) => (value instanceof Date ? value : new Date(value));
const DATE_FIELDS = ["weekday", "era", "year", "month", "day"] as const;
const TIME_FIELDS = ["dayPeriod", "hour", "minute", "second", "fractionalSecondDigits"] as const;
const has = (options: Intl.DateTimeFormatOptions, fields: readonly string[]) =>
  fields.some((field) => (options as Record<string, unknown>)[field] !== undefined);

/**
 * The options an Arabic formatter gets. dateStyle and timeStyle are spelled out,
 * because Arabic "medium" dates are all digits (20/12/2026) where English shows a
 * month name. Missing parts are filled in as toLocale*String would, but with the
 * month as a word. The hour cycle is the one the English text would use.
 */
function arabicOptions(options: Intl.DateTimeFormatOptions, english: EnglishLocale, kind: Kind): Intl.DateTimeFormatOptions {
  const { dateStyle, timeStyle, ...rest } = options;
  const out: Intl.DateTimeFormatOptions = { ...rest };
  if (dateStyle === "full") Object.assign(out, { weekday: "long", day: "numeric", month: "short", year: "numeric" });
  else if (dateStyle === "long" || dateStyle === "medium") Object.assign(out, { day: "numeric", month: "short", year: "numeric" });
  else if (dateStyle === "short") Object.assign(out, { day: "numeric", month: "numeric", year: "numeric" });
  if (timeStyle) {
    Object.assign(out, { hour: "numeric", minute: "2-digit" });
    if (timeStyle !== "short") out.second = "2-digit";
    if (timeStyle === "long" || timeStyle === "full") out.timeZoneName = "short";
  }
  // Arabic short and long month names are the same words; "short" joins a date and a
  // time with a comma ("20 ديسمبر 2026، 06:00") where "long" puts "في" between them.
  if (out.month === "long") out.month = "short";
  const hasDate = has(out, DATE_FIELDS);
  const hasTime = has(out, TIME_FIELDS);
  if ((kind === "date" && !hasDate) || (kind === "any" && !hasDate && !hasTime)) Object.assign(out, { day: "numeric", month: "short", year: "numeric" });
  if ((kind === "time" && !hasTime) || (kind === "any" && !hasDate && !hasTime)) Object.assign(out, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  if (out.hour !== undefined && out.hour12 === undefined && out.hourCycle === undefined) {
    // Same clock as the English text: en-GB is 24-hour, en-US 12-hour.
    const probe: Intl.DateTimeFormatOptions = { hour: "numeric" };
    if (options.timeZone) probe.timeZone = options.timeZone;
    out.hourCycle = new Intl.DateTimeFormat(english, probe).resolvedOptions().hourCycle ?? "h23";
  }
  return out;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function arabicFormatter(options: Intl.DateTimeFormatOptions, english: EnglishLocale, kind: Kind): Intl.DateTimeFormat {
  const key = `${kind}|${JSON.stringify(english ?? null)}|${JSON.stringify(options)}`;
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(ARABIC_LOCALE, arabicOptions(options, english, kind));
    if (formatters.size > 200) formatters.clear();
    formatters.set(key, found);
  }
  return found;
}

function format(lang: DateLang, value: DateValue, options: Intl.DateTimeFormatOptions | undefined, english: EnglishLocale, kind: Kind): string {
  const date = toDate(value);
  if (lang !== "ar") {
    if (kind === "date") return date.toLocaleDateString(english, options);
    if (kind === "time") return date.toLocaleTimeString(english, options);
    return date.toLocaleString(english, options);
  }
  if (Number.isNaN(date.getTime())) return date.toLocaleString(english, options);
  return arabicFormatter(options ?? {}, english, kind).format(date);
}

/** A date, as toLocaleDateString(english, options) in English. */
export function formatDate(lang: DateLang, value: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale): string {
  return format(lang, value, options, english, "date");
}
/** A date and time, as toLocaleString(english, options) in English. */
export function formatDateTime(lang: DateLang, value: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale): string {
  return format(lang, value, options, english, "any");
}
/** A time, as toLocaleTimeString(english, options) in English. */
export function formatTime(lang: DateLang, value: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale): string {
  return format(lang, value, options, english, "time");
}
/** From one date to another, shared parts shown once: "12–14 Jan 2027", "12–14 يناير 2027". */
export function formatRange(lang: DateLang, from: DateValue, to: DateValue, options?: Intl.DateTimeFormatOptions, english?: EnglishLocale): string {
  const a = toDate(from);
  const b = toDate(to);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return `${formatDate(lang, a, options, english)} – ${formatDate(lang, b, options, english)}`;
  const formatter = lang === "ar" ? arabicFormatter(options ?? {}, english, "date") : new Intl.DateTimeFormat(english, options);
  return formatter.formatRange(a, b);
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400_000], ["month", 30 * 86_400_000], ["week", 7 * 86_400_000],
  ["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000], ["second", 1000],
];
/** How long ago or from now: "3 days ago", "in 2 hours"; in Arabic "قبل 3 أيام", "خلال ساعتين". */
export function formatRelative(lang: DateLang, value: DateValue, now: DateValue = Date.now(), english: EnglishLocale = "en-GB"): string {
  const diff = toDate(value).getTime() - toDate(now).getTime();
  const formatter = new Intl.RelativeTimeFormat(lang === "ar" ? ARABIC_LOCALE : english, { numeric: "auto" });
  if (Number.isNaN(diff)) return "";
  const [unit, size] = UNITS.find(([, ms]) => Math.abs(diff) >= ms) ?? ["second", 1000];
  return formatter.format(Math.round(diff / size), unit);
}

/* ------------------------------------------------------------------------------------------
 * English dates inside text (mostly sentences the server writes in English), turned into
 * Arabic for Arabic pages: "20 Dec 2026, 06:00" becomes "20 ديسمبر 2026، 06:00".
 * Month and short weekday names change only next to a day number, a year or a time, so
 * "May I help" and "Marina" stay as they are. ISO dates (2026-12-20) are left alone.
 * ---------------------------------------------------------------------------------------- */
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const WEEKDAYS_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_INDEX = new Map<string, number>();
MONTH_LONG.forEach((name, i) => { MONTH_INDEX.set(name.toLowerCase(), i); MONTH_INDEX.set(name.slice(0, 3).toLowerCase(), i); });
MONTH_INDEX.set("sept", 8);
const WEEKDAY_INDEX = new Map<string, number>();
WEEKDAY_LONG.forEach((name, i) => { WEEKDAY_INDEX.set(name.toLowerCase(), i); WEEKDAY_INDEX.set(name.slice(0, 3).toLowerCase(), i); });
for (const [name, i] of [["tues", 2], ["thur", 4], ["thurs", 4]] as const) WEEKDAY_INDEX.set(name, i);

const MONTH = `(?:${MONTH_LONG.join("|")}|Sept|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\b\\.?`;
const WEEKDAY = `(?:${WEEKDAY_LONG.join("|")}|Tues|Thurs|Thur|Sun|Mon|Tue|Wed|Thu|Fri|Sat)\\b\\.?`;
const ORDINAL = "(?:st|nd|rd|th)?";
/** A time right after a date ("…, 06:00" or "…, 6 PM"): its comma becomes the Arabic one. */
const TIME_AHEAD = "(?=\\s*\\d{1,2}(?::\\d{2}|\\s?(?:AM|PM|am|pm|a\\.m\\.|p\\.m\\.)(?![A-Za-z])))";
const DATE_PATTERN = new RegExp([
  // Mon 20 Dec 2026 · 20 December · 3rd Jan, 2027
  `\\b(?:(${WEEKDAY})(,?\\s+))?(?<![:./-])(\\d{1,2})${ORDINAL}\\s+(${MONTH})(?:(,?\\s+)(\\d{4})\\b)?(,${TIME_AHEAD})?`,
  // Mon, Dec 20, 2026 · Dec 20
  `\\b(?:(${WEEKDAY})(,?\\s+))?(${MONTH})\\s+(\\d{1,2})${ORDINAL}\\b(?![:.,]?\\d)(?:(,?\\s+)(\\d{4})\\b)?(,${TIME_AHEAD})?`,
  // December 2026
  `\\b(${MONTH})\\s+(\\d{4})\\b`,
  // Mon 06:00 · Sat, 6 PM
  `\\b(${WEEKDAY})(,?\\s+)${TIME_AHEAD}`,
  // Monday (full weekday names are never anything else)
  `\\b(${WEEKDAY_LONG.join("|")})\\b`,
  // 6:30 PM · 6 PM · 10am
  `\\b(\\d{1,2}(?::\\d{2}){0,2})(\\s?)(AM|PM|am|pm|a\\.m\\.|p\\.m\\.)(?![A-Za-z])`,
].join("|"), "g");

const monthAr = (name: string) => MONTHS_AR[MONTH_INDEX.get(name.replace(/\.$/, "").toLowerCase()) ?? -1];
const weekdayAr = (name: string) => WEEKDAYS_AR[WEEKDAY_INDEX.get(name.replace(/\.$/, "").toLowerCase()) ?? -1];
const comma = (gap: string | undefined) => (gap ?? "").replace(",", "،");
const validDay = (day: string) => +day >= 1 && +day <= 31;
const weekdayPart = (weekday: string | undefined, gap: string | undefined) => (weekday ? `${weekdayAr(weekday)}${comma(gap)}` : "");

function convert(whole: string, ...g: (string | undefined)[]): string {
  // Day first: groups 0-6.
  if (g[2] !== undefined) {
    const [weekday, gap, day, month, yearGap, year, timeComma] = g;
    if (!validDay(day!)) return whole;
    return `${weekdayPart(weekday, gap)}${day} ${monthAr(month!)}${year ? `${yearGap!.includes(",") ? " " : yearGap}${year}` : ""}${timeComma ? "،" : ""}`;
  }
  // Month first: groups 7-13, shown day first as Arabic does.
  if (g[9] !== undefined) {
    const [weekday, gap, month, day, , year, timeComma] = g.slice(7);
    if (!validDay(day!)) return whole;
    return `${weekdayPart(weekday, gap)}${day} ${monthAr(month!)}${year ? ` ${year}` : ""}${timeComma ? "،" : ""}`;
  }
  if (g[14] !== undefined) return `${monthAr(g[14])} ${g[15]}`;
  if (g[16] !== undefined) return `${weekdayAr(g[16])}${comma(g[17])}`;
  if (g[18] !== undefined) return weekdayAr(g[18]) ?? whole;
  if (g[19] !== undefined) {
    if (+g[19].split(":")[0]! > 23) return whole;
    return `${g[19]} ${/^a/i.test(g[21]!) ? "ص" : "م"}`;
  }
  return whole;
}

const QUICK = new RegExp(`\\d|${WEEKDAY_LONG.join("|")}`);
const converted = new Map<string, string>();
/**
 * Text with any English dates and times in it turned into Arabic. Text without them
 * comes back unchanged (the same string). Results are cached, since the page shows
 * the same text again and again.
 */
export function arabicDates(text: string): string {
  if (!text || !QUICK.test(text) || !/[A-Za-z]/.test(text)) return text;
  let found = converted.get(text);
  if (found === undefined) {
    found = text.replace(DATE_PATTERN, (whole: string, ...rest: unknown[]) => convert(whole, ...(rest.slice(0, 22) as (string | undefined)[])));
    if (converted.size > 5000) converted.clear();
    converted.set(text, found);
  }
  return found;
}
