import type { SessionClaims } from "../auth/session";
import * as WORDS from "../ai/ad-words";
import { anyWords, type WordList } from "../ai/ad-words";
import { bannedWords, needsAdPermit, runContentRules, type BannedWords } from "../ai/content-rules";
import { clean, GovernanceError, logAction } from "../governance/service";
import { governanceStore } from "../governance/store";
import { detailsOf, isPrinted, type Listing, type ScreenDetails } from "./commerce";
import { checkArabicText, hasArabic } from "./arabic-text";
import { countryOr, type Country } from "./countries";
import { recordStore, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";
import { codecName, PLAYABLE_CODECS, probeVideo, type VideoCodec } from "./media-probe";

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

export const TOPICS: Array<{ id: TopicId; label: string; kids: boolean; words: WordList }> = [
  { id: "alcohol", label: "Alcohol", kids: true, words: WORDS.ALCOHOL },
  { id: "gambling", label: "Gambling, betting or lotteries", kids: true, words: WORDS.GAMBLING },
  { id: "tobacco", label: "Tobacco, vaping or shisha", kids: true, words: WORDS.TOBACCO },
  { id: "pork", label: "Pork products", kids: false, words: WORDS.PORK },
  { id: "revealing", label: "Swimwear, lingerie or revealing images", kids: true, words: WORDS.REVEALING },
  { id: "dating", label: "Dating apps", kids: true, words: WORDS.DATING },
  { id: "politics-religion", label: "Political or religious messages", kids: false, words: WORDS.POLITICS_RELIGION },
  { id: "energy-drinks", label: "Energy drinks", kids: true, words: WORDS.ENERGY_DRINKS },
  { id: "fast-food", label: "Fast food, sweets and sugary drinks", kids: true, words: WORDS.FAST_FOOD },
  { id: "weight-loss", label: "Weight loss and cosmetic surgery", kids: true, words: WORDS.WEIGHT_LOSS },
  { id: "crypto", label: "Crypto and trading", kids: true, words: WORDS.CRYPTO },
  { id: "weapons", label: "Weapons, including toy guns", kids: false, words: WORDS.WEAPONS },
];
/** The topics a text touches, with the words that say so. The words are shared with the country check (ai/ad-words.ts). */
export function topicsIn(text: string): Map<TopicId, string[]> {
  const found = new Map<TopicId, string[]>();
  for (const topic of TOPICS) { const hit = anyWords(topic.words, text).slice(0, 5); if (hit.length) found.set(topic.id, hit); }
  return found;
}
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

export type MediaFacts = {
  kind: "image" | "video" | "unknown"; width: number | null; height: number | null; seconds: number | null; bytes: number;
  /** Videos read from their own bytes on the server: how they were encoded. Absent when only the browser measured them. */
  probed?: boolean;
  codec?: VideoCodec | null;
  codecTag?: string | null;
  framesPerSecond?: number | null;
  /** True when the frame rate is variable, so framesPerSecond is an average. */
  frameRateVaries?: boolean;
};

/** Reads the size of a PNG, JPEG, WebP, MP4 or WebM, and a video's length and encoding, from its own bytes. */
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
    } else if (facts.kind === "video" || (bytes.length > 12 && bytes.toString("ascii", 4, 8) === "ftyp")) {
      const probe = probeVideo(bytes);
      facts.probed = true;
      facts.width = probe.width; facts.height = probe.height; facts.seconds = probe.seconds;
      facts.codec = probe.codec; facts.codecTag = probe.codecTag; facts.framesPerSecond = probe.framesPerSecond; facts.frameRateVaries = probe.frameRateVaries;
    }
  } catch { /* a file we can't read is checked on words alone */ }
  if (facts.width !== null && (facts.width <= 0 || facts.width > 20_000)) facts.width = facts.height = null;
  if (facts.height !== null && (facts.height <= 0 || facts.height > 20_000)) facts.width = facts.height = null;
  return facts;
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
  screens: Array<{ id: string; name: string; nameAr?: string | null }>;
  matched?: string[];
};

export type AdCheck = {
  /** Screens whose owner won't show this ad. */
  blockedScreens: Array<{ id: string; name: string; owner: string; reasons: string[] }>;
  findings: AdCheckFinding[];
  media: MediaFacts | null;
  /** One line a person can read. */
  summary: string;
  /** The words are for something that can't run on public screens in this country, so the ad can't be sent at all. */
  banned?: BannedWords;
  /** The words are about something that usually needs an ad permit, so its number is asked for. */
  permitNeeded?: boolean;
};

type ScreenInfo = { id: string; name: string; nameAr: string | null; owner: string; ownerId: string; venue: string; details: ScreenDetails; country: Country };

async function screenInfo(ids: string[]): Promise<ScreenInfo[]> {
  const [screens, listings] = await Promise.all([governanceStore().getScreens(ids), recordStore().getMany<Listing>("listing", ids)]);
  const out: ScreenInfo[] = [];
  for (const id of ids) {
    const screen = screens.get(id);
    if (!screen) continue;
    const listing = listings.get(id);
    out.push({
      id, name: screen.name, nameAr: screen.nameAr ?? null, owner: listing?.data.ownerName ?? screen.ownerOrganizationName, ownerId: listing?.data.ownerOrganizationId ?? screen.ownerOrganizationId,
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
/** Which way round something is. A 1080x1080 picture is square, not portrait. */
const shapeName = (ratio: number): "square" | "landscape" | "portrait" => (Math.abs(Math.log(ratio)) < 0.05 ? "square" : ratio > 1 ? "landscape" : "portrait");
const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);
const ROADSIDE = /\b(road|roadside|highway|freeway|street|bridge|motorway)\b|طريق|شارع/i;

function addTo(list: AdCheckFinding[], finding: Omit<AdCheckFinding, "screens">, screen: { id: string; name: string; nameAr?: string | null }) {
  // Only what the page shows: the screen's id and its names (the Arabic one for Arabic pages).
  const named = { id: screen.id, name: screen.name, nameAr: screen.nameAr ?? null };
  const found = list.find((item) => item.id === finding.id);
  if (found) { if (!found.screens.some((s) => s.id === screen.id)) found.screens.push(named); return; }
  list.push({ ...finding, screens: [named] });
}

/** A file may be shown up to twice its own size; stretched more, it looks blurred on the screen. */
const MAX_STRETCH = 2;
/** A video may run this much past the slot: players and exports round the length. */
const SLOT_TOLERANCE_SECONDS = 0.5;
/**
 * Frame rates the screens play smoothly. Above 60 the screens' player and the
 * web player drop frames; a steady rate under 10 looks jerky or means a broken
 * export. Averages of variable rate videos are rounded, so 60 is allowed a
 * little room. A variable rate video is never refused for a low average, and
 * a video whose frame rate can't be read is not refused for that alone.
 */
export const MAX_FRAMES_PER_SECOND = 60;
export const MIN_FRAMES_PER_SECOND = 10;
const FPS_TOLERANCE = 0.5;
const FPS_FIX = "Export it again at 25, 30, 50 or 60 frames a second and upload it.";

/**
 * What stops a video playing on a digital screen: a length over the screen's
 * slot, an encoding the screens' Chromium player can't play, a frame rate the
 * screens can't show smoothly, or a file whose length or encoding can't be
 * read. Each is blocked, with a plain fix.
 */
function videoProblems(media: MediaFacts, screen: ScreenInfo, findings: AdCheckFinding[]): string[] {
  const reasons: string[] = [];
  const slot = screen.details.spotSeconds;
  if (media.probed && (media.seconds === null || !media.codec)) {
    reasons.push("the video couldn't be read");
    addTo(findings, { id: "video-unreadable", level: "blocked", from: "screen", title: "We couldn't read this video", detail: "We couldn't read the video's length or how it was encoded, so the screens may not play it. Export it again as an H.264 MP4 and upload it." }, screen);
  } else if (media.probed && media.codec && !PLAYABLE_CODECS.has(media.codec)) {
    const name = codecName(media.codec);
    reasons.push(`the video is encoded as ${name}, which screens can't play`);
    addTo(findings, { id: `video-codec-${media.codec}`, level: "blocked", from: "screen", title: "Video format the screens can't play", detail: `Your video is encoded as ${name}, which the screens can't play. Export it again as an H.264 MP4 and upload it.` }, screen);
  }
  const fps = media.probed && media.codec && media.seconds !== null ? media.framesPerSecond ?? null : null;
  if (fps !== null && fps > MAX_FRAMES_PER_SECOND + FPS_TOLERANCE) {
    reasons.push(`the video's frame rate is ${fps}, more than the ${MAX_FRAMES_PER_SECOND} frames a second screens can show`);
    addTo(findings, { id: "video-fps-high", level: "blocked", from: "screen", title: "Frame rate too high for the screens", detail: `Your video's frame rate is ${fps}. The screens and the web player can't show more than ${MAX_FRAMES_PER_SECOND} frames a second smoothly. ${FPS_FIX}` }, screen);
  } else if (fps !== null && fps < MIN_FRAMES_PER_SECOND && !media.frameRateVaries) {
    reasons.push(`the video's frame rate is ${fps}, too low to play smoothly`);
    addTo(findings, { id: "video-fps-low", level: "blocked", from: "screen", title: "Frame rate too low", detail: `Your video's frame rate is ${fps}, under ${MIN_FRAMES_PER_SECOND} frames a second, so it would look jerky or the file may be damaged. ${FPS_FIX}` }, screen);
  }
  if (media.seconds !== null && media.seconds > slot + SLOT_TOLERANCE_SECONDS) {
    reasons.push(`the video is ${media.seconds} seconds, longer than this screen's ${slot}-second slot`);
    addTo(findings, { id: `video-long-${slot}`, level: "blocked", from: "screen", title: `Video longer than the ${slot}-second slot`, detail: `Your video is ${media.seconds} seconds and these screens show each ad for ${slot} seconds. Cut it to ${slot} seconds or less, or remove these screens.` }, screen);
  }
  return reasons;
}

/** The one line for a check where only the file stops the ad. */
function fileSummary(blocked: number, total: number): string {
  if (total === 1) return "This file can't play on this screen. Fix the file to send.";
  if (blocked === total) return `This file can't play on any of the ${total} screens. Fix the file to send.`;
  return blocked === 1
    ? `This file can't play on 1 of ${total} screens. Fix the file, or remove that screen to send.`
    : `This file can't play on ${blocked} of ${total} screens. Fix the file, or remove those screens to send.`;
}

/**
 * The file's own problems, which no owner workflow can lift: refuses the ad
 * with the first problem's plain fix. Run on the check before any waivers.
 */
export function refuseFileProblems(check: Pick<AdCheck, "findings">): void {
  const problems = check.findings.filter((finding) => finding.level === "blocked" && finding.from === "screen");
  if (!problems.length) return;
  const first = problems[0]!;
  const more = problems.length > 1 ? " Check the ad again to see the other problems." : "";
  throw new GovernanceError(422, "AD_FILE_BLOCKED", `${first.detail}${more}`);
}

/** Each digital screen's slot length now, in seconds: what the ad is booked for and what its approval lets it play. */
export async function slotSecondsOf(screenIds: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const listings = await recordStore().getMany<Listing>("listing", screenIds);
  for (const id of screenIds) {
    const details = detailsOf(listings.get(id)?.data);
    if (!isPrinted(details) && Number.isFinite(details.spotSeconds) && details.spotSeconds > 0) out[id] = details.spotSeconds;
  }
  return out;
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
  const fileBlocked = new Set<string>();
  const findings: AdCheckFinding[] = [];
  const topicHits = topicsIn(text);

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
    const fileReasons: string[] = [];
    const target = parseResolution(screen.details.resolution);
    const shape = target ? target.width / target.height : screen.details.orientation === "portrait" ? 9 / 16 : screen.details.orientation === "landscape" ? 16 / 9 : null;
    if (media?.width && media.height && shape) {
      const adShape = media.width / media.height;
      const off = Math.abs(Math.log(adShape / shape));
      const screenShape = shapeName(shape);
      if (shapeName(adShape) !== screenShape && off > 0.2) addTo(findings, { id: "shape-turned", level: "fix", from: "screen", title: `${capital(screenShape)} screens, ${shapeName(adShape)} ad`, detail: `Your ad is ${media.width}×${media.height}. On these screens it shows small with wide empty bands. Make a ${screenShape} version.` }, screen);
      else if (off > 0.15) addTo(findings, { id: "shape-off", level: "tip", from: "screen", title: "Different shape from the screen", detail: `Your ad is ${media.width}×${media.height}${target ? `; these screens are ${target.width}×${target.height}` : ""}. It shows with empty bands at the sides or top.` }, screen);
      // Stretched more than twice its size to fill the screen, it looks blurred: below the minimum, so it can't be sent.
      if (target && !isPrinted(screen.details) && Math.min(target.width / media.width, target.height / media.height) > MAX_STRETCH) {
        const what = media.kind === "video" ? "video" : media.kind === "image" ? "picture" : "file";
        fileReasons.push(`the ${what} is ${media.width}×${media.height}, too small for this ${target.width}×${target.height} screen`);
        addTo(findings, { id: `too-small-${target.width}x${target.height}`, level: "blocked", from: "screen", title: "Too small for the screen", detail: `Your ${what} is ${media.width}×${media.height} and these screens are ${target.width}×${target.height}. It would be stretched more than twice its size and look blurred. Send it at the screen's size, ${target.width}×${target.height}.` }, screen);
      } else if (target && !isPrinted(screen.details) && media.width < target.width * 0.6 && media.height < target.height * 0.6)
        addTo(findings, { id: "too-small", level: "tip", from: "screen", title: "Smaller than the screen", detail: `Your ad is ${media.width}×${media.height} and these screens are ${target.width}×${target.height}, so it may look soft. Send it at the screen's size if you can.` }, screen);
    }
    if (media?.kind === "video" && !isPrinted(screen.details)) fileReasons.push(...videoProblems(media, screen, findings));
    if (fileReasons.length) {
      const entry = blocked.find((item) => item.id === screen.id);
      if (entry) entry.reasons.push(...fileReasons);
      else blocked.push({ id: screen.id, name: screen.name, owner: screen.owner, reasons: fileReasons });
      fileBlocked.add(screen.id);
    }
    if (media?.kind === "image" && isPrinted(screen.details) && media.width && screen.details.widthM && media.width / screen.details.widthM < 400)
      addTo(findings, { id: "print-low-res", level: "fix", from: "screen", title: "Too few pixels to print this big", detail: `Your picture is ${media.width} pixels wide for a ${screen.details.widthM} m board. Printers usually want at least 400 pixels for each metre of width, so send the full-size print file.` }, screen);

    const adWords = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    if (ROADSIDE.test(screen.venue) && adWords > 7)
      addTo(findings, { id: "roadside-words", level: "tip", from: "screen", title: "Many words for a roadside screen", detail: `Drivers read about seven words in a glance; your ad has about ${adWords}. Keep the brand and one message.` }, screen);
    if (["AE", "SA", "QA"].includes(screen.country) && /[A-Za-z]{3,}/.test(text) && !hasArabic(text))
      addTo(findings, { id: "arabic", level: "fix", from: "country", title: "No Arabic words", detail: "Approvers in the UAE, Saudi Arabia and Qatar usually ask for the message in Arabic too. Add an Arabic line, or tell us the Arabic text on the picture." }, screen);
  }

  // Broken Arabic is checked once for the ad and applies to every picked screen.
  if (screens.length) for (const issue of checkArabicText(text)) {
    for (const screen of screens) addTo(findings, { id: issue.id, level: issue.level, from: "country", title: issue.title, detail: issue.detail, matched: issue.matched }, screen);
  }

  const order: Record<CheckLevel, number> = { blocked: 0, fix: 1, tip: 2 };
  findings.sort((a, b) => order[a.level] - order[b.level]);
  const fixes = findings.filter((f) => f.level === "fix").length;
  // Owners' rules mean "remove the screen"; a file problem means "fix the file". The summary says which.
  const ownerBlocked = blocked.some((screen) => !fileBlocked.has(screen.id) || findings.some((f) => f.level === "blocked" && f.from === "owner" && f.screens.some((s) => s.id === screen.id)));
  const summary = blocked.length && !ownerBlocked
    ? fileSummary(blocked.length, screens.length)
    : blocked.length
    ? `${blocked.length === screens.length ? (screens.length === 1 ? "This screen doesn't" : `None of the ${screens.length} screens`) : `${blocked.length} of ${screens.length} screens ${blocked.length === 1 ? "doesn't" : "don't"}`} accept this ad. Remove ${blocked.length === 1 ? "it" : "them"} to send.`
    : fixes ? `Fits the screens, with ${fixes} ${fixes === 1 ? "thing" : "things"} to fix before approval.` : "Fits every screen you picked.";
  // Something that can't run on any public screen here stops the whole ad: removing screens doesn't help.
  const country = screens[0]?.country;
  const banned = bannedWords(text, country);
  const permitNeeded = needsAdPermit(runContentRules({ headline: text, country }));
  return { blockedScreens: blocked, findings, media: input.media ?? null, summary: banned?.message ?? summary, ...(banned ? { banned } : {}), ...(permitNeeded ? { permitNeeded } : {}) };
}

/** Refuses an ad whose words are for something that can't run on public screens here. No owner's workflow lifts this. */
export function refuseBanned(check: Pick<AdCheck, "banned">): void {
  if (check.banned) throw new GovernanceError(422, "AD_BANNED", check.banned.message);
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
