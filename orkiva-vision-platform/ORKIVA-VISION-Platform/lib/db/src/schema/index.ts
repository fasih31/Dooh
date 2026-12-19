import {
  boolean,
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
  // Added by 0024_support_desk: the ORKIVA team's handling of the message.
  handledAt: timestamp("handled_at", { withTimezone: true }), handledBy: text("handled_by"), note: text("note"), ticketId: text("ticket_id"),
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

/**
 * Customer management (migration 0021). Only what people add by hand: a stage,
 * tags and a notes timeline per customer. ownerOrganizationId is whose list it
 * is: "org-orkiva" for the ORKIVA team, or a screen owner's own organization.
 */
export const crmProfiles = pgTable("crm_profiles", {
  ownerOrganizationId: text("owner_organization_id").notNull(),
  customerId: text("customer_id").notNull(),
  stage: text("stage"),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  updatedBy: text("updated_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.ownerOrganizationId, table.customerId] }), index("crm_profiles_stage_idx").on(table.ownerOrganizationId, table.stage)]);

export const crmNotes = pgTable("crm_notes", {
  id: text("id").primaryKey(),
  ownerOrganizationId: text("owner_organization_id").notNull(),
  customerId: text("customer_id").notNull(),
  kind: text("kind").notNull(),
  body: text("body").notNull(),
  authorId: text("author_id").notNull(),
  authorName: text("author_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("crm_notes_customer_idx").on(table.ownerOrganizationId, table.customerId, table.createdAt), index("crm_notes_recent_idx").on(table.ownerOrganizationId, table.createdAt)]);

export type Organization = typeof organizations.$inferSelect;
export type Identity = typeof identities.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type InventorySite = typeof inventorySites.$inferSelect;
export type CampaignRecord = typeof campaigns.$inferSelect;
export type AIPlan = typeof aiPlans.$inferSelect;
export type UserPreference = typeof userPreferences.$inferSelect;
export type CrmProfile = typeof crmProfiles.$inferSelect;
export type CrmNote = typeof crmNotes.$inferSelect;
