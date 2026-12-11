/**
 * Business rules for the three growth areas:
 *  1. Local venues list screens (Screen Passport, player token, weekly availability).
 *  2. Easy AED buying (packages, every fee shown, WhatsApp-style approval links, bilingual creative).
 *  3. Proof and trust (signed proof-of-play receipts, human approval before any AI purchase, hash-chained audit).
 *
 * Routes stay thin: every function here takes the signed-in session (or a token)
 * and plain input, and throws GrowthError with an HTTP status on refusal.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { inspectAiInput } from "../security/ai-policy";
import type { AuditActorType, AuditEntry } from "./audit-chain";
import { verifyAuditChain } from "./audit-chain";
import { buildApprovalMessage, getApprovalMessenger, maskPhone, normalizePhone, type ApprovalLocale } from "./approval-messaging";
import { evaluatePassport, LISTING_THRESHOLD } from "./passport";
import { BUY_PACKAGES, calculateFees, customMediaFils, FEE_RATES, findPackage, type FeeBreakdown, type Localized } from "./pricing";
import { RECEIPT_ALGORITHM, RECEIPT_VERSION, signReceipt, verifyReceiptSignature } from "./proof-of-play";
import {
  getGrowthStore,
  StoreConflictError,
  VENUE_TYPES,
  type ApprovalLinkRecord,
  type Creative,
  type GrowthStore,
  type OrderRecord,
  type OutboxRecord,
  type ProposalRecord,
  type ReceiptRecord,
  type ScreenRecord,
  type VenueRecord,
  type VenueType,
} from "./store";

export class GrowthError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
    this.name = "GrowthError";
  }
}

const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}): never => {
  throw new GrowthError(status, code, message, extra);
};

// ---------------------------------------------------------------- helpers

const PLATFORM_ORGS = new Set(["org-orkiva", "org-orkiva-ops"]);
const BUYER_PORTALS = new Set(["advertiser", "agency", "admin"]);
const APPROVER_PORTALS = new Set(["advertiser", "agency", "approver", "admin", "workspace-admin"]);
const DIRECTIONAL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁠⁦-⁩﻿]/u;
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/u;
const LATIN = /[A-Za-z]/;
const DAY_MS = 86_400_000;
const APPROVAL_TTL_MS = 48 * 60 * 60 * 1000;
export const RECOMMENDER = "orkiva-local-recommender-v1";

export function isPlatformStaff(session: SessionClaims): boolean {
  return PLATFORM_ORGS.has(session.organizationId) && ["admin", "operations", "compliance"].includes(session.portal);
}

function requireVenueManager(session: SessionClaims) {
  if (session.portal !== "publisher" && !isPlatformStaff(session)) fail(403, "VENUE_ROLE_REQUIRED", "Only venue and publisher accounts can manage venue screens");
}

function requireBuyer(session: SessionClaims) {
  if (!BUYER_PORTALS.has(session.portal)) fail(403, "BUYER_ROLE_REQUIRED", "Only advertiser and agency accounts can buy screens");
}

function sameOrgOrStaff(session: SessionClaims, organizationId: string) {
  return session.organizationId === organizationId || isPlatformStaff(session);
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const newId = (prefix: string) => `${prefix}-${randomUUID()}`;
const nowIso = () => new Date().toISOString();

function clean(value: string | undefined | null, field: string, { min = 0, max = 500 }: { min?: number; max?: number } = {}): string {
  const text = (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
  if (DIRECTIONAL.test(text)) fail(400, "TEXT_CONTROL_CHARACTERS", `Remove invisible or direction-changing characters from ${field}`);
  if (text.length < min) fail(400, "REQUEST_INVALID", `${field} must have at least ${min} characters`);
  if (text.length > max) fail(400, "REQUEST_INVALID", `${field} must have at most ${max} characters`);
  return text;
}

function parseDay(value: string, field: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, "REQUEST_INVALID", `${field} must be a date like 2026-03-02`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) fail(400, "REQUEST_INVALID", `${field} is not a real date`);
  return date;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Monday (UTC) of the week that contains `date`. */
export function mondayOf(date: Date): string {
  const day = date.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  return isoDay(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + offset)));
}

export function addWeeks(week: string, count: number): string {
  return isoDay(new Date(new Date(`${week}T00:00:00.000Z`).getTime() + count * 7 * DAY_MS));
}

export function weekList(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => addWeeks(start, index));
}

const currentWeek = (now = new Date()) => mondayOf(now);

/** A campaign starts on the Monday of the chosen date's week, and that week must not have started. */
function startWeekFrom(startDate: string | undefined, now = new Date()): string {
  const nextWeek = addWeeks(currentWeek(now), 1);
  if (!startDate) return nextWeek;
  const week = mondayOf(parseDay(startDate, "startDate"));
  if (week < nextWeek) fail(422, "START_TOO_SOON", `The earliest start is the week of ${nextWeek}. Campaigns run Monday to Sunday.`);
  if (week > addWeeks(currentWeek(now), 26)) fail(422, "START_TOO_FAR", "Campaigns can be booked up to 26 weeks ahead");
  return week;
}

async function organizationName(organizationId: string): Promise<string> {
  const { demoIdentities } = await import("../auth/session");
  for (const identity of demoIdentities) {
    if (identity.organizationId === organizationId) return identity.organizationName;
    const perspective = identity.perspectives?.find((item) => item.organizationId === organizationId);
    if (perspective) return perspective.organizationName;
  }
  const { databaseConfigured, getPool } = await import("@workspace/db");
  if (databaseConfigured()) {
    const result = await getPool().query<{ name: string }>("select name from organizations where id=$1", [organizationId]);
    if (result.rows[0]) return result.rows[0].name;
  }
  return "An ORKIVA advertiser";
}

async function audit(
  store: GrowthStore,
  organizationId: string,
  actor: { type: AuditActorType; id: string; label: string },
  action: string,
  resource: { type: string; id: string },
  details: Record<string, unknown> = {},
): Promise<AuditEntry> {
  return store.appendAudit({
    id: newId("aud"),
    organizationId,
    actorType: actor.type,
    actorId: actor.id,
    actorLabel: actor.label,
    action,
    resourceType: resource.type,
    resourceId: resource.id,
    details,
    occurredAt: nowIso(),
  });
}

const human = (session: SessionClaims) => ({ type: "human" as const, id: session.sub, label: `${session.name} (${session.organizationName})` });

// ---------------------------------------------------------------- views

export function screenView(screen: ScreenRecord) {
  return {
    id: screen.id,
    venueId: screen.venueId,
    name: screen.name,
    placement: screen.placement,
    orientation: screen.orientation,
    resolution: screen.resolution,
    sizeInches: screen.sizeInches,
    dailyImpressions: screen.dailyImpressions,
    operatingHours: screen.operatingHours,
    audienceTags: screen.audienceTags,
    hasAudio: screen.hasAudio,
    latitude: screen.latitude,
    longitude: screen.longitude,
    photoUrl: screen.photoUrl,
    weeklyPriceFils: screen.weeklyPriceFils,
    status: screen.status,
    playerConnected: screen.playerTokenHash !== null,
    passport: screen.passport,
    listedAt: screen.listedAt,
    createdAt: screen.createdAt,
  };
}

export function venueView(venue: VenueRecord, screens: ScreenRecord[]) {
  return {
    id: venue.id,
    organizationId: venue.organizationId,
    name: venue.name,
    nameAr: venue.nameAr,
    venueType: venue.venueType,
    area: venue.area,
    address: venue.address,
    contactName: venue.contactName,
    contactPhoneMasked: maskPhone(venue.contactPhone),
    preferredLanguage: venue.preferredLanguage,
    weeklyVisitors: venue.weeklyVisitors,
    status: venue.status,
    reviewNote: venue.reviewNote,
    reviewedAt: venue.reviewedAt,
    createdAt: venue.createdAt,
    screens: screens.map(screenView),
  };
}

function packageName(packageId: string): Localized {
  if (packageId === "custom") return { en: "Custom selection", ar: "اختيار مخصص" };
  return findPackage(packageId)?.name ?? { en: packageId, ar: packageId };
}

export function orderView(order: OrderRecord) {
  return {
    id: order.id,
    source: order.source,
    packageId: order.packageId,
    packageName: packageName(order.packageId),
    screenIds: order.screenIds,
    startWeek: order.startWeek,
    weeks: order.weeks,
    creative: order.creative,
    fees: order.fees,
    totalFils: order.totalFils,
    currency: order.currency,
    status: order.status,
    approvedByLabel: order.approvedByLabel,
    approvedVia: order.approvedVia,
    approvedAt: order.approvedAt,
    confirmedAt: order.confirmedAt,
    createdAt: order.createdAt,
  };
}

function linkView(link: ApprovalLinkRecord, now = nowIso()) {
  return {
    id: link.id,
    channel: link.channel,
    recipientMasked: link.recipientMasked,
    locale: link.locale,
    status: link.status === "pending" && link.expiresAt <= now ? ("expired" as const) : link.status,
    expiresAt: link.expiresAt,
    decidedAt: link.decidedAt,
    decidedByLabel: link.decidedByLabel,
    createdAt: link.createdAt,
  };
}

function outboxView(record: OutboxRecord) {
  return {
    id: record.id,
    channel: record.channel,
    provider: record.provider,
    recipientMasked: record.recipientMasked,
    locale: record.locale,
    body: record.body,
    status: record.status,
    createdAt: record.createdAt,
  };
}

export function receiptView(receipt: ReceiptRecord) {
  return {
    version: RECEIPT_VERSION,
    algorithm: receipt.algorithm,
    keyId: receipt.keyId,
    receiptId: receipt.id,
    screenId: receipt.screenId,
    orderId: receipt.orderId,
    creativeId: receipt.creativeId,
    playerId: receipt.playerId,
    playedAt: receipt.playedAt,
    durationMs: receipt.durationMs,
    nonce: receipt.nonce,
    previousSignature: receipt.previousSignature,
    signature: receipt.signature,
  };
}

function proposalView(proposal: ProposalRecord) {
  return {
    id: proposal.id,
    recommender: proposal.recommender,
    brief: proposal.brief,
    recommendation: { ...proposal.recommendation, packageName: packageName(proposal.recommendation.packageId) },
    totalFils: proposal.totalFils,
    status: proposal.status,
    requestedBy: proposal.requestedBy,
    decidedBy: proposal.decidedBy,
    decidedAt: proposal.decidedAt,
    decisionNote: proposal.decisionNote,
    executedOrderId: proposal.executedOrderId,
    executedAt: proposal.executedAt,
    createdAt: proposal.createdAt,
  };
}

function auditView(entry: AuditEntry) {
  return {
    seq: entry.seq,
    id: entry.id,
    actorType: entry.actorType,
    actorLabel: entry.actorLabel,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId,
    details: entry.details,
    occurredAt: entry.occurredAt,
    previousHash: entry.previousHash,
    hash: entry.hash,
  };
}

// ---------------------------------------------------------------- 1. venues

export type VenueInput = {
  name: string; nameAr?: string; venueType: string; area: string; address: string; contactName: string; contactPhone: string;
  contactEmail?: string; preferredLanguage: "en" | "ar"; weeklyVisitors: number;
};

export async function listVenues(session: SessionClaims) {
  const store = await getGrowthStore();
  const staff = isPlatformStaff(session);
  if (!staff) requireVenueManager(session);
  const venues = await store.listVenues(staff ? {} : { organizationId: session.organizationId });
  const result = [];
  for (const venue of venues) result.push(venueView(venue, await store.listScreens({ venueId: venue.id })));
  return { canReview: staff, venues: result };
}

export async function createVenue(session: SessionClaims, input: VenueInput) {
  requireVenueManager(session);
  if (!VENUE_TYPES.includes(input.venueType as VenueType)) fail(400, "REQUEST_INVALID", "Pick a venue type from the list");
  const phone = normalizePhone(input.contactPhone);
  if (!phone) fail(400, "PHONE_INVALID", "Enter a UAE mobile number like 050 123 4567, or a number with its country code");
  const nameAr = clean(input.nameAr, "Arabic name", { max: 120 });
  if (nameAr && !ARABIC.test(nameAr)) fail(400, "ARABIC_TEXT_REQUIRED", "The Arabic name must be written in Arabic letters");
  const email = clean(input.contactEmail, "contact email", { max: 254 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "REQUEST_INVALID", "Enter a valid contact email");
  if (!Number.isInteger(input.weeklyVisitors) || input.weeklyVisitors < 0) fail(400, "REQUEST_INVALID", "Weekly visitors must be a whole number");
  const store = await getGrowthStore();
  const timestamp = nowIso();
  const venue = await store.createVenue({
    id: newId("ven"),
    organizationId: session.organizationId,
    name: clean(input.name, "venue name", { min: 2, max: 120 }),
    nameAr: nameAr || null,
    venueType: input.venueType as VenueType,
    area: clean(input.area, "area", { min: 2, max: 80 }),
    address: clean(input.address, "address", { min: 4, max: 240 }),
    contactName: clean(input.contactName, "contact name", { min: 2, max: 120 }),
    contactPhone: phone!,
    contactEmail: email || null,
    preferredLanguage: input.preferredLanguage === "ar" ? "ar" : "en",
    weeklyVisitors: input.weeklyVisitors,
    status: "pending_review",
    reviewNote: null,
    createdBy: session.sub,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await audit(store, venue.organizationId, human(session), "venue.submitted", { type: "venue", id: venue.id }, { venueType: venue.venueType, area: venue.area });
  return venueView(venue, []);
}

async function refreshPassports(store: GrowthStore, venue: VenueRecord) {
  for (const screen of await store.listScreens({ venueId: venue.id })) {
    const passport = evaluatePassport({ ...screen, playerConnected: screen.playerTokenHash !== null, venueApproved: venue.status === "approved" });
    const patch: Partial<ScreenRecord> = { passport };
    if (screen.status === "listed" && !passport.listable) patch.status = "paused";
    await store.updateScreen(screen.id, patch);
  }
}

export async function reviewVenue(session: SessionClaims, venueId: string, input: { decision: "approve" | "reject"; note?: string }) {
  if (!isPlatformStaff(session)) fail(403, "STAFF_ONLY", "Only ORKIVA staff can approve venues");
  const store = await getGrowthStore();
  const venue = await store.getVenue(venueId);
  if (!venue) return fail(404, "NOT_FOUND", "Venue not found");
  const note = clean(input.note, "note", { max: 500 });
  if (input.decision === "reject" && note.length < 4) fail(400, "REVIEW_NOTE_REQUIRED", "Say why the venue is not approved so the owner can fix it");
  const updated = await store.updateVenue(venue.id, {
    status: input.decision === "approve" ? "approved" : "rejected",
    reviewNote: note || null,
    reviewedBy: session.sub,
    reviewedAt: nowIso(),
  });
  await refreshPassports(store, updated!);
  await audit(store, venue.organizationId, human(session), input.decision === "approve" ? "venue.approved" : "venue.rejected", { type: "venue", id: venue.id }, { note: note || undefined });
  return venueView(updated!, await store.listScreens({ venueId: venue.id }));
}

async function ownedVenue(store: GrowthStore, session: SessionClaims, venueId: string) {
  requireVenueManager(session);
  const venue = await store.getVenue(venueId);
  if (!venue || !sameOrgOrStaff(session, venue.organizationId)) return fail(404, "NOT_FOUND", "Venue not found");
  return venue;
}

async function ownedScreen(store: GrowthStore, session: SessionClaims, screenId: string) {
  requireVenueManager(session);
  const screen = await store.getScreen(screenId);
  if (!screen || !sameOrgOrStaff(session, screen.organizationId)) return fail(404, "NOT_FOUND", "Screen not found");
  const venue = await store.getVenue(screen.venueId);
  return { screen, venue: venue! };
}

export type ScreenInput = {
  name: string; placement: string; orientation: "landscape" | "portrait"; resolution: string; sizeInches: number; dailyImpressions: number;
  operatingHours: string; audienceTags: string[]; hasAudio: boolean; latitude?: number; longitude?: number; photoUrl?: string; weeklyPriceAed: number;
};

export async function addScreen(session: SessionClaims, venueId: string, input: ScreenInput) {
  const store = await getGrowthStore();
  const venue = await ownedVenue(store, session, venueId);
  if (venue.status === "rejected") fail(409, "VENUE_REJECTED", "This venue was not approved. Update it with ORKIVA before adding screens.");
  const resolution = clean(input.resolution, "resolution", { min: 7, max: 20 }).replace(/\s/g, "").replace("×", "x");
  if (!/^\d{3,5}x\d{3,5}$/i.test(resolution)) fail(400, "REQUEST_INVALID", "Resolution must look like 1920x1080");
  const photoUrl = clean(input.photoUrl, "photo URL", { max: 500 });
  if (photoUrl && !/^https:\/\/[^\s]+$/i.test(photoUrl)) fail(400, "REQUEST_INVALID", "The photo link must start with https://");
  const latitude = input.latitude ?? null;
  const longitude = input.longitude ?? null;
  if ((latitude === null) !== (longitude === null)) fail(400, "REQUEST_INVALID", "Give both latitude and longitude, or neither");
  const weeklyPriceFils = Math.round(input.weeklyPriceAed * 100);
  if (weeklyPriceFils < 2_500) fail(400, "PRICE_TOO_LOW", "The weekly price must be at least AED 25");
  if (!Number.isInteger(input.sizeInches) || !Number.isInteger(input.dailyImpressions)) fail(400, "REQUEST_INVALID", "Size and daily impressions must be whole numbers");
  const audienceTags = [...new Set(input.audienceTags.map((tag) => clean(tag, "audience tag", { min: 2, max: 40 }).toLowerCase()))].slice(0, 8);
  const base = {
    name: clean(input.name, "screen name", { min: 2, max: 120 }),
    placement: clean(input.placement, "placement", { min: 2, max: 160 }),
    orientation: input.orientation === "portrait" ? ("portrait" as const) : ("landscape" as const),
    resolution,
    sizeInches: input.sizeInches,
    dailyImpressions: input.dailyImpressions,
    operatingHours: clean(input.operatingHours, "operating hours", { min: 3, max: 120 }),
    audienceTags,
    latitude,
    longitude,
    photoUrl: photoUrl || null,
  };
  const timestamp = nowIso();
  const screen = await store.createScreen({
    id: newId("scr"),
    venueId: venue.id,
    organizationId: venue.organizationId,
    ...base,
    hasAudio: Boolean(input.hasAudio),
    weeklyPriceFils,
    passport: evaluatePassport({ ...base, playerConnected: false, venueApproved: venue.status === "approved" }),
    status: "draft",
    playerTokenHash: null,
    listedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await audit(store, venue.organizationId, human(session), "screen.added", { type: "venue_screen", id: screen.id }, { venueId: venue.id, weeklyPriceFils });
  return screenView(screen);
}

export async function issuePlayerToken(session: SessionClaims, screenId: string) {
  const store = await getGrowthStore();
  const { screen, venue } = await ownedScreen(store, session, screenId);
  const token = `orkp_${randomBytes(32).toString("base64url")}`;
  const passport = evaluatePassport({ ...screen, playerConnected: true, venueApproved: venue.status === "approved" });
  const updated = await store.updateScreen(screen.id, { playerTokenHash: sha256(token), passport });
  await audit(store, screen.organizationId, human(session), screen.playerTokenHash ? "screen.player_token_rotated" : "screen.player_token_issued", { type: "venue_screen", id: screen.id });
  return {
    screen: screenView(updated!),
    playerToken: token,
    note: "Copy this token into the screen's player now. It is shown only once; issuing a new one stops the old one working.",
  };
}

export async function setListing(session: SessionClaims, screenId: string, action: "list" | "pause") {
  const store = await getGrowthStore();
  const { screen, venue } = await ownedScreen(store, session, screenId);
  if (action === "pause") {
    const updated = await store.updateScreen(screen.id, { status: "paused" });
    await audit(store, screen.organizationId, human(session), "screen.paused", { type: "venue_screen", id: screen.id });
    return screenView(updated!);
  }
  const passport = evaluatePassport({ ...screen, playerConnected: screen.playerTokenHash !== null, venueApproved: venue.status === "approved" });
  if (!passport.listable) {
    await store.updateScreen(screen.id, { passport });
    fail(422, "PASSPORT_INCOMPLETE", `This screen can be listed once its Screen Passport reaches ${LISTING_THRESHOLD} and the required checks pass`, { blockers: passport.blockers, score: passport.score });
  }
  const updated = await store.updateScreen(screen.id, { status: "listed", passport, listedAt: screen.listedAt ?? nowIso() });
  await audit(store, screen.organizationId, human(session), "screen.listed", { type: "venue_screen", id: screen.id }, { passportScore: passport.score });
  return screenView(updated!);
}

async function availabilityFor(store: GrowthStore, screenIds: string[], fromWeek: string, count: number) {
  const weeks = weekList(fromWeek, count);
  const rows = await store.listAvailability(screenIds, weeks[0]!, weeks.at(-1)!);
  const lookup = new Map(rows.map((row) => [`${row.screenId}:${row.weekStart}`, row.status]));
  return (screenId: string) => weeks.map((weekStart) => ({ weekStart, status: lookup.get(`${screenId}:${weekStart}`) ?? ("available" as const) }));
}

export async function getAvailability(session: SessionClaims, screenId: string) {
  const store = await getGrowthStore();
  const { screen } = await ownedScreen(store, session, screenId);
  const weeksFor = await availabilityFor(store, [screen.id], currentWeek(), 12);
  return { screenId: screen.id, weeks: weeksFor(screen.id) };
}

export async function updateAvailability(session: SessionClaims, screenId: string, updates: Array<{ weekStart: string; status: "available" | "blocked" }>) {
  const store = await getGrowthStore();
  const { screen } = await ownedScreen(store, session, screenId);
  const thisWeek = currentWeek();
  const lastWeek = addWeeks(thisWeek, 26);
  for (const update of updates) {
    const date = parseDay(update.weekStart, "weekStart");
    if (mondayOf(date) !== update.weekStart) fail(400, "WEEK_MUST_START_MONDAY", `${update.weekStart} is not a Monday`);
    if (update.weekStart < thisWeek || update.weekStart > lastWeek) fail(400, "WEEK_OUT_OF_RANGE", "Weeks can be changed from this week up to 26 weeks ahead");
  }
  try {
    for (const update of updates) await store.setAvailability(screen.id, update.weekStart, update.status);
  } catch (error) {
    if (error instanceof StoreConflictError) fail(409, "WEEK_BOOKED", error.message);
    throw error;
  }
  await audit(store, screen.organizationId, human(session), "screen.availability_changed", { type: "venue_screen", id: screen.id }, { weeks: updates });
  const weeksFor = await availabilityFor(store, [screen.id], thisWeek, 12);
  return { screenId: screen.id, weeks: weeksFor(screen.id) };
}

type Sellable = { screen: ScreenRecord; venue: VenueRecord };

async function sellableScreens(store: GrowthStore): Promise<Sellable[]> {
  const venues = new Map((await store.listVenues({ status: "approved" })).map((venue) => [venue.id, venue]));
  const result: Sellable[] = [];
  for (const screen of await store.listScreens({ status: "listed" })) {
    const venue = venues.get(screen.venueId);
    if (venue && screen.passport.listable) result.push({ screen, venue });
  }
  return result;
}

const matchesArea = (venue: VenueRecord, area?: string) => !area || venue.area.toLowerCase().includes(area.trim().toLowerCase());

export async function listLocalScreens(filter: { area?: string; venueType?: string }) {
  const store = await getGrowthStore();
  const items = (await sellableScreens(store)).filter(({ venue }) => matchesArea(venue, filter.area) && (!filter.venueType || venue.venueType === filter.venueType));
  const from = addWeeks(currentWeek(), 1);
  const weeksFor = await availabilityFor(store, items.map(({ screen }) => screen.id), from, 8);
  return {
    generatedAt: nowIso(),
    currency: "AED",
    screens: items
      .sort((left, right) => right.screen.passport.score - left.screen.passport.score || right.screen.dailyImpressions - left.screen.dailyImpressions)
      .map(({ screen, venue }) => ({
        id: screen.id,
        name: screen.name,
        venueName: venue.name,
        venueNameAr: venue.nameAr,
        venueType: venue.venueType,
        area: venue.area,
        placement: screen.placement,
        orientation: screen.orientation,
        dailyImpressions: screen.dailyImpressions,
        audienceTags: screen.audienceTags,
        latitude: screen.latitude,
        longitude: screen.longitude,
        weeklyPriceFils: screen.weeklyPriceFils,
        passportScore: screen.passport.score,
        openWeeks: weeksFor(screen.id).filter((week) => week.status === "available").map((week) => week.weekStart),
      })),
  };
}

// ---------------------------------------------------------------- 2. buying

export function buyCatalog() {
  const percent = (bps: number) => `${bps / 100}%`;
  return {
    currency: "AED",
    packages: BUY_PACKAGES.map((item) => ({ ...item, fees: calculateFees(item.mediaFils) })),
    rates: [
      { en: `Platform fee: ${percent(FEE_RATES.platformFeeBps)} of media`, ar: `رسوم المنصة: ${percent(FEE_RATES.platformFeeBps)} من قيمة الإعلان` },
      { en: `Proof-of-play and measurement: ${percent(FEE_RATES.measurementFeeBps)} of media, at least AED ${FEE_RATES.measurementMinimumFils / 100}`, ar: `توثيق العرض والقياس: ${percent(FEE_RATES.measurementFeeBps)} من قيمة الإعلان، بحد أدنى ${FEE_RATES.measurementMinimumFils / 100} درهم` },
      { en: `Card payment: ${percent(FEE_RATES.paymentFeeBps)} + AED ${FEE_RATES.paymentFixedFils / 100}`, ar: `الدفع بالبطاقة: ${percent(FEE_RATES.paymentFeeBps)} + ${FEE_RATES.paymentFixedFils / 100} درهم` },
      { en: `UAE VAT: ${percent(FEE_RATES.vatBps)} on everything above`, ar: `ضريبة القيمة المضافة: ${percent(FEE_RATES.vatBps)} على كل ما سبق` },
      { en: "No other fees. Nothing is booked until the order is approved.", ar: "لا توجد رسوم أخرى. لا يتم الحجز قبل الموافقة على الطلب." },
    ],
  };
}

export type CreativeInput = {
  languages: Array<"en" | "ar">; headlineEn?: string; headlineAr?: string; bodyEn?: string; bodyAr?: string; callToActionEn?: string; callToActionAr?: string;
};

export function validateCreative(input: CreativeInput): Creative {
  const languages = [...new Set(input.languages)].filter((language) => language === "en" || language === "ar");
  if (languages.length === 0) fail(400, "CREATIVE_LANGUAGE_REQUIRED", "Choose English, Arabic or both");
  const english = languages.includes("en");
  const arabic = languages.includes("ar");
  const creative: Creative = {
    languages,
    headlineEn: english ? clean(input.headlineEn, "English headline", { min: 2, max: 60 }) : "",
    bodyEn: english ? clean(input.bodyEn, "English text", { max: 140 }) : "",
    callToActionEn: english ? clean(input.callToActionEn, "English call to action", { max: 30 }) : "",
    headlineAr: arabic ? clean(input.headlineAr, "Arabic headline", { min: 2, max: 60 }) : "",
    bodyAr: arabic ? clean(input.bodyAr, "Arabic text", { max: 140 }) : "",
    callToActionAr: arabic ? clean(input.callToActionAr, "Arabic call to action", { max: 30 }) : "",
  };
  if (english && !LATIN.test(creative.headlineEn)) fail(400, "ENGLISH_TEXT_REQUIRED", "The English headline must use English letters");
  if (arabic && !ARABIC.test(creative.headlineAr)) fail(400, "ARABIC_TEXT_REQUIRED", "The Arabic headline must be written in Arabic letters");
  for (const field of ["bodyAr", "callToActionAr"] as const) if (creative[field] && !ARABIC.test(creative[field])) fail(400, "ARABIC_TEXT_REQUIRED", "Arabic text must be written in Arabic letters");
  return creative;
}

async function pickScreens(store: GrowthStore, count: number, weeks: string[], area?: string, exclude: Set<string> = new Set()) {
  const candidates = (await sellableScreens(store)).filter(({ screen, venue }) => !exclude.has(screen.id) && matchesArea(venue, area));
  const rows = await store.listAvailability(candidates.map(({ screen }) => screen.id), weeks[0]!, weeks.at(-1)!);
  const unavailable = new Set(rows.filter((row) => row.status !== "available").map((row) => row.screenId));
  return candidates
    .filter(({ screen }) => !unavailable.has(screen.id))
    .sort((left, right) => right.screen.passport.score - left.screen.passport.score || right.screen.dailyImpressions - left.screen.dailyImpressions || left.screen.id.localeCompare(right.screen.id))
    .slice(0, count);
}

async function assertScreensBookable(store: GrowthStore, screenIds: string[], weeks: string[]) {
  const sellable = new Map((await sellableScreens(store)).map((item) => [item.screen.id, item]));
  const missing = screenIds.filter((id) => !sellable.has(id));
  if (missing.length) fail(422, "SCREEN_NOT_AVAILABLE", "Some screens are not listed for sale right now", { screenIds: missing });
  const rows = await store.listAvailability(screenIds, weeks[0]!, weeks.at(-1)!);
  const taken = rows.filter((row) => row.status !== "available");
  if (taken.length) fail(409, "WEEKS_TAKEN", "Some screens are not free for those weeks", { conflicts: taken.map(({ screenId, weekStart }) => ({ screenId, weekStart })) });
  return screenIds.map((id) => sellable.get(id)!);
}

export type QuoteInput = { packageId: string; screenIds?: string[]; weeks?: number; startDate: string; area?: string; creative: CreativeInput };

export async function createQuote(session: SessionClaims, input: QuoteInput) {
  requireBuyer(session);
  const store = await getGrowthStore();
  const creative = validateCreative(input.creative);
  const startWeek = startWeekFrom(input.startDate);
  const area = clean(input.area, "area", { max: 80 }) || undefined;
  let screenIds: string[];
  let weeks: number;
  let fees: FeeBreakdown;
  if (input.packageId === "custom") {
    const chosen = [...new Set(input.screenIds ?? [])];
    if (chosen.length === 0) fail(400, "SCREENS_REQUIRED", "Pick at least one screen for a custom order");
    weeks = input.weeks ?? 0;
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) fail(400, "REQUEST_INVALID", "Weeks must be between 1 and 52");
    const items = await assertScreensBookable(store, chosen, weekList(startWeek, weeks));
    screenIds = chosen;
    fees = calculateFees(customMediaFils(items.map(({ screen }) => screen.weeklyPriceFils), weeks));
  } else {
    const item = findPackage(input.packageId);
    if (!item) return fail(400, "PACKAGE_UNKNOWN", "Pick one of the listed packages, or a custom selection");
    weeks = item.weeks;
    const flight = weekList(startWeek, weeks);
    const requested = [...new Set(input.screenIds ?? [])];
    if (requested.length > item.screens) fail(400, "TOO_MANY_SCREENS", `${item.name.en} includes ${item.screens} screens`);
    if (requested.length) await assertScreensBookable(store, requested, flight);
    const extra = await pickScreens(store, item.screens - requested.length, flight, area, new Set(requested));
    screenIds = [...requested, ...extra.map(({ screen }) => screen.id)];
    if (screenIds.length < item.screens) {
      fail(422, "NOT_ENOUGH_SCREENS", `Only ${screenIds.length} of the ${item.screens} screens in this package are free${area ? ` in ${area}` : ""} from the week of ${startWeek}. Try another area or start week.`, { available: screenIds.length, needed: item.screens });
    }
    fees = calculateFees(item.mediaFils);
  }
  const timestamp = nowIso();
  const order = await store.createOrder({
    id: newId("ord"),
    organizationId: session.organizationId,
    createdBy: session.sub,
    source: "self_serve",
    packageId: input.packageId,
    screenIds,
    startWeek,
    weeks,
    creative,
    fees,
    totalFils: fees.totalFils,
    currency: "AED",
    status: "quoted",
    approvedByLabel: null,
    approvedVia: null,
    approvedAt: null,
    confirmedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await audit(store, order.organizationId, human(session), "order.quoted", { type: "buy_order", id: order.id }, { packageId: order.packageId, totalFils: order.totalFils, screens: screenIds.length });
  return orderView(order);
}

async function ownedOrder(store: GrowthStore, session: SessionClaims, orderId: string) {
  const order = await store.getOrder(orderId);
  if (!order || !sameOrgOrStaff(session, order.organizationId)) return fail(404, "NOT_FOUND", "Order not found");
  return order;
}

export async function listOrders(session: SessionClaims) {
  const store = await getGrowthStore();
  return (await store.listOrders({ organizationId: session.organizationId })).map(orderView);
}

export async function getOrderDetail(session: SessionClaims, orderId: string) {
  const store = await getGrowthStore();
  const order = await ownedOrder(store, session, orderId);
  return {
    order: orderView(order),
    approvalLinks: (await store.listApprovalLinks(order.id)).map((link) => linkView(link)),
    messages: (await store.listOutbox(order.id)).map(outboxView),
  };
}

export async function requestApproval(session: SessionClaims, orderId: string, input: { phone: string; locale: ApprovalLocale }, appOrigin: string) {
  if (!APPROVER_PORTALS.has(session.portal)) fail(403, "ROLE_FORBIDDEN", "Your role cannot request approvals");
  const store = await getGrowthStore();
  const order = await ownedOrder(store, session, orderId);
  if (!["quoted", "awaiting_approval", "declined"].includes(order.status)) fail(409, "ORDER_NOT_AWAITING_APPROVAL", `This order is ${order.status.replace(/_/g, " ")} and does not need approval`);
  const phone = normalizePhone(input.phone);
  if (!phone) return fail(400, "PHONE_INVALID", "Enter a UAE mobile number like 050 123 4567, or a number with its country code");
  const locale: ApprovalLocale = input.locale === "ar" ? "ar" : "en";
  const token = `orka_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS).toISOString();
  const recipientMasked = maskPhone(phone);
  await store.supersedePendingLinks(order.id);
  const link = await store.createApprovalLink({
    id: newId("apl"),
    orderId: order.id,
    organizationId: order.organizationId,
    tokenHash: sha256(token),
    channel: "whatsapp",
    recipientMasked,
    locale,
    status: "pending",
    expiresAt,
    decidedAt: null,
    decidedByLabel: null,
    createdBy: session.sub,
    createdAt: nowIso(),
  });
  const approvalUrl = `${appOrigin}/approve/${token}`;
  const messageInput = {
    locale,
    businessName: await organizationName(order.organizationId),
    packageName: packageName(order.packageId),
    screens: order.screenIds.length,
    weeks: order.weeks,
    startWeek: order.startWeek,
    totalFils: order.totalFils,
    expiresAt,
  };
  const body = buildApprovalMessage({ ...messageInput, approvalUrl });
  const messenger = getApprovalMessenger();
  const delivery = await messenger.send({ channel: "whatsapp", recipientE164: phone, locale, body, approvalUrl, relatedType: "buy_order", relatedId: order.id });
  // The stored copy never holds the link itself: whoever has the link can approve.
  const outbox = await store.addOutbox({
    id: newId("msg"),
    organizationId: order.organizationId,
    channel: "whatsapp",
    provider: messenger.name,
    recipientMasked,
    locale,
    body: buildApprovalMessage({ ...messageInput, approvalUrl: locale === "ar" ? "[رابط الموافقة]" : "[approval link]" }),
    relatedType: "buy_order",
    relatedId: order.id,
    status: delivery.status,
    providerReference: delivery.providerReference ?? null,
    createdAt: nowIso(),
  });
  const updated = order.status === "awaiting_approval" ? order : await store.transitionOrder(order.id, ["quoted", "declined"], { status: "awaiting_approval" });
  await audit(store, order.organizationId, human(session), "order.approval_requested", { type: "buy_order", id: order.id }, { linkId: link.id, recipient: recipientMasked, locale, provider: messenger.name, deliveryStatus: delivery.status });
  return {
    order: orderView(updated ?? order),
    approvalUrl,
    whatsappShareUrl: `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(body)}`,
    message: outboxView(outbox),
    delivery: { provider: messenger.name, status: delivery.status, delivered: delivery.delivered, detail: delivery.detail },
    expiresAt,
  };
}

async function linkByToken(store: GrowthStore, token: string) {
  if (!/^orka_[A-Za-z0-9_-]{20,90}$/.test(token)) return fail(404, "NOT_FOUND", "This approval link is not valid");
  const link = await store.findApprovalLinkByTokenHash(sha256(token));
  if (!link) return fail(404, "NOT_FOUND", "This approval link is not valid");
  const order = await store.getOrder(link.orderId);
  if (!order) return fail(404, "NOT_FOUND", "This approval link is not valid");
  return { link, order };
}

async function publicApprovalView(link: ApprovalLinkRecord, order: OrderRecord) {
  const view = linkView(link);
  return {
    status: view.status,
    locale: link.locale,
    businessName: await organizationName(order.organizationId),
    packageName: packageName(order.packageId),
    screens: order.screenIds.length,
    weeks: order.weeks,
    startWeek: order.startWeek,
    creative: order.creative,
    fees: order.fees,
    expiresAt: link.expiresAt,
    decidedAt: link.decidedAt,
    decidedByLabel: link.decidedByLabel,
  };
}

export async function getPublicApproval(token: string) {
  const store = await getGrowthStore();
  const { link, order } = await linkByToken(store, token);
  return publicApprovalView(link, order);
}

export async function decidePublicApproval(token: string, input: { decision: "approve" | "decline"; approverName: string }) {
  const store = await getGrowthStore();
  const { link, order } = await linkByToken(store, token);
  const approverName = clean(input.approverName, "your name", { min: 2, max: 80 });
  const decidedAt = nowIso();
  const status = input.decision === "approve" ? "approved" : "declined";
  const label = `${approverName} (approval link to ${link.recipientMasked})`;
  const decided = await store.decideApprovalLink(link.id, status, label, decidedAt);
  if (!decided) {
    const current = linkView(link);
    fail(current.status === "expired" ? 410 : 409, "LINK_NOT_PENDING", current.status === "expired" ? "This approval link has expired. Ask for a new one." : `This approval link was already ${current.status}`);
  }
  const updated = await store.transitionOrder(order.id, ["awaiting_approval"], status === "approved"
    ? { status: "approved", approvedByLabel: label, approvedVia: "approval_link", approvedAt: decidedAt }
    : { status: "declined" });
  if (!updated) fail(409, "ORDER_CHANGED", "This order changed after the link was sent. Ask for a new link.");
  await audit(store, order.organizationId, { type: "approval_link", id: link.id, label }, status === "approved" ? "order.approved" : "order.declined", { type: "buy_order", id: order.id }, { via: "approval_link" });
  return publicApprovalView(decided!, updated!);
}

export async function approveInApp(session: SessionClaims, orderId: string) {
  if (!APPROVER_PORTALS.has(session.portal)) fail(403, "ROLE_FORBIDDEN", "Your role cannot approve orders");
  const store = await getGrowthStore();
  const order = await ownedOrder(store, session, orderId);
  if (order.organizationId !== session.organizationId) fail(403, "ROLE_FORBIDDEN", "Only the buying organization can approve its order");
  const label = `${session.name} (${session.role})`;
  const updated = await store.transitionOrder(order.id, ["quoted", "awaiting_approval"], { status: "approved", approvedByLabel: label, approvedVia: "in_app", approvedAt: nowIso() });
  if (!updated) return fail(409, "ORDER_NOT_AWAITING_APPROVAL", `This order is ${order.status.replace(/_/g, " ")}`);
  await store.supersedePendingLinks(order.id);
  await audit(store, order.organizationId, human(session), "order.approved", { type: "buy_order", id: order.id }, { via: "in_app" });
  return orderView(updated);
}

async function bookOrder(store: GrowthStore, order: OrderRecord) {
  const weeks = weekList(order.startWeek, order.weeks);
  await assertScreensBookable(store, order.screenIds, weeks);
  try {
    await store.bookWeeks(order.screenIds, weeks, order.id);
  } catch (error) {
    if (error instanceof StoreConflictError) fail(409, "WEEKS_TAKEN", error.message);
    throw error;
  }
}

export async function confirmOrder(session: SessionClaims, orderId: string) {
  requireBuyer(session);
  const store = await getGrowthStore();
  const order = await ownedOrder(store, session, orderId);
  if (order.status !== "approved") fail(409, "APPROVAL_REQUIRED", "This order needs approval before the screens can be booked");
  if (order.startWeek < addWeeks(currentWeek(), 1)) fail(409, "START_PASSED", "The start week has already begun. Make a new quote.");
  await bookOrder(store, order);
  const updated = await store.transitionOrder(order.id, ["approved"], { status: "confirmed", confirmedAt: nowIso() });
  if (!updated) return fail(409, "ORDER_CHANGED", "This order changed while it was being confirmed");
  await audit(store, order.organizationId, human(session), "order.confirmed", { type: "buy_order", id: order.id }, { totalFils: order.totalFils, approvedBy: order.approvedByLabel });
  return orderView(updated);
}

// ---------------------------------------------------------------- 3. trust

export type PlayInput = { orderId: string; creativeId?: string; playerId: string; playedAt: string; durationMs: number; nonce: string };

export async function recordPlay(playerToken: string | undefined, input: PlayInput) {
  if (!playerToken || !/^orkp_[A-Za-z0-9_-]{20,90}$/.test(playerToken)) return fail(401, "PLAYER_TOKEN_REQUIRED", "Send the screen's player token in the X-Player-Token header");
  const store = await getGrowthStore();
  const screen = await store.findScreenByPlayerTokenHash(sha256(playerToken));
  if (!screen) return fail(401, "PLAYER_TOKEN_INVALID", "This player token is not valid");
  const order = await store.getOrder(input.orderId);
  if (!order || !order.screenIds.includes(screen.id)) return fail(404, "NOT_FOUND", "This screen has no booking for that order");
  if (order.status !== "confirmed") fail(409, "ORDER_NOT_CONFIRMED", "Plays are recorded only for confirmed orders");
  const playedAt = new Date(input.playedAt);
  if (Number.isNaN(playedAt.getTime())) fail(400, "REQUEST_INVALID", "playedAt must be an ISO date and time");
  const flightStart = new Date(`${order.startWeek}T00:00:00.000Z`).getTime() - 4 * 60 * 60 * 1000; // Dubai midnight Monday
  const flightEnd = flightStart + order.weeks * 7 * DAY_MS;
  if (playedAt.getTime() < flightStart || playedAt.getTime() >= flightEnd) fail(422, "OUTSIDE_FLIGHT", "This play is outside the booked weeks");
  if (playedAt.getTime() > Date.now() + 5 * 60 * 1000) fail(422, "PLAY_IN_FUTURE", "playedAt is in the future");
  if (!Number.isInteger(input.durationMs) || input.durationMs < 1000 || input.durationMs > 600_000) fail(400, "REQUEST_INVALID", "durationMs must be between 1000 and 600000");
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(input.nonce)) fail(400, "REQUEST_INVALID", "nonce must be 8 to 128 letters, digits, - or _");
  const creativeId = clean(input.creativeId, "creativeId", { max: 120 }) || `${order.id}:creative`;
  const playerId = clean(input.playerId, "playerId", { min: 2, max: 80 });
  try {
    const receipt = await store.appendReceipt(screen.id, (previousSignature) => {
      const signed = signReceipt({
        receiptId: newId("rcpt"),
        screenId: screen.id,
        orderId: order.id,
        creativeId,
        playerId,
        playedAt: playedAt.toISOString(),
        durationMs: input.durationMs,
        nonce: input.nonce,
        previousSignature,
      });
      return {
        id: signed.receiptId,
        screenId: signed.screenId,
        orderId: signed.orderId,
        organizationId: order.organizationId,
        publisherOrganizationId: screen.organizationId,
        creativeId: signed.creativeId,
        playerId: signed.playerId,
        playedAt: signed.playedAt,
        durationMs: signed.durationMs,
        nonce: signed.nonce,
        previousSignature: signed.previousSignature,
        keyId: signed.keyId,
        algorithm: RECEIPT_ALGORITHM,
        signature: signed.signature,
        receivedAt: nowIso(),
      };
    });
    return receiptView(receipt);
  } catch (error) {
    if (error instanceof StoreConflictError) fail(409, "PLAY_DUPLICATE", error.message);
    throw error;
  }
}

export function checkReceiptChain(newestFirst: ReceiptRecord[], complete: boolean): boolean {
  for (let index = 0; index < newestFirst.length; index += 1) {
    const receipt = newestFirst[index]!;
    if (!verifyReceiptSignature(receiptView(receipt)).signatureValid) return false;
    const older = newestFirst[index + 1];
    if (older) {
      if (receipt.previousSignature !== older.signature) return false;
    } else if (complete && receipt.previousSignature !== null) return false;
  }
  return true;
}

export async function getOrderProof(session: SessionClaims, orderId: string) {
  const store = await getGrowthStore();
  const order = await store.getOrder(orderId);
  if (!order) return fail(404, "NOT_FOUND", "Order not found");
  const receipts = await store.listReceipts({ orderId: order.id, limit: 10_000 });
  const isPublisher = receipts.some((receipt) => receipt.publisherOrganizationId === session.organizationId);
  if (!sameOrgOrStaff(session, order.organizationId) && !isPublisher) return fail(404, "NOT_FOUND", "Order not found");
  const screens = [];
  let allSignaturesValid = true;
  for (const screenId of order.screenIds) {
    const forOrder = receipts.filter((receipt) => receipt.screenId === screenId);
    const history = await store.listReceipts({ screenId, limit: 10_000 });
    const chainValid = checkReceiptChain(history, history.length < 10_000);
    if (!chainValid) allSignaturesValid = false;
    const screen = await store.getScreen(screenId);
    screens.push({
      screenId,
      screenName: screen?.name ?? screenId,
      plays: forOrder.length,
      playedSeconds: Math.round(forOrder.reduce((sum, receipt) => sum + receipt.durationMs, 0) / 1000),
      chainValid,
      firstPlayedAt: forOrder.at(-1)?.playedAt ?? null,
      lastPlayedAt: forOrder[0]?.playedAt ?? null,
    });
  }
  return { orderId: order.id, totalPlays: receipts.length, allSignaturesValid, screens, latestReceipts: receipts.slice(0, 20).map(receiptView) };
}

export async function getPublicReceipt(receiptId: string) {
  const store = await getGrowthStore();
  const receipt = await store.getReceipt(receiptId);
  if (!receipt) return fail(404, "NOT_FOUND", "Receipt not found");
  return receiptView(receipt);
}

type ReceiptBody = Parameters<typeof verifyReceiptSignature>[0];
const SIGNED_FIELDS = ["keyId", "screenId", "orderId", "creativeId", "playerId", "playedAt", "durationMs", "nonce", "previousSignature", "signature"] as const;

export async function verifyReceipt(body: ReceiptBody) {
  const signature = verifyReceiptSignature(body);
  const store = await getGrowthStore();
  const stored = await store.getReceipt(body.receiptId);
  const storedView = stored ? receiptView(stored) : null;
  const unaltered = storedView !== null && SIGNED_FIELDS.every((field) => storedView[field] === body[field]);
  const valid = signature.signatureValid && storedView !== null && unaltered;
  const reason = valid
    ? "Signed by ORKIVA and matches the recorded play"
    : !signature.signatureValid
      ? signature.reason ?? "The signature does not match the receipt"
      : !storedView
        ? "The signature is valid but ORKIVA has no record of this receipt"
        : "The receipt differs from the recorded play";
  return { valid, signatureValid: signature.signatureValid, recorded: storedView !== null, unaltered, reason };
}

export type AiBriefInput = { objective: string; area?: string; budgetAed: number; startDate?: string; languages: Array<"en" | "ar"> };

function draftCreative(objective: string, languages: Array<"en" | "ar">, area?: string): Creative {
  const english = languages.includes("en");
  const arabic = languages.includes("ar");
  const headline = objective.replace(/[^\p{L}\p{N} &'!,.-]/gu, "").trim().slice(0, 60) || "New near you";
  return {
    languages,
    headlineEn: english ? (LATIN.test(headline) ? headline : "New near you") : "",
    bodyEn: english ? `Visit us${area ? ` in ${area}` : ""} this week.`.slice(0, 140) : "",
    callToActionEn: english ? "Visit today" : "",
    headlineAr: arabic ? (ARABIC.test(headline) ? headline : "جديد بالقرب منك") : "",
    bodyAr: arabic ? "زورونا هذا الأسبوع." : "",
    callToActionAr: arabic ? "زورونا اليوم" : "",
  };
}

export async function recommendPurchase(session: SessionClaims, input: AiBriefInput) {
  requireBuyer(session);
  const inspected = inspectAiInput({ objective: input.objective ?? "", area: input.area ?? "" });
  if (!inspected.ok) return fail(400, inspected.code, inspected.message);
  const objective = clean(inspected.values.objective, "objective", { min: 4, max: 300 });
  const area = clean(inspected.values.area, "area", { max: 80 }) || undefined;
  const languages = [...new Set(input.languages)].filter((language) => language === "en" || language === "ar");
  if (languages.length === 0) fail(400, "CREATIVE_LANGUAGE_REQUIRED", "Choose English, Arabic or both");
  const budgetFils = Math.round(input.budgetAed * 100);
  const startWeek = startWeekFrom(input.startDate);
  const store = await getGrowthStore();
  const affordable = [...BUY_PACKAGES].filter((item) => calculateFees(item.mediaFils).totalFils <= budgetFils).sort((left, right) => right.mediaFils - left.mediaFils);
  if (affordable.length === 0) fail(422, "BUDGET_TOO_LOW", `The smallest package costs ${(calculateFees(BUY_PACKAGES[0]!.mediaFils).totalFils / 100).toFixed(2)} AED in total`);
  for (const item of affordable) {
    const flight = weekList(startWeek, item.weeks);
    let picked = await pickScreens(store, item.screens, flight, area);
    let widened = false;
    if (picked.length < item.screens && area) {
      picked = [...picked, ...(await pickScreens(store, item.screens - picked.length, flight, undefined, new Set(picked.map(({ screen }) => screen.id))))];
      widened = true;
    }
    if (picked.length < item.screens) continue;
    const fees = calculateFees(item.mediaFils);
    const venueTypes = [...new Set(picked.map(({ venue }) => venue.venueType))];
    const rationale = [
      `${item.name.en} is the largest package that fits the budget of AED ${input.budgetAed.toLocaleString("en-US")} (total AED ${(fees.totalFils / 100).toFixed(2)} with every fee and VAT).`,
      `${picked.length} screens with the strongest Screen Passport scores that are free from the week of ${startWeek}.`,
      `Venue mix: ${venueTypes.join(", ")}. About ${picked.reduce((sum, { screen }) => sum + screen.dailyImpressions, 0).toLocaleString("en-US")} people pass these screens each day.`,
      widened ? `Not enough screens were free in ${area}, so nearby areas were added.` : area ? `All screens are in ${area}.` : "No area was given, so screens come from across the city.",
      "This is a proposal only. Nothing is bought until a person approves it and then places it.",
    ];
    const timestamp = nowIso();
    const proposal = await store.createProposal({
      id: newId("aip"),
      organizationId: session.organizationId,
      requestedBy: `${session.name} (${session.role})`,
      recommender: RECOMMENDER,
      brief: { objective, area: area ?? null, budgetAed: input.budgetAed, startWeek, languages },
      recommendation: { packageId: item.id, screenIds: picked.map(({ screen }) => screen.id), startWeek, weeks: item.weeks, rationale, fees, creative: draftCreative(objective, languages, area) },
      totalFils: fees.totalFils,
      status: "awaiting_human_approval",
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      executedOrderId: null,
      executedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    await audit(store, session.organizationId, { type: "ai", id: RECOMMENDER, label: `AI recommender ${RECOMMENDER}` }, "ai.purchase_proposed", { type: "ai_proposal", id: proposal.id }, { packageId: item.id, totalFils: fees.totalFils, requestedBy: session.sub });
    return proposalView(proposal);
  }
  return fail(422, "NOT_ENOUGH_SCREENS", "Not enough screens are free for that start week. Try a later week.");
}

export async function listProposals(session: SessionClaims) {
  const store = await getGrowthStore();
  return (await store.listProposals({ organizationId: session.organizationId })).map(proposalView);
}

async function ownedProposal(store: GrowthStore, session: SessionClaims, proposalId: string) {
  const proposal = await store.getProposal(proposalId);
  if (!proposal || proposal.organizationId !== session.organizationId) return fail(404, "NOT_FOUND", "Proposal not found");
  return proposal;
}

export async function decideProposal(session: SessionClaims, proposalId: string, input: { decision: "approve" | "reject"; note?: string }) {
  if (!APPROVER_PORTALS.has(session.portal)) fail(403, "HUMAN_APPROVER_REQUIRED", "Only a person on the buying team can approve an AI-recommended purchase");
  const store = await getGrowthStore();
  const proposal = await ownedProposal(store, session, proposalId);
  const note = clean(input.note, "note", { max: 500 });
  const status = input.decision === "approve" ? "approved" : "rejected";
  const updated = await store.transitionProposal(proposal.id, ["awaiting_human_approval"], {
    status,
    decidedBy: `${session.name} (${session.role})`,
    decidedAt: nowIso(),
    decisionNote: note || null,
  });
  if (!updated) return fail(409, "PROPOSAL_ALREADY_DECIDED", `This proposal is already ${proposal.status.replace(/_/g, " ")}`);
  await audit(store, proposal.organizationId, human(session), status === "approved" ? "ai.proposal_approved" : "ai.proposal_rejected", { type: "ai_proposal", id: proposal.id }, { note: note || undefined, totalFils: proposal.totalFils });
  return proposalView(updated);
}

export async function executeProposal(session: SessionClaims, proposalId: string) {
  requireBuyer(session);
  const store = await getGrowthStore();
  const proposal = await ownedProposal(store, session, proposalId);
  if (proposal.status === "executed") fail(409, "ALREADY_EXECUTED", "This proposal was already placed as an order");
  if (proposal.status !== "approved") {
    await audit(store, proposal.organizationId, human(session), "ai.execution_refused", { type: "ai_proposal", id: proposal.id }, { reason: "human approval missing", status: proposal.status });
    fail(409, "HUMAN_APPROVAL_REQUIRED", "A person must approve this AI-recommended purchase before it can be placed");
  }
  const recommendation = proposal.recommendation;
  const timestamp = nowIso();
  const order = await store.createOrder({
    id: newId("ord"),
    organizationId: proposal.organizationId,
    createdBy: session.sub,
    source: "ai_proposal",
    packageId: recommendation.packageId,
    screenIds: recommendation.screenIds,
    startWeek: recommendation.startWeek,
    weeks: recommendation.weeks,
    creative: recommendation.creative,
    fees: recommendation.fees,
    totalFils: proposal.totalFils,
    currency: "AED",
    status: "approved",
    approvedByLabel: proposal.decidedBy,
    approvedVia: "human_review_of_ai_proposal",
    approvedAt: proposal.decidedAt,
    confirmedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const claimed = await store.transitionProposal(proposal.id, ["approved"], { status: "executed", executedOrderId: order.id, executedAt: timestamp });
  if (!claimed) {
    await store.transitionOrder(order.id, ["approved"], { status: "cancelled" });
    return fail(409, "PROPOSAL_CHANGED", "This proposal changed while it was being placed");
  }
  try {
    if (recommendation.startWeek < addWeeks(currentWeek(), 1)) fail(409, "START_PASSED", "The proposed start week has begun. Ask for a new recommendation.");
    await bookOrder(store, order);
  } catch (error) {
    await store.transitionOrder(order.id, ["approved"], { status: "cancelled" });
    await store.transitionProposal(proposal.id, ["executed"], { status: "approved", executedOrderId: null, executedAt: null });
    throw error;
  }
  const confirmed = await store.transitionOrder(order.id, ["approved"], { status: "confirmed", confirmedAt: nowIso() });
  await audit(store, proposal.organizationId, human(session), "ai.proposal_executed", { type: "ai_proposal", id: proposal.id }, { orderId: order.id, approvedBy: proposal.decidedBy, totalFils: proposal.totalFils });
  return { proposal: proposalView(claimed), order: orderView(confirmed ?? order) };
}

export async function listAudit(session: SessionClaims, resourceId?: string) {
  const store = await getGrowthStore();
  const entries = await store.listAudit({ organizationId: isPlatformStaff(session) ? undefined : session.organizationId, resourceId: resourceId || undefined, limit: 200 });
  return entries.map(auditView);
}

export async function verifyAudit() {
  const store = await getGrowthStore();
  const result = verifyAuditChain(await store.allAudit());
  return { ...result, checkedAt: nowIso() };
}
