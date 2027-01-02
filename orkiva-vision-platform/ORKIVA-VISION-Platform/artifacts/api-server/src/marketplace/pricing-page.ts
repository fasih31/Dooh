import { randomUUID } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { GovernanceError, logAction } from "../governance/service";
import { commissionSettings } from "./commission";
import { recordStore, type StoredRecord, withLock } from "./records";
import { isOrkivaAdministrator, spaceOf } from "./spaces";

/**
 * The public pricing page (/pricing and /ar/pricing), as the ORKIVA team sets it.
 *
 * The team edits the plan cards, the questions and the headline. Every text has
 * an English and an Arabic version; empty Arabic falls back to English on the
 * site. Text may use {brandPercent} and {ownerPercent}, which are filled from the
 * standard commission rates, so "Service fee {brandPercent}%" stays true when the
 * rates change. Only the standard rates are ever shown: never a company's own
 * deal or the government share.
 *
 * Until the team saves, the page shows exactly what was written into the site.
 */

export type Bilingual = { en: string; ar: string };

export type PricingCard = {
  id: string;
  audience: Bilingual;
  price: Bilingual;
  note: Bilingual;
  points: Bilingual[];
  buttonText: Bilingual;
  /** A path on this website, like /create-account. Never another site. */
  buttonLink: string;
  featured: boolean;
  visible: boolean;
  order: number;
};

export type PricingFaq = { question: Bilingual; answer: Bilingual };

export type PricingHero = { title: Bilingual; accent: Bilingual; lead: Bilingual };

export type PricingPageContent = {
  hero: PricingHero;
  cards: PricingCard[];
  faq: PricingFaq[];
  updatedBy: { name: string; at: string } | null;
};

export const PRICING_LIMITS = {
  cards: 6, points: 6, faq: 12,
  audience: 40, price: 60, note: 120, point: 120, buttonText: 40, buttonLink: 200,
  heroTitle: 80, heroAccent: 80, heroLead: 240, question: 200, answer: 800,
} as const;

/** The words that can stand in text and are filled from the standard rates. */
export const PRICING_PLACEHOLDERS = ["{brandPercent}", "{ownerPercent}"] as const;

const SETTING_ID = "pricing-page";
const both = (en: string, ar: string): Bilingual => ({ en, ar });

/**
 * What the site showed before the page could be edited, word for word, with the
 * Arabic the site already had for each line (from the web app's site-ar.json).
 */
export function defaultPricingPage(): PricingPageContent {
  return {
    hero: {
      title: both("Free to join.", "الانضمام مجاني."),
      accent: both("Pay per booking.", "ادفع لكل حجز."),
      lead: both("You see the full price before you send anything.", "ترى السعر الكامل قبل أن ترسل أي شيء."),
    },
    cards: [
      {
        id: "brands", order: 0, featured: true, visible: true,
        audience: both("Brands", "العلامات التجارية"),
        price: both("Free to join", "التسجيل مجاني"),
        note: both("Pay per booking", "ادفع لكل حجز"),
        points: [
          both("Screen's daily price", "السعر اليومي للشاشة"),
          both("Small service fee", "رسوم خدمة بسيطة"),
          both("VAT shown up front", "ضريبة القيمة المضافة ظاهرة من البداية"),
        ],
        buttonText: both("Start advertising", "ابدأ الإعلان"),
        buttonLink: "/create-account",
      },
      {
        id: "agencies", order: 1, featured: false, visible: true,
        audience: both("Agencies", "الوكالات"),
        price: both("Free to join", "التسجيل مجاني"),
        note: both("Pay per client booking", "ادفع عن كل حجز لعميل"),
        points: [
          both("Same prices as brands", "نفس أسعار العلامات التجارية"),
          both("All clients in one login", "كل العملاء بحساب واحد"),
          both("Book for any client", "احجز لأي عميل"),
        ],
        buttonText: both("Create an agency account", "أنشئ حساب وكالة"),
        buttonLink: "/create-account?as=agency",
      },
      {
        id: "owners", order: 2, featured: false, visible: true,
        audience: both("Screen owners", "مالكو الشاشات"),
        price: both("Free to list", "الإدراج مجاني"),
        note: both("Commission per booking", "عمولة على كل حجز"),
        points: [
          both("You set the daily price", "أنت تحدد السعر اليومي"),
          both("Brands pay up front", "العلامات التجارية تدفع مقدمًا"),
          both("Payout after each booking", "تحويل المستحقات بعد كل حجز"),
        ],
        buttonText: both("List your screens", "اعرض شاشاتك"),
        buttonLink: "/create-account?as=publisher",
      },
    ],
    faq: [
      { question: both("What does a screen cost?", "كم تكلف الشاشة؟"), answer: both("Each owner sets a daily price. You see it on the map.", "يحدد كل صاحب شاشة سعراً يومياً، وتراه على الخريطة.") },
      { question: both("What if my ad is refused?", "ماذا لو رُفض إعلاني؟"), answer: both("You pay nothing.", "لا تدفع شيئاً.") },
      { question: both("When do I pay?", "متى أدفع؟"), answer: both("After approval, before your start date.", "بعد الموافقة وقبل تاريخ البدء.") },
    ],
    updatedBy: null,
  };
}

// ------------------------------------------------------------------ checking what the team sends

const invalid = (code: string, message: string) => new GovernanceError(422, code, message);

/** One line of text: control characters become spaces; too long is refused, never cut. */
function line(value: unknown, max: number, what: string): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw invalid("TEXT_INVALID", `${what} must be text`);
  const text = value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (text.length > max) throw invalid("TEXT_TOO_LONG", `${what} is too long. Keep it to ${max} characters.`);
  return text;
}

function bilingual(value: unknown, max: number, what: string, required = false): Bilingual {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  if (value !== undefined && value !== null && raw !== value) throw invalid("TEXT_INVALID", `${what} must have English and Arabic text`);
  const en = line(raw.en, max, `${what} (English)`);
  const ar = line(raw.ar, max, `${what} (Arabic)`);
  if (required && !en) throw invalid("TEXT_REQUIRED", `Add the English text for ${what.toLowerCase()}`);
  return { en, ar };
}

/** A path on this website only: starts with one "/", no spaces or backslashes, so it can never send people to another site. */
export function isInternalPath(value: string): boolean {
  return value.length > 0 && value.length <= PRICING_LIMITS.buttonLink && value.startsWith("/") && !value.startsWith("//")
    && !/[\s\\\u0000-\u001f\u007f]/.test(value);
}

function link(value: unknown, what: string): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw invalid("LINK_INVALID", `${what} must be a path on this website, like /create-account`);
  const path = value.trim();
  if (!isInternalPath(path)) throw invalid("LINK_INVALID", `${what} must be a path on this website that starts with one "/", like /create-account`);
  return path;
}

const list = (value: unknown, what: string): unknown[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid("LIST_INVALID", `${what} must be a list`);
  return value;
};

function card(value: unknown, index: number, used: Set<string>): PricingCard {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid("CARD_INVALID", `Card ${index + 1} is not a card`);
  const raw = value as Record<string, unknown>;
  const name = `Card ${index + 1}`;
  const points = list(raw.points, `${name} points`);
  if (points.length > PRICING_LIMITS.points) throw invalid("TOO_MANY_POINTS", `${name} can have up to ${PRICING_LIMITS.points} points`);
  const buttonText = bilingual(raw.buttonText, PRICING_LIMITS.buttonText, `${name} button text`);
  const buttonLink = link(raw.buttonLink, `${name} button link`);
  if (Boolean(buttonText.en) !== Boolean(buttonLink)) throw invalid("BUTTON_INCOMPLETE", `${name}: give the button both its English text and its link, or neither`);
  let id = typeof raw.id === "string" && /^[a-z0-9-]{1,40}$/.test(raw.id) ? raw.id : `card-${randomUUID().slice(0, 8)}`;
  while (used.has(id)) id = `card-${randomUUID().slice(0, 8)}`;
  used.add(id);
  const order = Number(raw.order);
  return {
    id,
    audience: bilingual(raw.audience, PRICING_LIMITS.audience, `${name} audience`, true),
    price: bilingual(raw.price, PRICING_LIMITS.price, `${name} price`, true),
    note: bilingual(raw.note, PRICING_LIMITS.note, `${name} note`),
    points: points.map((point, n) => bilingual(point, PRICING_LIMITS.point, `${name} point ${n + 1}`, true)),
    buttonText,
    buttonLink,
    featured: raw.featured === true,
    visible: raw.visible !== false,
    order: Number.isFinite(order) ? order : index,
  };
}

/** Checks a whole page sent by the team. Anything wrong is refused with a message that says what to fix. */
export function readPricingPage(input: Record<string, unknown>): Omit<PricingPageContent, "updatedBy"> {
  const heroRaw = input.hero && typeof input.hero === "object" && !Array.isArray(input.hero) ? input.hero as Record<string, unknown> : null;
  if (!heroRaw) throw invalid("HERO_REQUIRED", "Add the page title");
  const hero: PricingHero = {
    title: bilingual(heroRaw.title, PRICING_LIMITS.heroTitle, "Page title", true),
    accent: bilingual(heroRaw.accent, PRICING_LIMITS.heroAccent, "Highlighted title"),
    lead: bilingual(heroRaw.lead, PRICING_LIMITS.heroLead, "Line under the title"),
  };
  const rawCards = list(input.cards, "Cards");
  if (rawCards.length > PRICING_LIMITS.cards) throw invalid("TOO_MANY_CARDS", `The page can have up to ${PRICING_LIMITS.cards} cards`);
  const used = new Set<string>();
  const cards = rawCards.map((raw, index) => card(raw, index, used))
    .sort((a, b) => a.order - b.order)
    .map((row, index) => ({ ...row, order: index }));
  const rawFaq = list(input.faq, "Questions");
  if (rawFaq.length > PRICING_LIMITS.faq) throw invalid("TOO_MANY_QUESTIONS", `The page can have up to ${PRICING_LIMITS.faq} questions`);
  const faq = rawFaq.map((raw, index) => {
    const row = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
    if (!row) throw invalid("QUESTION_INVALID", `Question ${index + 1} is not a question`);
    return {
      question: bilingual(row.question, PRICING_LIMITS.question, `Question ${index + 1}`, true),
      answer: bilingual(row.answer, PRICING_LIMITS.answer, `Answer ${index + 1}`, true),
    };
  });
  return { hero, cards, faq };
}

// ------------------------------------------------------------------ reading and saving

export async function pricingPage(): Promise<PricingPageContent> {
  const found = await recordStore().get<PricingPageContent>("setting", SETTING_ID);
  return found ? { ...defaultPricingPage(), ...found.data } : defaultPricingPage();
}

/** The two standard rates, as shown to everyone. A company's own deal and the government share are never included. */
export async function standardRates(): Promise<{ brandPercent: number; ownerPercent: number }> {
  const settings = await commissionSettings();
  return { brandPercent: settings.brandPercent, ownerPercent: settings.ownerPercent };
}

const percentText = (value: number) => String(Math.round(value * 100) / 100);

/** Puts the standard rates where the text says {brandPercent} or {ownerPercent}. */
export function fillRates(text: string, rates: { brandPercent: number; ownerPercent: number }): string {
  return text.replace(/\{(brandPercent|ownerPercent)\}/g, (_all, name: "brandPercent" | "ownerPercent") => percentText(rates[name]));
}

const filled = (value: Bilingual, rates: { brandPercent: number; ownerPercent: number }): Bilingual => ({ en: fillRates(value.en, rates), ar: fillRates(value.ar, rates) });

/** What anyone may see: the visible cards in order, the questions, the title and the two standard rates. */
export async function publicPricing() {
  const [page, rates] = await Promise.all([pricingPage(), standardRates()]);
  return {
    hero: { title: filled(page.hero.title, rates), accent: filled(page.hero.accent, rates), lead: filled(page.hero.lead, rates) },
    cards: page.cards.filter((row) => row.visible).sort((a, b) => a.order - b.order).map((row) => ({
      id: row.id, featured: row.featured, buttonLink: row.buttonLink,
      audience: filled(row.audience, rates), price: filled(row.price, rates), note: filled(row.note, rates),
      points: row.points.map((point) => filled(point, rates)), buttonText: filled(row.buttonText, rates),
    })),
    faq: page.faq.map((row) => ({ question: filled(row.question, rates), answer: filled(row.answer, rates) })),
    rates,
    updatedAt: page.updatedBy?.at ?? null,
  };
}

function teamOnly(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team edits the pricing page");
}

/** What the team's editor needs: the page as saved, what it started as, and the rates the placeholders use. */
export async function pricingPageForTeam(session: SessionClaims) {
  teamOnly(session);
  const [page, rates] = await Promise.all([pricingPage(), standardRates()]);
  return { page, defaults: defaultPricingPage(), rates, placeholders: PRICING_PLACEHOLDERS, limits: PRICING_LIMITS, canEdit: isOrkivaAdministrator(session) };
}

export async function savePricingPage(session: SessionClaims, input: Record<string, unknown>) {
  teamOnly(session);
  if (!isOrkivaAdministrator(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA administrator changes the public pricing page");
  const next = readPricingPage(input);
  return withLock(`setting:${SETTING_ID}`, async () => {
    const at = new Date().toISOString();
    const existing = await recordStore().get<PricingPageContent>("setting", SETTING_ID);
    const record: StoredRecord<PricingPageContent> = {
      kind: "setting", id: SETTING_ID, organizationId: "orkiva", status: "active",
      createdAt: existing?.createdAt ?? at, updatedAt: at,
      data: { ...next, updatedBy: { name: session.name, at } },
    };
    await recordStore().put(record);
    await logAction(session, "pricing_page.saved", SETTING_ID, {
      cards: next.cards.map((row) => ({ id: row.id, audience: row.audience.en, visible: row.visible, featured: row.featured })),
      questions: next.faq.length,
    });
    return pricingPageForTeam(session);
  });
}
