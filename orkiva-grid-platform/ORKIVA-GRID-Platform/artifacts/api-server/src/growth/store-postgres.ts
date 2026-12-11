import { createHash } from "node:crypto";
import { getPool, type DbClient as PoolClient } from "@workspace/db";
import { chainAuditEntry, type AuditContent, type AuditEntry } from "./audit-chain";
import {
  StoreConflictError,
  type ApprovalLinkRecord,
  type AvailabilityRow,
  type GrowthStore,
  type OrderRecord,
  type OrderStatus,
  type OutboxRecord,
  type ProposalRecord,
  type ProposalStatus,
  type ReceiptRecord,
  type ScreenRecord,
  type VenueRecord,
} from "./store";

type Row = Record<string, unknown>;
const iso = (value: unknown): string | null => (value === null || value === undefined ? null : value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString());
const isoRequired = (value: unknown): string => iso(value) ?? new Date(0).toISOString();
const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));
const AUDIT_LOCK = 731_946_201;

function lockKey(value: string): number {
  return createHash("sha256").update(value).digest().readInt32BE(0);
}

async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { code?: string }).code === "23505");
}

const venueColumns = `id, organization_id, name, name_ar, venue_type, area, address, contact_name, contact_phone, contact_email, preferred_language,
  weekly_visitors, status, review_note, created_by, reviewed_by, reviewed_at, created_at, updated_at`;
const toVenue = (row: Row): VenueRecord => ({
  id: String(row.id), organizationId: String(row.organization_id), name: String(row.name), nameAr: (row.name_ar as string | null) ?? null,
  venueType: row.venue_type as VenueRecord["venueType"], area: String(row.area), address: String(row.address), contactName: String(row.contact_name),
  contactPhone: String(row.contact_phone), contactEmail: (row.contact_email as string | null) ?? null, preferredLanguage: row.preferred_language as "en" | "ar",
  weeklyVisitors: Number(row.weekly_visitors), status: row.status as VenueRecord["status"], reviewNote: (row.review_note as string | null) ?? null,
  createdBy: String(row.created_by), reviewedBy: (row.reviewed_by as string | null) ?? null, reviewedAt: iso(row.reviewed_at),
  createdAt: isoRequired(row.created_at), updatedAt: isoRequired(row.updated_at),
});

const screenColumns = `id, venue_id, organization_id, name, placement, orientation, resolution, size_inches, daily_impressions, operating_hours, audience_tags,
  has_audio, latitude::float8 as latitude, longitude::float8 as longitude, photo_url, weekly_price_fils::float8 as weekly_price_fils, passport, status,
  player_token_hash, listed_at, created_at, updated_at`;
const toScreen = (row: Row): ScreenRecord => ({
  id: String(row.id), venueId: String(row.venue_id), organizationId: String(row.organization_id), name: String(row.name), placement: String(row.placement),
  orientation: row.orientation as ScreenRecord["orientation"], resolution: String(row.resolution), sizeInches: Number(row.size_inches),
  dailyImpressions: Number(row.daily_impressions), operatingHours: String(row.operating_hours), audienceTags: (row.audience_tags as string[]) ?? [],
  hasAudio: Boolean(row.has_audio), latitude: num(row.latitude), longitude: num(row.longitude), photoUrl: (row.photo_url as string | null) ?? null,
  weeklyPriceFils: Number(row.weekly_price_fils), passport: row.passport as ScreenRecord["passport"], status: row.status as ScreenRecord["status"],
  playerTokenHash: (row.player_token_hash as string | null) ?? null, listedAt: iso(row.listed_at), createdAt: isoRequired(row.created_at), updatedAt: isoRequired(row.updated_at),
});

const orderColumns = `id, organization_id, created_by, source, package_id, screen_ids, start_week::text as start_week, weeks, creative, fees,
  total_fils::float8 as total_fils, currency, status, approved_by_label, approved_via, approved_at, confirmed_at, created_at, updated_at`;
const toOrder = (row: Row): OrderRecord => ({
  id: String(row.id), organizationId: String(row.organization_id), createdBy: String(row.created_by), source: row.source as OrderRecord["source"],
  packageId: String(row.package_id), screenIds: (row.screen_ids as string[]) ?? [], startWeek: String(row.start_week), weeks: Number(row.weeks),
  creative: row.creative as OrderRecord["creative"], fees: row.fees as OrderRecord["fees"], totalFils: Number(row.total_fils), currency: "AED",
  status: row.status as OrderStatus, approvedByLabel: (row.approved_by_label as string | null) ?? null, approvedVia: (row.approved_via as string | null) ?? null,
  approvedAt: iso(row.approved_at), confirmedAt: iso(row.confirmed_at), createdAt: isoRequired(row.created_at), updatedAt: isoRequired(row.updated_at),
});

const linkColumns = `id, order_id, organization_id, token_hash, channel, recipient_masked, locale, status, expires_at, decided_at, decided_by_label, created_by, created_at`;
const toLink = (row: Row): ApprovalLinkRecord => ({
  id: String(row.id), orderId: String(row.order_id), organizationId: String(row.organization_id), tokenHash: String(row.token_hash), channel: "whatsapp",
  recipientMasked: String(row.recipient_masked), locale: row.locale as "en" | "ar", status: row.status as ApprovalLinkRecord["status"],
  expiresAt: isoRequired(row.expires_at), decidedAt: iso(row.decided_at), decidedByLabel: (row.decided_by_label as string | null) ?? null,
  createdBy: String(row.created_by), createdAt: isoRequired(row.created_at),
});

const toOutbox = (row: Row): OutboxRecord => ({
  id: String(row.id), organizationId: String(row.organization_id), channel: String(row.channel), provider: String(row.provider),
  recipientMasked: String(row.recipient_masked), locale: String(row.locale), body: String(row.body), relatedType: String(row.related_type),
  relatedId: String(row.related_id), status: String(row.status), providerReference: (row.provider_reference as string | null) ?? null, createdAt: isoRequired(row.created_at),
});

const receiptColumns = `id, screen_id, order_id, organization_id, publisher_organization_id, creative_id, player_id, played_at, duration_ms, nonce,
  previous_signature, key_id, algorithm, signature, received_at`;
const toReceipt = (row: Row): ReceiptRecord => ({
  id: String(row.id), screenId: String(row.screen_id), orderId: String(row.order_id), organizationId: String(row.organization_id),
  publisherOrganizationId: String(row.publisher_organization_id), creativeId: String(row.creative_id), playerId: String(row.player_id),
  playedAt: isoRequired(row.played_at), durationMs: Number(row.duration_ms), nonce: String(row.nonce), previousSignature: (row.previous_signature as string | null) ?? null,
  keyId: String(row.key_id), algorithm: "HMAC-SHA256", signature: String(row.signature), receivedAt: isoRequired(row.received_at),
});

const proposalColumns = `id, organization_id, requested_by, recommender, brief, recommendation, total_fils::float8 as total_fils, status, decided_by, decided_at,
  decision_note, executed_order_id, executed_at, created_at, updated_at`;
const toProposal = (row: Row): ProposalRecord => ({
  id: String(row.id), organizationId: String(row.organization_id), requestedBy: String(row.requested_by), recommender: String(row.recommender),
  brief: row.brief as Record<string, unknown>, recommendation: row.recommendation as ProposalRecord["recommendation"], totalFils: Number(row.total_fils),
  status: row.status as ProposalStatus, decidedBy: (row.decided_by as string | null) ?? null, decidedAt: iso(row.decided_at), decisionNote: (row.decision_note as string | null) ?? null,
  executedOrderId: (row.executed_order_id as string | null) ?? null, executedAt: iso(row.executed_at), createdAt: isoRequired(row.created_at), updatedAt: isoRequired(row.updated_at),
});

const auditColumns = `seq::int8::float8 as seq, id, organization_id, actor_type, actor_id, actor_label, action, resource_type, resource_id, details, occurred_at, previous_hash, hash`;
const toAudit = (row: Row): AuditEntry => ({
  seq: Number(row.seq), id: String(row.id), organizationId: String(row.organization_id), actorType: row.actor_type as AuditEntry["actorType"],
  actorId: String(row.actor_id), actorLabel: String(row.actor_label), action: String(row.action), resourceType: String(row.resource_type),
  resourceId: String(row.resource_id), details: (row.details as Record<string, unknown>) ?? {}, occurredAt: isoRequired(row.occurred_at),
  previousHash: String(row.previous_hash), hash: String(row.hash),
});

/** Builds "col = $n" assignments for a patch, using a column map. */
function assignments(patch: Record<string, unknown>, columns: Record<string, string>, jsonColumns: Set<string>, startIndex: number) {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = columns[key];
    if (!column || value === undefined) continue;
    values.push(jsonColumns.has(column) ? JSON.stringify(value) : value);
    sets.push(`${column} = $${startIndex + values.length - 1}${jsonColumns.has(column) ? "::jsonb" : ""}`);
  }
  return { sets, values };
}

const venuePatchColumns: Record<string, string> = { name: "name", nameAr: "name_ar", area: "area", address: "address", contactName: "contact_name", contactPhone: "contact_phone", contactEmail: "contact_email", preferredLanguage: "preferred_language", weeklyVisitors: "weekly_visitors", status: "status", reviewNote: "review_note", reviewedBy: "reviewed_by", reviewedAt: "reviewed_at" };
const screenPatchColumns: Record<string, string> = { name: "name", placement: "placement", orientation: "orientation", resolution: "resolution", sizeInches: "size_inches", dailyImpressions: "daily_impressions", operatingHours: "operating_hours", audienceTags: "audience_tags", hasAudio: "has_audio", latitude: "latitude", longitude: "longitude", photoUrl: "photo_url", weeklyPriceFils: "weekly_price_fils", passport: "passport", status: "status", playerTokenHash: "player_token_hash", listedAt: "listed_at" };
const orderPatchColumns: Record<string, string> = { status: "status", approvedByLabel: "approved_by_label", approvedVia: "approved_via", approvedAt: "approved_at", confirmedAt: "confirmed_at" };
const proposalPatchColumns: Record<string, string> = { status: "status", decidedBy: "decided_by", decidedAt: "decided_at", decisionNote: "decision_note", executedOrderId: "executed_order_id", executedAt: "executed_at" };
const json = new Set(["audience_tags", "passport", "screen_ids", "creative", "fees", "brief", "recommendation", "details"]);

export class PostgresGrowthStore implements GrowthStore {
  readonly mode = "postgresql" as const;

  async createVenue(v: VenueRecord) {
    const result = await getPool().query(`insert into venues(id, organization_id, name, name_ar, venue_type, area, address, contact_name, contact_phone, contact_email,
      preferred_language, weekly_visitors, status, review_note, created_by, created_at, updated_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning ${venueColumns}`,
      [v.id, v.organizationId, v.name, v.nameAr, v.venueType, v.area, v.address, v.contactName, v.contactPhone, v.contactEmail, v.preferredLanguage, v.weeklyVisitors, v.status, v.reviewNote, v.createdBy, v.createdAt, v.updatedAt]);
    return toVenue(result.rows[0]!);
  }
  async getVenue(id: string) { const result = await getPool().query(`select ${venueColumns} from venues where id = $1`, [id]); return result.rows[0] ? toVenue(result.rows[0]) : null; }
  async listVenues(filter: { organizationId?: string; status?: VenueRecord["status"] }) {
    const result = await getPool().query(`select ${venueColumns} from venues where ($1::text is null or organization_id = $1) and ($2::text is null or status = $2) order by created_at desc limit 500`, [filter.organizationId ?? null, filter.status ?? null]);
    return result.rows.map(toVenue);
  }
  async updateVenue(id: string, patch: Partial<VenueRecord>) {
    const { sets, values } = assignments(patch, venuePatchColumns, json, 2);
    const result = await getPool().query(`update venues set ${[...sets, "updated_at = now()"].join(", ")} where id = $1 returning ${venueColumns}`, [id, ...values]);
    return result.rows[0] ? toVenue(result.rows[0]) : null;
  }

  async createScreen(s: ScreenRecord) {
    const result = await getPool().query(`insert into venue_screens(id, venue_id, organization_id, name, placement, orientation, resolution, size_inches, daily_impressions,
      operating_hours, audience_tags, has_audio, latitude, longitude, photo_url, weekly_price_fils, passport, status, player_token_hash, listed_at, created_at, updated_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20,$21,$22) returning ${screenColumns}`,
      [s.id, s.venueId, s.organizationId, s.name, s.placement, s.orientation, s.resolution, s.sizeInches, s.dailyImpressions, s.operatingHours, JSON.stringify(s.audienceTags), s.hasAudio, s.latitude, s.longitude, s.photoUrl, s.weeklyPriceFils, JSON.stringify(s.passport), s.status, s.playerTokenHash, s.listedAt, s.createdAt, s.updatedAt]);
    return toScreen(result.rows[0]!);
  }
  async getScreen(id: string) { const result = await getPool().query(`select ${screenColumns} from venue_screens where id = $1`, [id]); return result.rows[0] ? toScreen(result.rows[0]) : null; }
  async listScreens(filter: { venueId?: string; organizationId?: string; status?: ScreenRecord["status"] }) {
    const result = await getPool().query(`select ${screenColumns} from venue_screens where ($1::text is null or venue_id = $1) and ($2::text is null or organization_id = $2) and ($3::text is null or status = $3) order by created_at desc limit 1000`, [filter.venueId ?? null, filter.organizationId ?? null, filter.status ?? null]);
    return result.rows.map(toScreen);
  }
  async updateScreen(id: string, patch: Partial<ScreenRecord>) {
    const { sets, values } = assignments(patch, screenPatchColumns, json, 2);
    const result = await getPool().query(`update venue_screens set ${[...sets, "updated_at = now()"].join(", ")} where id = $1 returning ${screenColumns}`, [id, ...values]);
    return result.rows[0] ? toScreen(result.rows[0]) : null;
  }
  async findScreenByPlayerTokenHash(hash: string) { const result = await getPool().query(`select ${screenColumns} from venue_screens where player_token_hash = $1`, [hash]); return result.rows[0] ? toScreen(result.rows[0]) : null; }

  async listAvailability(screenIds: string[], fromWeek: string, toWeek: string) {
    if (!screenIds.length) return [];
    const result = await getPool().query(`select screen_id, week_start::text as week_start, status, order_id from screen_availability where screen_id = any($1::text[]) and week_start between $2::date and $3::date`, [screenIds, fromWeek, toWeek]);
    return result.rows.map((row): AvailabilityRow => ({ screenId: String(row.screen_id), weekStart: String(row.week_start), status: row.status, orderId: row.order_id ?? null }));
  }
  async setAvailability(screenId: string, weekStart: string, status: "available" | "blocked") {
    const result = await getPool().query(`insert into screen_availability(screen_id, week_start, status) values ($1, $2::date, $3)
      on conflict (screen_id, week_start) do update set status = excluded.status, updated_at = now() where screen_availability.status <> 'booked'
      returning screen_id, week_start::text as week_start, status, order_id`, [screenId, weekStart, status]);
    if (!result.rows[0]) throw new StoreConflictError("This week is already booked and cannot be changed here");
    const row = result.rows[0];
    return { screenId: String(row.screen_id), weekStart: String(row.week_start), status: row.status, orderId: row.order_id ?? null };
  }
  async bookWeeks(screenIds: string[], weeks: string[], orderId: string) {
    await inTransaction(async (client) => {
      for (const screenId of [...screenIds].sort()) await client.query("select pg_advisory_xact_lock($1)", [lockKey(`screen:${screenId}`)]);
      const taken = await client.query(`select screen_id, week_start::text as week_start from screen_availability where screen_id = any($1::text[]) and week_start = any($2::date[]) and status <> 'available' limit 1`, [screenIds, weeks]);
      if (taken.rows[0]) throw new StoreConflictError(`Screen ${taken.rows[0].screen_id} is not available in the week of ${taken.rows[0].week_start}`);
      for (const screenId of screenIds) for (const week of weeks)
        await client.query(`insert into screen_availability(screen_id, week_start, status, order_id) values ($1, $2::date, 'booked', $3)
          on conflict (screen_id, week_start) do update set status = 'booked', order_id = excluded.order_id, updated_at = now()`, [screenId, week, orderId]);
    });
  }

  async createOrder(o: OrderRecord) {
    const result = await getPool().query(`insert into buy_orders(id, organization_id, created_by, source, package_id, screen_ids, start_week, weeks, creative, fees, total_fils, currency, status,
      approved_by_label, approved_via, approved_at, confirmed_at, created_at, updated_at)
      values ($1,$2,$3,$4,$5,$6::jsonb,$7::date,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18,$19) returning ${orderColumns}`,
      [o.id, o.organizationId, o.createdBy, o.source, o.packageId, JSON.stringify(o.screenIds), o.startWeek, o.weeks, JSON.stringify(o.creative), JSON.stringify(o.fees), o.totalFils, o.currency, o.status, o.approvedByLabel, o.approvedVia, o.approvedAt, o.confirmedAt, o.createdAt, o.updatedAt]);
    return toOrder(result.rows[0]!);
  }
  async getOrder(id: string) { const result = await getPool().query(`select ${orderColumns} from buy_orders where id = $1`, [id]); return result.rows[0] ? toOrder(result.rows[0]) : null; }
  async listOrders(filter: { organizationId?: string }) {
    const result = await getPool().query(`select ${orderColumns} from buy_orders where ($1::text is null or organization_id = $1) order by created_at desc limit 200`, [filter.organizationId ?? null]);
    return result.rows.map(toOrder);
  }
  async transitionOrder(id: string, fromStatuses: OrderStatus[], patch: Partial<OrderRecord>) {
    const { sets, values } = assignments(patch, orderPatchColumns, json, 3);
    const result = await getPool().query(`update buy_orders set ${[...sets, "updated_at = now()"].join(", ")} where id = $1 and status = any($2::text[]) returning ${orderColumns}`, [id, fromStatuses, ...values]);
    return result.rows[0] ? toOrder(result.rows[0]) : null;
  }

  async createApprovalLink(l: ApprovalLinkRecord) {
    const result = await getPool().query(`insert into approval_links(id, order_id, organization_id, token_hash, channel, recipient_masked, locale, status, expires_at, created_by, created_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning ${linkColumns}`,
      [l.id, l.orderId, l.organizationId, l.tokenHash, l.channel, l.recipientMasked, l.locale, l.status, l.expiresAt, l.createdBy, l.createdAt]);
    return toLink(result.rows[0]!);
  }
  async findApprovalLinkByTokenHash(hash: string) { const result = await getPool().query(`select ${linkColumns} from approval_links where token_hash = $1`, [hash]); return result.rows[0] ? toLink(result.rows[0]) : null; }
  async listApprovalLinks(orderId: string) { const result = await getPool().query(`select ${linkColumns} from approval_links where order_id = $1 order by created_at desc`, [orderId]); return result.rows.map(toLink); }
  async decideApprovalLink(id: string, status: "approved" | "declined", decidedByLabel: string, decidedAt: string) {
    const result = await getPool().query(`update approval_links set status = $2, decided_by_label = $3, decided_at = $4 where id = $1 and status = 'pending' and expires_at > $4 returning ${linkColumns}`, [id, status, decidedByLabel, decidedAt]);
    return result.rows[0] ? toLink(result.rows[0]) : null;
  }
  async supersedePendingLinks(orderId: string) { await getPool().query(`update approval_links set status = 'superseded' where order_id = $1 and status = 'pending'`, [orderId]); }

  async addOutbox(m: OutboxRecord) {
    const result = await getPool().query(`insert into message_outbox(id, organization_id, channel, provider, recipient_masked, locale, body, related_type, related_id, status, provider_reference, created_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`, [m.id, m.organizationId, m.channel, m.provider, m.recipientMasked, m.locale, m.body, m.relatedType, m.relatedId, m.status, m.providerReference, m.createdAt]);
    return toOutbox(result.rows[0]!);
  }
  async listOutbox(relatedId: string) { const result = await getPool().query(`select * from message_outbox where related_id = $1 order by created_at desc`, [relatedId]); return result.rows.map(toOutbox); }

  async appendReceipt(screenId: string, build: (previousSignature: string | null) => ReceiptRecord) {
    try {
      return await inTransaction(async (client) => {
        await client.query("select pg_advisory_xact_lock($1)", [lockKey(`receipts:${screenId}`)]);
        const previous = await client.query(`select signature from play_receipts where screen_id = $1 order by received_at desc, id desc limit 1`, [screenId]);
        const r = build((previous.rows[0]?.signature as string | undefined) ?? null);
        const result = await client.query(`insert into play_receipts(id, screen_id, order_id, organization_id, publisher_organization_id, creative_id, player_id, played_at, duration_ms, nonce,
          previous_signature, key_id, algorithm, signature, received_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning ${receiptColumns}`,
          [r.id, r.screenId, r.orderId, r.organizationId, r.publisherOrganizationId, r.creativeId, r.playerId, r.playedAt, r.durationMs, r.nonce, r.previousSignature, r.keyId, r.algorithm, r.signature, r.receivedAt]);
        return toReceipt(result.rows[0]!);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new StoreConflictError("This play was already recorded (duplicate nonce)");
      throw error;
    }
  }
  async getReceipt(id: string) { const result = await getPool().query(`select ${receiptColumns} from play_receipts where id = $1`, [id]); return result.rows[0] ? toReceipt(result.rows[0]) : null; }
  async listReceipts(filter: { orderId?: string; screenId?: string; organizationId?: string; publisherOrganizationId?: string; limit?: number }) {
    const result = await getPool().query(`select ${receiptColumns} from play_receipts where ($1::text is null or order_id = $1) and ($2::text is null or screen_id = $2)
      and ($3::text is null or organization_id = $3) and ($4::text is null or publisher_organization_id = $4) order by received_at desc, id desc limit $5`,
      [filter.orderId ?? null, filter.screenId ?? null, filter.organizationId ?? null, filter.publisherOrganizationId ?? null, Math.min(filter.limit ?? 200, 1000)]);
    return result.rows.map(toReceipt);
  }

  async createProposal(p: ProposalRecord) {
    const result = await getPool().query(`insert into ai_purchase_proposals(id, organization_id, requested_by, recommender, brief, recommendation, total_fils, status, created_at, updated_at)
      values ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10) returning ${proposalColumns}`,
      [p.id, p.organizationId, p.requestedBy, p.recommender, JSON.stringify(p.brief), JSON.stringify(p.recommendation), p.totalFils, p.status, p.createdAt, p.updatedAt]);
    return toProposal(result.rows[0]!);
  }
  async getProposal(id: string) { const result = await getPool().query(`select ${proposalColumns} from ai_purchase_proposals where id = $1`, [id]); return result.rows[0] ? toProposal(result.rows[0]) : null; }
  async listProposals(filter: { organizationId?: string }) {
    const result = await getPool().query(`select ${proposalColumns} from ai_purchase_proposals where ($1::text is null or organization_id = $1) order by created_at desc limit 200`, [filter.organizationId ?? null]);
    return result.rows.map(toProposal);
  }
  async transitionProposal(id: string, fromStatuses: ProposalStatus[], patch: Partial<ProposalRecord>) {
    const { sets, values } = assignments(patch, proposalPatchColumns, json, 3);
    const result = await getPool().query(`update ai_purchase_proposals set ${[...sets, "updated_at = now()"].join(", ")} where id = $1 and status = any($2::text[]) returning ${proposalColumns}`, [id, fromStatuses, ...values]);
    return result.rows[0] ? toProposal(result.rows[0]) : null;
  }

  async appendAudit(content: AuditContent) {
    return inTransaction(async (client) => {
      await client.query("select pg_advisory_xact_lock($1)", [AUDIT_LOCK]);
      const head = await client.query(`select seq::int8::float8 as seq, hash from trust_audit_log order by seq desc limit 1`);
      const previous = head.rows[0] ? { seq: Number(head.rows[0].seq), hash: String(head.rows[0].hash) } : null;
      const entry = chainAuditEntry(previous, content);
      await client.query(`insert into trust_audit_log(seq, id, organization_id, actor_type, actor_id, actor_label, action, resource_type, resource_id, details, occurred_at, previous_hash, hash)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)`,
        [entry.seq, entry.id, entry.organizationId, entry.actorType, entry.actorId, entry.actorLabel, entry.action, entry.resourceType, entry.resourceId, JSON.stringify(entry.details), entry.occurredAt, entry.previousHash, entry.hash]);
      return entry;
    });
  }
  async listAudit(filter: { organizationId?: string; resourceId?: string; limit?: number }) {
    const result = await getPool().query(`select ${auditColumns} from trust_audit_log where ($1::text is null or organization_id = $1) and ($2::text is null or resource_id = $2) order by seq desc limit $3`,
      [filter.organizationId ?? null, filter.resourceId ?? null, Math.min(filter.limit ?? 200, 1000)]);
    return result.rows.map(toAudit);
  }
  async allAudit() { const result = await getPool().query(`select ${auditColumns} from trust_audit_log order by seq asc`); return result.rows.map(toAudit); }
}
