import { databaseConfigured } from "@workspace/db";
import { chainAuditEntry, type AuditContent, type AuditEntry } from "./audit-chain";
import type { Passport } from "./passport";
import type { FeeBreakdown } from "./pricing";

export type VenueType = "gym" | "cafe" | "clinic" | "coworking" | "salon" | "restaurant" | "retail" | "hotel" | "other";
export const VENUE_TYPES: readonly VenueType[] = ["gym", "cafe", "clinic", "coworking", "salon", "restaurant", "retail", "hotel", "other"];

export type VenueRecord = {
  id: string; organizationId: string; name: string; nameAr: string | null; venueType: VenueType; area: string; address: string;
  contactName: string; contactPhone: string; contactEmail: string | null; preferredLanguage: "en" | "ar"; weeklyVisitors: number;
  status: "pending_review" | "approved" | "rejected"; reviewNote: string | null; createdBy: string; reviewedBy: string | null; reviewedAt: string | null;
  createdAt: string; updatedAt: string;
};

export type ScreenRecord = {
  id: string; venueId: string; organizationId: string; name: string; placement: string; orientation: "landscape" | "portrait"; resolution: string;
  sizeInches: number; dailyImpressions: number; operatingHours: string; audienceTags: string[]; hasAudio: boolean;
  latitude: number | null; longitude: number | null; photoUrl: string | null; weeklyPriceFils: number; passport: Passport;
  status: "draft" | "listed" | "paused"; playerTokenHash: string | null; listedAt: string | null; createdAt: string; updatedAt: string;
};

export type AvailabilityStatus = "available" | "blocked" | "booked";
export type AvailabilityRow = { screenId: string; weekStart: string; status: AvailabilityStatus; orderId: string | null };

export type Creative = { headlineEn: string; headlineAr: string; bodyEn: string; bodyAr: string; callToActionEn: string; callToActionAr: string; languages: Array<"en" | "ar"> };

export type OrderStatus = "quoted" | "awaiting_approval" | "approved" | "declined" | "confirmed" | "cancelled";
export type OrderRecord = {
  id: string; organizationId: string; createdBy: string; source: "self_serve" | "ai_proposal"; packageId: string; screenIds: string[];
  startWeek: string; weeks: number; creative: Creative; fees: FeeBreakdown; totalFils: number; currency: "AED"; status: OrderStatus;
  approvedByLabel: string | null; approvedVia: string | null; approvedAt: string | null; confirmedAt: string | null; createdAt: string; updatedAt: string;
};

export type ApprovalLinkRecord = {
  id: string; orderId: string; organizationId: string; tokenHash: string; channel: "whatsapp"; recipientMasked: string; locale: "en" | "ar";
  status: "pending" | "approved" | "declined" | "expired" | "superseded"; expiresAt: string; decidedAt: string | null; decidedByLabel: string | null;
  createdBy: string; createdAt: string;
};

export type OutboxRecord = {
  id: string; organizationId: string; channel: string; provider: string; recipientMasked: string; locale: string; body: string;
  relatedType: string; relatedId: string; status: string; providerReference: string | null; createdAt: string;
};

export type ReceiptRecord = {
  id: string; screenId: string; orderId: string; organizationId: string; publisherOrganizationId: string; creativeId: string; playerId: string;
  playedAt: string; durationMs: number; nonce: string; previousSignature: string | null; keyId: string; algorithm: "HMAC-SHA256"; signature: string; receivedAt: string;
};

export type ProposalStatus = "awaiting_human_approval" | "approved" | "rejected" | "executed";
export type ProposalRecord = {
  id: string; organizationId: string; requestedBy: string; recommender: string; brief: Record<string, unknown>;
  recommendation: { packageId: string; screenIds: string[]; startWeek: string; weeks: number; rationale: string[]; fees: FeeBreakdown; creative: Creative };
  totalFils: number; status: ProposalStatus; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null;
  executedOrderId: string | null; executedAt: string | null; createdAt: string; updatedAt: string;
};

export class StoreConflictError extends Error {
  constructor(message: string) { super(message); this.name = "StoreConflictError"; }
}

export interface GrowthStore {
  readonly mode: "postgresql" | "reference-memory";
  createVenue(record: VenueRecord): Promise<VenueRecord>;
  getVenue(id: string): Promise<VenueRecord | null>;
  listVenues(filter: { organizationId?: string; status?: VenueRecord["status"] }): Promise<VenueRecord[]>;
  updateVenue(id: string, patch: Partial<VenueRecord>): Promise<VenueRecord | null>;

  createScreen(record: ScreenRecord): Promise<ScreenRecord>;
  getScreen(id: string): Promise<ScreenRecord | null>;
  listScreens(filter: { venueId?: string; organizationId?: string; status?: ScreenRecord["status"] }): Promise<ScreenRecord[]>;
  updateScreen(id: string, patch: Partial<ScreenRecord>): Promise<ScreenRecord | null>;
  findScreenByPlayerTokenHash(hash: string): Promise<ScreenRecord | null>;

  listAvailability(screenIds: string[], fromWeek: string, toWeek: string): Promise<AvailabilityRow[]>;
  setAvailability(screenId: string, weekStart: string, status: "available" | "blocked"): Promise<AvailabilityRow>;
  /** Books every (screen, week) pair or nothing. Throws StoreConflictError if any is not available. */
  bookWeeks(screenIds: string[], weeks: string[], orderId: string): Promise<void>;

  createOrder(record: OrderRecord): Promise<OrderRecord>;
  getOrder(id: string): Promise<OrderRecord | null>;
  listOrders(filter: { organizationId?: string }): Promise<OrderRecord[]>;
  /** Updates only if the order is currently in one of `fromStatuses`. */
  transitionOrder(id: string, fromStatuses: OrderStatus[], patch: Partial<OrderRecord>): Promise<OrderRecord | null>;

  createApprovalLink(record: ApprovalLinkRecord): Promise<ApprovalLinkRecord>;
  findApprovalLinkByTokenHash(hash: string): Promise<ApprovalLinkRecord | null>;
  listApprovalLinks(orderId: string): Promise<ApprovalLinkRecord[]>;
  /** Decides a pending, unexpired link exactly once. */
  decideApprovalLink(id: string, status: "approved" | "declined", decidedByLabel: string, decidedAt: string): Promise<ApprovalLinkRecord | null>;
  supersedePendingLinks(orderId: string): Promise<void>;

  addOutbox(record: OutboxRecord): Promise<OutboxRecord>;
  listOutbox(relatedId: string): Promise<OutboxRecord[]>;

  /** Appends a receipt after the latest one for the same screen, under a per-screen lock. */
  appendReceipt(screenId: string, build: (previousSignature: string | null) => ReceiptRecord): Promise<ReceiptRecord>;
  getReceipt(id: string): Promise<ReceiptRecord | null>;
  listReceipts(filter: { orderId?: string; screenId?: string; organizationId?: string; publisherOrganizationId?: string; limit?: number }): Promise<ReceiptRecord[]>;

  createProposal(record: ProposalRecord): Promise<ProposalRecord>;
  getProposal(id: string): Promise<ProposalRecord | null>;
  listProposals(filter: { organizationId?: string }): Promise<ProposalRecord[]>;
  transitionProposal(id: string, fromStatuses: ProposalStatus[], patch: Partial<ProposalRecord>): Promise<ProposalRecord | null>;

  appendAudit(content: AuditContent): Promise<AuditEntry>;
  listAudit(filter: { organizationId?: string; resourceId?: string; limit?: number }): Promise<AuditEntry[]>;
  allAudit(): Promise<AuditEntry[]>;
}

const byNewest = <T extends { createdAt: string }>(left: T, right: T) => right.createdAt.localeCompare(left.createdAt);
const clone = <T>(value: T): T => structuredClone(value);

export class MemoryGrowthStore implements GrowthStore {
  readonly mode = "reference-memory" as const;
  private venues = new Map<string, VenueRecord>();
  private screens = new Map<string, ScreenRecord>();
  private availability = new Map<string, AvailabilityRow>();
  private orders = new Map<string, OrderRecord>();
  private links = new Map<string, ApprovalLinkRecord>();
  private outbox: OutboxRecord[] = [];
  private receipts: ReceiptRecord[] = [];
  private proposals = new Map<string, ProposalRecord>();
  private audit: AuditEntry[] = [];
  private static readonly LIMIT = 5_000;

  async createVenue(record: VenueRecord) { this.venues.set(record.id, clone(record)); return clone(record); }
  async getVenue(id: string) { const item = this.venues.get(id); return item ? clone(item) : null; }
  async listVenues(filter: { organizationId?: string; status?: VenueRecord["status"] }) {
    return [...this.venues.values()].filter((item) => (!filter.organizationId || item.organizationId === filter.organizationId) && (!filter.status || item.status === filter.status)).sort(byNewest).map(clone);
  }
  async updateVenue(id: string, patch: Partial<VenueRecord>) {
    const current = this.venues.get(id); if (!current) return null;
    const next = { ...current, ...patch, id, updatedAt: new Date().toISOString() }; this.venues.set(id, next); return clone(next);
  }

  async createScreen(record: ScreenRecord) { this.screens.set(record.id, clone(record)); return clone(record); }
  async getScreen(id: string) { const item = this.screens.get(id); return item ? clone(item) : null; }
  async listScreens(filter: { venueId?: string; organizationId?: string; status?: ScreenRecord["status"] }) {
    return [...this.screens.values()].filter((item) => (!filter.venueId || item.venueId === filter.venueId) && (!filter.organizationId || item.organizationId === filter.organizationId) && (!filter.status || item.status === filter.status)).sort(byNewest).map(clone);
  }
  async updateScreen(id: string, patch: Partial<ScreenRecord>) {
    const current = this.screens.get(id); if (!current) return null;
    const next = { ...current, ...patch, id, updatedAt: new Date().toISOString() }; this.screens.set(id, next); return clone(next);
  }
  async findScreenByPlayerTokenHash(hash: string) { const item = [...this.screens.values()].find((screen) => screen.playerTokenHash === hash); return item ? clone(item) : null; }

  async listAvailability(screenIds: string[], fromWeek: string, toWeek: string) {
    return [...this.availability.values()].filter((row) => screenIds.includes(row.screenId) && row.weekStart >= fromWeek && row.weekStart <= toWeek).map(clone);
  }
  async setAvailability(screenId: string, weekStart: string, status: "available" | "blocked") {
    const key = `${screenId}:${weekStart}`;
    const current = this.availability.get(key);
    if (current?.status === "booked") throw new StoreConflictError("This week is already booked and cannot be changed here");
    const row: AvailabilityRow = { screenId, weekStart, status, orderId: null };
    this.availability.set(key, row); return clone(row);
  }
  async bookWeeks(screenIds: string[], weeks: string[], orderId: string) {
    for (const screenId of screenIds) for (const week of weeks) {
      const row = this.availability.get(`${screenId}:${week}`);
      if (row && row.status !== "available") throw new StoreConflictError(`Screen ${screenId} is not available in the week of ${week}`);
    }
    for (const screenId of screenIds) for (const week of weeks) this.availability.set(`${screenId}:${week}`, { screenId, weekStart: week, status: "booked", orderId });
  }

  async createOrder(record: OrderRecord) { this.orders.set(record.id, clone(record)); this.trim(this.orders); return clone(record); }
  async getOrder(id: string) { const item = this.orders.get(id); return item ? clone(item) : null; }
  async listOrders(filter: { organizationId?: string }) { return [...this.orders.values()].filter((item) => !filter.organizationId || item.organizationId === filter.organizationId).sort(byNewest).map(clone); }
  async transitionOrder(id: string, fromStatuses: OrderStatus[], patch: Partial<OrderRecord>) {
    const current = this.orders.get(id); if (!current || !fromStatuses.includes(current.status)) return null;
    const next = { ...current, ...patch, id, updatedAt: new Date().toISOString() }; this.orders.set(id, next); return clone(next);
  }

  async createApprovalLink(record: ApprovalLinkRecord) { this.links.set(record.id, clone(record)); this.trim(this.links); return clone(record); }
  async findApprovalLinkByTokenHash(hash: string) { const item = [...this.links.values()].find((link) => link.tokenHash === hash); return item ? clone(item) : null; }
  async listApprovalLinks(orderId: string) { return [...this.links.values()].filter((link) => link.orderId === orderId).sort(byNewest).map(clone); }
  async decideApprovalLink(id: string, status: "approved" | "declined", decidedByLabel: string, decidedAt: string) {
    const current = this.links.get(id);
    if (!current || current.status !== "pending" || current.expiresAt <= decidedAt) return null;
    const next = { ...current, status, decidedByLabel, decidedAt }; this.links.set(id, next); return clone(next);
  }
  async supersedePendingLinks(orderId: string) {
    for (const link of this.links.values()) if (link.orderId === orderId && link.status === "pending") link.status = "superseded";
  }

  async addOutbox(record: OutboxRecord) { this.outbox.unshift(clone(record)); this.outbox.splice(MemoryGrowthStore.LIMIT); return clone(record); }
  async listOutbox(relatedId: string) { return this.outbox.filter((item) => item.relatedId === relatedId).map(clone); }

  async appendReceipt(screenId: string, build: (previousSignature: string | null) => ReceiptRecord) {
    const previous = this.receipts.find((item) => item.screenId === screenId) ?? null;
    const record = build(previous?.signature ?? null);
    if (this.receipts.some((item) => item.screenId === record.screenId && item.nonce === record.nonce)) throw new StoreConflictError("This play was already recorded (duplicate nonce)");
    this.receipts.unshift(clone(record));
    return clone(record);
  }
  async getReceipt(id: string) { const item = this.receipts.find((receipt) => receipt.id === id); return item ? clone(item) : null; }
  async listReceipts(filter: { orderId?: string; screenId?: string; organizationId?: string; publisherOrganizationId?: string; limit?: number }) {
    return this.receipts.filter((item) => (!filter.orderId || item.orderId === filter.orderId) && (!filter.screenId || item.screenId === filter.screenId) && (!filter.organizationId || item.organizationId === filter.organizationId) && (!filter.publisherOrganizationId || item.publisherOrganizationId === filter.publisherOrganizationId)).slice(0, filter.limit ?? 200).map(clone);
  }

  async createProposal(record: ProposalRecord) { this.proposals.set(record.id, clone(record)); this.trim(this.proposals); return clone(record); }
  async getProposal(id: string) { const item = this.proposals.get(id); return item ? clone(item) : null; }
  async listProposals(filter: { organizationId?: string }) { return [...this.proposals.values()].filter((item) => !filter.organizationId || item.organizationId === filter.organizationId).sort(byNewest).map(clone); }
  async transitionProposal(id: string, fromStatuses: ProposalStatus[], patch: Partial<ProposalRecord>) {
    const current = this.proposals.get(id); if (!current || !fromStatuses.includes(current.status)) return null;
    const next = { ...current, ...patch, id, updatedAt: new Date().toISOString() }; this.proposals.set(id, next); return clone(next);
  }

  async appendAudit(content: AuditContent) {
    const entry = chainAuditEntry(this.audit.at(-1) ?? null, clone(content));
    this.audit.push(entry); return clone(entry);
  }
  async listAudit(filter: { organizationId?: string; resourceId?: string; limit?: number }) {
    return this.audit.filter((item) => (!filter.organizationId || item.organizationId === filter.organizationId) && (!filter.resourceId || item.resourceId === filter.resourceId)).slice(-(filter.limit ?? 200)).reverse().map(clone);
  }
  async allAudit() { return this.audit.map(clone); }

  private trim<T>(map: Map<string, T>) {
    while (map.size > MemoryGrowthStore.LIMIT) { const oldest = map.keys().next().value as string | undefined; if (!oldest) break; map.delete(oldest); }
  }
}

let memoryStore: Promise<MemoryGrowthStore> | undefined;
let postgresStore: Promise<GrowthStore> | undefined;

export function getGrowthStore(): Promise<GrowthStore> {
  if (databaseConfigured()) {
    postgresStore ??= import("./store-postgres").then(({ PostgresGrowthStore }) => new PostgresGrowthStore());
    return postgresStore;
  }
  memoryStore ??= (async () => {
    const store = new MemoryGrowthStore();
    if (process.env["ORKIVA_REFERENCE_BUILD"] === "true") {
      const { seedGrowthReference } = await import("./seed");
      await seedGrowthReference(store);
    }
    return store;
  })();
  return memoryStore;
}

/** For tests: replace the in-memory store (or clear it so the next call builds a fresh one). */
export function resetMemoryGrowthStore(store?: MemoryGrowthStore): void {
  memoryStore = store ? Promise.resolve(store) : undefined;
}
