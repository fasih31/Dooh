/**
 * The public pricing page's content: its shape, and the built-in version the
 * site shows when the API can't be reached (for example while it wakes up).
 *
 * The built-in version is today's page, word for word. Its Arabic is left empty
 * here on purpose: the page then shows the Arabic from site-ar.json, exactly as
 * before. The API keeps the same text with the Arabic filled in
 * (api-server/src/marketplace/pricing-page.ts); a test checks the two match.
 *
 * No "@/" imports here, so the API's tests can read this file too.
 */

export type Bilingual = { en: string; ar: string };

export type PricingCard = {
  id: string;
  audience: Bilingual;
  price: Bilingual;
  note: Bilingual;
  points: Bilingual[];
  buttonText: Bilingual;
  buttonLink: string;
  featured: boolean;
  visible?: boolean;
  order?: number;
};

export type PricingFaq = { question: Bilingual; answer: Bilingual };
export type PricingHero = { title: Bilingual; accent: Bilingual; lead: Bilingual };
export type PricingRates = { brandPercent: number; ownerPercent: number };

/** What GET /api/public/pricing answers. */
export type PublicPricing = { hero: PricingHero; cards: PricingCard[]; faq: PricingFaq[]; rates: PricingRates | null; updatedAt: string | null };

/** The whole page as the team edits it. */
export type PricingPageContent = { hero: PricingHero; cards: PricingCard[]; faq: PricingFaq[]; updatedBy: { name: string; at: string } | null };

const en = (text: string): Bilingual => ({ en: text, ar: "" });

export const BUILT_IN_PRICING: PublicPricing = {
  hero: { title: en("Free to join."), accent: en("Pay per booking."), lead: en("You see the full price before you send anything.") },
  cards: [
    {
      id: "brands", featured: true,
      audience: en("Brands"), price: en("Free to join"), note: en("Pay per booking"),
      points: [en("Screen's daily price"), en("Small service fee"), en("VAT shown up front")],
      buttonText: en("Start advertising"), buttonLink: "/create-account",
    },
    {
      id: "agencies", featured: false,
      audience: en("Agencies"), price: en("Free to join"), note: en("Pay per client booking"),
      points: [en("Same prices as brands"), en("All clients in one login"), en("Book for any client")],
      buttonText: en("Create an agency account"), buttonLink: "/create-account?as=agency",
    },
    {
      id: "owners", featured: false,
      audience: en("Screen owners"), price: en("Free to list"), note: en("Commission per booking"),
      points: [en("You set the daily price"), en("Brands pay up front"), en("Payout after each booking")],
      buttonText: en("List your screens"), buttonLink: "/create-account?as=publisher",
    },
  ],
  faq: [
    { question: en("What does a screen cost?"), answer: en("Each owner sets a daily price. You see it on the map.") },
    { question: en("What if my ad is refused?"), answer: en("You pay nothing.") },
    { question: en("When do I pay?"), answer: en("After approval, before your start date.") },
  ],
  rates: null,
  updatedAt: null,
};

/** A path on this website only (starts with one "/"), so a button can never send people to another site. */
export function isInternalPath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && value.startsWith("/") && !value.startsWith("//")
    && !/[\s\\\u0000-\u001f\u007f]/.test(value);
}

/** Puts the standard rates where text says {brandPercent} or {ownerPercent}. */
export function fillRates(text: string, rates: PricingRates | null): string {
  if (!rates) return text;
  return text.replace(/\{(brandPercent|ownerPercent)\}/g, (_all, name: keyof PricingRates) => String(Math.round(rates[name] * 100) / 100));
}

const isText = (value: unknown): value is Bilingual =>
  Boolean(value) && typeof value === "object" && typeof (value as Bilingual).en === "string" && typeof ((value as Bilingual).ar ?? "") === "string";

/** Keeps only well-formed parts of an answer from the API, so a bad answer falls back instead of breaking the page. */
export function readPublicPricing(body: unknown): PublicPricing | null {
  if (!body || typeof body !== "object") return null;
  const raw = body as Record<string, unknown>;
  const hero = raw.hero as Record<string, unknown> | undefined;
  if (!hero || !isText(hero.title) || !Array.isArray(raw.cards) || !Array.isArray(raw.faq)) return null;
  const cards = raw.cards.filter((row): row is PricingCard => Boolean(row) && typeof row === "object"
    && isText((row as PricingCard).audience) && isText((row as PricingCard).price) && Array.isArray((row as PricingCard).points));
  const faq = raw.faq.filter((row): row is PricingFaq => Boolean(row) && typeof row === "object" && isText((row as PricingFaq).question) && isText((row as PricingFaq).answer));
  const rates = raw.rates && typeof raw.rates === "object" ? raw.rates as PricingRates : null;
  return {
    hero: { title: hero.title as Bilingual, accent: isText(hero.accent) ? hero.accent : en(""), lead: isText(hero.lead) ? hero.lead : en("") },
    cards: cards.map((row) => ({
      ...row,
      note: isText(row.note) ? row.note : en(""),
      buttonText: isText(row.buttonText) ? row.buttonText : en(""),
      points: row.points.filter(isText),
    })),
    faq,
    rates: rates && Number.isFinite(rates.brandPercent) && Number.isFinite(rates.ownerPercent) ? rates : null,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  };
}
