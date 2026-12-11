import { randomUUID } from "node:crypto";
import { getPool } from "@workspace/db";
import type { SessionClaims } from "../auth/session";

export type StoredCampaign = {
  id: string; name: string; objective: string; status: string; budget: number; spent: number; progress: number;
  market: string; reach: number; startDate: string; endDate: string; assets: number; evidence: string;
  organizationId: string; agencyOrganizationId?: string; publisherOrganizationIds?: string[];
};

const campaignProjection = `
  select c.id, c.name, c.objective, c.status::text, c.budget::float8 as budget, c.spent::float8 as spent,
    c.progress, c.market, c.reach,
    coalesce(to_char(c.start_at at time zone 'UTC', 'DD Mon YYYY'), 'Not scheduled') as "startDate",
    coalesce(to_char(c.end_at at time zone 'UTC', 'DD Mon YYYY'), 'Not scheduled') as "endDate",
    count(distinct ci.site_id)::int as assets,
    initcap(c.evidence_status) as evidence,
    c.advertiser_organization_id as "organizationId", c.agency_organization_id as "agencyOrganizationId",
    coalesce(array_remove(array_agg(distinct b.publisher_organization_id), null), '{}') as "publisherOrganizationIds"
  from campaigns c
  left join campaign_inventory ci on ci.campaign_id = c.id
  left join bookings b on b.campaign_id = c.id`;

function scope(session: SessionClaims) {
  if (session.organizationId === "org-orkiva" || session.portal === "operations") return { sql: "true", values: [] as unknown[] };
  if (session.portal === "agency") return { sql: "(c.agency_organization_id = $1 or c.advertiser_organization_id = $1)", values: [session.organizationId] };
  if (session.portal === "publisher") return { sql: "exists (select 1 from bookings bx where bx.campaign_id = c.id and bx.publisher_organization_id = $1)", values: [session.organizationId] };
  return { sql: "c.advertiser_organization_id = $1", values: [session.organizationId] };
}

function presentCampaign(row: StoredCampaign): StoredCampaign {
  const labels: Record<string, string> = { draft: "Draft", pending_approval: "Pending approval", approved: "Approved", reserved: "Scheduled", live: "Live", paused: "Paused", completed: "Completed", cancelled: "Cancelled" };
  return { ...row, status: labels[row.status] ?? row.status };
}

export async function listCampaigns(session: SessionClaims): Promise<StoredCampaign[]> {
  const scoped = scope(session);
  const result = await getPool().query<StoredCampaign>(`${campaignProjection} where ${scoped.sql} group by c.id order by c.created_at desc`, scoped.values);
  return result.rows.map(presentCampaign);
}

export async function getCampaign(session: SessionClaims, id: string): Promise<StoredCampaign | null> {
  const scoped = scope(session);
  const values = [...scoped.values, id];
  const idParameter = values.length;
  const result = await getPool().query<StoredCampaign>(`${campaignProjection} where ${scoped.sql} and c.id = $${idParameter} group by c.id`, values);
  return result.rows[0] ? presentCampaign(result.rows[0]) : null;
}

export async function createCampaign(session: SessionClaims, input: { name: string; objective: string; market: string; budget: number }): Promise<StoredCampaign> {
  const pool = getPool();
  const id = `cmp-${randomUUID()}`;
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into campaigns(id, advertiser_organization_id, agency_organization_id, name, objective, market, budget, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, session.organizationId, session.portal === "agency" ? session.organizationId : null, input.name, input.objective, input.market, input.budget, session.sub],
    );
    const available = await client.query<{ id: string }>("select id from inventory_sites where verified=true and published_at is not null order by score desc nulls last limit 3");
    for (let index = 0; index < available.rows.length; index += 1) {
      await client.query("insert into campaign_inventory(campaign_id,site_id,allocation_percent) values($1,$2,$3)", [id, available.rows[index]!.id, index === 0 ? 40 : 30]);
    }
    await client.query(
      `insert into audit_events(id, organization_id, actor_identity_id, action, resource_type, resource_id, outcome, metadata)
       values ($1,$2,$3,'campaign.created','campaign',$4,'success',$5::jsonb)`,
      [randomUUID(), session.organizationId, session.sub, id, JSON.stringify({ objective: input.objective, market: input.market })],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally { client.release(); }
  const created = await getCampaign(session, id);
  if (!created) throw new Error("Campaign was persisted but could not be read in its tenant scope");
  return created;
}

export async function toggleCampaignPause(session: SessionClaims, id: string): Promise<StoredCampaign | null> {
  const scoped = scope(session);
  const values = [...scoped.values, id, session.sub, session.organizationId, randomUUID()];
  const idParameter = scoped.values.length + 1;
  const actorParameter = idParameter + 1;
  const orgParameter = idParameter + 2;
  const auditParameter = idParameter + 3;
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const update = await client.query<{ id: string }>(
      `update campaigns c set status = case when status = 'paused' then 'live'::campaign_status else 'paused'::campaign_status end, updated_at = now()
       where c.id = $${idParameter} and ${scoped.sql} returning c.id`, values.slice(0, idParameter),
    );
    if (!update.rowCount) { await client.query("rollback"); return null; }
    await client.query(
      `insert into audit_events(id, organization_id, actor_identity_id, action, resource_type, resource_id, outcome)
       values ($${auditParameter},$${orgParameter},$${actorParameter},'campaign.status_changed','campaign',$${idParameter},'success')`, values,
    );
    await client.query("commit");
  } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
  return getCampaign(session, id);
}

export async function listPublicSites() {
  const result = await getPool().query(`select id, name, venue, location, category, image_url as "imageUrl", initcap(status) as status,
    score, orientation, resolution, verified, capabilities, case when available_slots > 0 then 'Openings detected' else 'Available for review' end as availability,
    coalesce(next_window, 'Check availability') as "nextWindow"
    from inventory_sites where verified = true and published_at is not null order by score desc nulls last, name`);
  return result.rows;
}

export async function listInventorySites(query?: string, category?: string) {
  const values: unknown[] = [];
  const conditions = ["verified = true", "published_at is not null"];
  if (query) { values.push(`%${query}%`); conditions.push(`(name ilike $${values.length} or venue ilike $${values.length} or location ilike $${values.length})`); }
  if (category) { values.push(category); conditions.push(`category = $${values.length}`); }
  const result = await getPool().query(`select id, name, venue, location, category, image_url as "imageUrl", initcap(status) as status,
    score, uptime::float8, footfall, cpm::float8, orientation, resolution, verified, capabilities
    from inventory_sites where ${conditions.join(" and ")} order by score desc nulls last, name`, values);
  return result.rows;
}

export async function getInventorySite(id: string) {
  const result = await getPool().query(`select id, name, venue, location, category, image_url as "imageUrl", initcap(status) as status,
    score, uptime::float8, footfall, cpm::float8, orientation, resolution, verified, capabilities
    from inventory_sites where id = $1 and verified = true and published_at is not null`, [id]);
  return result.rows[0] ?? null;
}

export async function listLiveSites() {
  const result = await getPool().query(`select id, name, venue, location, category, initcap(status) as status, verified, score, cpm::float8,
    latitude::float8, longitude::float8, available_slots as "availableSlots", coalesce(next_window, 'Contact publisher') as "nextWindow",
    case when available_slots > 0 then 'Bookable' else 'Contact publisher' end as availability, updated_at as "lastSignalAt"
    from inventory_sites where verified = true and published_at is not null and latitude is not null and longitude is not null order by name`);
  return result.rows;
}

export type JourneyAction = "submit" | "approve" | "reject" | "reserve" | "activate" | "record_evidence" | "complete";

const transitions: Record<JourneyAction, { from: string[]; to: string }> = {
  submit: { from: ["draft"], to: "pending_approval" }, approve: { from: ["pending_approval"], to: "approved" },
  reject: { from: ["pending_approval"], to: "draft" }, reserve: { from: ["approved"], to: "reserved" },
  activate: { from: ["reserved"], to: "live" }, record_evidence: { from: ["live"], to: "live" }, complete: { from: ["live"], to: "completed" },
};

function actionAllowed(session: SessionClaims, action: JourneyAction): boolean {
  if (session.organizationId === "org-orkiva" && session.portal === "admin") return true;
  if (action === "submit" || action === "reserve") return session.portal === "advertiser" || session.portal === "agency";
  if (action === "approve" || action === "reject") return session.portal === "approver";
  if (action === "activate" || action === "record_evidence") return session.portal === "publisher" || session.portal === "operations";
  return session.portal === "advertiser" || session.portal === "agency";
}

export async function campaignJourney(session: SessionClaims, campaignId: string) {
  const campaign = await getCampaign(session, campaignId);
  if (!campaign) return null;
  const result = await getPool().query(`select
    coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'type',a.type,'status',a.status,'createdAt',a.created_at,'decidedAt',a.decided_at) order by a.created_at) from approvals a where a.campaign_id=$1),'[]'::jsonb) approvals,
    coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'publisherOrganizationId',b.publisher_organization_id,'status',b.status,'amount',b.amount::float8,'activatedAt',b.activated_at) order by b.created_at) from bookings b where b.campaign_id=$1),'[]'::jsonb) bookings,
    coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'type',e.type,'provider',e.provider,'status',e.status,'observedAt',e.observed_at,'payload',e.payload) order by e.observed_at) from evidence_events e where e.campaign_id=$1),'[]'::jsonb) evidence`, [campaignId]);
  const statusKey = Object.entries({ Draft: "draft", "Pending approval": "pending_approval", Approved: "approved", Scheduled: "reserved", Live: "live", Paused: "paused", Completed: "completed", Cancelled: "cancelled" }).find(([label]) => label === campaign.status)?.[1] ?? campaign.status.toLowerCase();
  const availableActions = (Object.keys(transitions) as JourneyAction[]).filter((action) => transitions[action].from.includes(statusKey) && actionAllowed(session, action));
  return { campaign, approvals: result.rows[0]?.approvals ?? [], bookings: result.rows[0]?.bookings ?? [], evidence: result.rows[0]?.evidence ?? [], availableActions };
}

export async function transitionCampaign(session: SessionClaims, campaignId: string, action: JourneyAction, note?: string) {
  const transition = transitions[action];
  if (!transition || !actionAllowed(session, action)) return { kind: "forbidden" as const };
  const scoped = scope(session);
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const values = [...scoped.values, campaignId];
    const campaignResult = await client.query<{ id: string; status: string; budget: number; advertiserOrganizationId: string }>(
      `select c.id,c.status::text,c.budget::float8 as budget,c.advertiser_organization_id as "advertiserOrganizationId" from campaigns c where ${scoped.sql} and c.id=$${values.length} for update`, values);
    const campaign = campaignResult.rows[0];
    if (!campaign) { await client.query("rollback"); return { kind: "not_found" as const }; }
    if (!transition.from.includes(campaign.status)) { await client.query("rollback"); return { kind: "conflict" as const, status: campaign.status }; }
    if (action === "submit") {
      const count = await client.query<{ count: number }>("select count(*)::int count from campaign_inventory where campaign_id=$1", [campaignId]);
      if (!count.rows[0]?.count) { await client.query("rollback"); return { kind: "validation" as const, message: "At least one verified inventory site is required" }; }
      await client.query(`insert into approvals(id,organization_id,campaign_id,type,status,requested_by) values($1,$2,$3,'campaign','pending',$4)`, [`apr-${randomUUID()}`, campaign.advertiserOrganizationId, campaignId, session.sub]);
    }
    if (action === "approve" || action === "reject") await client.query(`update approvals set status=$1,decided_by=$2,decision_note=$3,decided_at=now() where campaign_id=$4 and status='pending'`, [action === "approve" ? "approved" : "rejected", session.sub, note ?? null, campaignId]);
    if (action === "reserve") {
      const approved = await client.query("select 1 from approvals where campaign_id=$1 and status='approved' limit 1", [campaignId]);
      if (!approved.rowCount) { await client.query("rollback"); return { kind: "validation" as const, message: "An approved campaign decision is required" }; }
      const publishers = await client.query<{ id: string }>(`select distinct s.publisher_organization_id id from campaign_inventory ci join inventory_sites s on s.id=ci.site_id where ci.campaign_id=$1`, [campaignId]);
      if (!publishers.rowCount) { await client.query("rollback"); return { kind: "validation" as const, message: "No publisher inventory is assigned" }; }
      for (const publisher of publishers.rows) await client.query(`insert into bookings(id,campaign_id,publisher_organization_id,status,amount) values($1,$2,$3,'reserved',$4)`, [`booking-${randomUUID()}`, campaignId, publisher.id, campaign.budget / publishers.rows.length]);
    }
    if (action === "activate") await client.query("update bookings set status='active',activated_by=$1,activated_at=now(),updated_at=now() where campaign_id=$2 and status='reserved'", [session.sub, campaignId]);
    if (action === "record_evidence") {
      const booking = await client.query<{ id: string }>("select id from bookings where campaign_id=$1 and status='active' order by created_at limit 1", [campaignId]);
      if (!booking.rows[0]) { await client.query("rollback"); return { kind: "validation" as const, message: "An active booking is required before evidence can be recorded" }; }
      await client.query(`insert into evidence_events(id,organization_id,campaign_id,booking_id,type,provider,status,payload,observed_at) values($1,$2,$3,$4,'proof_of_play','ORKIVA Edge','verified',$5::jsonb,now())`, [`evidence-${randomUUID()}`, campaign.advertiserOrganizationId, campaignId, booking.rows[0].id, JSON.stringify({ source: "edge", note: note ?? "Playback event received" })]);
      await client.query("update campaigns set evidence_status='verified',updated_at=now() where id=$1", [campaignId]);
    }
    if (action !== "record_evidence") await client.query("update campaigns set status=$1::campaign_status,updated_at=now() where id=$2", [transition.to, campaignId]);
    await client.query(`insert into audit_events(id,organization_id,actor_identity_id,action,resource_type,resource_id,outcome,metadata) values($1,$2,$3,$4,'campaign',$5,'success',$6::jsonb)`, [randomUUID(), session.organizationId, session.sub, `campaign.${action}`, campaignId, JSON.stringify({ from: campaign.status, to: transition.to, note: note ?? null })]);
    await client.query("commit");
    return { kind: "success" as const, journey: await campaignJourney(session, campaignId) };
  } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
}
