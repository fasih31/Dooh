import type { BriefObjective, StructuredBrief } from "./types";
import { builtInAreaArabic, searchable } from "../marketplace/place-names";

/**
 * Deterministic brief reader. It runs when no model key is configured, and it
 * is also used to check the numbers a model returns (a model never decides the
 * budget on its own: the parser's figure wins when the brief states one).
 */

const OBJECTIVE_WORDS: Array<[BriefObjective, RegExp]> = [
  ["store_visits", /\b(store|shop|outlet|branch|footfall|visit|walk[- ]?in)s?\b|زيار/i],
  ["launch", /\b(launch|opening|new (product|store|menu|model)|grand opening)\b|إطلاق|افتتاح/i],
  ["app_installs", /\b(app|download|install|sign[- ]?ups?)\b|تطبيق|تحميل/i],
  ["event", /\b(event|concert|festival|match|exhibition|expo|gitex)\b|فعالية|مهرجان/i],
  ["recruitment", /\b(hiring|recruit|careers?|jobs?)\b|توظيف|وظائف/i],
  ["awareness", /\b(awareness|brand|visibility|recall)\b|وعي|علامة/i],
];

const VENUE_WORDS: Array<[string, RegExp]> = [
  ["Retail", /\b(retail|mall|shopping|shoppers?|store)\b|مول|تسوق/i],
  ["Office", /\b(office|business|professionals?|corporate|b2b|executives?)\b|مكاتب|موظفين/i],
  ["Fitness", /\b(gym|fitness|sport|athletes?|runners?|wellness)\b|رياضة|نادي/i],
  ["Transit", /\b(metro|airport|transit|commuters?|travell?ers?|station)\b|مترو|مطار/i],
  ["Luxury", /\b(luxury|premium|affluent|high[- ]net|hnwi?)\b|فاخر/i],
  ["Hospitality", /\b(hotel|tourists?|visitors|dining|restaurant|hospitality)\b|فندق|سياح/i],
  ["Community", /\b(families|family|residents?|community|parents|moms?|mums?)\b|عائلات|سكان/i],
  ["Culture", /\b(art|culture|design|creative)\b|فن|ثقافة/i],
  ["Entertainment", /\b(cinema|movie|entertainment|gaming|gamers?)\b|سينما|ترفيه/i],
  ["Events", /\b(conference|exhibition|expo|trade show)\b|معرض|مؤتمر/i],
];

const ARABIC = /[؀-ۿ]/;

// Dates and clock times look like numbers; remove them before reading money.
const DATE_OR_TIME = /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/g;
// A bare number followed by one of these words is a count or a length of time, not money.
const NOT_MONEY_AFTER = /^\s*(?:%|percent|people|persons?|visitors?|screens?|sites?|locations?|days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|seconds?|secs?|sec\b|times?|plays?|spots?|impressions?|km|kms|metres?|meters?|inch(?:es)?|"|أيام|يوم|أسابيع|أسبوع|أشهر|شهر|سنة|شاشة|شاشات)/i;

/** Reads money in a brief. "20,000", "20000", "2000,00" (comma for decimals) and "20k AED" all work. */
export function parseBudgetAed(text: string): number | null {
  const normalized = text.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/(\d{3,}),(\d{1,2})(?![\d,])/g, "$1.$2").replace(/٬/g, "").replace(DATE_OR_TIME, " ");
  // Each suffix must end the token, so "2 months" is not read as "2m".
  const pattern = /(?:(?<![\p{L}])(aed|dhs?|dirhams?|درهم))?\s*(\d+(?:\.\d+)?)\s*(k|m|mn|thousand|million|ألف|الف|مليون)?(?![\p{L}\d])\s*(aed|dhs?|dirhams?|درهم)?(?![\p{L}])/giu;
  let best: number | null = null;
  for (const match of normalized.matchAll(pattern)) {
    const hasCurrency = Boolean(match[1] || match[4]);
    const unit = (match[3] ?? "").toLowerCase();
    let value = Number(match[2]);
    if (!Number.isFinite(value)) continue;
    const after = normalized.slice((match.index ?? 0) + match[0].length);
    if (!hasCurrency && !unit && NOT_MONEY_AFTER.test(after)) continue;
    // A bare four-digit year such as 2027 is not a budget.
    if (!hasCurrency && !unit && value >= 1900 && value <= 2100 && Number.isInteger(value)) continue;
    if (unit === "k" || unit === "thousand" || unit === "ألف" || unit === "الف") value *= 1_000;
    if (unit === "m" || unit === "mn" || unit === "million" || unit === "مليون") value *= 1_000_000;
    // Bare numbers below 500 are usually days, weeks or screen counts.
    if (!hasCurrency && !unit && value < 500) continue;
    if (value < 500 || value > 10_000_000) continue;
    if (best === null || hasCurrency) best = value;
  }
  return best;
}

export function parseFlightDays(text: string): number | null {
  const week = text.match(/(\d{1,2})\s*(weeks?|wks?|أسابيع|اسابيع|أسبوع)/i);
  if (week) return Math.min(365, Number(week[1]) * 7);
  const day = text.match(/(\d{1,3})\s*(days?|أيام|يوم)/i);
  if (day) return Math.min(365, Number(day[1]));
  const month = text.match(/(\d{1,2})\s*(months?|أشهر|شهر)/i);
  if (month) return Math.min(365, Number(month[1]) * 30);
  if (/\b(a|one) week\b/i.test(text)) return 7;
  if (/\b(a|one) month\b/i.test(text)) return 30;
  if (/\bweekend\b/i.test(text)) return 3;
  if (/ramadan|رمضان/i.test(text)) return 30;
  return null;
}

const WEEKDAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Today's calendar date in the UAE (UTC+4, no daylight saving), as a UTC-midnight Date. */
function uaeDate(now: Date): Date {
  const shifted = new Date(now.getTime() + 4 * 3_600_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

function addDays(date: Date, days: number): string {
  return new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export function parseStartDate(text: string, today = new Date()): string | null {
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const base = uaeDate(today);
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const named = text.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i);
  if (named) {
    const monthIndex = months.indexOf(named[2].slice(0, 3).toLowerCase());
    let year = base.getUTCFullYear();
    if (Date.UTC(year, monthIndex, Number(named[1])) < base.getTime()) year += 1;
    return new Date(Date.UTC(year, monthIndex, Number(named[1]))).toISOString().slice(0, 10);
  }
  if (/\btomorrow\b|غدا|بكرة/i.test(text)) return addDays(base, 1);
  if (/\b(?:from|starting|start)\s+today\b|اليوم/i.test(text)) return addDays(base, 0);
  if (/\bnext week\b|الأسبوع القادم/i.test(text)) return addDays(base, 7 - base.getUTCDay() || 7);
  const weekday = text.match(/\b(?:(next|this|on|from|starting)\s+)(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i);
  if (weekday) {
    const target = WEEKDAY_NAMES.indexOf(weekday[2].slice(0, 3).toLowerCase());
    let ahead = (target - base.getUTCDay() + 7) % 7;
    if (ahead === 0) ahead = 7;
    return addDays(base, ahead);
  }
  return null;
}

/** Keep only the parts of a phrase that describe people, not money, dates or durations. */
export function cleanAudience(raw: string): string {
  const noise = /\b(aed|dhs|dirhams?|budget|week|weeks|day|days|month|months|from|starting|next|tomorrow|today|launch|campaign)\b|\d/i;
  return raw.split(/,|;|\band\b(?=\s+(?:aed|\d))/i).map((part) => part.trim()).filter((part) => part.length >= 3 && !noise.test(part)).join(", ");
}

export function matchAreas(text: string, knownLocations: string[]): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  const arabicText = searchable(text);
  for (const location of knownLocations) {
    const name = location.toLowerCase();
    if (name.length >= 3 && lower.includes(name)) found.add(location);
    // An Arabic brief names the area in Arabic: "مرسى دبي" finds Dubai Marina.
    const arabic = builtInAreaArabic(location);
    if (arabic && arabicText.includes(searchable(arabic))) found.add(location);
  }
  const aliases: Array<[RegExp, string]> = [
    [/\bmarina\b|المارينا|مرسى دبي/i, "Dubai Marina"],
    [/\bdowntown\b|وسط المدينة/i, "Downtown Dubai"],
    [/\bbusiness bay\b|الخليج التجاري/i, "Business Bay"],
    [/\bjvc\b/i, "Jumeirah Village Circle"],
    [/\bdifc\b/i, "DIFC"],
    [/\bpalm\b|النخلة/i, "Palm Jumeirah"],
    [/\bairport\b|\bdxb\b|المطار/i, "Dubai Airport"],
    [/\bjbr\b/i, "JBR"],
    [/\bjlt\b/i, "JLT"],
  ];
  for (const [pattern, area] of aliases) {
    if (pattern.test(text) && knownLocations.some((location) => location.toLowerCase() === area.toLowerCase())) found.add(area);
  }
  return [...found];
}

export function parseBriefWithRules(text: string, knownLocations: string[], fallbackBudget?: number): StructuredBrief {
  const objective = OBJECTIVE_WORDS.find(([, pattern]) => pattern.test(text))?.[0] ?? "awareness";
  const venueTypes = VENUE_WORDS.filter(([, pattern]) => pattern.test(text)).map(([venue]) => venue);
  const budget = parseBudgetAed(text) ?? fallbackBudget ?? 0;
  const languages: Array<"en" | "ar"> = /arabic|عربي|ar\b/i.test(text) || ARABIC.test(text) ? ["en", "ar"] : ["en"];
  if (/bilingual|both languages|english and arabic|arabic and english/i.test(text) && !languages.includes("ar")) languages.push("ar");
  const orientation = /\bportrait\b|vertical/i.test(text) ? "portrait" : /\blandscape\b|horizontal/i.test(text) ? "landscape" : "any";
  const audienceMatch = text.match(/(?:target(?:ing)?|reach|audience[:\s])\s+([^.;\n]{4,80})/i) ?? text.match(/\bfor\s+([^.;\n]{4,80})/i);
  return {
    objective,
    objectiveText: text.trim().slice(0, 240),
    areas: matchAreas(text, knownLocations),
    venueTypes,
    audience: audienceMatch ? cleanAudience(audienceMatch[1]) : "",
    budgetAed: budget,
    flightDays: parseFlightDays(text) ?? 14,
    startDate: parseStartDate(text),
    languages,
    orientation,
    unresolved: budget ? [] : ["budget"],
    source: "rules",
  };
}
