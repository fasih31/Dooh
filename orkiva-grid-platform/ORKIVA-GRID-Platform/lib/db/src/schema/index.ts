import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const organizationStatus = pgEnum("organization_status", ["pending", "active", "suspended"]);
export const campaignStatus = pgEnum("campaign_status", ["draft", "pending_approval", "approved", "reserved", "live", "paused", "completed", "cancelled"]);

export const organizations = pgTable("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  kind: text("kind").notNull(),
  status: organizationStatus("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const identities = pgTable("identities", {
  id: text("id").primaryKey(),
  oidcSubject: text("oidc_subject"),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("identities_email_uq").on(table.email), uniqueIndex("identities_oidc_subject_uq").on(table.oidcSubject)]);

export const memberships = pgTable("memberships", {
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  identityId: text("identity_id").notNull().references(() => identities.id),
  portal: text("portal").notNull(),
  role: text("role").notNull(),
  profile: text("profile").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.organizationId, table.identityId, table.portal] }), index("memberships_identity_idx").on(table.identityId)]);

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey(),
  identityId: text("identity_id").notNull().references(() => identities.id),
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  activePortal: text("active_portal").notNull(),
  authTime: timestamp("auth_time", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (table) => [index("sessions_identity_idx").on(table.identityId), index("sessions_expiry_idx").on(table.expiresAt)]);

export const inventorySites = pgTable("inventory_sites", {
  id: text("id").primaryKey(),
  publisherOrganizationId: text("publisher_organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(), venue: text("venue").notNull(), location: text("location").notNull(), category: text("category").notNull(),
  imageUrl: text("image_url"), status: text("status").notNull().default("verification_pending"),
  score: integer("score"), uptime: numeric("uptime", { precision: 5, scale: 2 }), footfall: integer("footfall"), cpm: numeric("cpm", { precision: 12, scale: 2 }),
  orientation: text("orientation"), resolution: text("resolution"),
  latitude: numeric("latitude", { precision: 10, scale: 7 }), longitude: numeric("longitude", { precision: 10, scale: 7 }),
  availableSlots: integer("available_slots").notNull().default(0), nextWindow: text("next_window"),
  verified: boolean("verified").notNull().default(false), capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  publishedAt: timestamp("published_at", { withTimezone: true }), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("inventory_sites_publisher_idx").on(table.publisherOrganizationId), index("inventory_sites_public_idx").on(table.verified, table.publishedAt)]);

export const campaigns = pgTable("campaigns", {
  id: text("id").primaryKey(),
  advertiserOrganizationId: text("advertiser_organization_id").notNull().references(() => organizations.id), agencyOrganizationId: text("agency_organization_id").references(() => organizations.id),
  name: text("name").notNull(), objective: text("objective").notNull(), market: text("market").notNull(), status: campaignStatus("status").notNull().default("draft"),
  budget: numeric("budget", { precision: 14, scale: 2 }).notNull(), spent: numeric("spent", { precision: 14, scale: 2 }).notNull().default("0"),
  reach: integer("reach").notNull().default(0), progress: integer("progress").notNull().default(0), startAt: timestamp("start_at", { withTimezone: true }), endAt: timestamp("end_at", { withTimezone: true }),
  evidenceStatus: text("evidence_status").notNull().default("pending"), createdBy: text("created_by").notNull().references(() => identities.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("campaigns_advertiser_idx").on(table.advertiserOrganizationId), index("campaigns_agency_idx").on(table.agencyOrganizationId)]);

export const campaignInventory = pgTable("campaign_inventory", {
  campaignId: text("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }), siteId: text("site_id").notNull().references(() => inventorySites.id),
  allocationPercent: integer("allocation_percent").notNull().default(0), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.campaignId, table.siteId] })]);

export const approvals = pgTable("approvals", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id), campaignId: text("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  type: text("type").notNull(), status: text("status").notNull().default("pending"), requestedBy: text("requested_by").notNull().references(() => identities.id), decidedBy: text("decided_by").references(() => identities.id),
  decisionNote: text("decision_note"), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), decidedAt: timestamp("decided_at", { withTimezone: true }),
}, (table) => [index("approvals_campaign_idx").on(table.campaignId, table.status)]);

export const bookings = pgTable("bookings", {
  id: text("id").primaryKey(), campaignId: text("campaign_id").notNull().references(() => campaigns.id), publisherOrganizationId: text("publisher_organization_id").notNull().references(() => organizations.id),
  status: text("status").notNull().default("reserved"), amount: numeric("amount", { precision: 14, scale: 2 }).notNull(), startAt: timestamp("start_at", { withTimezone: true }), endAt: timestamp("end_at", { withTimezone: true }),
  activatedBy: text("activated_by").references(() => identities.id), activatedAt: timestamp("activated_at", { withTimezone: true }), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("bookings_campaign_idx").on(table.campaignId), index("bookings_publisher_idx").on(table.publisherOrganizationId)]);

export const evidenceEvents = pgTable("evidence_events", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id), campaignId: text("campaign_id").notNull().references(() => campaigns.id), bookingId: text("booking_id").references(() => bookings.id),
  type: text("type").notNull(), provider: text("provider").notNull(), status: text("status").notNull(), payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}), observedAt: timestamp("observed_at", { withTimezone: true }).notNull(), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("evidence_campaign_idx").on(table.campaignId, table.observedAt)]);

export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id), actorIdentityId: text("actor_identity_id").notNull().references(() => identities.id),
  action: text("action").notNull(), resourceType: text("resource_type").notNull(), resourceId: text("resource_id").notNull(), outcome: text("outcome").notNull(), correlationId: text("correlation_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}), occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("audit_events_org_time_idx").on(table.organizationId, table.occurredAt)]);

export const contactRequests = pgTable("contact_requests", {
  id: uuid("id").primaryKey(), name: text("name").notNull(), email: text("email").notNull(), organization: text("organization").notNull(),
  role: text("role"), market: text("market"), message: text("message").notNull(), status: text("status").notNull().default("new"),
  source: text("source").notNull().default("public-site"), correlationId: text("correlation_id"), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("contact_requests_status_time_idx").on(table.status, table.createdAt)]);

export const tenantStateSnapshots = pgTable("tenant_state_snapshots", {
  environment: text("environment").notNull(), namespace: text("namespace").notNull(), organizationId: text("organization_id").notNull(), version: integer("version").notNull().default(1),
  state: jsonb("state").$type<Record<string, unknown>>().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.environment, table.namespace, table.organizationId] })]);

export const aiPlans = pgTable("ai_plans", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  createdBy: text("created_by").notNull().references(() => identities.id),
  status: text("status").notNull().default("draft"),
  brief: jsonb("brief").$type<Record<string, unknown>>().notNull(),
  plan: jsonb("plan").$type<Record<string, unknown>>(),
  approvedBy: text("approved_by").references(() => identities.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("ai_plans_org_time_idx").on(table.organizationId, table.updatedAt)]);

export const userPreferences = pgTable("user_preferences", {
  identityId: text("identity_id").notNull().references(() => identities.id),
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  preferences: jsonb("preferences").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.identityId, table.organizationId] })]);

// Local venue screens, AED buy flow, proof-of-play and trust records (migration 0003).
// Money columns are fils (1 AED = 100 fils).
export const venues = pgTable("venues", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(), nameAr: text("name_ar"), venueType: text("venue_type").notNull(), area: text("area").notNull(), address: text("address").notNull(),
  contactName: text("contact_name").notNull(), contactPhone: text("contact_phone").notNull(), contactEmail: text("contact_email"),
  preferredLanguage: text("preferred_language").notNull().default("en"), weeklyVisitors: integer("weekly_visitors").notNull().default(0),
  status: text("status").notNull().default("pending_review"), reviewNote: text("review_note"),
  createdBy: text("created_by").notNull().references(() => identities.id), reviewedBy: text("reviewed_by").references(() => identities.id), reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("venues_org_idx").on(table.organizationId), index("venues_status_idx").on(table.status, table.createdAt)]);

export const venueScreens = pgTable("venue_screens", {
  id: text("id").primaryKey(),
  venueId: text("venue_id").notNull().references(() => venues.id, { onDelete: "cascade" }),
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  name: text("name").notNull(), placement: text("placement").notNull(), orientation: text("orientation").notNull(), resolution: text("resolution").notNull(),
  sizeInches: integer("size_inches").notNull(), dailyImpressions: integer("daily_impressions").notNull(), operatingHours: text("operating_hours").notNull(),
  audienceTags: jsonb("audience_tags").$type<string[]>().notNull().default([]), hasAudio: boolean("has_audio").notNull().default(false),
  latitude: numeric("latitude", { precision: 10, scale: 7 }), longitude: numeric("longitude", { precision: 10, scale: 7 }), photoUrl: text("photo_url"),
  weeklyPriceFils: bigint("weekly_price_fils", { mode: "number" }).notNull(), passport: jsonb("passport").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").notNull().default("draft"), playerTokenHash: text("player_token_hash").unique(), listedAt: timestamp("listed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("venue_screens_venue_idx").on(table.venueId), index("venue_screens_listed_idx").on(table.status, table.listedAt)]);

export const screenAvailability = pgTable("screen_availability", {
  screenId: text("screen_id").notNull().references(() => venueScreens.id, { onDelete: "cascade" }),
  weekStart: date("week_start").notNull(), status: text("status").notNull(), orderId: text("order_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.screenId, table.weekStart] })]);

export const buyOrders = pgTable("buy_orders", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id), createdBy: text("created_by").notNull().references(() => identities.id),
  source: text("source").notNull().default("self_serve"), packageId: text("package_id").notNull(), screenIds: jsonb("screen_ids").$type<string[]>().notNull().default([]),
  startWeek: date("start_week").notNull(), weeks: integer("weeks").notNull(), creative: jsonb("creative").$type<Record<string, unknown>>().notNull(),
  fees: jsonb("fees").$type<Record<string, unknown>>().notNull(), totalFils: bigint("total_fils", { mode: "number" }).notNull(), currency: text("currency").notNull().default("AED"),
  status: text("status").notNull().default("quoted"), approvedByLabel: text("approved_by_label"), approvedVia: text("approved_via"), approvedAt: timestamp("approved_at", { withTimezone: true }),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("buy_orders_org_idx").on(table.organizationId, table.createdAt)]);

export const approvalLinks = pgTable("approval_links", {
  id: text("id").primaryKey(), orderId: text("order_id").notNull().references(() => buyOrders.id, { onDelete: "cascade" }),
  organizationId: text("organization_id").notNull().references(() => organizations.id), tokenHash: text("token_hash").notNull().unique(),
  channel: text("channel").notNull().default("whatsapp"), recipientMasked: text("recipient_masked").notNull(), locale: text("locale").notNull(),
  status: text("status").notNull().default("pending"), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), decidedAt: timestamp("decided_at", { withTimezone: true }),
  decidedByLabel: text("decided_by_label"), createdBy: text("created_by").notNull().references(() => identities.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("approval_links_order_idx").on(table.orderId, table.createdAt)]);

export const messageOutbox = pgTable("message_outbox", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id),
  channel: text("channel").notNull(), provider: text("provider").notNull(), recipientMasked: text("recipient_masked").notNull(), locale: text("locale").notNull(),
  body: text("body").notNull(), relatedType: text("related_type").notNull(), relatedId: text("related_id").notNull(), status: text("status").notNull(),
  providerReference: text("provider_reference"), createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("message_outbox_related_idx").on(table.relatedType, table.relatedId)]);

export const playReceipts = pgTable("play_receipts", {
  id: text("id").primaryKey(), screenId: text("screen_id").notNull().references(() => venueScreens.id), orderId: text("order_id").notNull().references(() => buyOrders.id),
  organizationId: text("organization_id").notNull().references(() => organizations.id), publisherOrganizationId: text("publisher_organization_id").notNull().references(() => organizations.id),
  creativeId: text("creative_id").notNull(), playerId: text("player_id").notNull(), playedAt: timestamp("played_at", { withTimezone: true }).notNull(),
  durationMs: integer("duration_ms").notNull(), nonce: text("nonce").notNull(), previousSignature: text("previous_signature"), keyId: text("key_id").notNull(),
  algorithm: text("algorithm").notNull().default("HMAC-SHA256"), signature: text("signature").notNull(), receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("play_receipts_screen_id_nonce_key").on(table.screenId, table.nonce), index("play_receipts_order_idx").on(table.orderId, table.playedAt), index("play_receipts_screen_idx").on(table.screenId, table.receivedAt)]);

export const aiPurchaseProposals = pgTable("ai_purchase_proposals", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id),
  requestedBy: text("requested_by").notNull(), recommender: text("recommender").notNull(),
  brief: jsonb("brief").$type<Record<string, unknown>>().notNull(), recommendation: jsonb("recommendation").$type<Record<string, unknown>>().notNull(),
  totalFils: bigint("total_fils", { mode: "number" }).notNull(), status: text("status").notNull().default("awaiting_human_approval"),
  decidedBy: text("decided_by"), decidedAt: timestamp("decided_at", { withTimezone: true }), decisionNote: text("decision_note"),
  executedOrderId: text("executed_order_id").references(() => buyOrders.id), executedAt: timestamp("executed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(), updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("ai_purchase_proposals_org_idx").on(table.organizationId, table.createdAt)]);

export const trustAuditLog = pgTable("trust_audit_log", {
  seq: bigint("seq", { mode: "number" }).primaryKey(), id: text("id").notNull().unique(), organizationId: text("organization_id").notNull(),
  actorType: text("actor_type").notNull(), actorId: text("actor_id").notNull(), actorLabel: text("actor_label").notNull(),
  action: text("action").notNull(), resourceType: text("resource_type").notNull(), resourceId: text("resource_id").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}), occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  previousHash: text("previous_hash").notNull(), hash: text("hash").notNull(),
}, (table) => [index("trust_audit_log_org_idx").on(table.organizationId, table.seq), index("trust_audit_log_resource_idx").on(table.resourceType, table.resourceId, table.seq)]);

export type Organization = typeof organizations.$inferSelect;
export type Identity = typeof identities.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type InventorySite = typeof inventorySites.$inferSelect;
export type CampaignRecord = typeof campaigns.$inferSelect;
export type AIPlan = typeof aiPlans.$inferSelect;
export type UserPreference = typeof userPreferences.$inferSelect;
export type Venue = typeof venues.$inferSelect;
export type VenueScreen = typeof venueScreens.$inferSelect;
export type BuyOrder = typeof buyOrders.$inferSelect;
export type PlayReceipt = typeof playReceipts.$inferSelect;
export type AIPurchaseProposal = typeof aiPurchaseProposals.$inferSelect;
export type TrustAuditEntry = typeof trustAuditLog.$inferSelect;
