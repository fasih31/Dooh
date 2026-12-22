import type { SessionClaims } from "../auth/session";
import { builtInAreaArabic, searchable } from "./place-names";
import { COUNTRIES, type Country } from "./countries";
import { marketMap } from "./commerce";
import { governmentReport } from "./insights";
import { listSubmissions } from "./submissions";
import { NEARBY, placesOf, type NearbyTag } from "./places";
import { spaceOf } from "./spaces";

/**
 * Answers questions about the platform's own data ("cheapest screens in
 * Riyadh", "how many screens near malls in Dubai", "how much is the
 * government's share this month") with exact figures read from the database.
 * Nothing is sent outside: no model, no outside service. It only reads what
 * the person could already see on their own pages.
 */

export type DataScreen = { id: string; name: string; area: string; nameAr?: string | null; areaAr?: string | null; currency: string; dailyPrice: number | null; dailyViews: number; cpm: number | null; freeSlots: number | null };
export type DataAnswer = { answer: string; screens: DataScreen[]; follow?: string };

const COUNTRY_WORDS: Array<[Country, RegExp]> = [
  ["AE", /\b(uae|emirates?|dubai|abu dhabi|sharjah|ajman|ras al khaimah|fujairah|umm al quwain)\b|الإمارات|دبي|أبوظبي|الشارقة/i],
  ["SA", /\b(saudi|ksa|riyadh|jeddah|dammam|khobar|makkah|mecca|madinah|medina)\b|السعودية|الرياض|جدة|الدمام/i],
  ["QA", /\b(qatar|doha|lusail)\b|قطر|الدوحة/i],
];

/** Cities by centre and radius, so "Dubai" also finds screens in Business Bay or JBR. */
const CITIES: Array<{ name: string; words: RegExp; lat: number; lng: number; km: number }> = [
  { name: "Dubai", words: /\bdubai\b|دبي/i, lat: 25.13, lng: 55.22, km: 26 },
  { name: "Abu Dhabi", words: /\babu dhabi\b|أبوظبي/i, lat: 24.45, lng: 54.45, km: 40 },
  { name: "Sharjah", words: /\bsharjah\b|الشارقة/i, lat: 25.33, lng: 55.42, km: 15 },
  { name: "Riyadh", words: /\briyadh\b|الرياض/i, lat: 24.75, lng: 46.68, km: 45 },
  { name: "Jeddah", words: /\bjeddah\b|جدة/i, lat: 21.55, lng: 39.17, km: 35 },
  { name: "the Eastern Province", words: /\b(dammam|khobar|eastern province|dhahran)\b|الدمام|الخبر/i, lat: 26.35, lng: 50.15, km: 40 },
  { name: "Doha", words: /\bdoha\b|الدوحة/i, lat: 25.29, lng: 51.53, km: 30 },
];

function kmBetween(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

type Intent = "cheapest" | "value" | "views" | "free" | "count" | "government" | "waiting" | null;

function intentOf(text: string): Intent {
  if (/waiting|to (review|approve)|pending|queue|تنتظر/i.test(text) && /\bads?\b|submissions?|إعلان/i.test(text)) return "waiting";
  if (/government('s)? (share|revenue|money)|share (for|to) the government|regulator('s)? share|how much .*(government|we|regulator)|revenue|حصة الحكومة|إيرادات/i.test(text)) return "government";
  if (/per (1,?000|thousand)|\bcpm\b|best value|value for money/i.test(text)) return "value";
  if (/cheap|lowest price|low cost|affordable|budget screens?|أرخص/i.test(text)) return "cheapest";
  if (/most (views|people|seen|visible)|busiest|biggest audience|popular|highest (views|traffic)|most viewed|الأكثر/i.test(text)) return "views";
  if (/\b(free|available|open slots?|not booked)\b|متاح/i.test(text)) return "free";
  if (/how many|number of|count|كم عدد/i.test(text)) return "count";
  return null;
}

const money = (amount: number, currency: string) => `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
const views = (count: number) => count >= 1000 ? `${Math.round(count / 100) / 10}k` : String(Math.round(count));

/** Words in the question that name a place we actually have screens in, longest first. */
function areasNamed(text: string, areas: string[]): string[] {
  const lower = ` ${text.toLowerCase()} `;
  const terms = new Set<string>();
  for (const area of areas) {
    const full = area.toLowerCase();
    if (lower.includes(full)) terms.add(full);
    // A question in Arabic names the area in Arabic: "مرسى دبي" is Dubai Marina.
    const arabic = builtInAreaArabic(area);
    if (arabic && searchable(text).includes(searchable(arabic))) terms.add(full);
    for (const part of full.split(/[^\p{L}\p{N}]+/u)) if (part.length >= 4 && lower.includes(` ${part}`)) terms.add(part);
  }
  return [...terms].sort((a, b) => b.length - a.length);
}

export async function dataAnswer(session: SessionClaims, question: string): Promise<DataAnswer | null> {
  const space = spaceOf(session);
  const text = question.normalize("NFKC");
  const intent = intentOf(text);

  if (intent === "government" && (space === "government" || space === "team")) {
    const report = await governmentReport(session, { days: 30 });
    const rows = report.revenue ?? [];
    if (!rows.length) return { answer: "No bookings were paid in the last 30 days, so no government share is due yet.", screens: [] };
    const lines = rows.map((row) => `${row.countryName}: ${row.bookingsPaid} paid ${row.bookingsPaid === 1 ? "booking" : "bookings"}, ${money(row.screenTimeAed, row.currency)} of screen time. The government's share is ${money(row.governmentAed, row.currency)} (${row.governmentPercent}% of the platform fees) plus ${money(row.vatAed, row.currency)} VAT.`);
    return { answer: `In the last 30 days: ${lines.join(" ")}`, screens: [] };
  }

  if (intent === "waiting" && (space === "government" || space === "team")) {
    const waiting = await listSubmissions(session, ["waiting"]);
    if (!waiting.length) return { answer: "No ads are waiting for review right now.", screens: [], follow: "queue" };
    const oldest = [...waiting].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0]!;
    const names = waiting.slice(0, 3).map((row, index) => `\n${index + 1}. ${row.data.title}, from ${row.data.submittedBy.organization}, for ${row.data.screens.length} screen${row.data.screens.length === 1 ? "" : "s"}.`).join("");
    return { answer: `${waiting.length} ad${waiting.length === 1 ? " is" : "s are"} waiting for review. The oldest came in on ${oldest.createdAt.slice(0, 10)}.${names}`, screens: [], follow: "queue" };
  }

  const asksAboutScreens = /\b(screens?|sites?|billboards?|displays?|locations?|places?|where)\b|شاش|مواقع/i.test(text);
  const singular = text.replace(/(\p{L}{3,})s\b/gu, "$1");
  const places: NearbyTag[] = NEARBY.filter((place) => place.words.test(text) || place.words.test(singular)).map((place) => place.id);
  if (!intent && !(asksAboutScreens && places.length)) return null;
  if (!asksAboutScreens && intent !== "count" && !places.length) return null;

  const { screens: all } = await marketMap(session);
  let rows = space === "owners" ? all.filter((screen) => screen.mine) : all;
  rows = rows.filter((screen) => screen.dailyAed != null && !screen.paused);
  const city = CITIES.find((item) => item.words.test(text));
  const named = city ? [] : areasNamed(text, rows.map((screen) => screen.area));
  const countries = COUNTRY_WORDS.filter(([, words]) => words.test(text)).map(([country]) => country);
  let where = "";
  if (city) {
    const others = CITIES.filter((item) => item !== city);
    rows = rows.filter((screen) => kmBetween(city.lat, city.lng, screen.latitude, screen.longitude) <= city.km && !others.some((item) => item.words.test(screen.area)));
    where = ` in ${city.name}`;
  } else if (named.length) {
    rows = rows.filter((screen) => named.some((term) => screen.area.toLowerCase().includes(term)));
    where = ` in ${named[0]!.replace(/\b\w/g, (c) => c.toUpperCase())}`;
  } else if (countries.length) {
    rows = rows.filter((screen) => countries.includes(screen.country as Country));
    where = ` in ${countries.map((country) => COUNTRIES[country].name).join(" and ")}`;
  }
  if (places.length) {
    rows = rows.filter((screen) => { const found = placesOf(screen); return places.some((place) => found.has(place)); });
    where += ` near ${places.map((place) => NEARBY.find((item) => item.id === place)!.label.toLowerCase()).join(" or ")}`;
  }
  if (intent === "free") rows = rows.filter((screen) => (screen.freeSlots ?? 0) > 0);

  const mine = space === "owners" ? "of your " : "";
  if (!rows.length) return { answer: `I found no ${space === "owners" ? "screens of yours" : "screens"}${where} on the platform right now. Try a wider area.`, screens: [] };

  const sorted = [...rows];
  if (intent === "cheapest") sorted.sort((a, b) => (a.dailyAed ?? 0) - (b.dailyAed ?? 0));
  else if (intent === "value") sorted.sort((a, b) => (a.cpmAed ?? Infinity) - (b.cpmAed ?? Infinity));
  else sorted.sort((a, b) => b.dailyViews - a.dailyViews);

  const top = sorted.slice(0, 3).map((screen) => ({
    id: screen.id, name: screen.name, area: screen.area, nameAr: screen.nameAr, areaAr: screen.areaAr, currency: screen.currency,
    dailyPrice: screen.dailyAed, dailyViews: screen.dailyViews, cpm: screen.cpmAed, freeSlots: screen.freeSlots,
  }));
  const describe = (screen: DataScreen) => `${screen.name} (${screen.area}), ${money(screen.dailyPrice ?? 0, screen.currency)} a day for about ${views(screen.dailyViews)} estimated views${screen.cpm != null && intent === "value" ? `, ${money(screen.cpm, screen.currency)} per 1,000 estimated views` : ""}`;
  const count = `${rows.length} ${mine}screen${rows.length === 1 ? "" : "s"}${where}`;
  const lead =
    intent === "count" ? `There ${rows.length === 1 ? "is" : "are"} ${count} on the platform.`
      : rows.length === 1 ? (intent === "free" ? `${count} has free slots tomorrow:` : `I found ${count}:`)
      : intent === "cheapest" ? `Of ${count}, the lowest prices are:`
        : intent === "value" ? `Of ${count}, the best value per 1,000 estimated views is:`
          : intent === "free" ? `${count} have free slots tomorrow. The most seen, by estimate:`
            : `Of ${count}, the most seen by estimate are:`;
  const list = top.map((screen, index) => `\n${index + 1}. ${describe(screen)}.`).join("");
  return { answer: intent === "count" ? `${lead} The most seen, by estimate:${list}` : `${lead}${list}`, screens: top };
}
