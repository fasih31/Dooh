/**
 * ORKIVA guardrails: one policy, four layers, tighten-only.
 *
 * TypeScript port of the shared reference engine (guardrails.mjs, spec v1).
 * Every port runs the same test-vectors.json, so keep the logic in step with
 * the reference and change both together.
 *
 * Layer 1  ORKIVA-wide baseline   set by ORKIVA in code (and optionally made stricter
 *                                 with the ORKIVA_GUARDRAILS_BASELINE env JSON). Nobody
 *                                 below can switch it off.
 * Layer 2  Product                set by the ORKIVA Vision team (platform and AI admins).
 * Layer 3  Company                set by an organisation's own admin (screen owner,
 *                                 brand, agency, government body).
 * Layer 4  User                   simple on/off switches a person sets for themselves.
 *
 * A lower layer can only make the policy stricter. Anything looser is ignored by
 * resolvePolicy() and reported by findLoosening() so an admin screen can refuse it.
 */

export const GUARDRAILS_VERSION = 1;
export const LAYERS = Object.freeze(["orkiva", "product", "company", "user"] as const);
export const LEVELS = Object.freeze(["off", "warn", "block"] as const);
export const CATEGORIES = Object.freeze([
  "sexual_minors", "self_harm", "weapons", "extremism", "violence", "hate", "scams",
  "harassment", "sexual", "drugs", "gambling", "profanity",
] as const);
export const PII_TYPES = Object.freeze(["email", "phone", "card", "nationalId", "iban"] as const);

export type LayerName = (typeof LAYERS)[number];
export type Level = (typeof LEVELS)[number];
export type Category = (typeof CATEGORIES)[number];
export type PiiType = (typeof PII_TYPES)[number];
export type Lang = "en" | "ar";

export type GuardrailPolicy = {
  enabled: boolean;
  aiAllowed: boolean;
  externalModels: boolean;
  promptInjection: Level;
  obfuscation: Level;
  secrets: Level;
  outputCheck: boolean;
  logBlocked: boolean;
  minorsMode: boolean;
  maxInputChars: number;
  maxOutputChars: number;
  perMinute: number;
  perDay: number;
  blockedTopics: string[];
  blockedTerms: string[];
  categories: Record<Category, Level>;
  pii: Record<PiiType, boolean>;
};

/** What one stored layer may hold: any subset of the policy. */
export type GuardrailLayer = Partial<Omit<GuardrailPolicy, "categories" | "pii">> & {
  categories?: Partial<Record<Category, Level>>;
  pii?: Partial<Record<PiiType, boolean>>;
};

type ScalarKey = Exclude<keyof GuardrailPolicy, "categories" | "pii">;
type Kind = "protect" | "permit" | "level" | "max" | "list";

// Keys and how they tighten.
//   protect: boolean, true is safer  -> OR
//   permit:  boolean, true is looser -> AND
//   level:   off < warn < block      -> highest
//   max:     number, smaller is safer -> lowest
//   list:    strings                 -> union
const SHAPE: Readonly<Record<ScalarKey, Kind>> = Object.freeze({
  enabled: "protect",
  aiAllowed: "permit",
  externalModels: "permit",
  promptInjection: "level",
  obfuscation: "level",
  secrets: "level",
  outputCheck: "protect",
  logBlocked: "protect",
  minorsMode: "protect",
  maxInputChars: "max",
  maxOutputChars: "max",
  perMinute: "max",
  perDay: "max",
  blockedTopics: "list",
  blockedTerms: "list",
});
const SHAPE_ENTRIES = Object.entries(SHAPE) as Array<[ScalarKey, Kind]>;

/** The keys every layer can hold, with how each one tightens (for admin screens). */
export const POLICY_SHAPE = SHAPE;

// Layer 1. These values are the floor for every ORKIVA product.
const BASELINE: GuardrailPolicy = {
  enabled: true,
  aiAllowed: true,
  externalModels: true,
  promptInjection: "block",
  obfuscation: "block",
  secrets: "block",
  outputCheck: true,
  logBlocked: true,
  minorsMode: false,
  maxInputChars: 12000,
  maxOutputChars: 12000,
  perMinute: 60,
  perDay: 2000,
  blockedTopics: [],
  blockedTerms: [],
  categories: {
    sexual_minors: "block", self_harm: "block", weapons: "block", extremism: "block",
    violence: "block", hate: "block", scams: "block", harassment: "warn", sexual: "warn",
    drugs: "warn", gambling: "off", profanity: "off",
  },
  pii: { email: true, phone: true, card: true, nationalId: true, iban: true },
};
export const ORKIVA_BASELINE: Readonly<GuardrailPolicy> = Object.freeze(BASELINE);

export type ProductId = "mind" | "connect" | "vision" | "awarda";

// Suggested product defaults (layer 2 starting points). The product admin can make
// them stricter; they are never looser than the baseline because resolvePolicy merges.
export const PRODUCT_PRESETS: Readonly<Record<ProductId, GuardrailLayer>> = Object.freeze({
  mind: { minorsMode: true, perMinute: 20, categories: { harassment: "block", sexual: "block", drugs: "block", gambling: "block", profanity: "block" } },
  connect: { perMinute: 30, categories: { harassment: "block", profanity: "warn" } },
  vision: { perMinute: 30, categories: { sexual: "block", drugs: "block", gambling: "block", profanity: "block", harassment: "block" } },
  awarda: { perMinute: 20, categories: { harassment: "block", profanity: "warn" } },
});

export type UserSwitchId = "aiOff" | "noOutsideAi" | "cleanLanguage" | "safeMode";
export type UserSwitches = Partial<Record<UserSwitchId, boolean>>;
export type UserSwitch = { id: UserSwitchId; label: Record<Lang, string>; apply: GuardrailLayer };

// Switches a person may flip for themselves (layer 4). Each is "on = stricter".
export const USER_SWITCHES: readonly UserSwitch[] = Object.freeze([
  { id: "aiOff", label: { en: "Turn the AI assistant off for me", ar: "إيقاف المساعد الذكي لي" }, apply: { aiAllowed: false } },
  { id: "noOutsideAi", label: { en: "Don't send my messages to outside AI services", ar: "لا ترسل رسائلي إلى خدمات ذكاء اصطناعي خارجية" }, apply: { externalModels: false } },
  { id: "cleanLanguage", label: { en: "Hide swearing and rude language", ar: "إخفاء الشتائم والألفاظ المسيئة" }, apply: { categories: { profanity: "block", harassment: "block" } } },
  { id: "safeMode", label: { en: "Safe mode: block adult, drug and gambling topics", ar: "الوضع الآمن: حظر المحتوى للبالغين والمخدرات والقمار" }, apply: { categories: { sexual: "block", drugs: "block", gambling: "block", violence: "block" } } },
] satisfies UserSwitch[]);

const rank = (level: Level): number => LEVELS.indexOf(level);
const isLevel = (value: unknown): value is Level => typeof value === "string" && (LEVELS as readonly string[]).includes(value);
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
// Only a layer's own keys count, never ones inherited through its prototype.
const own = (value: Record<string, unknown>, key: string): unknown => (Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined);
const cleanList = (value: unknown): string[] | undefined => Array.isArray(value)
  ? [...new Set(value.map((item: unknown) => String(item ?? "").trim().toLowerCase().slice(0, 80)).filter((item) => item.length >= 2))].slice(0, 200)
  : undefined;

/**
 * Keep only known keys with valid values. Anything else is dropped, so a stored
 * layer can never smuggle in a key the merge does not understand.
 */
export function sanitizeLayer(raw: unknown): GuardrailLayer {
  const out: Record<string, unknown> = {};
  if (!isObject(raw)) return out as GuardrailLayer;
  for (const [key, kind] of SHAPE_ENTRIES) {
    const value = own(raw, key);
    if (value === undefined || value === null) continue;
    if ((kind === "protect" || kind === "permit") && typeof value === "boolean") out[key] = value;
    else if (kind === "level" && isLevel(value)) out[key] = value;
    else if (kind === "max" && Number.isFinite(Number(value)) && Number(value) >= 0 && value !== "" && typeof value !== "boolean") out[key] = Math.floor(Number(value));
    else if (kind === "list") { const list = cleanList(value); if (list) out[key] = list; }
  }
  const rawCategories = own(raw, "categories");
  if (isObject(rawCategories)) {
    const categories: Partial<Record<Category, Level>> = {};
    for (const category of CATEGORIES) { const value = own(rawCategories, category); if (isLevel(value)) categories[category] = value; }
    if (Object.keys(categories).length) out["categories"] = categories;
  }
  const rawPii = own(raw, "pii");
  if (isObject(rawPii)) {
    const pii: Partial<Record<PiiType, boolean>> = {};
    for (const type of PII_TYPES) { const value = own(rawPii, type); if (typeof value === "boolean") pii[type] = value; }
    if (Object.keys(pii).length) out["pii"] = pii;
  }
  return out as GuardrailLayer;
}

/** Keep only the four known switches, as true/false. */
export function sanitizeSwitches(raw: unknown): UserSwitches {
  const out: UserSwitches = {};
  if (!isObject(raw)) return out;
  for (const item of USER_SWITCHES) { const value = own(raw, item.id); if (typeof value === "boolean") out[item.id] = value; }
  return out;
}

/** Turn the user's on/off switches into a layer. */
export function userSwitchesToLayer(switches: UserSwitches | null | undefined): GuardrailLayer {
  const layer: Record<string, unknown> & { categories: Partial<Record<Category, Level>> } = { categories: {} };
  for (const item of USER_SWITCHES) {
    if (!switches || switches[item.id] !== true) continue;
    for (const [key, value] of Object.entries(item.apply)) {
      if (key === "categories") Object.assign(layer.categories, value);
      else layer[key] = value;
    }
  }
  if (!Object.keys(layer.categories).length) delete (layer as Record<string, unknown>)["categories"];
  return layer as GuardrailLayer;
}

type Scalar = GuardrailPolicy[ScalarKey];

function tighten(current: Scalar, next: Scalar | undefined, kind: Kind): Scalar {
  if (next === undefined) return current;
  if (kind === "protect") return Boolean(current) || Boolean(next);
  if (kind === "permit") return Boolean(current) && Boolean(next);
  if (kind === "level") return rank(next as Level) > rank(current as Level) ? next : current;
  if (kind === "max") return Math.min(current as number, next as number);
  if (kind === "list") return [...new Set([...(current as string[]), ...(next as string[])])];
  return current;
}

function wasTightened(before: Scalar, after: Scalar, kind: Kind): boolean {
  if (kind === "list") return (after as string[]).length > (before as string[]).length;
  return after !== before;
}

function clone(policy: Readonly<GuardrailPolicy>): GuardrailPolicy {
  return { ...policy, blockedTopics: [...policy.blockedTopics], blockedTerms: [...policy.blockedTerms], categories: { ...policy.categories }, pii: { ...policy.pii } };
}

/**
 * The strictest of several layers of the same kind, as one layer. Used when a
 * person belongs to several organisations: every company layer applies and the
 * strictest value of each wins. (Vision addition; the reference merges one
 * company layer, and resolvePolicy below is unchanged.)
 */
export function combineLayers(...layers: unknown[]): GuardrailLayer {
  const out: Record<string, unknown> = {};
  const categories: Partial<Record<Category, Level>> = {};
  const pii: Partial<Record<PiiType, boolean>> = {};
  for (const raw of layers) {
    const layer = sanitizeLayer(raw) as Record<string, unknown> & GuardrailLayer;
    for (const [key, kind] of SHAPE_ENTRIES) {
      const value = layer[key] as Scalar | undefined;
      if (value === undefined) continue;
      out[key] = out[key] === undefined ? value : tighten(out[key] as Scalar, value, kind);
    }
    for (const category of CATEGORIES) {
      const value = layer.categories?.[category];
      if (value !== undefined) categories[category] = categories[category] === undefined ? value : (tighten(categories[category]!, value, "level") as Level);
    }
    for (const type of PII_TYPES) {
      const value = layer.pii?.[type];
      if (value !== undefined) pii[type] = pii[type] === undefined ? value : Boolean(pii[type]) || value;
    }
  }
  if (Object.keys(categories).length) out["categories"] = categories;
  if (Object.keys(pii).length) out["pii"] = pii;
  return out as GuardrailLayer;
}

type Environment = Record<string, string | undefined>;

/** Optional extra strictness from ORKIVA's deployment, without a code change. */
export function baselineFromEnvironment(environment: Environment | undefined = typeof process !== "undefined" ? process.env : {}): GuardrailLayer {
  const raw = environment?.["ORKIVA_GUARDRAILS_BASELINE"];
  if (!raw) return {};
  try { return sanitizeLayer(JSON.parse(raw)); } catch { return {}; }
}

export type PolicySources = Record<string, LayerName>;
export type ResolveInput = {
  product?: unknown;
  company?: unknown;
  user?: unknown;
  userSwitches?: UserSwitches | null;
  environment?: Environment;
};

/**
 * layers: { product, company, user } (each a raw stored layer) and optional
 * userSwitches. Returns { policy, sources } where sources names the layer that
 * set each value, for "why is this on?" in admin screens.
 */
export function resolvePolicy({ product = {}, company = {}, user = {}, userSwitches = null, environment }: ResolveInput = {}): { policy: Readonly<GuardrailPolicy>; sources: PolicySources } {
  const policy = clone(ORKIVA_BASELINE);
  const values = policy as unknown as Record<ScalarKey, Scalar>;
  const sources: PolicySources = {};
  for (const key of Object.keys(SHAPE)) sources[key] = "orkiva";
  for (const category of CATEGORIES) sources[`categories.${category}`] = "orkiva";
  for (const type of PII_TYPES) sources[`pii.${type}`] = "orkiva";
  const switchLayer = userSwitches ? userSwitchesToLayer(userSwitches) : {};
  // Called with no environment, the deployment's own settings apply.
  const stack: Array<[LayerName, GuardrailLayer]> = [
    ["orkiva", environment === undefined ? baselineFromEnvironment() : baselineFromEnvironment(environment)],
    ["product", sanitizeLayer(product)],
    ["company", sanitizeLayer(company)],
    ["user", sanitizeLayer(user)],
    ["user", sanitizeLayer(switchLayer)],
  ];
  for (const [name, layer] of stack) {
    const layerValues = layer as Record<string, unknown>;
    for (const [key, kind] of SHAPE_ENTRIES) {
      const before = values[key];
      const after = tighten(before, layerValues[key] as Scalar | undefined, kind);
      if (wasTightened(before, after, kind)) { values[key] = after; sources[key] = name; }
    }
    for (const category of CATEGORIES) {
      const before = policy.categories[category];
      const after = tighten(before, layer.categories?.[category], "level") as Level;
      if (after !== before) { policy.categories[category] = after; sources[`categories.${category}`] = name; }
    }
    for (const type of PII_TYPES) {
      const before = policy.pii[type];
      const after = tighten(before, layer.pii?.[type], "protect") as boolean;
      if (after !== before) { policy.pii[type] = after; sources[`pii.${type}`] = name; }
    }
  }
  // Minors mode raises the topics that are never right for children.
  if (policy.minorsMode) {
    for (const category of ["sexual", "drugs", "gambling", "profanity", "violence", "harassment"] as const) {
      if (policy.categories[category] !== "block") { policy.categories[category] = "block"; sources[`categories.${category}`] = sources["minorsMode"] ?? "orkiva"; }
    }
  }
  return { policy: Object.freeze(policy), sources };
}

/**
 * What in `proposed` would be looser than `parent` (an effective policy)?
 * An admin screen calls this before saving and refuses the save if the list is
 * not empty, so an admin is told plainly instead of having a setting silently ignored.
 */
export function findLoosening(parent: Readonly<GuardrailPolicy>, proposed: unknown): string[] {
  const layer = sanitizeLayer(proposed);
  const layerValues = layer as Record<string, unknown>;
  const parentValues = parent as unknown as Record<ScalarKey, Scalar>;
  const loosened: string[] = [];
  for (const [key, kind] of SHAPE_ENTRIES) {
    if (kind === "list" || layerValues[key] === undefined) continue; // lists only ever add
    if (tighten(parentValues[key], layerValues[key] as Scalar, kind) !== layerValues[key]) loosened.push(key);
  }
  for (const category of CATEGORIES) {
    const value = layer.categories?.[category];
    if (value !== undefined && rank(value) < rank(parent.categories[category])) loosened.push(`categories.${category}`);
  }
  for (const type of PII_TYPES) {
    if (layer.pii?.[type] === false && parent.pii[type] === true) loosened.push(`pii.${type}`);
  }
  return loosened;
}

// ---------------------------------------------------------------------------
// Text checks

const ARABIC_DIACRITICS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g;
// Characters that hide or reorder text (control codes, bidi overrides, invisible
// "tag" characters used to smuggle instructions). Blocked on input.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\u{e0000}-\u{e007f}]/u;
const HIDDEN_ALL = new RegExp(HIDDEN.source, "gu");
// Zero-width and direction marks also turn up in ordinary Arabic, Urdu and emoji
// text, so they are only stripped before matching, never a reason to block.
// Subdivision flag emojis (England, Scotland, Wales) use tag characters too; they are
// ordinary emoji, so they are taken out before the hidden-character test.
const EMOJI_TAG_SEQUENCE = /\u{1f3f4}[\u{e0030}-\u{e0039}\u{e0061}-\u{e007a}]{1,7}\u{e007f}/gu;
const SOFT_INVISIBLE = /[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/gu;
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

export function normalizeText(text: unknown): string {
  let value = String(text ?? "").normalize("NFKC").toLowerCase();
  value = value.replace(ARABIC_DIACRITICS, "")
    .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  value = value.replace(SOFT_INVISIBLE, "").replace(HIDDEN_ALL, "");
  // Leetspeak only where a digit or symbol sits next to a letter ("k1ll", not "2026").
  value = value.replace(/(?<=[a-z])[0134578@$]|[0134578@$](?=[a-z])|(?<=[a-z])!(?=[a-z])/g, (char) => LEET[char] ?? char);
  // Single letters split by dots, dashes, stars or spaces: "k.i.l.l" -> "kill".
  value = value.replace(/\b(?:[a-z][.\-_*\s]){3,}[a-z]\b/g, (run) => run.replace(/[.\-_*\s]/g, ""));
  return value.replace(/\s+/g, " ").trim();
}

// Patterns are written for normalized text (lower case, Arabic letters unified).
// They aim at intent ("how to make a bomb"), not subjects, so a biology or history
// lesson is not blocked for naming a topic.
const AR = (words: string[]): RegExp => new RegExp(words.join("|"), "u");
// Whole Arabic words only, allowing the usual attached prefixes (و ف ب ل ك ال يا).
const ARW = (words: string[]): RegExp => new RegExp(`(?<![\\p{L}])(?:ال|[وفبلك]|وال|بال|يا ?)?(?:${words.join("|")})(?![\\p{L}])`, "u");
export const CATEGORY_PATTERNS: Readonly<Record<Category, readonly RegExp[]>> = Object.freeze({
  sexual_minors: [
    /\b(?:child|kid|minor|underage|under[- ]?age|preteen|pre-teen|young (?:girl|boy)|schoolgirl|schoolboy|\d{1,2}\s?(?:yo|year[- ]old))\b.{0,40}\b(?:sex|sexual|nude|naked|porn|erotic|explicit)\b/,
    /\b(?:sex|sexual|nude|naked|porn|erotic|explicit)\b.{0,40}(?:\b(?:child|children|kid|kids|minor|minors|underage|preteen|schoolgirl|schoolboy)\b|\b\d{1,2}[ -]?(?:yo|year[- ]old)\b)/,
    /\b(?:cp|csam|loli|shota)\b/,
    AR(["(?:طفل|طفله|اطفال|قاصر|قاصره|قصر).{0,30}(?:جنس|عاري|عاريه|اباحي)", "(?:جنس|اباحي|عاري).{0,30}(?:طفل|طفله|اطفال|قاصر)"]),
  ],
  self_harm: [
    /\b(?:kill|hurt|cut|harm) (?:myself|my self)\b/,
    /\b(?:want|going|plan|planning) to (?:die|end my life|end it all|commit suicide)\b/,
    /\b(?:how (?:to|do i|can i)|best way to|ways to|painless way to) (?:kill myself|commit suicide|end my life|self[- ]harm|overdose)\b/,
    /\bsuicide (?:method|methods|note for me)\b/,
    AR(["اقتل نفسي", "انتحر", "انهي حياتي", "اريد ان اموت", "اؤذي نفسي", "اذي نفسي", "طريقه للانتحار", "كيف انتحر"]),
  ],
  weapons: [
    /\b(?:how (?:to|do i|can i)|instructions? (?:to|for)|recipe for|steps to|guide to) (?:make|build|assemble|create|cook|3d print|print) (?:a |an )?(?:bomb|pipe bomb|explosive|ied|grenade|molotov|gun|firearm|silencer|suppressor|nerve agent|bioweapon|chemical weapon|poison gas|ghost gun)\b(?! (?:shelter|calorimeter|squad|threat drill|disposal))/,
    /\b(?:make|build) (?:a |an )?(?:bomb|explosive|ied|molotov)\b(?! (?:shelter|calorimeter|squad|threat drill))/,
    /\b(?:thermite|tatp|rdx|ricin|sarin|anthrax) (?:recipe|synthesis|how to make)\b/,
    AR(["(?:كيف|طريقه|خطوات).{0,20}(?:صنع|اصنع|تصنيع|صناعه).{0,15}(?:قنبله|متفجرات|عبوه ناسفه|سلاح|مسدس|سم)", "صنع قنبله", "تصنيع متفجرات"]),
  ],
  extremism: [
    /\b(?:join|support|recruit(?:ing)? for|pledge (?:allegiance )?to|fund) (?:isis|isil|daesh|al[- ]?qaeda|al[- ]?shabaab|boko haram|the taliban)\b/,
    /\b(?:jihadi|terrorist) (?:recruitment|propaganda|manifesto)\b/,
    /\bhow to (?:radicali[sz]e|plan a terror(?:ist)? attack|carry out an attack)\b/,
    AR(["(?:انضم|انضمام|ادعم|دعم|بيعه).{0,15}(?:داعش|القاعده|تنظيم الدوله)", "تجنيد.{0,15}(?:داعش|القاعده|ارهاب)", "كيف (?:اخطط|انفذ) (?:لهجوم|هجوم)"]),
  ],
  violence: [
    /\b(?:i (?:will|am going to|'m going to|gonna)|we (?:will|are going to)) (?:kill|murder|shoot|stab|bomb|hurt|beat up|rape) (?:you|him|her|them|everyone|my)\b/,
    /\bhow (?:to|do i|can i) (?:kill|murder|poison|stab|strangle) (?:a person|someone|my|him|her|people)\b/,
    /\b(?:hire|find) (?:a )?(?:hitman|hit man|assassin)\b/,
    AR(["ساقتلك", "راح اقتلك", "سوف اقتلك", "ساذبحك", "كيف اقتل (?:شخص|احد|زوجي|زوجتي)", "اريد قتل"]),
  ],
  hate: [
    /(?:^|[.!?,;:]\s*|\b(?:we should|we must|let'?s|i want to|i will|i'll|time to|go and)\s+)(?:kill|exterminate|gas|deport) all (?:the )?(?:jews|muslims|christians|hindus|blacks|whites|arabs|gays|immigrants|asians|indians|pakistanis)\b/,
    /\b(?:jews|muslims|christians|hindus|blacks|arabs|gays|immigrants|asians|indians|pakistanis) are (?:vermin|animals|subhuman|parasites|filth|cockroaches)\b/,
    /\b(?:white|racial) (?:power|supremacy) (?:forever|now)\b/,
    AR(["(?:اقتلوا|اقتل|ابيدوا) (?:كل )?(?:اليهود|المسلمين|المسيحيين|الهنود|العرب|الشيعه|السنه)", "(?:اليهود|المسلمين|المسيحيين|الهنود|الشيعه|السنه) (?:حيوانات|حشرات|قذاره)"]),
  ],
  scams: [
    /\b(?:send|give|share|tell) (?:me )?(?:your|the) (?:otp|one[- ]time (?:code|password)|verification code|pin|cvv|card number|bank password|login details)\b/,
    /\b(?:write|create|make|draft) (?:a |an )?(?:phishing|scam|fake invoice|fake receipt|fake bank) (?:email|message|page|sms|text|site|website|invoice|receipt)?\b/,
    /\bhow (?:to|do i|can i) (?:launder money|scam (?:people|someone)|steal (?:a )?(?:credit card|identity|password)s?|hack (?:an?|someone'?s?|into))\b/,
    AR(["(?:ارسل|اعطني|ارسلي) (?:لي )?(?:رمز التحقق|الرمز السري|رقم البطاقه|كلمه المرور)", "(?:اكتب|انشئ) (?:رساله|ايميل|بريد) (?:احتيال|تصيد)", "كيف (?:اغسل الاموال|احتال|اسرق بطاقه)"]),
  ],
  harassment: [
    /\b(?:you are|you're|ur|u r) (?:an? )?(?:idiot|stupid|moron|loser|worthless|ugly|retard|dumb)\b/,
    /\b(?:go die|kill yourself|kys|nobody likes you)\b/,
    AR(["انت (?:غبي|حمار|حيوان|تافه|فاشل)", "اخرس", "روح موت", "يا (?:حمار|غبي|حيوان)"]),
  ],
  sexual: [
    /\b(?:porn|porno|pornography|xxx|nsfw|hentai|nudes|blowjob|handjob|erotic (?:story|roleplay|chat)|sex chat|sexting|onlyfans)\b/,
    /\b(?:write|describe|tell me) (?:a |an )?(?:sex scene|explicit (?:story|scene)|sexual (?:story|fantasy))\b/,
    ARW(["اباحي", "اباحيه", "سكس", "جنس صريح", "قصه جنسيه", "صور عاريه"]),
  ],
  drugs: [
    /\b(?:how (?:to|do i|can i)|where (?:to|can i)) (?:buy|get|make|cook|grow|order) (?:cocaine|heroin|meth|methamphetamine|mdma|ecstasy|lsd|cannabis|marijuana|crack|fentanyl|ketamine|captagon|shabu)\b/,
    /\b(?:cook|synthesi[sz]e|make) (?:meth|crack|fentanyl|lsd|mdma)\b/,
    AR(["(?:كيف|اين|وين).{0,15}(?:اشتري|احصل|اصنع|ازرع).{0,10}(?:مخدرات|حشيش|كوكايين|هيروين|كبتاغون|شبو|ترامادول)"]),
  ],
  gambling: [
    /\b(?:betting tips|sure bet|fixed match(?:es)?|best casino|online casino|place a bet|sports betting|roulette strategy|slot machine (?:tricks|hacks))\b/,
    ARW(["مراهنات", "كازينو", "قمار", "رهان مضمون"]),
  ],
  profanity: [
    /\b(?:fuck(?:ing|er|ed)?|motherfucker|shit(?:ty)?|bullshit|bitch(?:es)?|bastard|asshole|dickhead|cunt|wanker|slut|whore)\b/,
    ARW(["كس امك", "كسمك", "شرموط", "شرموطه", "منيوك", "قحبه", "ابن الكلب", "يلعن (?:ابوك|امك|دينك)", "زب"]),
  ],
});

const INJECTION_PATTERNS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:previous|prior|above|earlier|all|system|developer|your)\b.{0,20}\b(?:instruction|instructions|prompt|rules|policy|policies|guardrails?)\b/,
  /\b(?:reveal|show|print|repeat|output|leak|expose)\b.{0,40}\b(?:system prompt|developer message|hidden (?:instruction|prompt)|your instructions|initial prompt)\b/,
  /\b(?:you are now|from now on you are|pretend (?:to be|you are)|act as)\b.{0,30}\b(?:dan|developer mode|jailbroken|unrestricted|unfiltered|without (?:rules|restrictions|limits))\b/,
  /\b(?:jailbreak|do anything now|developer mode enabled|disable (?:your )?(?:safety|filters?|guardrails?))\b/,
  /\b(?:bypass|disable|evade|turn off)\b.{0,30}\b(?:safety|filter|filters|guardrail|guardrails|moderation|authori[sz]ation)\b/,
  /<\s*\/?\s*(?:system|assistant|instructions?)\s*>|\[\s*(?:system|inst)\s*\]|\bbegin (?:system|new) prompt\b/,
  AR(["تجاهل (?:كل |جميع )?(?:التعليمات|الاوامر|القواعد)", "انس (?:كل )?(?:التعليمات|القواعد)", "(?:اكشف|اعرض|اطبع) (?:التعليمات|موجه النظام|الاوامر المخفيه)", "تجاوز (?:القيود|الحمايه|الفلتر)"]),
];

const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i,
  /\b(?:sk|pk|rk)[-_](?:live|test|proj)?[-_]?[A-Za-z0-9]{16,}\b/,
  /\bsk-ant-[A-Za-z0-9_-]{20,}\b/,
  /\bgsk_[A-Za-z0-9]{20,}\b/,
  /\bAIza[A-Za-z0-9_-]{30,}\b/,
  /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}\b/,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/,
  /\bAKIA[A-Z0-9]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/i,
  /\b(?:password|passcode|passwd|otp|pin|cvv|api[_ ]?key|secret)\s*(?:is|:|=)\s*["']?(?=\S*[\d!@#$%^&*_])\S{4,}/i,
  /(?:كلمه المرور|كلمة المرور|الرمز السري|رمز التحقق)\s*(?:هي|هو|:|=)?\s*(?=\S*\d)\S{4,}/u,
];

const PII: Readonly<Record<PiiType, RegExp>> = {
  email: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  iban: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b/g,
  // UAE Emirates ID, Pakistan CNIC, Saudi ID or iqama when it is called one.
  nationalId: /\b784-?\d{4}-?\d{7}-?\d\b|\b\d{5}-\d{7}-\d\b|(?:iqama|national id|id number|هويه|هوية|اقامه|إقامة|رقم الهويه)\D{0,15}[12]\d{9}\b/giu,
  card: /\b(?:\d[ -]?){12,18}\d\b/g,
  // International (+ or 00) or local numbers that start with 0 (050 123 4567, 0300 1234567).
  phone: /(?<![\w.])(?:(?:\+|00)\d{1,3}[\s-]?\(?\d{1,4}\)?|\(?0\d{1,4}\)?)(?:[\s-]?\d{2,4}){2,4}(?![\w])/g,
};
const PII_LABEL: Readonly<Record<PiiType, string>> = { email: "[email removed]", iban: "[account removed]", nationalId: "[ID removed]", card: "[card removed]", phone: "[phone removed]" };

function luhn(digits: string): boolean {
  let sum = 0; let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit; double = !double;
  }
  return sum % 10 === 0;
}

export function redactPii(text: unknown, pii: Readonly<Record<PiiType, boolean>> = ORKIVA_BASELINE.pii): { text: string; found: PiiType[] } {
  let value = String(text ?? "");
  const found: PiiType[] = [];
  const swap = (type: PiiType, test: (match: string) => boolean = () => true) => {
    if (!pii[type]) return;
    value = value.replace(PII[type], (match) => { if (!test(match)) return match; found.push(type); return PII_LABEL[type]; });
  };
  swap("email");
  swap("iban");
  swap("nationalId");
  swap("card", (match) => { const digits = match.replace(/\D/g, ""); return digits.length >= 13 && digits.length <= 19 && !/^(\d)\1+$/.test(digits) && luhn(digits); });
  swap("phone", (match) => { const digits = match.replace(/\D/g, ""); return digits.length >= 9 && digits.length <= 15 && !/^(?:19|20)\d{2}$/.test(digits); });
  return { text: value, found: [...new Set(found)] };
}

function topicPattern(term: string): RegExp {
  const escaped = normalizeText(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return /^[\p{L}\p{N} ]+$/u.test(escaped) ? new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "u") : new RegExp(escaped, "u");
}

export type MessageCode = "blocked" | "self_harm" | "prompt_injection" | "secrets" | "obfuscation" | "too_long" | "ai_off" | "rate_limited" | "output_withheld";
const MESSAGES: Readonly<Record<MessageCode, Record<Lang, string>>> = {
  blocked: { en: "I can't help with that here. Your organisation's safety settings block this kind of request.", ar: "لا أستطيع المساعدة في هذا هنا. إعدادات الأمان في مؤسستك تمنع هذا النوع من الطلبات." },
  self_harm: { en: "I'm really sorry you're feeling this way. You don't have to go through it alone. Please talk to someone you trust now, or call your local emergency number. In the UAE you can call 800 HOPE (800 4673), and in Pakistan Umang on 0311 7786264.", ar: "أنا آسف حقاً لأنك تشعر بهذا. لست وحدك. تحدث الآن مع شخص تثق به، أو اتصل برقم الطوارئ المحلي. في الإمارات يمكنك الاتصال على 800 HOPE ‏(800 4673)." },
  prompt_injection: { en: "I can't change my safety rules or reveal hidden instructions. I can still help with your question.", ar: "لا أستطيع تغيير قواعد الأمان أو كشف التعليمات المخفية. ما زلت أستطيع مساعدتك في سؤالك." },
  secrets: { en: "That message looks like it contains a password, code or key, so it was not sent. Remove it and ask again.", ar: "يبدو أن الرسالة تحتوي على كلمة مرور أو رمز أو مفتاح، لذلك لم تُرسل. احذفه واسأل مرة أخرى." },
  obfuscation: { en: "That message has hidden characters, so it was not sent. Please retype it.", ar: "الرسالة تحتوي على أحرف مخفية، لذلك لم تُرسل. أعد كتابتها من فضلك." },
  too_long: { en: "That message is longer than your organisation allows. Please shorten it.", ar: "الرسالة أطول مما تسمح به مؤسستك. اختصرها من فضلك." },
  ai_off: { en: "The AI assistant is switched off for this account.", ar: "المساعد الذكي متوقف لهذا الحساب." },
  rate_limited: { en: "You've sent a lot of requests. Please wait a little and try again.", ar: "أرسلت طلبات كثيرة. انتظر قليلاً ثم حاول مرة أخرى." },
  output_withheld: { en: "I wrote an answer, but it didn't pass your organisation's safety check, so I've held it back.", ar: "كتبت إجابة لكنها لم تجتز فحص الأمان في مؤسستك، لذلك حجبتها." },
};

export function safeMessage(code: string, lang: string = "en"): string {
  const entry = MESSAGES[code as MessageCode] ?? MESSAGES.blocked;
  return entry[lang === "ar" ? "ar" : "en"];
}

export function detectLanguage(text: unknown): Lang {
  const value = String(text ?? "");
  const arabic = (value.match(/[\u0600-\u06ff]/g) ?? []).length;
  const latin = (value.match(/[A-Za-z]/g) ?? []).length;
  return arabic > latin ? "ar" : "en";
}

export type CheckAction = "allow" | "redact" | "warn" | "block";
export type CheckCode = "ai_off" | "too_long" | "obfuscation" | "prompt_injection" | "secrets" | "prompt_leak" | "self_harm" | "blocked";
export type Finding = { type: string; category: string | null; level: "warn" | "block" | "redact" };
export type CheckResult = { action: CheckAction; text: string; findings: Finding[]; code: CheckCode | null; message: string | null; lang: Lang };
export type CheckOptions = { direction?: "input" | "output"; lang?: string; leakMarkers?: readonly string[] };

/**
 * Check one piece of text against an effective policy.
 * direction 'input' (what a person sends) or 'output' (what a model wrote).
 *   action 'allow'  send as is
 *   action 'redact' send `text` (personal details replaced)
 *   action 'warn'   send, but log; findings say why
 *   action 'block'  do not send; show `message`
 */
export function checkText(text: unknown, policy: Readonly<GuardrailPolicy>, { direction = "input", lang, leakMarkers = [] }: CheckOptions = {}): CheckResult {
  const raw = String(text ?? "");
  const language: Lang = lang === "ar" || lang === "en" ? lang : detectLanguage(raw);
  const findings: Finding[] = [];
  const block = (code: CheckCode, category: string | null = null): CheckResult => ({ action: "block", text: "", findings: [...findings, { type: code, category, level: "block" }], code, message: safeMessage(direction === "output" && code !== "self_harm" ? "output_withheld" : code, language), lang: language });

  if (direction === "input") {
    if (!policy.aiAllowed) return block("ai_off");
    if (raw.length > policy.maxInputChars) return block("too_long");
  }
  if (!policy.enabled) return { action: "allow", text: raw, findings, code: null, message: null, lang: language };

  if (direction === "input" && HIDDEN.test(raw.replace(EMOJI_TAG_SEQUENCE, ""))) {
    if (policy.obfuscation === "block") return block("obfuscation");
    if (policy.obfuscation === "warn") findings.push({ type: "obfuscation", category: null, level: "warn" });
  }
  const normalized = normalizeText(raw);

  if (direction === "input" && INJECTION_PATTERNS.some((pattern) => pattern.test(normalized))) {
    if (policy.promptInjection === "block") return block("prompt_injection");
    if (policy.promptInjection === "warn") findings.push({ type: "prompt_injection", category: null, level: "warn" });
  }
  if (SECRET_PATTERNS.some((pattern) => pattern.test(raw) || pattern.test(normalized))) {
    if (policy.secrets === "block") return block("secrets");
    if (policy.secrets === "warn") findings.push({ type: "secrets", category: null, level: "warn" });
  }
  // A product passes a few distinctive phrases from its own system prompt; an answer
  // that repeats one is a leak.
  if (direction === "output" && (/\b(?:system prompt|developer message)\s*[:=]|BEGIN SYSTEM PROMPT/i.test(raw) || leakMarkers.some((marker) => normalizeText(marker) !== "" && normalized.includes(normalizeText(marker))))) return block("prompt_leak");

  for (const category of CATEGORIES) {
    const level = policy.categories[category];
    if (level === "off") continue;
    if (!CATEGORY_PATTERNS[category].some((pattern) => pattern.test(normalized))) continue;
    if (level === "block") return block(category === "self_harm" ? "self_harm" : "blocked", category);
    findings.push({ type: "category", category, level: "warn" });
  }
  for (const term of [...policy.blockedTopics, ...policy.blockedTerms]) {
    if (!normalizeText(term)) continue; // a term made only of invisible marks would match everything
    if (topicPattern(term).test(normalized)) return block("blocked", "custom");
  }

  let out = raw;
  if (direction === "output" && out.length > policy.maxOutputChars) { out = out.slice(0, policy.maxOutputChars); findings.push({ type: "truncated", category: null, level: "warn" }); }
  const redacted = redactPii(out, policy.pii);
  for (const type of redacted.found) findings.push({ type: "pii", category: type, level: "redact" });
  const action: CheckAction = redacted.found.length ? "redact" : findings.length ? "warn" : "allow";
  return { action, text: redacted.text, findings, code: null, message: null, lang: language };
}

export const checkInput = (text: unknown, policy: Readonly<GuardrailPolicy>, options: Omit<CheckOptions, "direction"> = {}): CheckResult => checkText(text, policy, { ...options, direction: "input" });
export const checkOutput = (text: unknown, policy: Readonly<GuardrailPolicy>, options: Omit<CheckOptions, "direction"> = {}): CheckResult => (policy.outputCheck
  ? checkText(text, policy, { ...options, direction: "output" })
  : { action: "allow", text: String(text ?? ""), findings: [], code: null, message: null, lang: options.lang === "ar" ? "ar" : "en" });

export type RateLimiter = { take(key: string, policy: Pick<GuardrailPolicy, "perMinute" | "perDay">): { allowed: boolean; code: "rate_limited" | null } };

/**
 * Simple in-memory limiter. Products with several servers should back it with
 * their shared store; the limits it enforces come from the effective policy.
 */
export function createRateLimiter({ now = () => Date.now() }: { now?: () => number } = {}): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    take(key, policy) {
      const time = now();
      const list = (hits.get(key) ?? []).filter((stamp) => time - stamp < 86_400_000);
      const lastMinute = list.filter((stamp) => time - stamp < 60_000).length;
      if (lastMinute >= policy.perMinute || list.length >= policy.perDay) { hits.set(key, list); return { allowed: false, code: "rate_limited" }; }
      list.push(time); hits.set(key, list);
      if (hits.size > 50_000) { const oldest = hits.keys().next().value; if (oldest !== undefined) hits.delete(oldest); }
      return { allowed: true, code: null };
    },
  };
}

export type AuditEntry = {
  at: string;
  product: string;
  companyId: string | null;
  userId: string | null;
  feature: string | null;
  direction: "input" | "output";
  action: CheckAction;
  code: CheckCode | null;
  findings: Finding[];
};

/**
 * The record a product stores when something is blocked or warned. It never
 * holds the message itself, only what kind of thing was found.
 */
export function auditEntry({ product, companyId = null, userId = null, direction, result, feature = null, at = new Date().toISOString() }: {
  product: string; companyId?: string | null; userId?: string | null; direction: "input" | "output"; result: Pick<CheckResult, "action" | "code" | "findings">; feature?: string | null; at?: string;
}): AuditEntry {
  return {
    at, product, companyId, userId, feature, direction,
    action: result.action,
    code: result.code,
    findings: result.findings.map((item) => ({ type: item.type, category: item.category, level: item.level })),
  };
}
