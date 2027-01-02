import type { SessionClaims } from "../auth/session";
import { plainText } from "../ai/plain-text";
import { permitStatus, uaeToday } from "../governance/service";
import { governanceStore } from "../governance/store";
import { cityOfScreen, placesIn } from "./city-match";
import { COUNTRIES, countryOr, type Country } from "./countries";
import { citiesIn } from "./country-registry";
import { adminOverview, listBookings, listInvoices, marketMap, ownerEarnings, paymentReady, quoteBooking } from "./commerce";
import { profileFor } from "./footfall";
import { brandResults, governmentReport, screenHealth } from "./insights";
import { NEARBY, placesOf, type NearbyTag } from "./places";
import { builtInAreaArabic } from "./place-names";
import { reviewerToday } from "./reviewer-today";
import { spaceOf, type Space } from "./spaces";
import { listSubmissions } from "./submissions";

/**
 * Answers questions about the person's own account and the screens they can
 * see ("which of my ads are playing", "what does Dubai Marina cost for a
 * week", "how much did I earn this month"), in English and Arabic, with exact
 * figures read from the database. Nothing is sent outside: no model, no
 * outside service. Every figure comes from the same functions as the person's
 * own pages, so an answer never shows more than those pages do.
 */

export type DataScreen = { id: string; name: string; area: string; nameAr?: string | null; areaAr?: string | null; currency: string; dailyPrice: number | null; dailyViews: number; cpm: number | null; freeSlots: number | null };
/** follow: the button that opens the page where the answer can be checked or acted on. "" means no button fits. */
export type DataAnswer = { answer: string; screens: DataScreen[]; follow?: string };
type Lang = "en" | "ar";
type Asked = { session: SessionClaims; space: Space; text: string; lang: Lang; say: (en: string, ar: string) => string };
type Topic = { spaces: Space[]; when: (text: string) => boolean; answer: (asked: Asked) => Promise<DataAnswer | null> };

export const isArabicText = (text: string) => /[\u0600-\u06FF]/.test(text);

// ------------------------------------------------------------------ writing figures in both languages

const CURRENCY_AR: Record<string, string> = { AED: "درهم", SAR: "ريال سعودي", QAR: "ريال قطري" };
const figure = (amount: number) => (Number.isInteger(Math.round(amount * 100) / 100) ? Math.round(amount).toLocaleString("en-US") : amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const money = (amount: number, currency: string, lang: Lang) => (lang === "ar" ? `${figure(amount)} ${CURRENCY_AR[currency] ?? currency}` : `${currency} ${figure(amount)}`);
const people = (count: number) => Math.round(count).toLocaleString("en-US");
const day = (iso: string, lang: Lang) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString(lang === "ar" ? "ar-AE-u-nu-latn-ca-gregory" : "en-GB", { day: "numeric", month: "long", timeZone: "Asia/Dubai" });
const clock = (hour: number, lang: Lang) => { const h = hour % 24; return `${h % 12 || 12} ${lang === "ar" ? (h < 12 ? "صباحاً" : "مساءً") : h < 12 ? "AM" : "PM"}`; };
const list = (rows: string[]) => rows.map((row) => `\n• ${row}`).join("");
const more = (total: number, shown: number, say: Asked["say"]) => (total > shown ? say(`\nand ${total - shown} more.`, `\nو${total - shown} غيرها.`) : "");
type Named = { name: string; area: string; nameAr?: string | null; areaAr?: string | null };
const nameOf = (screen: Named, lang: Lang) => (lang === "ar" && screen.nameAr) || screen.name;
const areaOf = (screen: Named, lang: Lang) => (lang === "ar" && (screen.areaAr || builtInAreaArabic(screen.area))) || screen.area;
const plain = (answer: string, follow?: string): DataAnswer => ({ answer, screens: [], ...(follow === undefined ? {} : { follow }) });

/** Today, this week or this month in the question; null when it names none. */
function spanOf(text: string): { from: string; en: string; ar: string } | null {
  const today = uaeToday();
  const back = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  if (/\btoday\b|اليوم/.test(text)) return { from: today, en: "today", ar: "اليوم" };
  if (/\bweek(ly)?\b|اسبوع/.test(text)) return { from: back(6), en: "in the last 7 days", ar: "في آخر 7 أيام" };
  if (/\bmonth(ly)?\b|شهر/.test(text)) return { from: `${today.slice(0, 7)}-01`, en: "this month", ar: "هذا الشهر" };
  return null;
}
const inSpan = (iso: string | undefined, from: string) => Boolean(iso) && uaeToday(new Date(iso!)) >= from;

// ------------------------------------------------------------------ brands

const MY_ADS = /\b(my|our) (\w+ )?(ads?|campaigns?|adverts?)\b|اعلاناتي|اعلاني|حملاتي|حملتي|اعلاناتنا/;

const AD_STATES: Record<string, [string, string]> = {
  running: ["playing now", "يُعرض الآن"], scheduled: ["approved, starts later", "تمت الموافقة ويبدأ لاحقاً"], unpaid: ["approved, starts once the bill is paid", "تمت الموافقة ويبدأ بعد دفع الفاتورة"],
  waiting: ["waiting for the reviewer", "بانتظار المراجعة"], changes: ["the reviewer asked for changes", "طلب المراجع تعديلات"], signoff: ["waiting for your company's sign-off", "بانتظار موافقة شركتك"],
  refused: ["refused", "مرفوض"], pulled: ["taken off the screens", "أُزيل من الشاشات"], finished: ["finished", "انتهى"], cancelled: ["cancelled", "ملغى"],
};

async function myAds(session: SessionClaims) {
  const [results, sent] = await Promise.all([brandResults(session, { days: 30 }), listSubmissions(session)]);
  const open = sent.filter((row) => ["waiting", "changes", "signoff", "refused"].includes(row.status)).map((row) => ({ title: row.data.title, state: row.status as string, from: row.data.validFrom, to: row.data.validTo, plays: 0, note: row.data.decision?.note ?? "", at: row.updatedAt, moment: false }));
  const approved = results.ads.map((ad) => ({ title: ad.title, state: ad.awaitingPayment ? "unpaid" : ad.state, from: ad.validFrom, to: ad.validTo, plays: ad.plays, note: ad.pullReason ?? "", at: ad.validFrom, moment: Boolean(ad.waitingForMoment) }));
  return [...approved, ...open];
}

async function adStatus({ session, lang, say, text }: Asked): Promise<DataAnswer> {
  const ads = await myAds(session);
  if (!ads.length) return plain(say("You haven't sent any ads yet. Book screens, add your ad, and it plays once it's approved and paid.", "لم ترسل أي إعلان بعد. احجز الشاشات وأضف إعلانك، ويُعرض بعد الموافقة عليه ودفع فاتورته."), "send");
  const playing = ads.filter((ad) => ad.state === "running");
  const whyNot = /\b(not|isn'?t|aren'?t|why)\b|لماذا|لم |لا /.test(text);
  const rest = ads.filter((ad) => !["running", "finished", "cancelled"].includes(ad.state));
  const silent = playing.filter((ad) => !ad.plays && !ad.moment);
  const lead = playing.length
    ? say(`${playing.length} of your ads ${playing.length === 1 ? "is" : "are"} on screens now.`, `إعلاناتك المعروضة الآن: ${playing.length}.`)
    : say("None of your ads is playing right now.", "لا يُعرض أي من إعلاناتك الآن.");
  const line = (ad: (typeof ads)[number]) => {
    const [en, ar] = AD_STATES[ad.state] ?? [ad.state, ad.state];
    const extra = ad.state === "running"
      ? ad.moment ? say("waiting for its moment", "بانتظار لحظته") : ad.plays ? say(`${ad.plays.toLocaleString("en-US")} plays in 30 days, until ${day(ad.to, "en")}`, `${ad.plays.toLocaleString("en-US")} عرضاً خلال 30 يوماً، حتى ${day(ad.to, "ar")}`) : say(`no plays recorded yet, until ${day(ad.to, "en")}`, `لا توجد عروض مسجلة بعد، حتى ${day(ad.to, "ar")}`)
      : ad.state === "scheduled" || ad.state === "unpaid" ? say(`booked from ${day(ad.from, "en")}`, `محجوز من ${day(ad.from, "ar")}`) : ad.note;
    return `${ad.title}: ${say(en, ar)}${extra ? `${say(", ", "، ")}${extra}` : ""}`;
  };
  const shown = [...playing, ...rest].slice(0, 6);
  const next = ads.some((ad) => ad.state === "unpaid") ? say("\nPay the bill and the approved ad starts on its dates.", "\nادفع الفاتورة ليبدأ الإعلان الموافق عليه في موعده.")
    : whyNot && silent.length ? say("\nAn ad with no plays usually means its screens are offline or it has just started. If it stays that way, send us a message from Help.", "\nعدم وجود عروض يعني غالباً أن الشاشات غير متصلة أو أن الإعلان بدأ للتو. إذا استمر ذلك فراسلنا من صفحة المساعدة.") : "";
  return plain(`${lead}${list(shown.map(line))}${more(playing.length + rest.length, shown.length, say)}${next}`, ads.some((ad) => ad.state === "unpaid") ? "billing" : "campaigns");
}

async function whyRefused({ session, lang, say }: Asked): Promise<DataAnswer> {
  const sent = (await listSubmissions(session, ["refused", "changes"])).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!sent.length) return plain(say("None of your ads is refused or waiting for changes.", "لا يوجد لديك إعلان مرفوض أو بانتظار تعديلات."), "campaigns");
  const rows = sent.slice(0, 3).map((row) => {
    const note = row.status === "changes" ? row.data.changesAsked?.note ?? "" : row.data.decision?.note ?? "";
    const state = row.status === "refused" ? say("refused", "مرفوض") : say("changes asked for", "مطلوب تعديله");
    return `${row.data.title} (${state}, ${day(row.updatedAt, lang)}): ${note || say("the reviewer left no note.", "لم يترك المراجع ملاحظة.")}`;
  });
  return plain(`${say("This is what the reviewer wrote:", "هذا ما كتبه المراجع:")}${list(rows)}${more(sent.length, rows.length, say)}${say("\nFix that part and send it again. You pay nothing for an ad that is refused.", "\nأصلح ذلك ثم أرسل الإعلان من جديد. لا تدفع شيئاً عن إعلان مرفوض.")}`, "campaigns");
}

async function bills({ session, lang, say }: Asked): Promise<DataAnswer> {
  const invoices = await listInvoices(session);
  const due = invoices.filter((row) => row.status === "due").sort((a, b) => a.data.dueOn.localeCompare(b.data.dueOn));
  if (!due.length) return plain(say("You have no bills to pay. A bill appears in Bills when an ad is approved, and the ad plays once it's paid.", "لا توجد فواتير عليك. تظهر الفاتورة في صفحة الفواتير عند الموافقة على الإعلان، ويُعرض الإعلان بعد دفعها."), "billing");
  const rows = due.slice(0, 4).map((row) => `${row.data.title}: ${money(row.data.totalAed, row.data.currency ?? "AED", lang)}${say(", due ", "، تستحق ")}${day(row.data.dueOn, lang)}${row.overdue ? say(" (overdue)", " (متأخرة)") : ""}`);
  const how = paymentReady() ? say("\nOpen Bills and press Pay under the amount. The ad starts on its dates once it's paid.", "\nافتح الفواتير واضغط ادفع تحت المبلغ. يبدأ الإعلان في موعده بعد الدفع.")
    : say("\nPay by bank transfer with the bill number as the reference. Open Bills to see the number and how to pay.", "\nادفع بتحويل بنكي واكتب رقم الفاتورة كمرجع. افتح الفواتير لترى الرقم وطريقة الدفع.");
  return plain(`${say(`You have ${due.length} ${due.length === 1 ? "bill" : "bills"} to pay.`, `الفواتير المطلوب دفعها: ${due.length}.`)}${list(rows)}${more(due.length, rows.length, say)}${how}`, "billing");
}

async function cancelOrRefund({ session, say }: Asked): Promise<DataAnswer> {
  const invoices = await listInvoices(session);
  const due = invoices.filter((row) => row.status === "due").length, paid = invoices.filter((row) => row.status === "paid").length;
  const mine = say(due || paid ? `Your bookings with a bill: ${due} not paid yet, ${paid} paid.` : "You have no bookings with a bill right now.", due || paid ? `لديك حجوزات غير مدفوعة: ${due}، ومدفوعة: ${paid}.` : "لا توجد لديك حجوزات بفاتورة حالياً.");
  return plain(`${mine}${list([
    say("Not paid yet: open the ad in Your ads and press Cancel this ad. It costs nothing.", "لم تُدفع بعد: افتح الإعلان في إعلاناتك واضغط «ألغِ هذا الإعلان». لا يكلفك ذلك شيئاً."),
    say("Paid and not started: ask for a refund in Bills and get everything back.", "مدفوعة ولم تبدأ: اطلب الاسترداد من الفواتير وتستعيد المبلغ كاملاً."),
    say("Already playing: you get back the whole days that are left.", "تُعرض الآن: تستعيد قيمة الأيام الكاملة المتبقية."),
  ])}\n${say("The ORKIVA team checks each refund and sends the money back the way you paid.", "يراجع فريق ORKIVA كل طلب استرداد ويعيد المبلغ بالطريقة التي دفعت بها.")}`, "billing");
}

async function results({ session, lang, say, text }: Asked): Promise<DataAnswer> {
  const span = /\btoday\b|اليوم/.test(text) ? 1 : /\bmonth|شهر|30/.test(text) ? 30 : 7;
  const found = await brandResults(session, { days: span });
  if (!found.ads.length) return plain(say("You have no approved ads yet, so there are no results. They appear once an ad has played.", "لا توجد لديك إعلانات موافق عليها بعد، لذلك لا توجد نتائج. تظهر بعد عرض أول إعلان."), "send");
  const when = span === 1 ? say("in the last day", "في آخر يوم") : say(`in the last ${span} days`, `في آخر ${span} يوماً`).replace("7 يوماً", "7 أيام");
  const top = found.ads.filter((ad) => ad.plays).slice(0, 3).map((ad) => `${ad.title}: ${say(`${ad.plays.toLocaleString("en-US")} plays`, `${ad.plays.toLocaleString("en-US")} عرضاً`)}${ad.topScreens[0] ? say(`, most on ${ad.topScreens[0].name}`, `، أكثرها على ${ad.topScreens[0].nameAr ?? ad.topScreens[0].name}`) : ""}`);
  return plain(`${found.totals.plays ? say(`Your ads played ${found.totals.plays.toLocaleString("en-US")} times ${when}, for about ${people(found.totals.views)} estimated views.`, `عُرضت إعلاناتك ${found.totals.plays.toLocaleString("en-US")} مرة ${when}، بنحو ${people(found.totals.views)} مشاهدة تقديرية.`) : say(`Your ads have no recorded plays ${when}.`, `لا توجد عروض مسجلة لإعلاناتك ${when}.`)}${list(top)}`, "results");
}

const MEALS: Array<[RegExp, string, string]> = [
  [/breakfast|coffee|cafe|قهوه|مقهي|فطور/, "For coffee and breakfast, try 7 to 10 AM.", "للقهوة والفطور جرّب من 7 إلى 10 صباحاً."],
  [/restaurant|food|lunch|dinner|burger|pizza|مطعم|طعام|غداء|عشاء/, "For a restaurant, try the hours before meals: 11 AM to 2 PM and 5 to 9 PM.", "للمطاعم جرّب الساعات التي تسبق الوجبات: من 11 صباحاً إلى 2 مساءً ومن 5 إلى 9 مساءً."],
  [/school|kids|toy|مدرس|اطفال|العاب/, "For families, try after school, 2 to 5 PM, and weekends.", "للعائلات جرّب ما بعد المدرسة، من 2 إلى 5 مساءً، وعطلة نهاية الأسبوع."],
  [/gym|fitness|نادي|رياض/, "For a gym, try 6 to 9 AM and 5 to 8 PM.", "للنوادي الرياضية جرّب من 6 إلى 9 صباحاً ومن 5 إلى 8 مساءً."],
];

async function bestTime(asked: Asked): Promise<DataAnswer | null> {
  const { session, lang, say, text } = asked;
  const { rows, where } = narrow((await marketMap(session)).screens, asked);
  if (!rows.length) return null;
  const busy = Array.from({ length: 24 }, (_, hour) => rows.reduce((sum, screen) => sum + profileFor(screen).weekday[hour]! * screen.dailyViews, 0));
  let best = 0;
  for (let hour = 0; hour <= 20; hour += 1) if (busy.slice(hour, hour + 4).reduce((a, b) => a + b, 0) > busy.slice(best, best + 4).reduce((a, b) => a + b, 0)) best = hour;
  const fit = MEALS.find(([words]) => words.test(text));
  return plain(`${say(`On the ${rows.length} screens you can book${where}, the busiest weekday hours are about ${clock(best, lang)} to ${clock(best + 4, lang)}.`, `في الشاشات المتاحة للحجز${where} (عددها ${rows.length})، أكثر ساعات أيام الأسبوع ازدحاماً نحو ${clock(best, lang)} إلى ${clock(best + 4, lang)}.`)}${fit ? `\n${say(fit[1], fit[2])}` : ""}\n${say("These are estimates from the kind of place each screen is in. You can set daily hours when you book, and you pay less for a shorter day.", "هذه تقديرات حسب نوع موقع كل شاشة. يمكنك تحديد ساعات العرض اليومية عند الحجز، وتدفع أقل ليوم أقصر.")}`, "send");
}

// ------------------------------------------------------------------ screens anyone in a space can look up

type MapScreen = Awaited<ReturnType<typeof marketMap>>["screens"][number];

const COUNTRY_WORDS: Array<[Country, RegExp]> = [
  ["AE", /\b(uae|emirates?)\b|الامارات/], ["SA", /\b(saudi|ksa)\b|السعوديه/], ["QA", /\bqatar\b|قطر/],
];
const PLACE_EN: Record<NearbyTag, string> = {
  school: "schools", university: "universities", kids: "family fun", mall: "shopping malls", cinema: "cinemas and gaming", gym: "gyms and sports clubs", metro: "metro and bus stops", airport: "airports",
  office: "office towers", hotel: "hotels", beach: "beaches and parks", hospital: "hospitals and clinics", dining: "restaurants and cafés", homes: "homes", road: "main roads",
};
const PLACE_AR: Record<NearbyTag, string> = {
  school: "المدارس", university: "الجامعات", kids: "أماكن الأطفال", mall: "المولات", cinema: "دور السينما", gym: "النوادي الرياضية", metro: "محطات المترو والحافلات", airport: "المطارات",
  office: "أبراج المكاتب", hotel: "الفنادق", beach: "الشواطئ والحدائق", hospital: "المستشفيات", dining: "المطاعم والمقاهي", homes: "الأحياء السكنية", road: "الطرق الرئيسية",
};
const PLACE_WORDS_AR: Array<[NearbyTag, RegExp]> = [
  ["school", /مدرس|مدارس/], ["university", /جامع[هات]/], ["kids", /اطفال|العاب/], ["mall", /مول|مركز تسوق|مراكز التسوق/], ["cinema", /سينما/], ["gym", /نادي|نوادي|رياضيه/], ["metro", /مترو|حافل/],
  ["airport", /مطار/], ["office", /مكاتب/], ["hotel", /فندق|فنادق/], ["beach", /شاطي|شواطي|حديقه|حدايق|كورنيش/], ["hospital", /مستشف|عياد/], ["dining", /مطعم|مطاعم|مقهي|مقاهي/], ["homes", /سكن|فلل/], ["road", /طريق|طرق|شارع/],
];

/** The screens a question is about: the city, area, country and kind of place it names. */
function narrow(all: MapScreen[], { text, lang, space }: Pick<Asked, "text" | "lang" | "space">) {
  let rows = all.filter((screen) => screen.dailyAed != null && !screen.paused && (space !== "owners" || screen.mine));
  const named = placesIn(text);
  // An area on the map that isn't on ORKIVA's list of areas still counts when the question names it in full.
  const areas = new Set([...named.areas.map(plainText), ...rows.flatMap((screen) => [screen.area, screen.areaAr ?? "", builtInAreaArabic(screen.area) ?? ""]).map(plainText).filter((area) => area.length >= 4 && text.includes(area)), ...partNames(text, rows)]);
  const inArea = areas.size ? rows.filter((screen) => [screen.area, screen.areaAr ?? "", builtInAreaArabic(screen.area) ?? ""].map(plainText).some((area) => area && [...areas].some((wanted) => area.includes(wanted)))) : [];
  const countries = COUNTRY_WORDS.filter(([, words]) => words.test(text)).map(([country]) => country);
  let where = "";
  let asked = false;
  if (areas.size && (inArea.length || !named.cities.length)) {
    rows = inArea; asked = true;
    const first = inArea[0];
    where = first ? (lang === "ar" ? ` في ${areaOf(first, "ar")}` : ` in ${first.area}`) : "";
  } else if (named.cities.length) {
    const ids = new Set(named.cities.map((city) => city.id));
    rows = rows.filter((screen) => ids.has(cityOfScreen(screen) ?? "")); asked = true;
    const names = named.cities.map((city) => (lang === "ar" ? citiesIn(city.country, true).find((item) => item.id === city.id)?.nameAr ?? city.name : city.name));
    where = lang === "ar" ? ` في ${names.join(" و")}` : ` in ${names.join(" and ")}`;
  } else if (countries.length) {
    rows = rows.filter((screen) => countries.includes(screen.country)); asked = true;
    where = lang === "ar" ? ` في ${countries.map((country) => ({ AE: "الإمارات", SA: "السعودية", QA: "قطر" } as Record<string, string>)[country] ?? country).join(" و")}` : ` in ${countries.map((country) => COUNTRIES[country].name).join(" and ")}`;
  }
  const single = text.replace(/(\p{L}{3,})s\b/gu, "$1");
  // "Near X" is asked for; a street or mall that is part of an area's own name isn't.
  const places: NearbyTag[] = lang === "ar" ? PLACE_WORDS_AR.filter(([, words]) => words.test(text)).map(([id]) => id)
    : /\b(near|next to|around|close to|beside|by|at|in|inside|for)\b/.test(text) ? NEARBY.filter((place) => place.id !== "road" || /\b(roads?|highways?|motorways?)\b/.test(text)).filter((place) => place.words.test(stripAreas(text, areas)) || place.words.test(stripAreas(single, areas))).map((place) => place.id) : [];
  const near = /\b(near|next to|around|close to|beside)\b|قرب|قريب|بجانب|بجوار|عند/.test(text);
  // "Near schools for my toy shop" asks for schools; the shop is what they sell.
  const wanted = near && places.length > 1 ? firstNear(text, places) : places;
  if (wanted.length && (near || /\b(screens?|billboards?|displays?)\b|شاش/.test(text))) {
    const close = rows.filter((screen) => { const found = placesOf(screen); return wanted.some((place) => found.has(place)); });
    if (close.length || near) {
      rows = close; asked = true;
      where += lang === "ar" ? ` قرب ${wanted.map((place) => PLACE_AR[place]).join(" أو ")}` : ` near ${wanted.map((place) => PLACE_EN[place]).join(" or ")}`;
    }
  }
  return { rows, where, asked };
}

/** Names people use for an area that aren't how it is written on a screen. */
const ALSO_CALLED: Array<[RegExp, string]> = [[/دبي مارينا|المارينا|مارينا/, "marina"], [/الداون ?تاون|داون ?تاون|وسط البلد/, "downtown"], [/\bjbr\b|جي بي ار/, "jbr"], [/بزنس باي|الخليج التجاري/, "business bay"]];
const EVERYDAY_PARTS = new Set(["street", "north", "south", "central", "centre", "center", "airport", "business", "waterfront", "financial", "district", "tower", "towers", "metro", "station", "beach", "island"]);

/** The telling part of an area's name: "Marina" in a question finds "Dubai Marina". A city's own name isn't one. */
function partNames(text: string, rows: MapScreen[]): string[] {
  const cities = new Set(rows.flatMap((screen) => citiesIn(screen.country, true)).flatMap((city) => plainText(city.nameEn).split(" ")));
  const parts = new Set(rows.flatMap((screen) => plainText(screen.area).split(/[^\p{L}\p{N}]+/u)).filter((part) => part.length >= 5 && !cities.has(part) && !EVERYDAY_PARTS.has(part)));
  const known = ALSO_CALLED.filter(([words, name]) => words.test(text) && rows.some((screen) => plainText(screen.area).includes(name))).map(([, name]) => name);
  return [...known, ...text.split(/[^\p{L}\p{N}]+/u).filter((word) => parts.has(word))];
}

const stripAreas = (text: string, areas: Set<string>) => [...areas].reduce((left, area) => left.split(area).join(" "), text);
function firstNear(text: string, places: NearbyTag[]): NearbyTag[] {
  const after = text.split(/\b(?:near|next to|around|close to|beside)\b|قرب|قريبه? من|بجانب|بجوار|عند/)[1]?.split(/\b(?:for|under|below|with)\b|لمحل|لمتجر|باقل/)[0] ?? "";
  const single = after.replace(/(\p{L}{3,})s\b/gu, "$1");
  const hit = places.filter((id) => NEARBY.find((place) => place.id === id)!.words.test(single) || PLACE_WORDS_AR.find(([tag]) => tag === id)?.[1].test(after));
  return hit.length ? hit : places;
}

/** "under 5000 aed", "less than 300", "بأقل من 500": the most a day, or the whole budget. */
function ceilingOf(text: string): number | null {
  const found = text.match(/(?:under|below|less than|up to|max(?:imum)?|within|budget of|اقل من|باقل من|حتي|ميزانيه)\s*(?:aed|sar|qar|dhs)?\s*([\d,.]+)\s*(k|الف)?/);
  if (!found) return null;
  const value = Number(found[1]!.replace(/,/g, "")) * (found[2] ? 1000 : 1);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function daysOf(text: string): number | null {
  const number = text.match(/(\d+)\s*(day|week|month|يوم|ايام|اسبوع|اسابيع|شهر|اشهر)/);
  const unit = (word: string) => (/week|اسب/.test(word) ? 7 : /month|شهر/.test(word) ? 30 : 1);
  if (number) return Math.min(365, Number(number[1]) * unit(number[2]!));
  if (/\b(two|a couple of) weeks\b|اسبوعين/.test(text)) return 14;
  if (/\b(a|one|per|for the|each) week\b|\bweekly\b|اسبوع/.test(text)) return 7;
  if (/\b(a|one|per|each) month\b|\bmonthly\b|شهر/.test(text)) return 30;
  if (/\b(a|one|per|each) day\b|\bdaily\b|يوميا|في اليوم|ليوم/.test(text)) return 1;
  return null;
}

const forData = (screen: MapScreen): DataScreen => ({
  id: screen.id, name: screen.name, area: screen.area, nameAr: screen.nameAr, areaAr: screen.areaAr, currency: screen.currency,
  dailyPrice: screen.dailyAed, dailyViews: screen.dailyViews, cpm: screen.cpmAed, freeSlots: screen.freeSlots,
});
const nothing = ({ space, say }: Asked, where: string): DataAnswer => plain(say(
  `I found no ${space === "owners" ? "screens of yours" : "screens"}${where} on the platform right now. Try a wider area.`,
  `لا توجد ${space === "owners" ? "شاشات لك" : "شاشات"}${where} على المنصة الآن. جرّب منطقة أوسع.`), space === "owners" ? "listings" : "map");

const COST = /how much|\bcosts?\b|\bprices?\b|\brates?\b|\bpricing\b|\bcharge\b|كم (تكلف|يكلف|سعر|كلفه)|تكلف|سعر|اسعار|بكم/;

async function priceOfArea(asked: Asked): Promise<DataAnswer | null> {
  const { session, lang, say, text } = asked;
  const { rows, where, asked: placed } = narrow((await marketMap(session)).screens, asked);
  if (!rows.length) return placed ? nothing(asked, where) : null;
  const byCurrency = new Map<string, MapScreen[]>();
  for (const screen of rows) byCurrency.set(screen.currency, [...(byCurrency.get(screen.currency) ?? []), screen]);
  const days = daysOf(text);
  const parts: string[] = [];
  for (const [currency, own] of byCurrency) {
    const sorted = [...own].sort((a, b) => a.dailyAed! - b.dailyAed!);
    const low = sorted[0]!, high = sorted.at(-1)!;
    const span = low.dailyAed === high.dailyAed ? money(low.dailyAed!, currency, lang) : say(`${money(low.dailyAed!, currency, lang)} to ${money(high.dailyAed!, currency, lang)}`, `من ${money(low.dailyAed!, currency, lang)} إلى ${money(high.dailyAed!, currency, lang)}`);
    parts.push(say(`${own.length} ${own.length === 1 ? "screen" : "screens"}${where}: ${span} a day for one screen.`, `عدد الشاشات${where}: ${own.length}، والسعر ${span} في اليوم للشاشة الواحدة.`));
    // The full price for the days asked, worked out the same way as a booking, fee and VAT included.
    const free = days ? sorted.filter((screen) => screen.bookable && screen.details.format !== "printed") : [];
    if (days && free[0]) {
      const from = new Date(Date.now() + 86_400_000);
      const quote = await quoteBooking([free[0].id], from, new Date(from.getTime() + days * 86_400_000), undefined, session.organizationId).catch(() => null);
      if (quote) parts.push(say(`For ${days} ${days === 1 ? "day" : "days"}, the lowest is ${nameOf(free[0], lang)} at ${money(quote.totalAed, currency, lang)}, with the ORKIVA fee and VAT included.`, `لمدة ${days} ${days === 1 ? "يوم" : days <= 10 ? "أيام" : "يوماً"}، الأقل ${nameOf(free[0], lang)} بمبلغ ${money(quote.totalAed, currency, lang)} شاملاً رسوم ORKIVA والضريبة.`));
    }
  }
  return { answer: parts.join("\n"), screens: [...rows].sort((a, b) => a.dailyAed! - b.dailyAed!).slice(0, 3).map(forData), follow: "send" };
}

type Order = "cheapest" | "value" | "views" | "free" | "count" | "near";
function orderOf(text: string): Order | null {
  if (/per (1,?000|thousand)|\bcpm\b|best value|value for money|افضل قيمه/.test(text)) return "value";
  if (/cheap|lowest price|low cost|affordable|budget screens?|ارخص|اقل سعر/.test(text)) return "cheapest";
  if (/most (views|people|seen|visible)|busiest|biggest audience|popular|highest (views|traffic)|most viewed|الاكثر|ازدحام/.test(text)) return "views";
  if (/\b(free|available|open slots?|not booked)\b|متاح|فارغ|شاغر/.test(text)) return "free";
  if (/how many|number of|\bcount\b|كم (عدد )?(شاش|من الشاش)|كم عدد|عدد الشاشات/.test(text)) return "count";
  return null;
}

async function findScreens(asked: Asked): Promise<DataAnswer | null> {
  const { session, space, lang, say, text } = asked;
  const order: Order = orderOf(text) ?? "near";
  const found = narrow((await marketMap(session)).screens, asked);
  if (order === "near" && !found.asked) return null;
  let rows = found.rows;
  const where = found.where;
  if (order === "free") rows = rows.filter((screen) => (screen.freeSlots ?? 0) > 0);
  const limit = ceilingOf(text);
  const days = daysOf(text) ?? 1;
  const within = limit ? rows.filter((screen) => screen.dailyAed! * days <= limit) : rows;
  if (!rows.length) return nothing(asked, where);
  if (limit && !within.length) { const low = [...rows].sort((a, b) => a.dailyAed! - b.dailyAed!)[0]!; return { answer: say(`No screen${where} fits under ${money(limit, low.currency, lang)}${days > 1 ? ` for ${days} days` : ""}. The lowest is ${low.name} at ${money(low.dailyAed!, low.currency, lang)} a day.`, `لا توجد شاشة${where} بأقل من ${money(limit, low.currency, lang)}${days > 1 ? ` لمدة ${days} أيام` : ""}. الأقل ${nameOf(low, lang)} بسعر ${money(low.dailyAed!, low.currency, lang)} في اليوم.`), screens: [forData(low)], follow: "map" }; }
  rows = within;
  const sorted = [...rows];
  if (order === "cheapest" || limit) sorted.sort((a, b) => a.dailyAed! - b.dailyAed!);
  else if (order === "value") sorted.sort((a, b) => (a.cpmAed ?? Infinity) - (b.cpmAed ?? Infinity));
  else sorted.sort((a, b) => b.dailyViews - a.dailyViews);
  const top = sorted.slice(0, 3);
  const count = rows.length;
  const mine = space === "owners";
  const thing = count === 1 ? "screen" : "screens";
  const en = order === "count" ? `There ${count === 1 ? "is" : "are"} ${count} ${mine ? "of your " : ""}${thing}${where} on the platform. The most seen, by estimate:`
    : limit ? `${count} ${thing}${where} ${count === 1 ? "fits" : "fit"} under ${money(limit, top[0]!.currency, "en")}${days > 1 ? ` for ${days} days` : " a day"}. The lowest prices:`
    : order === "free" ? `${count} ${mine ? "of your " : ""}${thing}${where} ${count === 1 ? "has" : "have"} free slots tomorrow. The most seen, by estimate:`
    : count === 1 ? `I found 1 ${mine ? "of your screens" : "screen"}${where}:`
    : `I found ${count} ${mine ? "of your " : ""}${thing}${where}. ${order === "cheapest" ? "The lowest prices:" : order === "value" ? "The best value per 1,000 estimated views:" : "The most seen, by estimate:"}`;
  const ar = `${mine ? "عدد شاشاتك" : "عدد الشاشات"}${order === "free" ? " التي فيها خانات متاحة غداً" : ""}${where}${limit ? ` بأقل من ${money(limit, top[0]!.currency, "ar")}${days > 1 ? ` لمدة ${days} أيام` : " في اليوم"}` : ""}: ${count}. ${order === "cheapest" || limit ? "الأقل سعراً:" : order === "value" ? "الأفضل قيمة لكل 1,000 مشاهدة تقديرية:" : "الأكثر مشاهدة حسب التقدير:"}`;
  const rowsText = top.map((screen) => `${nameOf(screen, lang)} (${areaOf(screen, lang)})${say(", ", "، ")}${money(screen.dailyAed!, screen.currency, lang)} ${say("a day", "في اليوم")}${say(", about ", "، نحو ")}${people(screen.dailyViews)} ${say("estimated views a day", "مشاهدة تقديرية في اليوم")}${order === "value" && screen.cpmAed != null ? `${say(", ", "، ")}${money(screen.cpmAed, screen.currency, lang)} ${say("per 1,000 estimated views", "لكل 1,000 مشاهدة تقديرية")}` : ""}`);
  return { answer: `${say(en, ar)}${list(rowsText)}`, screens: top.map(forData), follow: mine ? "listings" : limit ? "send" : "map" };
}

// ------------------------------------------------------------------ screen owners

async function earnings({ session, lang, say, text }: Asked): Promise<DataAnswer> {
  const found = await ownerEarnings(session);
  const span = spanOf(text);
  const used = Object.entries(found.byCurrency).filter(([, totals]) => totals.earnedAed || totals.availableAed || totals.paidOutAed);
  if (!used.length) return plain(say("You haven't earned anything yet. Your share appears when a brand pays for an ad on your screens.", "لا توجد أرباح بعد. تظهر حصتك عندما تدفع علامة تجارية ثمن إعلان على شاشاتك."), "earnings");
  const parts = used.map(([currency, totals]) => {
    const own = span ? found.earnings.filter((row) => row.currency === currency && inSpan(row.paidAt, span.from)) : [];
    const recent = span ? say(`From bookings paid ${span.en}: ${money(own.reduce((sum, row) => sum + row.netAed, 0), currency, lang)} (${own.length} ${own.length === 1 ? "booking" : "bookings"}).\n`, `من الحجوزات المدفوعة ${span.ar}: ${money(own.reduce((sum, row) => sum + row.netAed, 0), currency, lang)} (عددها ${own.length}).\n`) : "";
    return `${recent}${say("Your share so far", "حصتك حتى الآن")}: ${money(totals.earnedAed, currency, lang)}.${list([
      `${say("Ready to pay out", "جاهز للتحويل")}: ${money(totals.availableAed, currency, lang)}`, `${say("On the way, as booked days run", "في الطريق مع مرور أيام الحجز")}: ${money(totals.onTheWayAed, currency, lang)}`, `${say("Paid to you", "حُوّل إليك")}: ${money(totals.paidOutAed, currency, lang)}`,
    ])}`;
  });
  return plain(`${parts.join("\n")}\n${say(`These are after ORKIVA's ${found.feePercent}% fee.`, `هذه المبالغ بعد رسوم ORKIVA البالغة ${found.feePercent}%.`)}`, "earnings");
}

const FAULTS_AR: Record<string, string> = {
  never_connected: "لم تتصل بعد. افتح صفحة المشغل على الشاشة وأدخل مفتاحها.", offline: "غير متصلة. تأكد من الكهرباء والإنترنت ثم أعد تحميل المشغل.", cannot_verify: "المشغل لا يستطيع التحقق من الموافقات. استخدم متصفحاً حديثاً.",
  permit_missing: "لا يوجد تصريح. أضف رقم التصريح وتاريخ انتهائه.", permit_unchecked: "التصريح بانتظار التحقق.", permit_refused: "لم يُقبل التصريح. صحح بياناته.", permit_expired: "انتهى التصريح. جدده.", permit_expiring: "ينتهي التصريح قريباً. ابدأ التجديد الآن.",
  no_plays: "لا توجد عروض خلال آخر 24 ساعة. تأكد من أن المشغل مفتوح.", violations: "عُرضت مواد دون موافقة هذا الأسبوع.",
};

async function faults({ session, space, lang, say, text }: Asked): Promise<DataAnswer> {
  const health = await screenHealth(session);
  const mine = space === "owners";
  const online = health.screens.filter((screen) => screen.format !== "printed" && !screen.reasons.some((reason) => reason.code === "offline" || reason.code === "never_connected")).length;
  const digital = health.screens.filter((screen) => screen.format !== "printed").length;
  const offlineOnly = /offline|disconnect|\bdown\b|black|غير (ال)?متصل|منقطع|متوقف/.test(text);
  const bad = health.screens.filter((screen) => screen.reasons.some((reason) => reason.level !== "info" && (!offlineOnly || reason.code === "offline" || reason.code === "never_connected")));
  if (!health.screens.length) return plain(say("There are no screens here yet.", "لا توجد شاشات هنا بعد."), mine ? "add-screen" : "health");
  if (!bad.length) return plain(offlineOnly ? say(`All ${digital} ${mine ? "of your " : ""}screens are connected.`, `كل الشاشات متصلة، وعددها ${digital}.`) : say(`All ${health.screens.length} screens are fine.`, `كل الشاشات بحالة جيدة، وعددها ${health.screens.length}.`), "health");
  const rows = bad.slice(0, 4).map((screen) => {
    const reason = screen.reasons.find((item) => item.level !== "info" && (!offlineOnly || item.code === "offline" || item.code === "never_connected"))!;
    return `${nameOf(screen, lang)}: ${say(`${reason.text} ${reason.fix}`, FAULTS_AR[reason.code] ?? reason.text)}`;
  });
  return plain(`${offlineOnly ? say(`${bad.length} of ${digital} screens ${bad.length === 1 ? "is" : "are"} not connected.`, `الشاشات غير المتصلة: ${bad.length} من ${digital}.`) : say(`${bad.length} of ${health.screens.length} screens ${bad.length === 1 ? "needs" : "need"} a look. ${online} ${online === 1 ? "is" : "are"} connected.`, `الشاشات التي تحتاج إلى متابعة: ${bad.length} من ${health.screens.length}. المتصلة الآن: ${online}.`)}${list(rows)}${more(bad.length, rows.length, say)}`, "health");
}

async function activeScreens({ session, space, say }: Asked): Promise<DataAnswer> {
  const health = await screenHealth(session);
  const digital = health.screens.filter((screen) => screen.format !== "printed");
  const online = digital.filter((screen) => !screen.reasons.some((reason) => reason.code === "offline" || reason.code === "never_connected")).length;
  const playing = digital.filter((screen) => screen.playsThisWeek > 0).length;
  return plain(say(`${online} of ${digital.length} ${space === "owners" ? "of your " : ""}screens ${online === 1 ? "is" : "are"} connected now, and ${playing} played ads in the last 7 days.`, `الشاشات المتصلة الآن: ${online} من ${digital.length}. الشاشات التي عرضت إعلانات في آخر 7 أيام: ${playing}.`), "health");
}

async function ownPrice(asked: Asked): Promise<DataAnswer | null> {
  const { session, lang, say, text } = asked;
  const all = (await marketMap(session)).screens.filter((screen) => screen.dailyAed != null);
  const everyone = (await governanceStore().listScreens()).filter((screen) => screen.ownerOrganizationId === session.organizationId);
  const named = everyone.filter((screen) => [screen.name, screen.nameAr ?? ""].map(plainText).some((name) => name && (text.includes(name) || name.split(/[,|(-]/)[0]!.trim().length > 4 && text.includes(name.split(/[,|(-]/)[0]!.trim()))));
  const inPlace = everyone.filter((screen) => text.includes(plainText(screen.area)));
  const wanted = named.length ? named : inPlace.length ? inPlace : everyone;
  const mine = wanted.slice(0, 4);
  if (!mine.length) return plain(say("Add a screen first, then I can compare its price with similar ones.", "أضف شاشة أولاً، ثم أقارن سعرها بالشاشات المشابهة."), "add-screen");
  const middle = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); const half = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2; };
  const lines = mine.map((screen) => {
    const now = all.find((row) => row.id === screen.id);
    const city = now ? cityOfScreen(now) : null;
    const others = all.filter((row) => !row.mine && row.country === countryOr(screen.country) && row.details.format !== "printed");
    const near = others.filter((row) => city && cityOfScreen(row) === city);
    const pool = near.length >= 3 ? near : others;
    const currency = now?.currency ?? pool[0]?.currency ?? "AED";
    const today = now ? say(`your price is ${money(now.dailyAed!, currency, lang)} a day`, `سعرك ${money(now.dailyAed!, currency, lang)} في اليوم`) : say("it has no price yet, so brands can't book it", "لا سعر لها بعد، فلا يمكن حجزها");
    const market = pool.length >= 3 ? say(`; the middle price of ${pool.length} other screens in the ${pool === near ? "same city" : "same country"} is ${money(Math.round(middle(pool.map((row) => row.dailyAed!))), currency, lang)}`, `؛ والسعر الأوسط لدى ${pool.length} من الشاشات الأخرى في ${pool === near ? "المدينة نفسها" : "البلد نفسه"} ${money(Math.round(middle(pool.map((row) => row.dailyAed!))), currency, lang)}`) : say("; there are too few similar screens to compare", "؛ ولا توجد شاشات مشابهة كافية للمقارنة");
    return `${nameOf(screen as Named, lang)}: ${today}${market}`;
  });
  return plain(`${say("Here is how your price compares:", "مقارنة سعرك بالسوق:")}${list(lines)}${more(wanted.length, mine.length, say)}\n${say("Suggested prices shows a price for every hour, with busy hours higher.", "تعرض الأسعار المقترحة سعراً لكل ساعة، والأعلى في أوقات الازدحام.")}`, "pricing");
}

async function bookings({ session, space, lang, say, text }: Asked): Promise<DataAnswer> {
  const rows = (await listBookings(session)).filter((row) => row.status !== "cancelled" && row.status !== "released" && row.status !== "refused");
  const span = spanOf(text);
  const today = uaeToday();
  const made = span ? rows.filter((row) => inSpan(row.createdAt, span.from)) : rows;
  const running = rows.filter((row) => uaeToday(new Date(row.data.from)) <= today && uaeToday(new Date(row.data.to)) >= today).length;
  const next = (span ? made : rows.filter((row) => Date.parse(row.data.to) > Date.now())).sort((a, b) => a.data.from.localeCompare(b.data.from)).slice(0, 3)
    .map((row) => `${row.data.title}${space === "brands" ? "" : say(`, ${row.data.brandName}`, `، ${row.data.brandName}`)}: ${day(row.data.from, lang)} ${say("to", "إلى")} ${day(row.data.to, lang)}${say(`, ${row.data.lines.length} ${row.data.lines.length === 1 ? "screen" : "screens"}`, `، عدد الشاشات ${row.data.lines.length}`)}`);
  const lead = span ? say(`${made.length} ${made.length === 1 ? "booking was" : "bookings were"} made ${span.en}. ${running} ${running === 1 ? "covers" : "cover"} today.`, `الحجوزات الجديدة ${span.ar}: ${made.length}. الحجوزات التي تشمل اليوم: ${running}.`) : say(`There ${rows.length === 1 ? "is" : "are"} ${rows.length} ${rows.length === 1 ? "booking" : "bookings"}, and ${running} ${running === 1 ? "covers" : "cover"} today.`, `عدد الحجوزات: ${rows.length}، وما يشمل اليوم منها: ${running}.`);
  return plain(`${lead}${list(next)}`, space === "owners" ? "bookings" : space === "team" ? "money" : "campaigns");
}

// ------------------------------------------------------------------ reviewers and the ORKIVA team

async function governmentShare({ session, lang, say }: Asked): Promise<DataAnswer> {
  const rows = (await governmentReport(session, { days: 30 })).revenue ?? [];
  if (!rows.length) return plain(say("No bookings were paid in the last 30 days, so no government share is due yet.", "لم تُدفع أي حجوزات في آخر 30 يوماً، لذلك لا توجد حصة حكومية مستحقة بعد."), "reports");
  const names: Record<string, string> = { AE: "الإمارات", SA: "السعودية", QA: "قطر" };
  const lines = rows.map((row) => say(
    `${row.countryName}: ${row.bookingsPaid} paid ${row.bookingsPaid === 1 ? "booking" : "bookings"}, ${money(row.screenTimeAed, row.currency, "en")} of screen time. The government's share is ${money(row.governmentAed, row.currency, "en")} (${row.governmentPercent}% of the platform fees) plus ${money(row.vatAed, row.currency, "en")} VAT`,
    `${names[row.country] ?? row.countryName}: الحجوزات المدفوعة ${row.bookingsPaid}، ووقت الشاشات ${money(row.screenTimeAed, row.currency, "ar")}. حصة الحكومة ${money(row.governmentAed, row.currency, "ar")} (${row.governmentPercent}% من رسوم المنصة) إضافة إلى ضريبة ${money(row.vatAed, row.currency, "ar")}`));
  return plain(`${say("In the last 30 days:", "في آخر 30 يوماً:")}${list(lines)}`, "reports");
}

async function waiting({ session, lang, say }: Asked): Promise<DataAnswer> {
  const rows = (await listSubmissions(session, ["waiting"])).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  if (!rows.length) return plain(say("No ads are waiting for review right now.", "لا توجد إعلانات بانتظار المراجعة الآن."), "queue");
  const names = rows.slice(0, 3).map((row) => say(`${row.data.title}, from ${row.data.submittedBy.organization}, for ${row.data.screens.length} ${row.data.screens.length === 1 ? "screen" : "screens"}`, `${row.data.title}، من ${row.data.submittedBy.organization}، عدد الشاشات ${row.data.screens.length}`));
  return plain(`${say(`${rows.length} ${rows.length === 1 ? "ad is" : "ads are"} waiting for review. The oldest came in on ${day(rows[0]!.createdAt, lang)}.`, `الإعلانات بانتظار المراجعة: ${rows.length}. وصل أقدمها في ${day(rows[0]!.createdAt, lang)}.`)}${list(names)}${more(rows.length, names.length, say)}`, "queue");
}

async function decided({ session, lang, say, text }: Asked): Promise<DataAnswer> {
  const span = spanOf(text) ?? { from: new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10), en: "in the last 30 days", ar: "في آخر 30 يوماً" };
  const approvedAsked = /approv|موافق/.test(text) && !/refus|reject|declin|رفض|مرفوض/.test(text);
  const rows = (await listSubmissions(session, approvedAsked ? ["approved", "cancelled"] : ["refused"]))
    // An approved ad that was later cancelled or taken off was still approved that day.
    .filter((row) => row.status !== "cancelled" || row.data.decision?.tid).filter((row) => inSpan(row.data.decision?.at ?? row.updatedAt, span.from)).sort((a, b) => (b.data.decision?.at ?? "").localeCompare(a.data.decision?.at ?? ""));
  if (!rows.length) return plain(approvedAsked ? say(`No ads were approved ${span.en}.`, `لم تتم الموافقة على أي إعلان ${span.ar}.`) : say(`No ads were refused ${span.en}.`, `لم يُرفض أي إعلان ${span.ar}.`), "queue");
  const names = rows.slice(0, 4).map((row) => `${row.data.title} (${row.data.submittedBy.organization}${say(", ", "، ")}${day(row.data.decision?.at ?? row.updatedAt, lang)})${!approvedAsked && row.data.decision?.note ? `: ${row.data.decision.note}` : ""}`);
  const count = rows.length;
  return plain(`${approvedAsked ? say(`${count} ${count === 1 ? "ad was" : "ads were"} approved ${span.en}.`, `الإعلانات الموافق عليها ${span.ar}: ${count}.`) : say(`${count} ${count === 1 ? "ad was" : "ads were"} refused ${span.en}.`, `الإعلانات المرفوضة ${span.ar}: ${count}.`)}${list(names)}${more(count, names.length, say)}`, "queue");
}

async function reviewToday({ session, say }: Asked): Promise<DataAnswer> {
  const today = await reviewerToday(session);
  return plain(`${say("Waiting for you now:", "ما ينتظرك الآن:")}${list([
    `${say("Ads to decide", "إعلانات للبت فيها")}: ${today.adsWaiting}`, `${say("Screen permits to check", "تصاريح شاشات للتحقق")}: ${today.permitsWaiting}`, `${say("Screens that need a look", "شاشات تحتاج إلى متابعة")}: ${today.screensWithAlerts}`, `${say("Plays without an approval in 24 hours", "عروض دون موافقة خلال 24 ساعة")}: ${today.playsWithoutApproval}`,
  ])}`, "queue");
}

/** Which permits are in order, waiting, ending soon or expired: an owner's own screens, or every screen for reviewers and the team. */
async function permits({ session, space, lang, say }: Asked): Promise<DataAnswer> {
  const now = new Date();
  const mine = (await governanceStore().listScreens()).filter((screen) => space !== "owners" || screen.ownerOrganizationId === session.organizationId);
  // A reviewer sees the same totals as the Reports page, which follows the countries of their office.
  if (space === "government") {
    const { totals } = await governmentReport(session, { days: 30 });
    return plain(`${say("Screen permits now:", "تصاريح الشاشات الآن:")}${list([
      `${say("Expired", "منتهية")}: ${totals.permitsExpired}`, `${say("Ending in the next 30 days", "تنتهي خلال 30 يوماً")}: ${totals.permitsExpiringSoon}`, `${say("Missing or not checked yet", "ناقصة أو لم يُتحقق منها بعد")}: ${totals.permitsMissing}`,
    ])}`, "reports");
  }
  if (!mine.length) return plain(say("There are no screens yet, so there are no permits to show.", "لا توجد شاشات بعد، لذلك لا توجد تصاريح لعرضها."), space === "owners" ? "add-screen" : undefined);
  const soon = new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  const state = mine.map((screen) => ({ screen, status: permitStatus(screen, now) as string, soon: Boolean(screen.permitExpiresOn && screen.permitExpiresOn <= soon) }));
  const good = state.filter((row) => row.status === "valid");
  const rows = [
    ...state.filter((row) => row.status !== "valid").map((row) => `${nameOf(row.screen, lang)}: ${row.status === "expired" ? say("the permit has expired", "انتهى التصريح") : row.status === "unchecked" ? say("waiting for the reviewer to check it", "بانتظار تحقق الجهة المراجِعة") : row.screen.permitRef ? say("the permit needs fixing", "التصريح يحتاج إلى تصحيح") : say("no permit added yet", "لم يُضف تصريح بعد")}`),
    ...good.filter((row) => row.soon).map((row) => `${nameOf(row.screen, lang)}: ${say("in order, ends on", "ساري، وينتهي في")} ${day(row.screen.permitExpiresOn!, lang)}`),
  ];
  return plain(`${say(`${good.length} of ${mine.length} screens have a permit in order.`, `الشاشات ذات التصريح الساري: ${good.length} من ${mine.length}.`)}${list(rows.slice(0, 5))}${more(rows.length, Math.min(5, rows.length), say)}`, space === "owners" ? "listings" : "reports");
}

/** Who still has to pay, soonest first. */
async function unpaidBills({ session, lang, say }: Asked): Promise<DataAnswer> {
  const due = (await listInvoices(session)).filter((row) => row.status === "due").sort((a, b) => a.data.dueOn.localeCompare(b.data.dueOn));
  if (!due.length) return plain(say("Every bill is paid.", "كل الفواتير مدفوعة."), "money");
  const rows = due.slice(0, 5).map((row) => `${row.data.brandName}, ${row.data.title}: ${money(row.data.totalAed, row.data.currency ?? "AED", lang)}${say(", due ", "، تستحق ")}${day(row.data.dueOn, lang)}${row.overdue ? say(" (overdue)", " (متأخرة)") : ""}`);
  return plain(`${say(`${due.length} ${due.length === 1 ? "bill is" : "bills are"} not paid yet.`, `الفواتير غير المدفوعة: ${due.length}.`)}${list(rows)}${more(due.length, rows.length, say)}`, "money");
}

async function platformMoney({ session, lang, say }: Asked): Promise<DataAnswer> {
  const { totals, otherCurrencies } = await adminOverview(session);
  const rows = [["AED", { paid: totals.paidAed, due: totals.dueAed, net: totals.orkivaNetAed }] as const, ...Object.entries(otherCurrencies)].filter(([, row]) => row.paid || row.due).map(([currency, row]) => say(`${money(row.paid, currency, "en")} paid by brands, ${money(row.due, currency, "en")} still to pay, ${money(row.net, currency, "en")} kept by ORKIVA`, `المدفوع من العلامات ${money(row.paid, currency, "ar")}، والمتبقي ${money(row.due, currency, "ar")}، وما تحتفظ به ORKIVA ${money(row.net, currency, "ar")}`));
  return plain(`${rows.length ? say("All bookings so far, after refunds:", "كل الحجوزات حتى الآن بعد المبالغ المستردة:") : say("No bill has been issued yet.", "لم تصدر أي فاتورة بعد.")}${list(rows)}\n${say(`Payouts waiting to be sent: ${totals.payoutsRequested}.`, `طلبات التحويل بانتظار الإرسال: ${totals.payoutsRequested}.`)}`, "money");
}

async function tickets({ session, say }: Asked): Promise<DataAnswer> {
  const { totals } = await adminOverview(session);
  return plain(totals.openTickets ? say(`${totals.openTickets} support ${totals.openTickets === 1 ? "request is" : "requests are"} waiting for a reply.`, `طلبات الدعم بانتظار الرد: ${totals.openTickets}.`) : say("No support request is waiting for a reply.", "لا توجد طلبات دعم بانتظار الرد."), "support");
}

// ------------------------------------------------------------------ which question is it

const AD = /\b(ads?|adverts?|campaigns?|submissions?|creatives?)\b|اعلان|حمل[هات]/;
const SCREEN = /\b(screens?|sites?|billboards?|displays?|locations?|places?|where)\b|شاش|مواقع|لوح/;
const HOW_TO = /^(how (do|can|should) (i|we)|how to|can i|where (do|can) (i|we)|كيف|هل يمكن)/;

const TOPICS: Topic[] = [
  { spaces: ["owners", "government", "team"], when: (q) => /\bpermits?\b|تصريح|تصاريح/.test(q) && !HOW_TO.test(q) && !/waiting|pending|to check|بانتظار/.test(q) && !/what happens|^why|renew|تجديد|لماذا/.test(q), answer: permits },
  { spaces: ["brands"], when: (q) => /refus|reject|declin|not approved|changes? (asked|requested)|رفض|مرفوض/.test(q) && !/payment|card|refund|دفع/.test(q), answer: whyRefused },
  { spaces: ["brands"], when: (q) => /\bcancel|refund|money back|الغاء|الغي|استرد|استرجاع|ارجاع/.test(q), answer: cancelOrRefund },
  { spaces: ["brands"], when: (q) => (/\b(bills?|invoices?|owe|unpaid)\b|فاتور|فواتير/.test(q) && !/\bvat\b|tax|ضريب/.test(q)) || (/^(how|where) (do|can|to) ?(i|we)? ?pay\b|كيف ادفع/.test(q)), answer: bills },
  { spaces: ["brands"], when: (q) => /best (time|hours?|days?)|when should i|what time|peak (time|hours?)|busiest (time|hours?)|افضل (وقت|ساعه|ساعات|اوقات)|متي (اعلن|انشر)/.test(q), answer: bestTime },
  { spaces: ["brands"], when: (q) => (MY_ADS.test(q) || /\b(which|what|any) ads\b/.test(q)) && /\b(play(ing)?|live|running|on screens?|on air|status|now|start|showing|where)\b|يعرض|تعرض|يعمل|تعمل|يبدا|تبدا|الان|حاله/.test(q) && !/how (are|is|did|well)|perform|result|change|edit/.test(q), answer: adStatus },
  { spaces: ["brands"], when: (q) => /\b(results?|perform\w*|plays?|how (are|did|is) my|what (did|has|have) my (\w+ )?(ads?|campaigns?)|how many (people|views|times))\b|نتائج|نتايج|اداء|كم مره|مشاهدات/.test(q) && !/how (do|does) .* work/.test(q), answer: results },
  { spaces: ["owners"], when: (q) => /\b(earn(ed|ings?)?|payouts?|revenue|income|made|make this|owed)\b|ارباح|ربح|كسبت|دفعات|دخل/.test(q) && !HOW_TO.test(q) && !/^when\b|^متي/.test(q), answer: earnings },
  { spaces: ["owners", "team", "government"], when: (q) => /offline|disconnect|not (working|playing|connected)|broken|\bdown\b|black screen|problems?\b.*screen|screen.*\bproblem|need (fixing|attention|a look)|health|غير (ال)?متصل|منقطع|متوقف|عطل|معطل|لا تعمل/.test(q) && (SCREEN.test(q) || /health|player|مشغل/.test(q)), answer: faults },
  { spaces: ["owners"], when: (q) => /(what|how much|which).*(price|charge|rate)|(price|charge|rate).*(should|for|my)|suggest\w* price|كم (اطلب|سعر|اضع)|السعر المناسب|سعر/.test(q) && !/cheap|lowest/.test(q), answer: ownPrice },
  { spaces: ["owners", "team", "brands"], when: (q) => /\b(bookings?|booked|orders?)\b|حجز|حجوزات/.test(q) && !HOW_TO.test(q) && !/not booked/.test(q), answer: bookings },
  { spaces: ["government", "team"], when: (q) => /government('s)? (share|revenue|money)|share (for|to) the government|regulator('s)? share|how much .*(government|we get|regulator)|حصه الحكوم|ايرادات الحكوم/.test(q), answer: governmentShare },
  { spaces: ["government"], when: (q) => /\brevenue\b|ايرادات/.test(q), answer: governmentShare },
  { spaces: ["government", "team"], when: (q) => AD.test(q) && /refus|reject|declin|approved|رفض|مرفوض|الموافق عليها/.test(q), answer: decided },
  { spaces: ["government", "team"], when: (q) => AD.test(q) && /waiting|to (review|approve|check|verify|decide)|pending|queue|بانتظار|ينتظر|تنتظر|معلق|للمراجعه|للموافقه/.test(q), answer: waiting },
  { spaces: ["government", "team"], when: (q) => /(what|anything).*(waiting|to do|need|today)|my (tasks|work)|ماذا ينتظرني|مهامي/.test(q) || (/permits?|تصريح|تصاريح/.test(q) && /waiting|pending|check|how many|بانتظار|كم/.test(q)), answer: reviewToday },
  { spaces: ["team"], when: (q) => /\bunpaid\b|(not|n't|hasn.?t|haven.?t) paid|\bowes?\b|overdue|waiting to be paid|لم يدفع|غير مدفوع|متاخر/.test(q), answer: unpaidBills },
  { spaces: ["team"], when: (q) => /\b(tickets?|support (requests?|messages?))\b|تذكره|تذاكر|طلبات الدعم/.test(q), answer: tickets },
  { spaces: ["team"], when: (q) => /revenue|\bfees?\b|payouts?|income|how much (money|did (we|orkiva))|ايرادات|رسوم|دفعات|دخل/.test(q) && !HOW_TO.test(q), answer: platformMoney },
  { spaces: ["owners", "team", "government"], when: (q) => SCREEN.test(q) && /\b(active|online|connected|live|working)\b|نشط|متصل|تعمل/.test(q), answer: activeScreens },
  { spaces: ["brands", "government", "team"], when: (q) => COST.test(q) && !orderOf(q) && !/\b(fee|commission|vat|orkiva)\b|رسوم|عموله|ضريب/.test(q), answer: priceOfArea },
  { spaces: ["brands", "owners", "government", "team"], when: (q) => SCREEN.test(q) && !HOW_TO.test(q), answer: findScreens },
];

/** The exact answer from the platform's own data, or null when the question isn't about the person's data. */
export async function dataAnswer(session: SessionClaims, question: string): Promise<DataAnswer | null> {
  const space = spaceOf(session);
  const text = plainText(question.normalize("NFKC")).trim();
  const lang: Lang = isArabicText(question) ? "ar" : "en";
  const asked: Asked = { session, space, text, lang, say: (en, ar) => (lang === "ar" ? ar : en) };
  for (const topic of TOPICS) {
    if (!topic.spaces.includes(space) || !topic.when(text)) continue;
    const found = await topic.answer(asked);
    if (found) return found;
  }
  return null;
}
