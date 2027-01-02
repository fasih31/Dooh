import { withLock } from "../marketplace/records";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { organizationSuspended } from "../auth/organizations";
import { effectiveRoleOf, type SessionClaims } from "../auth/session";
import { logger } from "../lib/logger";
import { keyForToken, publishedKeys, signingKey } from "./keys";
import { notifyScreens } from "./events";
import { verifyChain, type ChainCheck, type LedgerEntry, type LedgerFields } from "./ledger";
import { governanceStore, type ApprovalRecord, type CreativeRecord, type PermitFile, type ScreenRecord } from "./store";
import { notifyPermitDecision, notifyPermitWaiting } from "./permit-notices";
import { liveValues, momentWeight, readLiveLine, readMoment, signalsIfNeeded } from "./moments";
import { isCountry, signalPlaceOf, utcOffsetMinutesOf, type Country } from "../marketplace/countries";
import { countrySettings } from "../marketplace/country-registry";
import { recordStore } from "../marketplace/records";
import { publicListChanged } from "../marketplace/public-list";
import { qrRows, shortLinkFor } from "../marketplace/links";
import { arabicOf, readArabicNames } from "../marketplace/place-names";
import { canReview, countriesReviewedBy, isRegulatorSession, isTeamReviewer, approvalMode } from "../marketplace/approval-authority";
import { fileFor, playBlockedReason, sha256Hex, signApproval, slotClaim, validDailyHours, verifyApproval, type ApprovalClaims, type DailyHours } from "./token";

/**
 * Screen governance rules. Who may do what:
 * - Regulator: issues approvals, pulls them, sees the screens and play record of the countries its office reviews.
 * - Screen owners (publisher roles): register their own screens and see them.
 * - ORKIVA admins, compliance and operations staff: see every screen. They approve and pull only when
 *   ORKIVA switches government review off and ORKIVA Verification reviews (see marketplace/approval-authority.ts).
 */

export class GovernanceError extends Error {
  /** `details`: facts a page needs to go on, sent beside the message, like a new total. */
  constructor(readonly status: number, readonly code: string, message: string, readonly details: Record<string, string | number> = {}) {
    super(message);
  }
}

export const REGULATOR_ROLES = ["Regulator"] as const;
export const OBSERVER_ROLES = ["Regulator", "ORKIVA Admin", "Compliance Reviewer", "Operations / NOC"] as const;
export const SCREEN_OWNER_ROLES = ["Publisher Operations"] as const;

export const ONLINE_WINDOW_MS = 90_000;
const MAX_APPROVAL_DAYS = 366;
/**
 * Ad files, permit files and documents: up to 8 MB. Files come as base64 in a
 * JSON body, are held whole in memory and are stored in the database, so this
 * stays small until ad files move to object storage.
 */
export const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
/** How to get a video under the limit: H.264 at the screen's size, at a bitrate that fits, and no sound (screens play ads muted). */
export const VIDEO_SIZE_FIX = "Export it again as an H.264 MP4 at the screen's size, at about 4 Mbps for a 15 second ad or 2 Mbps for 30 seconds, and remove the sound, which screens don't play.";
/** The upload came in over the size the server reads, so the file's own size isn't known. */
export const AD_FILE_TOO_BIG = "The file is over 8 MB, the most an ad file can be. Save a picture as a JPEG or WebP at the screen's size. Export a video as an H.264 MP4 at the screen's size, at about 4 Mbps for a 15 second ad or 2 Mbps for 30 seconds, and remove the sound, which screens don't play.";

/** Refuses an ad file that is empty or over 8 MB, with a plain way to make it smaller. */
export function refuseAdFileSize(bytes: number, mime: string): void {
  if (bytes <= 0) throw new GovernanceError(422, "CREATIVE_SIZE", "The file is empty. Choose it again.");
  if (bytes <= MAX_MEDIA_BYTES) return;
  const mb = (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1);
  throw new GovernanceError(413, "CREATIVE_SIZE", mime.startsWith("video/")
    ? `This video is ${mb} MB and ad files can be up to 8 MB. ${VIDEO_SIZE_FIX}`
    : `This picture is ${mb} MB and ad files can be up to 8 MB. Save it as a JPEG or WebP at the screen's size.`);
}
export const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp", "video/mp4", "video/webm"]);

export const clean = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");

export function uaeToday(now = new Date()): string {
  return new Date(now.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);
}

export async function logAction(session: SessionClaims, action: string, subject: string, detail: Record<string, unknown>) {
  await governanceStore().recordAction({ id: randomUUID(), actorId: session.sub, actorName: `${session.name} (${session.organizationName})`, actorOrganizationId: session.organizationId || null, action, subject, detail, at: new Date().toISOString() });
}

// ------------------------------------------------------------------ screens

/** The owner gives a new permit number and expiry; a reviewer checks it again. */
export async function updatePermit(session: SessionClaims, screenId: string, input: Record<string, unknown>) {
  const store = governanceStore();
  const screen = await store.getScreen(clean(screenId, 20));
  const regulator = isRegulatorSession(session);
  if (!screen || (regulator ? !(await canReview(session)) || !(await reviewsCountry(session, screen.country)) : screen.ownerOrganizationId !== session.organizationId))
    throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
  const permitRef = clean(input.permitRef, 80);
  const permitExpiresOn = clean(input.permitExpiresOn, 10);
  if (!permitRef || !/^\d{4}-\d{2}-\d{2}$/.test(permitExpiresOn))
    throw new GovernanceError(422, "PERMIT_INCOMPLETE", "Give the permit number and its expiry date, like 2027-06-30");
  if (permitExpiresOn < uaeToday()) throw new GovernanceError(422, "PERMIT_EXPIRED", "That permit has already expired");
  const file = input.permitFile ? readPermitFile(input.permitFile) : null;
  await store.setPermit(screen.id, permitRef, permitExpiresOn);
  publicListChanged();
  if (file) await storePermitFile(session, screen.id, file);
  await logAction(session, "screen.permit_updated", screen.id, { permitRef, permitExpiresOn, file: file ? { name: file.fileName, sha256: file.sha256 } : null });
  const updated = (await store.getScreen(screen.id))!;
  if (regulator) return reviewPermit(session, screen.id, { decision: "accept" });
  await notifyPermitWaiting(updated, Boolean(file) || Boolean(await store.getPermitFile(screen.id)));
  return screenView(updated, []);
}

/** A government reviewer accepts or refuses a screen's permit. Only accepted permits can be booked. */
export async function reviewPermit(session: SessionClaims, screenId: string, input: Record<string, unknown>) {
  if (!(await canReview(session)))
    throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer checks permits");
  const store = governanceStore();
  const screen = await store.getScreen(clean(screenId, 20));
  if (!screen) throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen was not found");
  if (!screen.permitRef || !screen.permitExpiresOn) throw new GovernanceError(422, "PERMIT_MISSING", "This screen has no permit to check yet");
  if (!(await reviewsCountry(session, screen.country))) throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is checked by another country's office");
  const decision = input.decision === "accept" ? "accepted" : input.decision === "refuse" ? "refused" : null;
  if (!decision) throw new GovernanceError(422, "DECISION_INVALID", "Choose accept or refuse");
  const note = clean(input.note, 400);
  if (decision === "refused" && note.length < 5) throw new GovernanceError(422, "NOTE_REQUIRED", "Tell the owner what is wrong with the permit");
  await store.reviewPermit(screen.id, { permitReview: decision, permitReviewedAt: new Date().toISOString(), permitReviewedBy: session.sub, permitReviewNote: note || null });
  publicListChanged();
  await logAction(session, decision === "accepted" ? "screen.permit_accepted" : "screen.permit_refused", screen.id, { permitRef: screen.permitRef, note });
  const updated = (await store.getScreen(screen.id))!;
  await notifyPermitDecision(updated);
  return screenView(updated, []);
}

/** Which countries a government office reviews. Set by the marketplace at start-up, so this file stays free of it. */
let countryCheck: (organizationId: string) => Promise<Country[]> = async () => ["AE"];
export function setRegulatorCountryLookup(lookup: (organizationId: string) => Promise<Country[]>) { countryCheck = lookup; }

/**
 * The countries whose screens this person reviews: a government office its own countries,
 * ORKIVA Verification every country (only while it is switched on), anyone else none.
 */
export async function reviewScope(session: SessionClaims): Promise<"all" | Country[]> {
  // Each country names its own reviewer (Admin settings, Countries), or follows the platform-wide switch.
  if (isRegulatorSession(session)) {
    const government = await countriesReviewedBy("government");
    return (await countryCheck(session.organizationId)).filter((c) => government.includes(c));
  }
  if (isTeamReviewer(session)) {
    const orkiva = await countriesReviewedBy("orkiva");
    if (!orkiva.length) return [];
    // ORKIVA Verification reviewing every country sees every screen, those of countries added later too.
    return (await countriesReviewedBy("government")).length === 0 ? "all" : orkiva;
  }
  return [];
}

export async function reviewsCountry(session: SessionClaims, country: Country): Promise<boolean> {
  const scope = await reviewScope(session);
  return scope === "all" || scope.includes(country);
}

// ------------------------------------------------------------------ permit files

export const PERMIT_MIME = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);

/** Reads { name, dataUrl } from a form: a PDF or photo of the permit, up to 8 MB, whose contents match its type. */
export function readPermitFile(input: unknown): Omit<PermitFile, "screenId" | "uploadedAt" | "uploadedBy"> {
  const value = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const dataUrl = typeof value.dataUrl === "string" ? value.dataUrl : "";
  const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) throw new GovernanceError(422, "PERMIT_FILE_INVALID", "Attach the permit as a PDF or a photo");
  const mime = match[1]!;
  if (!PERMIT_MIME.has(mime)) throw new GovernanceError(415, "PERMIT_FILE_TYPE", "The permit must be a PDF, PNG, JPEG or WebP file");
  const bytes = Buffer.from(match[2]!.replace(/\s/g, ""), "base64");
  if (!bytes.length || bytes.length > MAX_MEDIA_BYTES) throw new GovernanceError(413, "PERMIT_FILE_SIZE", "The permit file must be under 8 MB");
  const isPdf = bytes.subarray(0, 5).toString("latin1") === "%PDF-";
  if (mime === "application/pdf" ? !isPdf : !contentMatchesType(bytes, mime))
    throw new GovernanceError(415, "PERMIT_FILE_CONTENT", "The file's contents don't match its type. Send a real PDF or photo.");
  const extension = mime === "application/pdf" ? "pdf" : mime.split("/")[1]!.replace("jpeg", "jpg");
  const base = clean(value.name, 120).replace(/[^\p{L}\p{N} ._()-]/gu, "").replace(/\.[a-z0-9]{2,5}$/i, "").trim() || "permit";
  return { fileName: `${base.slice(0, 90)}.${extension}`, mime: mime as PermitFile["mime"], sha256: sha256Hex(bytes), size: bytes.length, bytes };
}

async function storePermitFile(session: SessionClaims, screenId: string, file: Omit<PermitFile, "screenId" | "uploadedAt" | "uploadedBy">) {
  await governanceStore().putPermitFile({ ...file, screenId, uploadedAt: new Date().toISOString(), uploadedBy: session.sub });
  await logAction(session, "screen.permit_file_attached", screenId, { name: file.fileName, mime: file.mime, size: file.size, sha256: file.sha256 });
}

export type ScreenView = Omit<ScreenRecord, "deviceSecretHash"> & {
  /** What the owner typed in Arabic; nameAr, areaAr and venueAr above also fill in ORKIVA's built-in Arabic. */
  ownArabic: { nameAr: string | null; areaAr: string | null; venueAr: string | null };
  online: boolean;
  /** unchecked: waiting for a government reviewer; refused: the reviewer turned the permit down. */
  permitStatus: "valid" | "expired" | "missing" | "unchecked" | "refused";
  activeApprovals: number;
};

/** Today where the screen stands. A permit runs to the end of its last day there. */
const todayAt = (screen: Pick<ScreenRecord, "country">, now: Date) => new Date(now.getTime() + utcOffsetMinutesOf(screen.country) * 60_000).toISOString().slice(0, 10);

/**
 * Until when the last accepted permit covers the screen: the end of its last day, or the moment the reviewer
 * took it back. A renewal counts only once it is accepted. Null when no permit was ever accepted. Every permit has
 * a last day: one without a date is treated as missing, so it covers nothing.
 */
export function permitCover(screen: Pick<ScreenRecord, "country" | "permitRef" | "permitExpiresOn" | "permitReview" | "permitReviewedAt" | "acceptedUntil">): { until: number; lastDay: string; withdrawn: boolean } | null {
  const lastDay = screen.permitReview === "accepted" ? screen.permitExpiresOn : screen.acceptedUntil;
  if (!screen.permitRef || !lastDay) return null;
  const end = Date.parse(`${lastDay}T00:00:00Z`) + 86_400_000 - utcOffsetMinutesOf(screen.country) * 60_000;
  // Refused with the same last day as the accepted one: it is the accepted permit itself that was taken back.
  const withdrawn = screen.permitReview === "refused" && screen.acceptedUntil === screen.permitExpiresOn && Boolean(screen.permitReviewedAt);
  return { until: withdrawn ? Math.min(end, Date.parse(screen.permitReviewedAt!)) : end, lastDay, withdrawn };
}

/** Refuses dates that run past the permit the screen has now, naming the last day it can be booked. */
export function refusePastPermit(screen: ScreenRecord, to: Date, now = new Date()): void {
  if (permitStatus(screen, now) !== "valid") throw new GovernanceError(422, "SCREEN_PERMIT", `${screen.name} has no valid permit, so ads can't be approved for it`);
  const cover = permitCover(screen);
  // A few seconds over, from clock drift between the two dates, don't count.
  if (!cover || to.getTime() <= cover.until + 60_000) return;
  if (oldPermitRuns(screen, now)) throw new GovernanceError(422, "SCREEN_PERMIT_RENEWING", screen.permitReview === "refused"
    ? `${screen.name}'s new permit wasn't accepted, so it can be booked only up to ${cover.lastDay}, when its current permit ends`
    : `${screen.name}'s new permit is still being checked, so it can be booked up to ${cover.lastDay} for now`);
  throw new GovernanceError(422, "SCREEN_PERMIT_ENDS", `${screen.name}'s permit ends on ${cover.lastDay}, so it can be booked up to that day. Pick an earlier end date or another screen.`);
}

export function permitStatus(screen: ScreenRecord, now = new Date()): ScreenView["permitStatus"] {
  if (!screen.permitRef || !screen.permitExpiresOn) return "missing";
  if (screen.permitExpiresOn < todayAt(screen, now)) return "expired";
  // While a renewal is checked, or after one is refused, the last accepted permit still counts until it ends.
  if (oldPermitRuns(screen, now)) return "valid";
  if (screen.permitReview === "refused") return "refused";
  return screen.permitReview === "accepted" ? "valid" : "unchecked";
}

/** True when a new permit was sent after an accepted one, and the accepted one hasn't ended. Bookings stop at its end. */
export function oldPermitRuns(screen: ScreenRecord, now = new Date()): boolean {
  return (screen.permitReview === "pending" || screen.permitReview === "refused") && Boolean(screen.acceptedUntil)
    && screen.acceptedUntil! >= todayAt(screen, now) && screen.acceptedUntil !== screen.permitExpiresOn;
}

/** True when a renewed permit waits for the reviewer while the last accepted one still runs. */
export function renewalWaiting(screen: ScreenRecord, now = new Date()): boolean {
  return screen.permitReview === "pending" && oldPermitRuns(screen, now);
}

/** True when the reviewer refused a renewed permit; the last accepted one still runs until it ends. */
export function renewalRefused(screen: ScreenRecord, now = new Date()): boolean {
  return screen.permitReview === "refused" && oldPermitRuns(screen, now);
}

export function screenView(screen: ScreenRecord, approvals: ApprovalRecord[], now = new Date()): ScreenView {
  const { deviceSecretHash: _secret, ...rest } = screen;
  const online = Boolean(screen.lastSeenAt && now.getTime() - Date.parse(screen.lastSeenAt) < ONLINE_WINDOW_MS);
  const activeApprovals = approvals.filter((a) => a.status === "active" && a.claims.screens.includes(screen.id) && Date.parse(a.claims.validTo) > now.getTime()).length;
  // The owner's own Arabic, which the owner edits, and what Arabic pages show (with ORKIVA's built-in area and venue).
  const own = { nameAr: screen.nameAr ?? null, areaAr: screen.areaAr ?? null, venueAr: screen.venueAr ?? null };
  return { ...rest, ...arabicOf(screen), ownArabic: own, online, permitStatus: permitStatus(screen, now), activeApprovals };
}

/**
 * ORKIVA's own staff see every screen. A government reviewer sees only the countries its office
 * reviews (see listScreensFor); a brand's or owner's staff see only their own.
 */
export function canSeeAllScreens(session: SessionClaims): boolean {
  const role = effectiveRoleOf(session.role);
  if (role === "Regulator") return false;
  return session.organizationId.startsWith("org-orkiva") && (OBSERVER_ROLES as readonly string[]).includes(role);
}

/** Whether this person may see this screen at all: everyone at ORKIVA, the reviewers of its country, its owner. */
export async function seesScreen(session: SessionClaims, screen: Pick<ScreenRecord, "country" | "ownerOrganizationId">): Promise<boolean> {
  if (canSeeAllScreens(session) || screen.ownerOrganizationId === session.organizationId) return true;
  return isRegulatorSession(session) && (await reviewsCountry(session, screen.country));
}

export async function listScreensFor(session: SessionClaims, seeAll: boolean): Promise<ScreenView[]> {
  const store = governanceStore();
  const [screens, approvals] = await Promise.all([store.listScreens(), store.listApprovals()]);
  const now = new Date();
  // A government office sees its own countries' screens, never another country's.
  const countries = !seeAll && isRegulatorSession(session) ? await countryCheck(session.organizationId) : null;
  return screens
    .filter((screen) => seeAll || screen.ownerOrganizationId === session.organizationId || Boolean(countries?.includes(screen.country)))
    .map((screen) => screenView(screen, approvals, now));
}

export async function registerScreen(session: SessionClaims, input: Record<string, unknown>, asRegulator: boolean, options: { notify?: boolean } = {}) {
  const name = clean(input.name, 120);
  const area = clean(input.area, 80);
  const venue = clean(input.venue, 80) || "Outdoor";
  const permitRef = clean(input.permitRef, 80) || null;
  const permitExpiresOn = clean(input.permitExpiresOn, 10) || null;
  if (!name || !area) throw new GovernanceError(422, "SCREEN_FIELDS_REQUIRED", "A screen needs a name and an area");
  const arabic = readArabicNames(input);
  if (permitExpiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(permitExpiresOn)) throw new GovernanceError(422, "PERMIT_DATE_INVALID", "Permit expiry must be a date like 2027-06-30");
  if (Boolean(permitRef) !== Boolean(permitExpiresOn)) throw new GovernanceError(422, "PERMIT_INCOMPLETE", "Give both the permit number and its expiry date, or neither");
  const country: Country = input.country === undefined || input.country === "" ? "AE" : isCountry(input.country) ? input.country : (() => { throw new GovernanceError(422, "COUNTRY_INVALID", "Pick a country ORKIVA works in"); })();
  // New screens go only in countries that take them (live, or pilot for the ORKIVA team). Admin settings, Countries.
  const status = countrySettings(country)?.status;
  if (!(status === "live" || (status === "pilot" && session.organizationId.startsWith("org-orkiva")))) throw new GovernanceError(422, "COUNTRY_CLOSED", "ORKIVA doesn't take new screens in that country right now");
  const file = input.permitFile ? readPermitFile(input.permitFile) : null;
  if (file && !permitRef) throw new GovernanceError(422, "PERMIT_INCOMPLETE", "Add the permit number and expiry with the permit file");
  if (asRegulator && !(await canReview(session))) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer registers screens for an owner");
  if (asRegulator && !(await reviewsCountry(session, country))) throw new GovernanceError(403, "COUNTRY_FORBIDDEN", "Your office doesn't review screens in that country");
  // A regulator may register a screen on an owner's behalf; an owner registers its own.
  const ownerOrganizationId = asRegulator ? clean(input.ownerOrganizationId, 80) || session.organizationId : session.organizationId;
  const ownerOrganizationName = asRegulator ? clean(input.ownerOrganizationName, 120) || session.organizationName : session.organizationName;
  const secret = randomBytes(32).toString("base64url");
  const screen: ScreenRecord = {
    id: `scr-${randomBytes(5).toString("hex")}`,
    name, area, venue, ownerOrganizationId, ownerOrganizationName, permitRef, permitExpiresOn,
    deviceSecretHash: sha256Hex(secret),
    registeredAt: new Date().toISOString(),
    registeredBy: session.sub,
    lastSeenAt: null,
    lastReport: null,
    // A reviewer who registers a screen has checked its permit; an owner's waits for a reviewer.
    ...(asRegulator && permitRef
      ? { permitReview: "accepted" as const, permitReviewedAt: new Date().toISOString(), permitReviewedBy: session.sub, permitReviewNote: null, acceptedUntil: permitExpiresOn }
      : { permitReview: "pending" as const, permitReviewedAt: null, permitReviewedBy: null, permitReviewNote: null }),
    country,
    nameAr: arabic.nameAr ?? null, areaAr: arabic.areaAr ?? null, venueAr: arabic.venueAr ?? null,
  };
  await governanceStore().insertScreen(screen);
  if (file) await storePermitFile(session, screen.id, file);
  if (permitRef && !asRegulator && options.notify !== false) await notifyPermitWaiting(screen, Boolean(file));
  await logAction(session, "screen.registered", screen.id, { name, area, permitRef, country });
  return { screen: screenView(screen, []), deviceKey: `${screen.id}.${secret}` };
}

/** Device sign-in: "Device <screenId>.<secret>". */
export async function authenticateDevice(header: string | undefined): Promise<ScreenRecord | null> {
  const match = /^Device\s+(scr-[a-f0-9]{10})\.([A-Za-z0-9_-]{20,})$/.exec(header?.trim() ?? "");
  if (!match) return null;
  const screen = await governanceStore().getScreen(match[1]!);
  if (!screen) return null;
  const expected = Buffer.from(screen.deviceSecretHash);
  const actual = Buffer.from(sha256Hex(match[2]!));
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? screen : null;
}

// ------------------------------------------------------------------ creatives

/**
 * Checks the first bytes of an upload against the type it claims, so a file named "image/png" that is
 * really HTML or a script is refused before it is stored and served to screens and browsers.
 */
export function contentMatchesType(bytes: Buffer, mime: string): boolean {
  const starts = (sig: number[], offset = 0) =>
    bytes.length >= offset + sig.length && sig.every((b, i) => bytes[offset + i] === b);
  switch (mime) {
    case "image/png": return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg": return starts([0xff, 0xd8, 0xff]);
    case "image/webp": return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
    case "video/mp4": return starts([0x66, 0x74, 0x79, 0x70], 4);
    case "video/webm": return starts([0x1a, 0x45, 0xdf, 0xa3]);
    default: return false;
  }
}

/** About 30 full-size ad files a day for one company. */
const UPLOADS_PER_DAY_BYTES = 250 * 1024 * 1024;

export async function uploadCreative(session: SessionClaims, input: Record<string, unknown>) {
  const title = clean(input.title, 120);
  const dataUrl = typeof input.dataUrl === "string" ? input.dataUrl : "";
  const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!title || !match) throw new GovernanceError(422, "CREATIVE_INVALID", "Send a title and the file as a base64 data URL");
  const mime = match[1]!;
  if (!ALLOWED_MIME.has(mime)) throw new GovernanceError(415, "CREATIVE_TYPE", "Only PNG, JPEG, WebP, MP4 and WebM files can be sent to screens");
  const bytes = Buffer.from(match[2]!.replace(/\s/g, ""), "base64");
  refuseAdFileSize(bytes.length, mime);
  if (!contentMatchesType(bytes, mime)) {
    throw new GovernanceError(415, "CREATIVE_CONTENT", "The file's contents don't match its type. Send a real PNG, JPEG, WebP, MP4 or WebM file.");
  }
  const creative = {
    id: `cre-${randomBytes(6).toString("hex")}`, title, mime, sha256: sha256Hex(bytes), bytes,
    organizationId: session.organizationId, uploadedBy: session.sub, uploadedAt: new Date().toISOString(),
  };
  // Files are kept in the database, so one company can't fill it: what it sends in a day has a limit.
  const sentToday = await governanceStore().creativeBytesSince(session.organizationId, new Date(Date.now() - 86_400_000).toISOString());
  if (sentToday + bytes.length > UPLOADS_PER_DAY_BYTES) throw new GovernanceError(429, "UPLOAD_LIMIT", "Your company has sent a lot of files today. Try again tomorrow, or contact ORKIVA support.");
  await governanceStore().insertCreative(creative);
  await logAction(session, "creative.uploaded", creative.id, { title, sha256: creative.sha256, mime, size: bytes.length });
  const { bytes: _bytes, ...summary } = creative;
  return summary;
}

// ------------------------------------------------------------------ approvals

export async function issueApproval(session: SessionClaims, input: Record<string, unknown>): Promise<ApprovalRecord> {
  const store = governanceStore();
  const creative = await store.getCreative(clean(input.creativeId, 40));
  if (!creative) throw new GovernanceError(404, "CREATIVE_NOT_FOUND", "That creative was not found");
  const screenIds = Array.isArray(input.screens) ? [...new Set(input.screens.map((id) => clean(id, 20)).filter(Boolean))] : [];
  if (!screenIds.length || screenIds.length > 5_000) throw new GovernanceError(422, "SCREENS_REQUIRED", "Name at least one screen");
  const now = new Date();
  // An approval never outlives the last permit behind it. A screen whose own permit ends sooner stops by itself:
  // it gets no playlist without a valid permit, and a play after that is recorded as a violation.
  let covered = 0;
  const registered = await store.getScreens(screenIds);
  for (const id of screenIds) {
    const screen = registered.get(id);
    if (!screen) throw new GovernanceError(422, "SCREEN_NOT_FOUND", "That screen is not registered");
    const permit = permitStatus(screen, now);
    if (permit !== "valid") throw new GovernanceError(422, "SCREEN_PERMIT", `Screen ${screen.name} has ${permit === "expired" ? "an expired" : "no"} permit`);
    covered = Math.max(covered, permitCover(screen)?.until ?? 0);
  }
  const validFrom = new Date(typeof input.validFrom === "string" && input.validFrom ? input.validFrom : now.toISOString());
  const wantedTo = new Date(typeof input.validTo === "string" ? input.validTo : "");
  const validTo = covered && wantedTo.getTime() > covered ? new Date(covered) : wantedTo;
  if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validTo.getTime())) throw new GovernanceError(422, "WINDOW_INVALID", "Give the start and end as dates and times");
  if (validTo <= validFrom) throw new GovernanceError(422, "WINDOW_INVALID", "The end must be after the start");
  if (validTo.getTime() <= now.getTime()) throw new GovernanceError(422, "WINDOW_INVALID", "The end is already in the past");
  if (validTo.getTime() - validFrom.getTime() > MAX_APPROVAL_DAYS * 86_400_000) throw new GovernanceError(422, "WINDOW_TOO_LONG", "An approval can last at most one year");
  const rawHours = input.dailyHours as Partial<DailyHours> | undefined;
  const dailyHours = rawHours && rawHours.start && rawHours.end ? { start: clean(rawHours.start, 5), end: clean(rawHours.end, 5) } : undefined;
  if (!validDailyHours(dailyHours)) throw new GovernanceError(422, "HOURS_INVALID", "Hours must look like 07:00 and 23:00, and differ");
  const moment = readMoment(input.moment);
  const liveLine = readLiveLine(input.liveLine);
  const offset = Number(input.utcOffsetMinutes);
  const utcOffsetMinutes = input.utcOffsetMinutes !== undefined && Number.isInteger(offset) && offset >= -720 && offset <= 840 && offset !== 240 ? offset : undefined;
  const versions = await readVersions(input.versions, creative, screenIds);
  const key = signingKey();
  const claims: ApprovalClaims = {
    tid: `apr-${randomBytes(8).toString("hex")}`,
    kid: key.kid,
    creativeId: creative.id,
    creativeSha256: creative.sha256,
    title: creative.title,
    screens: screenIds,
    validFrom: validFrom.toISOString(),
    validTo: validTo.toISOString(),
    dailyHours,
    permitRef: clean(input.permitRef, 80) || undefined,
    campaignId: clean(input.campaignId, 80) || undefined,
    ...(moment ? { moment } : {}),
    ...(liveLine ? { liveLine } : {}),
    ...(utcOffsetMinutes !== undefined ? { utcOffsetMinutes } : {}),
    ...(versions.length ? { versions } : {}),
    ...slotClaim(input.slotSeconds, screenIds),
    issuedBy: { name: session.name, organization: session.organizationName },
    issuedAt: now.toISOString(),
  };
  const record: ApprovalRecord = {
    tid: claims.tid, token: signApproval(claims, key.privateKey), claims, status: "active",
    issuedBy: session.sub, issuedAt: claims.issuedAt, pulledBy: null, pulledAt: null, pullReason: null,
  };
  await store.insertApproval(record);
  await logAction(session, "approval.issued", record.tid, { creativeId: creative.id, screens: screenIds.length, validTo: claims.validTo });
  notifyScreens(screenIds, { type: "manifest", at: now.toISOString() });
  return record;
}

/** Resized versions of the approved file: images from the same organisation, each for screens in this approval, each screen at most once. */
async function readVersions(input: unknown, main: CreativeRecord, screenIds: string[]): Promise<NonNullable<ApprovalClaims["versions"]>> {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > 12) throw new GovernanceError(422, "VERSIONS_INVALID", "Send at most 12 versions");
  const taken = new Set<string>();
  const out: NonNullable<ApprovalClaims["versions"]> = [];
  for (const raw of input as Array<Record<string, unknown>>) {
    const creative = await governanceStore().getCreative(clean(raw?.creativeId, 40));
    if (!creative || creative.organizationId !== main.organizationId || !creative.mime.startsWith("image/")) throw new GovernanceError(422, "VERSION_NOT_FOUND", "A resized version was not found");
    const screens = Array.isArray(raw.screens) ? [...new Set(raw.screens.map((id) => clean(id, 20)).filter(Boolean))] : [];
    if (!screens.length || screens.some((id) => !screenIds.includes(id) || taken.has(id))) throw new GovernanceError(422, "VERSION_SCREENS", "Each version must be for screens in this approval, each screen once");
    screens.forEach((id) => taken.add(id));
    out.push({ creativeId: creative.id, sha256: creative.sha256, screens });
  }
  return out;
}

/**
 * An approval the reviewer issues straight from the console, not through a booked ad. It is
 * meant for the reviewer's own public-service notices: the file must be one the reviewer's own
 * organisation uploaded, every screen must be in a country the reviewer covers, and it can't
 * borrow a booked ad's reference. That keeps a brand's ad from going on air without being booked
 * and paid: brands' files only reach screens through a booking, whose approval waits for payment.
 */
export async function issueDirectApproval(session: SessionClaims, input: Record<string, unknown>): Promise<ApprovalRecord> {
  if (!(await canReview(session))) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer issues approvals");
  const store = governanceStore();
  const creative = await store.getCreative(clean(input.creativeId, 40));
  if (!creative) throw new GovernanceError(404, "CREATIVE_NOT_FOUND", "That creative was not found");
  if (creative.organizationId !== session.organizationId)
    throw new GovernanceError(403, "DIRECT_APPROVAL_OWN_FILES", "Direct approvals are for your own public notices. A brand's ad goes on screens only through a booking, which is paid before it plays.");
  const ref = clean(input.permitRef, 80);
  if (/^sub-/i.test(ref)) throw new GovernanceError(422, "DIRECT_APPROVAL_REF", "That reference belongs to a booked ad. Decide booked ads from the approvals queue.");
  const screenIds = Array.isArray(input.screens) ? [...new Set(input.screens.map((id) => clean(id, 20)).filter(Boolean))] : [];
  for (const id of screenIds) {
    const screen = await store.getScreen(id);
    if (screen && !(await reviewsCountry(session, screen.country))) throw new GovernanceError(403, "COUNTRY_FORBIDDEN", `${screen.name} is in a country your office doesn't review`);
  }
  return issueApproval(session, input);
}

/** The reviewer pulls an approval from the console: only one whose screens are all in countries the reviewer covers. */
export async function pullApprovalAsReviewer(session: SessionClaims, tid: string, reasonInput: unknown) {
  if (!(await canReview(session))) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer pulls approvals");
  const store = governanceStore();
  const approval = await store.getApproval(clean(tid, 40));
  if (!approval || approval.status !== "active") throw new GovernanceError(404, "APPROVAL_NOT_ACTIVE", "No active approval with that id");
  for (const id of approval.claims.screens) {
    const screen = await store.getScreen(id);
    if (!screen || !(await reviewsCountry(session, screen.country))) throw new GovernanceError(404, "APPROVAL_NOT_ACTIVE", "No active approval with that id");
  }
  const result = await pullApproval(session, approval.tid, reasonInput);
  // A booked ad: its bill, slots and refund follow, and the brand and owners are told. The screens have
  // already stopped, so a problem here never undoes the pull; the hourly sweep finishes what is left.
  const ref = approval.claims.permitRef;
  if (ref?.startsWith("sub-")) {
    const { reviewerOf, settleReviewerPull } = await import("../marketplace/ad-ends");
    await settleReviewerPull(session, ref, reviewerOf(session, result.approval))
      .catch((error) => logger.error({ err: error, event: "approval.pull_settle_failed" }, "The bill and booking of a pulled ad could not be settled yet"));
  }
  return result;
}

/** Pulls an approval. The caller has already checked who may: the reviewer's console, or a brand cancelling its own ad. */
export async function pullApproval(session: SessionClaims, tid: string, reasonInput: unknown) {
  const reason = clean(reasonInput, 300);
  if (reason.length < 5) throw new GovernanceError(422, "PULL_REASON_REQUIRED", "Give a short reason for the pull");
  const at = new Date().toISOString();
  const pulled = await governanceStore().pullApproval(tid, session.sub, at, reason);
  if (!pulled) throw new GovernanceError(404, "APPROVAL_NOT_ACTIVE", "No active approval with that id");
  const delivered = notifyScreens(pulled.claims.screens, { type: "pull", tid, reason, at });
  await logAction(session, "approval.pulled", tid, { reason, screens: pulled.claims.screens.length, connectedNow: delivered });
  return { approval: pulled, screensNotifiedNow: delivered };
}

// ------------------------------------------------------------------ player

/**
 * An ad booked through the marketplace plays only once its invoice is paid.
 * The regulator's approval is signed at once, but screens don't get it until
 * the money is in. Approvals the government issues directly have no invoice
 * and play as before.
 */
export async function awaitingPayment(approval: ApprovalRecord): Promise<boolean> {
  const ref = approval.claims.permitRef;
  if (!ref || !ref.startsWith("sub-")) return false;
  const records = recordStore();
  const submission = await records.get<{ invoiceId?: string; bookingId?: string }>("submission", ref);
  // A booked ad whose invoice can't be found yet (say a crash part way through approval) waits, rather than playing unpaid.
  const invoiceId = submission?.data.invoiceId
    ?? (submission?.data.bookingId ? (await records.get<{ invoiceId?: string }>("booking", submission.data.bookingId))?.data.invoiceId : undefined);
  if (!invoiceId) return Boolean(submission?.data.bookingId);
  const invoice = await records.get<{ totalAed?: number }>("invoice", invoiceId);
  if (!invoice) return true;
  return invoice.status !== "paid" && (invoice.data.totalAed ?? 0) > 0;
}

/** Whether the brand (or automatic pacing) paused this ad on this screen for the rest of its run. */
export async function pausedOnScreen(approval: ApprovalRecord, screenId: string): Promise<boolean> {
  const ref = approval.claims.permitRef;
  if (!ref || !ref.startsWith("sub-")) return false;
  const records = recordStore();
  const submission = await records.get<{ invoiceId?: string }>("submission", ref);
  const invoiceId = submission?.data.invoiceId;
  if (!invoiceId) return false;
  const invoice = await records.get<{ paused?: Record<string, unknown> }>("invoice", invoiceId);
  return Boolean(invoice?.data.paused?.[screenId]);
}

/** A screen's approved ads that haven't ended: the ones it may play, and how many wait for payment or are paused. */
async function sortForScreen(approvals: ApprovalRecord[], now: Date, screenId: string): Promise<{ active: ApprovalRecord[]; unpaid: number; paused: number }> {
  const live = approvals.filter((a) => a.status === "active" && Date.parse(a.claims.validTo) > now.getTime());
  const paid = await playable(live, now);
  const paused = await Promise.all(paid.map((approval) => pausedOnScreen(approval, screenId)));
  const active = paid.filter((_, index) => !paused[index]);
  return { active, unpaid: live.length - paid.length, paused: paid.length - active.length };
}

async function playableOn(approvals: ApprovalRecord[], now: Date, screenId: string): Promise<ApprovalRecord[]> {
  return (await sortForScreen(approvals, now, screenId)).active;
}

async function playable(approvals: ApprovalRecord[], now: Date): Promise<ApprovalRecord[]> {
  const live = approvals.filter((a) => a.status === "active" && Date.parse(a.claims.validTo) > now.getTime());
  const held = await Promise.all(live.map(awaitingPayment));
  return live.filter((_, index) => !held[index]);
}

/** The screen's own QR code for an ad, when the brand gave a website and asked for it on screens. */
async function qrForScreen(approval: ApprovalRecord, screenId: string): Promise<{ link: string; rows: string[] } | null> {
  const ref = approval.claims.permitRef;
  if (!ref || !ref.startsWith("sub-")) return null;
  const submission = await recordStore().get<{ qrOnScreen?: boolean; links?: Array<{ screenId: string; code: string }> }>("submission", ref);
  const code = submission?.data.qrOnScreen ? submission.data.links?.find((link) => link.screenId === screenId)?.code : undefined;
  if (!code) return null;
  const link = shortLinkFor(code);
  return { link: link.replace(/^https:\/\//, ""), rows: qrRows(link) };
}

export async function manifestFor(screen: ScreenRecord) {
  const now = new Date();
  const approvals = await governanceStore().listApprovalsForScreen(screen.id);
  const { active, unpaid, paused } = await sortForScreen(approvals, now, screen.id);
  const key = signingKey();
  // A suspended owner's screens play nothing.
  const valid = permitStatus(screen, now) === "valid" && !(await organizationSuspended(screen.ownerOrganizationId));
  // Live signals are read only when an ad on this screen depends on them.
  // They are read for the screen's own place and time zone, from its listing.
  const signals = await signalsIfNeeded(valid && active.some((a) => a.claims.moment || a.claims.liveLine), async () =>
    signalPlaceOf({ country: screen.country, ...(await recordStore().get<{ country?: unknown; latitude?: number | null; longitude?: number | null; area?: string }>("listing", screen.id))?.data }));
  const qrs = valid ? await Promise.all(active.map((a) => qrForScreen(a, screen.id))) : [];
  let moment = 0;
  const items = valid
    ? active.flatMap((a, index) => {
        const qr = qrs[index];
        const file = fileFor(a.claims, screen.id);
        const item = { tid: a.tid, token: a.token, title: a.claims.title, mediaPath: `/api/player/media/${file.creativeId}`, sha256: file.sha256, ...(qr ? { qr } : {}) };
        const weight = momentWeight(a.claims.moment as Parameters<typeof momentWeight>[0], signals);
        if (!weight) moment += 1;
        return Array.from({ length: weight }, () => item);
      })
    : [];
  return {
    screen: { id: screen.id, name: screen.name, area: screen.area, permitStatus: permitStatus(screen, now) },
    serverTime: now.toISOString(),
    signingKey: { alg: "Ed25519", kid: key.kid, x: key.publicRaw },
    // Only during a planned change of key: every key approvals may be checked with (see keys.ts).
    ...(publishedKeys() ? { signingKeys: publishedKeys() } : {}),
    items,
    // Why an approved ad isn't in the list: counts only, since anyone near the screen can read its status.
    waiting: { unpaid, paused, ...(moment ? { moment } : {}) },
    ...(signals ? { live: liveValues(signals) } : {}),
    pulled: approvals.filter((a) => a.status === "pulled").map((a) => a.tid),
  };
}

export async function mediaFor(screen: ScreenRecord, creativeId: string) {
  if (await organizationSuspended(screen.ownerOrganizationId)) throw new GovernanceError(403, "MEDIA_NOT_APPROVED", "This screen has no active approval for that file");
  const approvals = await governanceStore().listApprovalsForScreen(screen.id);
  const allowed = (await playableOn(approvals, new Date(), screen.id)).some((a) => fileFor(a.claims, screen.id).creativeId === creativeId);
  if (!allowed) throw new GovernanceError(403, "MEDIA_NOT_APPROVED", "This screen has no active approval for that file");
  const creative = await governanceStore().getCreative(creativeId);
  if (!creative) throw new GovernanceError(404, "CREATIVE_NOT_FOUND", "File not found");
  return creative;
}

export async function heartbeat(screen: ScreenRecord, input: Record<string, unknown>) {
  await governanceStore().touchScreen(screen.id, new Date().toISOString(), {
    playingTid: clean(input.playingTid, 40) || null,
    playerVersion: clean(input.playerVersion, 40) || null,
    canVerify: typeof input.canVerify === "boolean" ? input.canVerify : null,
  });
}

type PlayInput = { tid?: unknown; creativeSha256?: unknown; startedAt?: unknown; durationMs?: unknown };

/**
 * Records what a screen says it played. Each play is checked again here
 * against the signed approval as it stood at that moment; a play that was not
 * allowed is still recorded, as a violation, so the regulator sees it.
 */
export async function recordPlays(screen: ScreenRecord, plays: unknown): Promise<{ recorded: LedgerEntry[]; violations: number; skipped: number }> {
  // One post at a time per screen, so the same plays sent twice at once are still counted once.
  return withLock(`plays:${screen.id}`, () => recordPlaysNow(screen, plays));
}

/** Two plays may touch by this much: a screen's clock and its fades aren't exact. */
const PLAY_OVERLAP_MS = 3_000;
/**
 * The most a screen's record takes for one day (UTC). A 5 second spot shown all day long is 17,280 plays, so no real
 * screen reaches either number; a broken or stolen player key can't fill the record past them. A kind of violation
 * not yet on record that day is always kept.
 */
export const MAX_PLAYS_A_DAY = 20_000;
export const MAX_VIOLATIONS_A_DAY = 5_000;

async function recordPlaysNow(screen: ScreenRecord, plays: unknown): Promise<{ recorded: LedgerEntry[]; violations: number; skipped: number }> {
  if (!Array.isArray(plays) || !plays.length) throw new GovernanceError(422, "PLAYS_REQUIRED", "Send at least one play");
  if (plays.length > 200) throw new GovernanceError(413, "TOO_MANY_PLAYS", "Send at most 200 plays at a time");
  const store = governanceStore();
  const now = Date.now();
  const recordedAt = new Date(now).toISOString();
  const cache = new Map<string, ApprovalRecord | null>();
  const cover = permitCover(screen);
  const drafts: LedgerFields[] = [];
  let empty = 0;
  for (const raw of plays as PlayInput[]) {
    const started = new Date(typeof raw.startedAt === "string" ? raw.startedAt : "");
    const durationMs = Math.round(Number(raw.durationMs));
    const sha = clean(raw.creativeSha256, 64).toLowerCase();
    const tid = clean(raw.tid, 40) || null;
    if (Number.isNaN(started.getTime()) || !Number.isFinite(durationMs) || durationMs < 0 || durationMs > 3_600_000 || !/^[a-f0-9]{64}$/.test(sha))
      throw new GovernanceError(422, "PLAY_INVALID", "Each play needs a start time, a duration and the file's SHA-256");
    if (started.getTime() > now + 120_000 || started.getTime() < now - 7 * 86_400_000)
      throw new GovernanceError(422, "PLAY_TIME", "Play times must be within the last 7 days");
    // Nothing was on the screen: a file that failed to start. The rest of the batch still counts.
    if (durationMs === 0) { empty += 1; continue; }
    let reason: string | null = null;
    if (!tid) reason = "played without an approval";
    else {
      if (!cache.has(tid)) cache.set(tid, await store.getApproval(tid));
      const approval = cache.get(tid) ?? null;
      if (!approval) reason = "approval not found";
      else {
        const verified = verifyApproval(approval.token, keyForToken(approval.token));
        if (!verified.ok) reason = `approval did not verify: ${verified.reason}`;
        else if (fileFor(verified.claims, screen.id).sha256 !== sha) reason = "the file played is not the approved file";
        else if (approval.pulledAt && Date.parse(approval.pulledAt) <= started.getTime()) reason = "played after it was taken off the screens";
        else reason = playBlockedReason(verified.claims, screen.id, started) ?? (cover && started.getTime() < cover.until ? null : "the screen had no valid permit at that time");
      }
    }
    drafts.push({
      screenId: screen.id, tid, creativeSha256: sha, playedAt: started.toISOString(), durationMs,
      outcome: reason ? "violation" : "played", reason, recordedAt,
    });
  }
  // A screen shows one ad at a time. A play sent again after a lost answer, or one that overlaps a good play already
  // on record, isn't counted: nobody can add plays to a screen's record by sending them twice. The same violation
  // (same approval, file and reason) is kept once an hour: that says what happened, and a screen stuck on a wrong
  // file doesn't bury everything else. A good play can never be used to hide a violation.
  const sorted = [...drafts].sort((a, b) => a.playedAt.localeCompare(b.playedAt));
  const known: Array<{ start: number; end: number; outcome: LedgerFields["outcome"] }> = [];
  const seenViolations = new Set<string>();
  const violationKey = (entry: LedgerFields) => [entry.playedAt.slice(0, 13), entry.tid ?? "", entry.creativeSha256, entry.reason ?? ""].join("|");
  // Half a day at a time, so what is on record around every play of the batch is read whole.
  for (const part of partsOf(sorted, 12 * 3_600_000)) {
    const hourStart = new Date(Math.floor((Date.parse(part[0]!.playedAt) - 3_600_000) / 3_600_000) * 3_600_000);
    for (const entry of await store.listLedger({ screenId: screen.id, limit: 40_000, order: "desc", playedFrom: hourStart.toISOString(), playedTo: new Date(Date.parse(part.at(-1)!.playedAt) + 3_600_000).toISOString() })) {
      if (entry.outcome === "violation") seenViolations.add(violationKey(entry));
      else known.push({ start: Date.parse(entry.playedAt), end: Date.parse(entry.playedAt) + entry.durationMs, outcome: entry.outcome });
    }
  }
  const days = new Map<string, { played: number; violation: number; reasons: string[] }>();
  for (const day of new Set(sorted.map((draft) => draft.playedAt.slice(0, 10))))
    days.set(day, await store.countLedger({ screenId: screen.id, playedFrom: `${day}T00:00:00.000Z`, playedTo: `${day}T23:59:59.999Z` }));
  const fresh: LedgerFields[] = [];
  for (const draft of sorted) {
    const start = Date.parse(draft.playedAt);
    const end = start + draft.durationMs;
    const count = days.get(draft.playedAt.slice(0, 10))!;
    if (draft.outcome === "violation") {
      if (seenViolations.has(violationKey(draft)) || (count.violation >= MAX_VIOLATIONS_A_DAY && count.reasons.includes(draft.reason ?? ""))) continue;
      seenViolations.add(violationKey(draft));
      count.reasons.push(draft.reason ?? "");
    } else {
      if (count.played >= MAX_PLAYS_A_DAY || known.some((play) => play.start === start || Math.min(play.end, end) - Math.max(play.start, start) > PLAY_OVERLAP_MS)) continue;
      known.push({ start, end, outcome: draft.outcome });
    }
    count[draft.outcome] += 1;
    fresh.push(draft);
  }
  const recorded = fresh.length ? await store.appendLedger(fresh) : [];
  await store.touchScreen(screen.id, recordedAt, null);
  return { recorded, violations: recorded.filter((entry) => entry.outcome === "violation").length, skipped: drafts.length + empty - recorded.length };
}

/** Plays in order, split where they span more than this long. */
function partsOf(sorted: LedgerFields[], longest: number): LedgerFields[][] {
  const parts: LedgerFields[][] = [];
  for (const draft of sorted) {
    const part = parts.at(-1);
    if (part && Date.parse(draft.playedAt) - Date.parse(part[0]!.playedAt) <= longest) part.push(draft);
    else parts.push([draft]);
  }
  return parts;
}

// ------------------------------------------------------------------ the record

export async function verifyWholeLedger(): Promise<ChainCheck> {
  const store = governanceStore();
  let start: { seq: number; hash: string } | null = null;
  let checked = 0;
  for (;;) {
    const page = await store.listLedger({ afterSeq: start?.seq ?? 0, limit: 5_000, order: "asc" });
    if (!page.length) return { ok: true, checked, head: start?.hash ?? "0".repeat(64) };
    const result = verifyChain(page, start);
    if (!result.ok) return { ...result, checked: checked + result.checked };
    checked += result.checked;
    const last = page.at(-1)!;
    start = { seq: last.seq, hash: last.hash };
  }
}

export function approvalView(approval: ApprovalRecord) {
  const { token, ...rest } = approval;
  return { ...rest, tokenPreview: `${token.slice(0, 18)}…` };
}
