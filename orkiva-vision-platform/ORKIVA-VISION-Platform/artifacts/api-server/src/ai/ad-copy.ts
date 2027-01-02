import { latinDigits } from "./plain-text";

/**
 * Short ad lines from templates, in English and Arabic, for when no outside
 * model is used. They name the product and the offer and nothing else: no
 * invented prices, dates or claims. Arabic lines are written in Arabic, not
 * translated word for word, and a product or offer they can't say in the
 * asked language is left for a person instead of guessed.
 */

export type AdLine = { language: "en" | "ar"; headline: string; supportingText: string; callToAction: string; venueFit: string; rationale: string };

const ARABIC = /[\u0621-\u064A]/;
const LATIN = /[A-Za-z]/;

/** Common products, so "Winter coats" can be said in an Arabic line. English on the left, in lower case. */
const PRODUCTS: Record<string, string> = {
  coffee: "القهوة", "iced coffee": "القهوة المثلجة", "fresh coffee": "القهوة الطازجة", tea: "الشاي", juice: "العصير", "fresh juice": "العصير الطازج", water: "المياه", dates: "التمور", chocolate: "الشوكولاتة", "ice cream": "الآيس كريم", bread: "الخبز", cake: "الكيك", cakes: "الكيك", pizza: "البيتزا", burger: "البرجر", burgers: "البرجر", shawarma: "الشاورما", breakfast: "الفطور", lunch: "الغداء", "new menu": "قائمتنا الجديدة",
  perfume: "العطور", perfumes: "العطور", oud: "العود", makeup: "المكياج", "skin care": "العناية بالبشرة", skincare: "العناية بالبشرة", jewellery: "المجوهرات", jewelry: "المجوهرات", gold: "الذهب", watches: "الساعات", sunglasses: "النظارات الشمسية", bags: "الحقائب", handbags: "حقائب اليد", shoes: "الأحذية", "running shoes": "أحذية الجري", "winter coats": "المعاطف الشتوية", coats: "المعاطف", jackets: "الجاكيتات", clothes: "الملابس", "winter collection": "المجموعة الشتوية", "summer collection": "المجموعة الصيفية", "new collection": "المجموعة الجديدة", abayas: "العبايات", fashion: "الأزياء",
  furniture: "الأثاث", sofas: "الأرائك", carpets: "السجاد", mattresses: "المراتب", flowers: "الزهور", toys: "الألعاب", books: "الكتب", phones: "الهواتف", laptops: "اللابتوبات", headphones: "السماعات", games: "الألعاب", cars: "السيارات", "used cars": "السيارات المستعملة", tyres: "الإطارات", "air conditioners": "المكيفات",
  gym: "النادي الرياضي", "gym membership": "اشتراك النادي الرياضي", "swimming lessons": "دروس السباحة", "english courses": "دورات اللغة الإنجليزية", "online courses": "الدورات عبر الإنترنت", "home cleaning": "تنظيف المنازل", "car wash": "غسيل السيارات", "food delivery": "توصيل الطعام", "grocery delivery": "توصيل البقالة", groceries: "البقالة", travel: "السفر", flights: "رحلات الطيران", hotels: "الفنادق", holidays: "العطلات",
};
/** One-word products that are everyday nouns, written small inside a sentence. Brand names keep their capital. */
const NOUNS = new Set(Object.keys(PRODUCTS).flatMap((words) => words.split(" ")));

const EVERYDAY = new Set("new fresh free big best summer winter spring autumn ramadan eid weekend family kids school back home hot cold iced handmade natural organic local luxury used online affordable quality premium special grand early late daily weekly".split(" "));

/** The product in a few words: what comes before a comma or a place, without "our" or "the". */
function shortName(product: string): string {
  const name = product.replace(/\s+/g, " ").trim().split(/\s*[,،;:|()]\s*|\s+[-–]\s+|\.\s/)[0]!.replace(/^(?:our|the|my|a|an|new:)\s+/i, "").replace(/[.!؟?]+$/, "");
  const words = name.split(" ");
  if (words.length <= 7) return name;
  // Too long for a screen: stop before the place or detail ("… at the mall"), never in the middle of it.
  const stop = words.findIndex((word, i) => i >= 2 && SMALL_WORDS.test(word));
  let cut = words.slice(0, stop > 0 && stop <= 7 ? stop : 7);
  while (cut.length > 1 && SMALL_WORDS.test(cut.at(-1)!)) cut = cut.slice(0, -1);
  return cut.join(" ");
}
/** Words a line can't end on. */
const SMALL_WORDS = /^(?:at|in|on|of|for|from|to|with|by|near|and|or|the|a|an|our|your|this|that|في|على|من|إلى|مع|و|عند|قرب|لدى)$/i;

/** "Winter coats" reads "winter coats" inside a sentence; "Harbor Coffee" and "Northstar" keep their capitals. */
function inSentence(name: string): string {
  const words = name.split(" ");
  const first = words[0]!;
  if (!/^[A-Z][a-z]+$/.test(first)) return name;
  // Only a word known to be an everyday one is written small: anything else may be a brand, and keeps its capital.
  const everyday = (NOUNS.has(first.toLowerCase()) || EVERYDAY.has(first.toLowerCase())) && words.slice(1).every((word) => word === word.toLowerCase());
  return everyday ? first.toLowerCase() + name.slice(first.length) : name;
}
const startSentence = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** Common offers, said in Arabic. Null when it can't be said without guessing. */
function offerInArabic(offer: string): string | null {
  const text = latinDigits(offer).trim().replace(/[.!]+$/, "");
  if (!text || ARABIC.test(text)) return text || null;
  const upTo = /^up to (\d{1,2}) ?% (?:off|discount)$/i.exec(text);
  if (upTo) return `خصم يصل إلى ${upTo[1]}%`;
  const off = /^(\d{1,2}) ?% (?:off|discount)(?: (?:everything|all items))?$/i.exec(text);
  if (off) return `خصم ${off[1]}%`;
  const from = /^(?:from|starting (?:at|from)) (?:(aed|sar|qar) ?([\d,.]+)|([\d,.]+) ?(aed|sar|qar))$/i.exec(text);
  if (from) return `ابتداءً من ${from[2] ?? from[3]} ${(from[1] ?? from[4])!.toLowerCase() === "aed" ? "درهم" : "ريال"}`;
  const fixed: Record<string, string> = {
    "buy one get one free": "اشترِ واحدة واحصل على الثانية مجانًا", "buy one get one": "اشترِ واحدة واحصل على الثانية مجانًا", "buy 1 get 1 free": "اشترِ واحدة واحصل على الثانية مجانًا", "free delivery": "توصيل مجاني", "free parking": "مواقف مجانية", "free trial": "تجربة مجانية", "now open": "افتتحنا الآن", "opening soon": "قريبًا", sale: "تخفيضات", "winter sale": "تخفيضات الشتاء", "summer sale": "تخفيضات الصيف", "half price": "بنصف السعر",
  };
  return fixed[text.toLowerCase()] ?? null;
}

function english(name: string, offer: string): AdLine[] {
  const mid = inSentence(name);
  const top = startSentence(name);
  const why = "A short template line. Edit it to sound like your brand.";
  return [
    ...(offer ? [{ language: "en" as const, headline: `${top}. ${startSentence(offer)}`, supportingText: "", callToAction: "Visit us today", venueFit: "Any venue", rationale: "Names the product and the offer, and nothing else." }] : []),
    { language: "en", headline: `Say hello to ${mid}`, supportingText: offer, callToAction: "Visit us today", venueFit: "Any venue", rationale: why },
    { language: "en", headline: `${top}, close to you`, supportingText: offer, callToAction: "Find us nearby", venueFit: "Retail and community screens", rationale: "Points people to a place nearby." },
    { language: "en", headline: `Time for ${mid}`, supportingText: offer, callToAction: "See you soon", venueFit: "Any venue", rationale: why },
    { language: "en", headline: `Looking for ${mid}?`, supportingText: offer, callToAction: "Find us nearby", venueFit: "Malls and busy streets", rationale: "A question people can answer at a glance." },
    { language: "en", headline: `${top}, ready when you are`, supportingText: offer, callToAction: "Come and see", venueFit: "Any venue", rationale: why },
  ];
}

function arabic(name: string, offer: string | null, rationale: string): AdLine[] {
  const extra = offer ?? "";
  return [
    ...(offer ? [{ language: "ar" as const, headline: `${name}. ${offer}`, supportingText: "", callToAction: "زورونا اليوم", venueFit: "Any venue", rationale }] : []),
    { language: "ar", headline: `اكتشفوا ${name}`, supportingText: extra, callToAction: "زورونا اليوم", venueFit: "Any venue", rationale },
    { language: "ar", headline: `${name} بالقرب منكم`, supportingText: extra, callToAction: "تفضلوا بزيارتنا", venueFit: "Retail and community screens", rationale },
    { language: "ar", headline: `حان وقت ${name}`, supportingText: extra, callToAction: "بانتظاركم", venueFit: "Any venue", rationale },
    { language: "ar", headline: `تبحثون عن ${name}؟`, supportingText: extra, callToAction: "نحن بالقرب منكم", venueFit: "Malls and busy streets", rationale },
    { language: "ar", headline: `${name} بانتظاركم`, supportingText: extra, callToAction: "أهلًا بكم", venueFit: "Any venue", rationale },
  ];
}

/**
 * Lines for a product in the languages asked for, never a blank one. When the
 * product was typed in one language only, lines in the other are written only
 * if its name can be said there; a brand name stays as it is.
 */
export function templateLines(product: string, offer: string, languages: Array<"en" | "ar">, count: number): { lines: AdLine[]; note: string | null } {
  const name = shortName(product);
  const typedArabic = ARABIC.test(name);
  const wanted = languages.length ? languages : (["en"] as const);
  const notes: string[] = [];
  const sets: AdLine[][] = [];
  for (const language of wanted) {
    if (language === "en") {
      if (typedArabic && !LATIN.test(name)) { notes.push("Write the product's name in English to get English lines."); continue; }
      const said = offer && !ARABIC.test(offer) ? offer : "";
      if (offer && !said) notes.push("Write the offer in English to have it in the English lines.");
      sets.push(english(name, said));
    } else {
      const known = typedArabic ? name : PRODUCTS[name.toLowerCase()];
      // A brand name can stand in an Arabic line as it is. An English description can't.
      if (!known && name.split(" ").some((word) => /^[a-z]/.test(word))) { notes.push("Write the product's name in Arabic to get Arabic lines."); continue; }
      const said = offer ? offerInArabic(offer) : null;
      if (offer && !said) notes.push("Write the offer in Arabic to have it in the Arabic lines.");
      sets.push(arabic(known ?? name, said, known ? "A short Arabic template line. Ask an Arabic speaker to read it before you use it." : "The product's name is kept as you wrote it. Write it in Arabic if it has an Arabic name."));
    }
  }
  // One from each language in turn, so both show from the first.
  const lines: AdLine[] = [];
  for (let i = 0; lines.length < count && sets.some((set) => i < set.length); i += 1) for (const set of sets) if (set[i] && lines.length < count) lines.push(set[i]!);
  // Nothing could be said in the asked language: give the product's own language rather than nothing.
  if (!lines.length) lines.push(...(typedArabic ? arabic(name, offer ? offerInArabic(offer) : null, "A short Arabic template line. Ask an Arabic speaker to read it before you use it.") : english(name, offer)).slice(0, count));
  return { lines, note: notes.length ? notes.join(" ") : null };
}
