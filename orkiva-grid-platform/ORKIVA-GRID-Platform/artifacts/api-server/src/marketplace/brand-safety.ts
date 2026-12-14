import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { governanceStore } from "../governance/store";
import { detailsOf, isPrinted, type Listing, type ScreenDetails } from "./commerce";
import { checkArabicText, hasArabic } from "./arabic-text";
import { countryOr, type Country } from "./countries";
import { recordStore, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";

/**
 * Brand safety and the ad check, all run on ORKIVA's own servers.
 *
 * Screen owners say what they won't show: topics (alcohol, gambling, fast food
 * near schools...), and any brands or words, such as a tenant's competitors.
 * Screens near schools and kids areas keep products that can't be advertised
 * to children off them unless the owner turns that off.
 *
 * Before a brand sends an ad, the check reads the words on the ad and the file
 * itself (its size in pixels and, for videos, its length) and compares them
 * with every picked screen: the owner's rules, the screen's shape, how long
 * each ad shows, and how many words a passer-by can read. Nothing is sent to
 * an outside service.
 */

export type TopicId = "alcohol" | "gambling" | "tobacco" | "pork" | "revealing" | "dating" | "politics-religion" | "energy-drinks" | "fast-food" | "weight-loss" | "crypto" | "weapons";

export const TOPICS: Array<{ id: TopicId; label: string; kids: boolean; pattern: RegExp }> = [
  { id: "alcohol", label: "Alcohol", kids: true, pattern: /\b(alcohol\w*|beers?|wines?|vodka|whisk(?:e)?y|gin|rum|tequila|champagne|cocktails?|happy hour|brewery|liquor)\b|كحول|خمر|بيرة|نبيذ/i },
  { id: "gambling", label: "Gambling, betting or lotteries", kids: true, pattern: /\b(casino|betting|bet now|wager|gambl\w*|jackpot|sportsbook|poker|slot machines?|lottery|raffle draw)\b|قمار|رهان|مراهنة|يانصيب/i },
  { id: "tobacco", label: "Tobacco, vaping or shisha", kids: true, pattern: /\b(tobacco|cigarettes?|cigars?|vap(?:e|es|ing)|e-?cig\w*|shisha|hookah|nicotine)\b|تبغ|سجائر|شيشة|تدخين/i },
  { id: "pork", label: "Pork products", kids: false, pattern: /\b(pork|bacon|ham|prosciutto|pepperoni|salami)\b|خنزير/i },
  { id: "revealing", label: "Swimwear, lingerie or revealing images", kids: true, pattern: /\b(lingerie|bikinis?|swimwear|underwear|nud\w*|sexy|seductive|topless)\b/i },
  { id: "dating", label: "Dating apps", kids: true, pattern: /\b(dating( app)?|hook ?up|find (a )?date|singles near)\b|تعارف/i },
  { id: "politics-religion", label: "Political or religious messages", kids: false, pattern: /\b(election|vote for|political party|campaign rally|protest|religio\w*|church|temple|sectarian)\b|انتخاب|حزب/i },
  { id: "energy-drinks", label: "Energy drinks", kids: true, pattern: /\b(energy drinks?|red ?bull|monster energy|caffeine boost|xxl energy|power horse)\b|مشروب طاقة|مشروبات الطاقة/i },
  { id: "fast-food", label: "Fast food, sweets and sugary drinks", kids: true, pattern: /\b(burgers?|fries|fried chicken|nuggets|pizza|donuts?|doughnuts?|milkshakes?|soda|soft drinks?|cola|candy|sweets|chocolate bars?|fast food)\b|برجر|بيتزا|وجبات سريعة|حلويات/i },
  { id: "weight-loss", label: "Weight loss and cosmetic surgery", kids: true, pattern: /\b(weight loss|lose \d+ ?kg|slimming|diet pills?|fat burn\w*|liposuction|botox|dermal fillers?|cosmetic surgery|nose job)\b|تخسيس|إنقاص الوزن|تجميل/i },
  { id: "crypto", label: "Crypto and trading", kids: true, pattern: /\b(crypto\w*|bitcoin|token sale|nft|forex|trading signals|guaranteed returns?)\b|عملات رقمية/i },
  { id: "weapons", label: "Weapons, including toy guns", kids: false, pattern: /\b(guns?|rifles?|firearms?|ammo|ammunition|knives|weapons?|airsoft|paintball)\b|أسلحة|سلاح/i },
];
const TOPIC_IDS = new Set<string>(TOPICS.map((topic) => topic.id));
const KIDS_TOPICS = TOPICS.filter((topic) => topic.kids).map((topic) => topic.id);
/** Places near a screen that mean children walk past it. */
const CHILD_PLACES = new Set(["school", "kids"]);

export type BrandRules = {
  topics: TopicId[];
  /** Brands or words the owner won't show, such as a tenant's competitors. */
  words: string[];
  /** Keep products that can't be advertised to children off screens near schools and kids areas. */
  protectKids: boolean;
  updatedBy?: { name: string; at: string };
};

export const defaultRules = (): BrandRules => ({ topics: [], words: [], protectKids: true });
const settingId = (organizationId: string) => `brand-rules:${organizationId}`;
const MAX_WORDS = 50;

export async function rulesOf(organizationId: string): Promise<BrandRules> {
  const found = await recordStore().get<BrandRules>("setting", settingId(organizationId));
  return { ...defaultRules(), ...(found?.data ?? {}) };
}

function ownerOnly(session: SessionClaims) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only screen owners set what their screens show");
}

export async function myRules(session: SessionClaims) {
  ownerOnly(session);
  return { rules: await rulesOf(session.organizationId), topics: TOPICS.map(({ id, label, kids }) => ({ id, label, kids })) };
}

export async function setMyRules(session: SessionClaims, input: Record<string, unknown>) {
  ownerOnly(session);
  const current = await rulesOf(session.organizationId);
  const topics = input.topics === undefined ? current.topics
    : Array.isArray(input.topics) ? [...new Set(input.topics.map((id) => clean(id, 30)))] : null;
  if (!topics || topics.some((id) => !TOPIC_IDS.has(id))) throw new GovernanceError(422, "TOPIC_INVALID", "Pick topics from the list");
  let words = current.words;
  if (input.words !== undefined) {
    const raw = Array.isArray(input.words) ? input.words : typeof input.words === "string" ? input.words.split(/[\n,]+/) : null;
    if (!raw) throw new GovernanceError(422, "WORDS_INVALID", "List the brands or words, one per line");
    words = [...new Set(raw.map((word) => clean(word, 40).replace(/\s+/g, " ")).filter((word) => word.length >= 2))];
    if (words.length > MAX_WORDS) throw new GovernanceError(422, "WORDS_TOO_MANY", `List at most ${MAX_WORDS} brands or words`);
  }
  const protectKids = typeof input.protectKids === "boolean" ? input.protectKids : current.protectKids;
  const at = new Date().toISOString();
  const rules: BrandRules = { topics: topics as TopicId[], words, protectKids, updatedBy: { name: session.name, at } };
  const id = settingId(session.organizationId);
  const existing = await recordStore().get<BrandRules>("setting", id);
  const record: StoredRecord<BrandRules> = { kind: "setting", id, organizationId: session.organizationId, status: "active", createdAt: existing?.createdAt ?? at, updatedAt: at, data: rules };
  await recordStore().put(record);
  await logAction(session, "brand-rules.set", id, { topics: rules.topics.length, words: rules.words.length, protectKids });
  return { rules, topics: TOPICS.map(({ id: topicId, label, kids }) => ({ id: topicId, label, kids })) };
}

// ------------------------------------------------------------------ reading the file

export type MediaFacts = { kind: "image" | "video" | "unknown"; width: number | null; height: number | null; seconds: number | null; bytes: number };

/** Reads the size of a PNG, JPEG, WebP or MP4 and the length of an MP4 from its own bytes. */
export function mediaFacts(bytes: Buffer, mime: string): MediaFacts {
  const facts: MediaFacts = { kind: mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : "unknown", width: null, height: null, seconds: null, bytes: bytes.length };
  try {
    if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString("ascii", 12, 16) === "IHDR") {
      facts.width = bytes.readUInt32BE(16); facts.height = bytes.readUInt32BE(20);
    } else if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let at = 2;
      while (at + 9 < bytes.length) {
        if (bytes[at] !== 0xff) { at += 1; continue; }
        const marker = bytes[at + 1]!;
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
        const length = bytes.readUInt16BE(at + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          facts.height = bytes.readUInt16BE(at + 5); facts.width = bytes.readUInt16BE(at + 7);
          break;
        }
        at += 2 + length;
      }
    } else if (bytes.length > 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
      const chunk = bytes.toString("ascii", 12, 16);
      if (chunk === "VP8X") { facts.width = 1 + bytes.readUIntLE(24, 3); facts.height = 1 + bytes.readUIntLE(27, 3); }
      else if (chunk === "VP8L") { const b = bytes.readUInt32LE(21); facts.width = 1 + (b & 0x3fff); facts.height = 1 + ((b >> 14) & 0x3fff); }
      else if (chunk === "VP8 ") { facts.width = bytes.readUInt16LE(26) & 0x3fff; facts.height = bytes.readUInt16LE(28) & 0x3fff; }
    } else if (bytes.length > 12 && bytes.toString("ascii", 4, 8) === "ftyp") {
      readMp4(bytes, 0, bytes.length, facts, 0);
    }
  } catch { /* a file we can't read is checked on words alone */ }
  if (facts.width !== null && (facts.width <= 0 || facts.width > 20_000)) facts.width = facts.height = null;
  return facts;
}

const MP4_CONTAINERS = new Set(["moov", "trak", "mdia"]);
function readMp4(bytes: Buffer, start: number, end: number, facts: MediaFacts, depth: number) {
  let at = start;
  while (at + 8 <= end && depth < 6) {
    let size = bytes.readUInt32BE(at);
    const type = bytes.toString("ascii", at + 4, at + 8);
    let header = 8;
    if (size === 1) { size = Number(bytes.readBigUInt64BE(at + 8)); header = 16; }
    if (size === 0) size = end - at;
    if (size < header || at + size > end) return;
    const body = at + header;
    if (type === "mvhd") {
      const version = bytes[body]!;
      const scale = version === 1 ? bytes.readUInt32BE(body + 20) : bytes.readUInt32BE(body + 12);
      const duration = version === 1 ? Number(bytes.readBigUInt64BE(body + 24)) : bytes.readUInt32BE(body + 16);
      if (scale > 0) facts.seconds = Math.round((duration / scale) * 10) / 10;
    } else if (type === "tkhd") {
      const version = bytes[body]!;
      const offset = body + (version === 1 ? 88 : 76);
      const width = bytes.readUInt32BE(offset) / 65536;
      const height = bytes.readUInt32BE(offset + 4) / 65536;
      if (width > 0 && height > 0 && facts.width === null) { facts.width = Math.round(width); facts.height = Math.round(height); }
    } else if (MP4_CONTAINERS.has(type)) readMp4(bytes, body, at + size, facts, depth + 1);
    at += size;
  }
}

export function bytesOfDataUrl(dataUrl: unknown): { mime: string; bytes: Buffer } | null {
  if (typeof dataUrl !== "string") return null;
  const match = /^data:([\w/+.-]+);base64,/.exec(dataUrl.slice(0, 100));
  if (!match) return null;
  return { mime: match[1]!, bytes: Buffer.from(dataUrl.slice(match[0].length), "base64") };
}

// ------------------------------------------------------------------ the check

export type CheckLevel = "blocked" | "fix" | "tip";
export type AdCheckFinding = {
  id: string;
  level: CheckLevel;
  /** Who it comes from: the screen owner's rules, the screen itself, or the country. */
  from: "owner" | "screen" | "country";
  title: string;
  detail: string;
  screens: Array<{ id: string; name: string }>;
  matched?: string[];
};

export type AdCheck = {
  /** Screens whose owner won't show this ad. */
  blockedScreens: Array<{ id: string; name: string; owner: string; reasons: string[] }>;
  findings: AdCheckFinding[];
  media: MediaFacts | null;
  /** One line a person can read. */
  summary: string;
};

type ScreenInfo = { id: string; name: string; owner: string; ownerId: string; venue: string; details: ScreenDetails; country: Country };

async function screenInfo(ids: string[]): Promise<ScreenInfo[]> {
  const store = governanceStore();
  const out: ScreenInfo[] = [];
  for (const id of ids) {
    const screen = await store.getScreen(id);
    if (!screen) continue;
    const listing = await recordStore().get<Listing>("listing", id);
    out.push({
      id, name: screen.name, owner: listing?.data.ownerName ?? screen.ownerOrganizationName, ownerId: listing?.data.ownerOrganizationId ?? screen.ownerOrganizationId,
      venue: `${screen.venue} ${listing?.data.venue ?? ""}`, details: detailsOf(listing?.data), country: countryOr(listing?.data.country ?? screen.country),
    });
  }
  return out;
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole words for Latin letters; plain containment for Arabic, which joins words to prefixes. */
function wordPattern(word: string): RegExp {
  return /[؀-ۿ]/.test(word) ? new RegExp(escape(word), "i") : new RegExp(`(^|[^\\p{L}\\p{N}])${escape(word)}(?=$|[^\\p{L}\\p{N}])`, "iu");
}
const matchesOf = (pattern: RegExp, text: string) => [...new Set([...text.matchAll(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`))].map((m) => m[0].trim()).filter(Boolean))].slice(0, 5);

/** The size an ad should be for a screen: its resolution, or a common size for its orientation. */
export function targetOf(details: ScreenDetails): { width: number; height: number } | null {
  const exact = parseResolution(details.resolution);
  if (exact) return exact;
  return details.orientation === "portrait" ? { width: 1080, height: 1920 } : details.orientation === "landscape" ? { width: 1920, height: 1080 } : null;
}

const parseResolution = (value: string) => {
  const match = /(\d{2,5})\s*[x×*]\s*(\d{2,5})/i.exec(value);
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null;
};
const ROADSIDE = /\b(road|roadside|highway|freeway|street|bridge|motorway)\b|طريق|شارع/i;

function addTo(list: AdCheckFinding[], finding: Omit<AdCheckFinding, "screens">, screen: { id: string; name: string }) {
  const found = list.find((item) => item.id === finding.id);
  if (found) { if (!found.screens.some((s) => s.id === screen.id)) found.screens.push(screen); return; }
  list.push({ ...finding, screens: [screen] });
}

/**
 * Checks an ad against the picked screens. `text` is everything known about
 * what the ad says and shows: its name, its words and any text read from it.
 */
export async function checkAd(input: { screens: string[]; text: string; media?: MediaFacts | null; screenMedia?: Map<string, MediaFacts> }): Promise<AdCheck> {
  const screens = await screenInfo(input.screens);
  const text = input.text.slice(0, 4_000);
  const rulesByOwner = new Map<string, BrandRules>();
  for (const owner of new Set(screens.map((s) => s.ownerId))) rulesByOwner.set(owner, await rulesOf(owner));

  const blocked: AdCheck["blockedScreens"] = [];
  const findings: AdCheckFinding[] = [];
  const topicHits = new Map<TopicId, string[]>();
  for (const topic of TOPICS) { const hit = matchesOf(topic.pattern, text); if (hit.length) topicHits.set(topic.id, hit); }

  for (const screen of screens) {
    const rules = rulesByOwner.get(screen.ownerId) ?? defaultRules();
    const reasons: string[] = [];
    const nearChildren = (screen.details.nearby ?? []).some((tag) => CHILD_PLACES.has(tag));
    for (const [topicId, hit] of topicHits) {
      const label = TOPICS.find((topic) => topic.id === topicId)!.label;
      if (rules.topics.includes(topicId)) {
        reasons.push(`${screen.owner} doesn't show ${label.toLowerCase()}`);
        addTo(findings, { id: `owner-topic-${topicId}`, level: "blocked", from: "owner", title: `${label}: not accepted by the owner`, detail: "The screen owner has said they don't show this.", matched: hit }, screen);
      } else if (rules.protectKids && nearChildren && KIDS_TOPICS.includes(topicId)) {
        reasons.push(`it's near a school or kids area, and ${label.toLowerCase()} can't be shown to children`);
        addTo(findings, { id: `kids-${topicId}`, level: "blocked", from: "owner", title: `${label}: not near schools or kids areas`, detail: "These screens are near a school or kids area, so products that can't be advertised to children are kept off them.", matched: hit }, screen);
      }
    }
    const words = rules.words.filter((word) => wordPattern(word).test(text));
    if (words.length) {
      reasons.push(`${screen.owner} doesn't accept ${words.join(", ")}`);
      addTo(findings, { id: `owner-words-${screen.ownerId}`, level: "blocked", from: "owner", title: `${screen.owner} doesn't accept this brand`, detail: "The owner keeps some brands off their screens, often a tenant's competitors.", matched: words.slice(0, 5) }, screen);
    }
    if (reasons.length) blocked.push({ id: screen.id, name: screen.name, owner: screen.owner, reasons });

    // How it will look on this screen: its own resized version, if it has one.
    const media = input.screenMedia?.get(screen.id) ?? input.media;
    const target = parseResolution(screen.details.resolution);
    const shape = target ? target.width / target.height : screen.details.orientation === "portrait" ? 9 / 16 : screen.details.orientation === "landscape" ? 16 / 9 : null;
    if (media?.width && media.height && shape) {
      const adShape = media.width / media.height;
      const off = Math.abs(Math.log(adShape / shape));
      if ((adShape > 1) !== (shape > 1) && off > 0.2) addTo(findings, { id: "shape-turned", level: "fix", from: "screen", title: `${shape > 1 ? "Landscape" : "Portrait"} screens, ${adShape > 1 ? "landscape" : "portrait"} ad`, detail: `Your ad is ${media.width}×${media.height}. On these screens it shows small with wide empty bands. Make a ${shape > 1 ? "landscape" : "portrait"} version.` }, screen);
      else if (off > 0.15) addTo(findings, { id: "shape-off", level: "tip", from: "screen", title: "Different shape from the screen", detail: `Your ad is ${media.width}×${media.height}${target ? `; these screens are ${target.width}×${target.height}` : ""}. It shows with empty bands at the sides or top.` }, screen);
      if (target && !isPrinted(screen.details) && media.width < target.width * 0.6 && media.height < target.height * 0.6)
        addTo(findings, { id: "too-small", level: "tip", from: "screen", title: "Smaller than the screen", detail: `Your ad is ${media.width}×${media.height} and these screens are ${target.width}×${target.height}, so it may look soft. Send it at the screen's size if you can.` }, screen);
    }
    if (media?.kind === "video" && media.seconds && !isPrinted(screen.details) && media.seconds > screen.details.spotSeconds + 0.5)
      addTo(findings, { id: `video-long-${screen.details.spotSeconds}`, level: "fix", from: "screen", title: `Video longer than the ${screen.details.spotSeconds}-second slot`, detail: `Your video is ${media.seconds} seconds and these screens show each ad for ${screen.details.spotSeconds} seconds, so the end is cut. Put the message in the first ${screen.details.spotSeconds} seconds.` }, screen);
    if (media?.kind === "image" && isPrinted(screen.details) && media.width && screen.details.widthM && media.width / screen.details.widthM < 400)
      addTo(findings, { id: "print-low-res", level: "fix", from: "screen", title: "Too few pixels to print this big", detail: `Your picture is ${media.width} pixels wide for a ${screen.details.widthM} m board. Printers usually want at least 400 pixels for each metre of width, so send the full-size print file.` }, screen);

    const adWords = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    if (ROADSIDE.test(screen.venue) && adWords > 7)
      addTo(findings, { id: "roadside-words", level: "tip", from: "screen", title: "Many words for a roadside screen", detail: `Drivers read about seven words in a glance; your ad has about ${adWords}. Keep the brand and one message.` }, screen);
    if ((screen.country === "AE" || screen.country === "SA") && /[A-Za-z]{3,}/.test(text) && !hasArabic(text))
      addTo(findings, { id: "arabic", level: "fix", from: "country", title: "No Arabic words", detail: "Approvers in the UAE and Saudi Arabia usually ask for the message in Arabic too. Add an Arabic line, or tell us the Arabic text on the picture." }, screen);
  }

  // Broken Arabic is checked once for the ad and applies to every picked screen.
  if (screens.length) for (const issue of checkArabicText(text)) {
    for (const screen of screens) addTo(findings, { id: issue.id, level: issue.level, from: "country", title: issue.title, detail: issue.detail, matched: issue.matched }, screen);
  }

  const order: Record<CheckLevel, number> = { blocked: 0, fix: 1, tip: 2 };
  findings.sort((a, b) => order[a.level] - order[b.level]);
  const fixes = findings.filter((f) => f.level === "fix").length;
  const summary = blocked.length
    ? `${blocked.length === screens.length ? (screens.length === 1 ? "This screen doesn't" : `None of the ${screens.length} screens`) : `${blocked.length} of ${screens.length} screens ${blocked.length === 1 ? "doesn't" : "don't"}`} accept this ad. Remove ${blocked.length === 1 ? "it" : "them"} to send.`
    : fixes ? `Fits the screens, with ${fixes} ${fixes === 1 ? "thing" : "things"} to fix before approval.` : "Fits every screen you picked.";
  return { blockedScreens: blocked, findings, media: input.media ?? null, summary };
}

/** Sizes the browser measured itself, so the file isn't sent twice. */
function readMedia(value: unknown): MediaFacts | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 10) / 10 : null);
  const kind = raw.kind === "image" || raw.kind === "video" ? raw.kind : "unknown";
  const width = num(raw.width, 20_000);
  const height = num(raw.height, 20_000);
  return { kind, width: width && height ? Math.round(width) : null, height: width && height ? Math.round(height) : null, seconds: kind === "video" ? num(raw.seconds, 3_600) : null, bytes: 0 };
}

/** The check a brand runs before sending: nothing is stored. */
export async function previewAdCheck(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only brands and agencies check ads before sending");
  const screens = Array.isArray(input.screens) ? [...new Set(input.screens.map((id) => clean(id, 20)).filter(Boolean))].slice(0, 500) : [];
  if (!screens.length) throw new GovernanceError(422, "SCREENS_REQUIRED", "Pick at least one screen");
  const file = bytesOfDataUrl(input.dataUrl);
  const media = file ? mediaFacts(file.bytes, file.mime) : readMedia(input.media);
  const screenMedia = new Map<string, MediaFacts>();
  if (Array.isArray(input.versions)) for (const raw of input.versions.slice(0, 12) as Array<Record<string, unknown>>) {
    const facts = readMedia({ kind: "image", width: raw?.width, height: raw?.height });
    if (!facts?.width || !Array.isArray(raw.screens)) continue;
    for (const id of raw.screens) if (typeof id === "string" && screens.includes(id)) screenMedia.set(id, facts);
  }
  return checkAd({ screens, text: [clean(input.title, 120), clean(input.copy, 600)].filter(Boolean).join(" \n "), media, screenMedia });
}
