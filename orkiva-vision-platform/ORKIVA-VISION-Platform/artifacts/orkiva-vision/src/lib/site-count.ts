import { siteLang } from "@/lib/site-lang";

/**
 * Counted words on the public website, right in both languages: "1 screen", "13 screens",
 * and in Arabic the one, two, three to ten, and eleven and more forms.
 */
type Forms = { en: [string, string]; ar: { one: string; two: string; few: string; many: string } };

const WORDS = {
  screen: { en: ["screen", "screens"], ar: { one: "شاشة واحدة", two: "شاشتان", few: "شاشات", many: "شاشة" } },
  city: { en: ["city", "cities"], ar: { one: "مدينة واحدة", two: "مدينتان", few: "مدن", many: "مدينة" } },
  day: { en: ["day", "days"], ar: { one: "يوم واحد", two: "يومان", few: "أيام", many: "يومًا" } },
  screenOpenNow: { en: ["screen open now", "screens open now"], ar: { one: "شاشة متاحة الآن", two: "شاشتان متاحتان الآن", few: "شاشات متاحة الآن", many: "شاشة متاحة الآن" } },
  screenOpenForBooking: { en: ["screen open for booking", "screens open for booking"], ar: { one: "شاشة واحدة متاحة للحجز", two: "شاشتان متاحتان للحجز", few: "شاشات متاحة للحجز", many: "شاشة متاحة للحجز" } },
  sampleScreen: { en: ["sample screen", "sample screens"], ar: { one: "شاشة تجريبية واحدة", two: "شاشتان تجريبيتان", few: "شاشات تجريبية", many: "شاشة تجريبية" } },
} satisfies Record<string, Forms>;

export type CountedWord = keyof typeof WORDS;

function arabicForm(n: number, forms: Forms["ar"]): keyof Forms["ar"] {
  if (n === 1) return "one";
  if (n === 2) return "two";
  const rest = n % 100;
  return rest >= 3 && rest <= 10 ? "few" : "many";
}

/** The word alone, for a number shown on its own beside it ("13" over "screens open now"). */
export function countWord(n: number, word: CountedWord): string {
  const forms: Forms = WORDS[word];
  if (siteLang() !== "ar") return forms.en[n === 1 ? 0 : 1];
  const form = arabicForm(n, forms.ar);
  // Beside a separate number, "one" reads as the plain singular.
  return form === "one" ? forms.ar.one.replace(" واحدة", "") : forms.ar[form];
}

/**
 * What a count of listed screens stands for. Sample screens only show how booking works, so they are never
 * counted as open: with real screens listed only those count, and with none the count says "sample screens".
 */
export function countedScreens<T extends { sample?: boolean }>(sites: T[]): { counted: T[]; samplesOnly: boolean; hasSamples: boolean } {
  const real = sites.filter((site) => !site.sample);
  const hasSamples = real.length < sites.length;
  return { counted: real.length ? real : sites, samplesOnly: hasSamples && !real.length, hasSamples };
}

/** The number with its word: "1 screen", "13 screens", "شاشتان", "5 شاشات". */
export function countText(n: number, word: CountedWord): string {
  const forms: Forms = WORDS[word];
  if (siteLang() !== "ar") return `${n} ${forms.en[n === 1 ? 0 : 1]}`;
  const form = arabicForm(n, forms.ar);
  if (form === "one" || form === "two") return forms.ar[form];
  return `${n} ${forms.ar[form]}`;
}
