import { databaseConfigured, getPool } from "@workspace/db";
import type { ApprovalClaims } from "./token";
import { chainEntries, type LedgerEntry, type LedgerFields } from "./ledger";

export type ScreenRecord = {
  id: string;
  name: string;
  area: string;
  venue: string;
  ownerOrganizationId: string;
  ownerOrganizationName: string;
  permitRef: string | null;
  permitExpiresOn: string | null;
  deviceSecretHash: string;
  registeredAt: string;
  registeredBy: string;
  lastSeenAt: string | null;
  lastReport: { playingTid: string | null; playerVersion: string | null; canVerify: boolean | null } | null;
  /** A government reviewer checks the permit before ads can be booked on the screen. */
  permitReview: "pending" | "accepted" | "refused";
  permitReviewedAt: string | null;
  permitReviewedBy: string | null;
  permitReviewNote: string | null;
  /** The country the screen is in. Its government office checks the permit. */
  /** The country code (AE, SA, QA or one onboarded later under Admin settings, Countries). */
  country: string;
  /** Last day of the most recently accepted permit. A renewal waiting for review keeps the screen bookable until then. */
  acceptedUntil?: string | null;
  /** The owner's own Arabic for the name, area and venue or address, shown on Arabic pages. Empty shows the English. */
  nameAr?: string | null;
  areaAr?: string | null;
  venueAr?: string | null;
};

export type ScreenArabicNames = Pick<ScreenRecord, "nameAr" | "areaAr" | "venueAr">;

/** The permit itself, as the owner sent it: a PDF or a photo. */
export type PermitFile = {
  screenId: string;
  fileName: string;
  mime: "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
  sha256: string;
  size: number;
  bytes: Buffer;
  uploadedAt: string;
  uploadedBy: string;
};
export type PermitFileInfo = Omit<PermitFile, "bytes">;

export type PermitReview = Pick<ScreenRecord, "permitReview" | "permitReviewedAt" | "permitReviewedBy" | "permitReviewNote">;

export type CreativeRecord = {
  id: string;
  title: string;
  mime: string;
  sha256: string;
  bytes: Buffer;
  organizationId: string;
  uploadedBy: string;
  uploadedAt: string;
};

export type ApprovalRecord = {
  tid: string;
  token: string;
  claims: ApprovalClaims;
  status: "active" | "pulled";
  issuedBy: string;
  issuedAt: string;
  pulledBy: string | null;
  pulledAt: string | null;
  pullReason: string | null;
};

export type GovernanceAction = {
  id: string;
  actorId: string;
  actorName: string;
  /** The company or office the person acted for. Missing on entries from before 2 January 2027. */
  actorOrganizationId?: string | null;
  action: string;
  subject: string;
  detail: Record<string, unknown>;
  at: string;
};

/** Only entries about one of these subjects, or by one of these people or this organization. */
export type ActionFilter = { subjects?: string[]; actorIds?: string[]; actorOrganizationId?: string };

/** The organization is kept inside the entry's detail, so the append-only table needs no new column. */
const ACTOR_ORG = "_actorOrg";

export interface GovernanceStore {
  mode: "postgresql" | "memory";
  insertScreen(screen: ScreenRecord): Promise<void>;
  getScreen(id: string): Promise<ScreenRecord | null>;
  /** Several screens in one read, by id. Ids that aren't registered are left out. */
  getScreens(ids: string[]): Promise<Map<string, ScreenRecord>>;
  listScreens(): Promise<ScreenRecord[]>;
  touchScreen(id: string, at: string, report: ScreenRecord["lastReport"]): Promise<void>;
  /** A new player key: only its hash is kept, and the old key stops working at once. */
  setDeviceSecret(id: string, deviceSecretHash: string): Promise<void>;
  /** A new permit number and expiry; the check starts again. */
  setPermit(id: string, permitRef: string | null, permitExpiresOn: string | null): Promise<void>;
  reviewPermit(id: string, review: PermitReview): Promise<void>;
  /** Changes only the Arabic names sent; null clears one. */
  setArabicNames(id: string, names: ScreenArabicNames): Promise<void>;
  /** One file per screen; a new one replaces the old. */
  putPermitFile(file: PermitFile): Promise<void>;
  getPermitFile(screenId: string): Promise<PermitFile | null>;
  /** Every permit file's details, without the bytes. */
  listPermitFiles(): Promise<PermitFileInfo[]>;
  insertCreative(creative: CreativeRecord): Promise<void>;
  /** Bytes of ad files one organization sent since a time, for the daily limit. */
  creativeBytesSince(organizationId: string, since: string): Promise<number>;
  getCreative(id: string): Promise<CreativeRecord | null>;
  /** Newest first. With an organization, every creative it owns (no global cap pushes them out). */
  listCreatives(organizationId?: string): Promise<Array<Omit<CreativeRecord, "bytes">>>;
  insertApproval(approval: ApprovalRecord): Promise<void>;
  getApproval(tid: string): Promise<ApprovalRecord | null>;
  /** Every approval still in force, plus the most recent others (for the regulator's view). */
  listApprovals(): Promise<ApprovalRecord[]>;
  /** Every approval of one of these files, with no cap, newest first: one brand's own ads. */
  listApprovalsForCreatives(creativeIds: string[]): Promise<ApprovalRecord[]>;
  /** Every approval that names this screen, with no cap, for what the screen may play. */
  listApprovalsForScreen(screenId: string): Promise<ApprovalRecord[]>;
  pullApproval(tid: string, by: string, at: string, reason: string): Promise<ApprovalRecord | null>;
  appendLedger(drafts: LedgerFields[]): Promise<LedgerEntry[]>;
  /** How many plays and violations are on record for one screen in a period, and the reasons of those violations. */
  countLedger(filter: { screenId: string; playedFrom: string; playedTo: string }): Promise<{ played: number; violation: number; reasons: string[] }>;
  listLedger(filter: { screenId?: string; tid?: string; afterSeq?: number; playedFrom?: string; playedTo?: string; limit: number; order: "asc" | "desc" }): Promise<LedgerEntry[]>;
  recordAction(action: GovernanceAction): Promise<void>;
  listActions(limit: number, filter?: ActionFilter): Promise<GovernanceAction[]>;
  /** How many times an action was recorded since a time, for one subject or by one person (for limits). */
  countActions(filter: { action: string; since: string; subject?: string; actorId?: string }): Promise<number>;
  /** Plays added up by screen, approval and outcome, for results and reports. */
  playTotals(filter: { from?: string; to?: string; tids?: string[]; screenIds?: string[] }): Promise<PlayTotal[]>;
  /** Plays per ad and day (the day in the UAE), refused plays left out. */
  playsByDay(filter: { from?: string; to?: string; tids: string[] }): Promise<PlayDay[]>;
}

export type PlayDay = { tid: string; date: string; plays: number };

export type PlayTotal = { screenId: string; tid: string | null; outcome: "played" | "violation"; plays: number; durationMs: number; lastPlayedAt: string };

function addUp(entries: LedgerEntry[]): PlayTotal[] {
  const totals = new Map<string, PlayTotal>();
  for (const entry of entries) {
    const key = `${entry.screenId}|${entry.tid ?? ""}|${entry.outcome}`;
    const found = totals.get(key) ?? { screenId: entry.screenId, tid: entry.tid, outcome: entry.outcome, plays: 0, durationMs: 0, lastPlayedAt: entry.playedAt };
    found.plays += 1;
    found.durationMs += entry.durationMs;
    if (entry.playedAt > found.lastPlayedAt) found.lastPlayedAt = entry.playedAt;
    totals.set(key, found);
  }
  return [...totals.values()];
}

// ------------------------------------------------------------------ memory

export function createMemoryStore(): GovernanceStore {
  const screens = new Map<string, ScreenRecord>();
  const creatives = new Map<string, CreativeRecord>();
  const permitFiles = new Map<string, PermitFile>();
  const approvals = new Map<string, ApprovalRecord>();
  const ledger: LedgerEntry[] = [];
  const actions: GovernanceAction[] = [];
  return {
    mode: "memory",
    async insertScreen(screen) {
      if (screens.has(screen.id)) throw new Error("A screen with this id is already registered");
      screens.set(screen.id, { ...screen });
    },
    async getScreen(id) {
      const found = screens.get(id);
      return found ? { ...found } : null;
    },
    async getScreens(ids) {
      return new Map([...new Set(ids)].flatMap((id) => { const found = screens.get(id); return found ? [[id, { ...found }] as const] : []; }));
    },
    async listScreens() {
      return [...screens.values()].map((screen) => ({ ...screen }));
    },
    async touchScreen(id, at, report) {
      const found = screens.get(id);
      if (found) screens.set(id, { ...found, lastSeenAt: at, lastReport: report ?? found.lastReport });
    },
    async setDeviceSecret(id, deviceSecretHash) {
      const found = screens.get(id);
      if (found) screens.set(id, { ...found, deviceSecretHash });
    },
    async setPermit(id, permitRef, permitExpiresOn) {
      const found = screens.get(id);
      if (found) screens.set(id, { ...found, permitRef, permitExpiresOn, permitReview: "pending", permitReviewedAt: null, permitReviewedBy: null, permitReviewNote: null });
    },
    async reviewPermit(id, review) {
      const found = screens.get(id);
      if (found) screens.set(id, { ...found, ...review, ...(review.permitReview === "accepted" ? { acceptedUntil: found.permitExpiresOn } : {}) });
    },
    async setArabicNames(id, names) {
      const found = screens.get(id);
      if (!found) return;
      const changes = Object.fromEntries(Object.entries(names).filter(([, value]) => value !== undefined));
      screens.set(id, { ...found, ...changes });
    },
    async putPermitFile(file) {
      if (screens.has(file.screenId)) permitFiles.set(file.screenId, { ...file });
    },
    async getPermitFile(screenId) {
      const found = permitFiles.get(screenId);
      return found ? { ...found } : null;
    },
    async listPermitFiles() {
      return [...permitFiles.values()].map(({ bytes: _bytes, ...rest }) => rest);
    },
    async creativeBytesSince(organizationId, since) {
      return [...creatives.values()].filter((c) => c.organizationId === organizationId && c.uploadedAt >= since).reduce((sum, c) => sum + c.bytes.length, 0);
    },
    async insertCreative(creative) {
      creatives.set(creative.id, creative);
    },
    async getCreative(id) {
      return creatives.get(id) ?? null;
    },
    async listCreatives(organizationId) {
      return [...creatives.values()].filter((c) => !organizationId || c.organizationId === organizationId).map(({ bytes: _bytes, ...rest }) => rest);
    },
    async insertApproval(approval) {
      approvals.set(approval.tid, { ...approval });
    },
    async getApproval(tid) {
      const found = approvals.get(tid);
      return found ? { ...found } : null;
    },
    async listApprovals() {
      return [...approvals.values()].map((approval) => ({ ...approval })).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    },
    async listApprovalsForCreatives(creativeIds) {
      const wanted = new Set(creativeIds);
      return [...approvals.values()].filter((approval) => wanted.has(approval.claims.creativeId)).map((approval) => ({ ...approval })).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    },
    async listApprovalsForScreen(screenId) {
      return [...approvals.values()]
        .filter((approval) => approval.claims.screens.includes(screenId))
        .map((approval) => ({ ...approval }))
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    },
    async pullApproval(tid, by, at, reason) {
      const found = approvals.get(tid);
      if (!found || found.status !== "active") return null;
      const updated: ApprovalRecord = { ...found, status: "pulled", pulledBy: by, pulledAt: at, pullReason: reason };
      approvals.set(tid, updated);
      return { ...updated };
    },
    async appendLedger(drafts) {
      const last = ledger.at(-1) ?? null;
      const entries = chainEntries(last, drafts);
      ledger.push(...entries);
      return entries;
    },
    async countLedger({ screenId, playedFrom, playedTo }) {
      const counts = { played: 0, violation: 0 };
      const reasons = new Set<string>();
      for (const entry of ledger) if (entry.screenId === screenId && entry.playedAt >= playedFrom && entry.playedAt <= playedTo) {
        counts[entry.outcome] += 1;
        if (entry.outcome === "violation") reasons.add(entry.reason ?? "");
      }
      return { ...counts, reasons: [...reasons] };
    },
    async listLedger({ screenId, tid, afterSeq, playedFrom, playedTo, limit, order }) {
      const filtered = ledger.filter((entry) =>
        (!playedFrom || entry.playedAt >= playedFrom) && (!playedTo || entry.playedAt <= playedTo) && (!screenId || entry.screenId === screenId) && (!tid || entry.tid === tid) && (afterSeq === undefined || entry.seq > afterSeq));
      const sorted = order === "desc" ? [...filtered].reverse() : filtered;
      return sorted.slice(0, limit).map((entry) => ({ ...entry }));
    },
    async recordAction(action) {
      actions.push(action);
    },
    async listActions(limit, filter) {
      const matches = (a: GovernanceAction) => !filter || Boolean(filter.subjects?.includes(a.subject) || filter.actorIds?.includes(a.actorId)
        || (filter.actorOrganizationId && a.actorOrganizationId === filter.actorOrganizationId));
      return [...actions].reverse().filter(matches).slice(0, limit);
    },
    async countActions({ action, since, subject, actorId }) {
      return actions.filter((a) => a.action === action && a.at >= since && (!subject || a.subject === subject) && (!actorId || a.actorId === actorId)).length;
    },
    async playTotals({ from, to, tids, screenIds }) {
      return addUp(ledger.filter((entry) => (!screenIds || screenIds.includes(entry.screenId)) &&
        (!from || entry.playedAt >= from) && (!to || entry.playedAt < to) && (!tids || (entry.tid !== null && tids.includes(entry.tid)))));
    },
    async playsByDay({ from, to, tids }) {
      const days = new Map<string, PlayDay>();
      for (const entry of ledger) {
        if (entry.outcome !== "played" || entry.tid === null || !tids.includes(entry.tid) || (from && entry.playedAt < from) || (to && entry.playedAt >= to)) continue;
        const date = new Date(Date.parse(entry.playedAt) + 4 * 3_600_000).toISOString().slice(0, 10);
        const key = `${entry.tid}|${date}`;
        const found = days.get(key) ?? { tid: entry.tid, date, plays: 0 };
        found.plays += 1;
        days.set(key, found);
      }
      return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
    },
  };
}

// ------------------------------------------------------------------ postgres

type Row = Record<string, unknown>;
const iso = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : value == null ? null : String(value));
const dateOnly = (value: unknown): string | null => {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
};

function screenFromRow(row: Row): ScreenRecord {
  return {
    id: String(row.id), name: String(row.name), area: String(row.area), venue: String(row.venue),
    ownerOrganizationId: String(row.owner_organization_id), ownerOrganizationName: String(row.owner_organization_name),
    permitRef: (row.permit_ref as string | null) ?? null, permitExpiresOn: dateOnly(row.permit_expires_on),
    deviceSecretHash: String(row.device_secret_hash), registeredAt: iso(row.registered_at) ?? "", registeredBy: String(row.registered_by),
    lastSeenAt: iso(row.last_seen_at), lastReport: (row.last_report as ScreenRecord["lastReport"]) ?? null,
    permitReview: (row.permit_review as ScreenRecord["permitReview"]) ?? "pending",
    permitReviewedAt: iso(row.permit_reviewed_at), permitReviewedBy: (row.permit_reviewed_by as string | null) ?? null,
    permitReviewNote: (row.permit_review_note as string | null) ?? null,
    country: typeof row.country === "string" && /^[A-Z]{2}$/.test(row.country) ? row.country : "AE",
    acceptedUntil: dateOnly(row.accepted_until),
    nameAr: (row.name_ar as string | null) ?? null, areaAr: (row.area_ar as string | null) ?? null, venueAr: (row.venue_ar as string | null) ?? null,
  };
}

function permitFileInfo(row: Row): PermitFileInfo {
  return {
    screenId: String(row.screen_id), fileName: String(row.file_name), mime: row.mime as PermitFile["mime"], sha256: String(row.sha256),
    size: Number(row.size), uploadedAt: iso(row.uploaded_at) ?? "", uploadedBy: String(row.uploaded_by),
  };
}

function approvalFromRow(row: Row): ApprovalRecord {
  return {
    tid: String(row.tid), token: String(row.token), claims: row.claims as ApprovalClaims, status: row.status as ApprovalRecord["status"],
    issuedBy: String(row.issued_by), issuedAt: iso(row.issued_at) ?? "", pulledBy: (row.pulled_by as string | null) ?? null,
    pulledAt: iso(row.pulled_at), pullReason: (row.pull_reason as string | null) ?? null,
  };
}

function ledgerFromRow(row: Row): LedgerEntry {
  return {
    seq: Number(row.seq), screenId: String(row.screen_id), tid: (row.tid as string | null) ?? null, creativeSha256: String(row.creative_sha256),
    playedAt: String(row.played_at), durationMs: Number(row.duration_ms), outcome: row.outcome as LedgerEntry["outcome"],
    reason: (row.reason as string | null) ?? null, recordedAt: String(row.recorded_at), prevHash: String(row.prev_hash), hash: String(row.hash),
  };
}

export function createPostgresStore(): GovernanceStore {
  const pool = () => getPool();
  return {
    mode: "postgresql",
    async insertScreen(s) {
      await pool().query(
        `insert into governance_screens(id,name,area,venue,owner_organization_id,owner_organization_name,permit_ref,permit_expires_on,device_secret_hash,registered_at,registered_by,
           permit_review,permit_reviewed_at,permit_reviewed_by,permit_review_note,country,name_ar,area_ar,venue_ar,accepted_until)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [s.id, s.name, s.area, s.venue, s.ownerOrganizationId, s.ownerOrganizationName, s.permitRef, s.permitExpiresOn, s.deviceSecretHash, s.registeredAt, s.registeredBy,
          s.permitReview, s.permitReviewedAt, s.permitReviewedBy, s.permitReviewNote, s.country, s.nameAr ?? null, s.areaAr ?? null, s.venueAr ?? null, s.acceptedUntil ?? null],
      );
    },
    async getScreen(id) {
      const result = await pool().query(`select * from governance_screens where id=$1`, [id]);
      return result.rows[0] ? screenFromRow(result.rows[0]) : null;
    },
    async getScreens(ids) {
      if (!ids.length) return new Map();
      const result = await pool().query(`select * from governance_screens where id = any($1::text[])`, [[...new Set(ids)]]);
      return new Map(result.rows.map((row) => [String(row.id), screenFromRow(row)]));
    },
    async listScreens() {
      const result = await pool().query(`select * from governance_screens order by registered_at`);
      return result.rows.map(screenFromRow);
    },
    async touchScreen(id, at, report) {
      await pool().query(
        `update governance_screens set last_seen_at=$2, last_report=coalesce($3::jsonb,last_report) where id=$1`,
        [id, at, report ? JSON.stringify(report) : null],
      );
    },
    async setDeviceSecret(id, deviceSecretHash) {
      await pool().query(`update governance_screens set device_secret_hash=$2 where id=$1`, [id, deviceSecretHash]);
    },
    async setPermit(id, permitRef, permitExpiresOn) {
      await pool().query(
        `update governance_screens set permit_ref=$2, permit_expires_on=$3, permit_review='pending',
           permit_reviewed_at=null, permit_reviewed_by=null, permit_review_note=null where id=$1`,
        [id, permitRef, permitExpiresOn],
      );
    },
    async reviewPermit(id, review) {
      await pool().query(
        `update governance_screens set permit_review=$2, permit_reviewed_at=$3, permit_reviewed_by=$4, permit_review_note=$5,
           accepted_until = case when $2 = 'accepted' then permit_expires_on else accepted_until end where id=$1`,
        [id, review.permitReview, review.permitReviewedAt, review.permitReviewedBy, review.permitReviewNote],
      );
    },
    async setArabicNames(id, names) {
      // Each column changes only when it was sent; a sent null clears it.
      await pool().query(
        `update governance_screens set
           name_ar = case when $2 then $3 else name_ar end,
           area_ar = case when $4 then $5 else area_ar end,
           venue_ar = case when $6 then $7 else venue_ar end
         where id=$1`,
        [id, names.nameAr !== undefined, names.nameAr ?? null, names.areaAr !== undefined, names.areaAr ?? null, names.venueAr !== undefined, names.venueAr ?? null],
      );
    },
    async putPermitFile(f) {
      await pool().query(
        `insert into governance_permit_files(screen_id,file_name,mime,sha256,size,bytes,uploaded_at,uploaded_by) values($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (screen_id) do update set file_name=excluded.file_name, mime=excluded.mime, sha256=excluded.sha256, size=excluded.size,
           bytes=excluded.bytes, uploaded_at=excluded.uploaded_at, uploaded_by=excluded.uploaded_by`,
        [f.screenId, f.fileName, f.mime, f.sha256, f.size, f.bytes, f.uploadedAt, f.uploadedBy],
      );
    },
    async getPermitFile(screenId) {
      const result = await pool().query(`select * from governance_permit_files where screen_id=$1`, [screenId]);
      const row = result.rows[0];
      return row ? { ...permitFileInfo(row), bytes: row.bytes as Buffer } : null;
    },
    async listPermitFiles() {
      const result = await pool().query(`select screen_id,file_name,mime,sha256,size,uploaded_at,uploaded_by from governance_permit_files`);
      return result.rows.map(permitFileInfo);
    },
    async creativeBytesSince(organizationId, since) {
      const result = await pool().query<{ total: string }>("select coalesce(sum(octet_length(bytes)),0)::bigint total from governance_creatives where organization_id=$1 and uploaded_at>=$2", [organizationId, since]);
      return Number(result.rows[0]?.total ?? 0);
    },
    async insertCreative(c) {
      await pool().query(
        `insert into governance_creatives(id,title,mime,sha256,bytes,organization_id,uploaded_by,uploaded_at) values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [c.id, c.title, c.mime, c.sha256, c.bytes, c.organizationId, c.uploadedBy, c.uploadedAt],
      );
    },
    async getCreative(id) {
      const result = await pool().query(`select * from governance_creatives where id=$1`, [id]);
      const row = result.rows[0];
      if (!row) return null;
      return {
        id: String(row.id), title: String(row.title), mime: String(row.mime), sha256: String(row.sha256), bytes: row.bytes as Buffer,
        organizationId: String(row.organization_id), uploadedBy: String(row.uploaded_by), uploadedAt: iso(row.uploaded_at) ?? "",
      };
    },
    async listCreatives(organizationId) {
      const result = organizationId
        ? await pool().query(`select id,title,mime,sha256,organization_id,uploaded_by,uploaded_at from governance_creatives where organization_id=$1 order by uploaded_at desc`, [organizationId])
        : await pool().query(`select id,title,mime,sha256,organization_id,uploaded_by,uploaded_at from governance_creatives order by uploaded_at desc limit 500`);
      return result.rows.map((row) => ({
        id: String(row.id), title: String(row.title), mime: String(row.mime), sha256: String(row.sha256),
        organizationId: String(row.organization_id), uploadedBy: String(row.uploaded_by), uploadedAt: iso(row.uploaded_at) ?? "",
      }));
    },
    async insertApproval(a) {
      await pool().query(
        `insert into governance_approvals(tid,token,claims,status,issued_by,issued_at) values($1,$2,$3::jsonb,$4,$5,$6)`,
        [a.tid, a.token, JSON.stringify(a.claims), a.status, a.issuedBy, a.issuedAt],
      );
    },
    async getApproval(tid) {
      const result = await pool().query(`select * from governance_approvals where tid=$1`, [tid]);
      return result.rows[0] ? approvalFromRow(result.rows[0]) : null;
    },
    async listApprovals() {
      // Approvals still in force are never cut off by the cap, so the regulator can always see and pull them.
      const result = await pool().query(
        `select * from governance_approvals where status='active' and (claims->>'validTo')::timestamptz > now()
         union all
         (select * from governance_approvals where not (status='active' and (claims->>'validTo')::timestamptz > now())
          order by issued_at desc limit 1000)`,
      );
      return result.rows.map(approvalFromRow).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
    },
    async listApprovalsForCreatives(creativeIds) {
      if (!creativeIds.length) return [];
      const result = await pool().query(`select * from governance_approvals where claims->>'creativeId' = any($1::text[]) order by issued_at desc`, [creativeIds]);
      return result.rows.map(approvalFromRow);
    },
    async listApprovalsForScreen(screenId) {
      const result = await pool().query(
        `select * from governance_approvals where claims->'screens' ? $1 order by issued_at desc`,
        [screenId],
      );
      return result.rows.map(approvalFromRow);
    },
    async pullApproval(tid, by, at, reason) {
      const result = await pool().query(
        `update governance_approvals set status='pulled',pulled_by=$2,pulled_at=$3,pull_reason=$4 where tid=$1 and status='active' returning *`,
        [tid, by, at, reason],
      );
      return result.rows[0] ? approvalFromRow(result.rows[0]) : null;
    },
    async appendLedger(drafts) {
      if (!drafts.length) return [];
      const client = await pool().connect();
      try {
        await client.query("begin");
        // One writer at a time keeps the chain in order.
        await client.query("select pg_advisory_xact_lock($1)", [731946377]);
        const head = await client.query(`select seq,hash from governance_ledger order by seq desc limit 1`);
        const previous = head.rows[0] ? { seq: Number(head.rows[0].seq), hash: String(head.rows[0].hash) } : null;
        const entries = chainEntries(previous, drafts);
        for (const e of entries) {
          await client.query(
            `insert into governance_ledger(seq,screen_id,tid,creative_sha256,played_at,duration_ms,outcome,reason,recorded_at,prev_hash,hash)
             values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [e.seq, e.screenId, e.tid, e.creativeSha256, e.playedAt, e.durationMs, e.outcome, e.reason, e.recordedAt, e.prevHash, e.hash],
          );
        }
        await client.query("commit");
        return entries;
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
      }
    },
    async countLedger({ screenId, playedFrom, playedTo }) {
      const result = await pool().query<{ outcome: "played" | "violation"; reason: string | null; n: number }>(
        `select outcome, reason, count(*)::int n from governance_ledger where screen_id=$1 and played_at>=$2 and played_at<=$3 group by outcome, reason`, [screenId, playedFrom, playedTo]);
      const total = (outcome: string) => result.rows.filter((row) => row.outcome === outcome).reduce((sum, row) => sum + row.n, 0);
      return { played: total("played"), violation: total("violation"), reasons: result.rows.filter((row) => row.outcome === "violation").map((row) => row.reason ?? "") };
    },
    async listLedger({ screenId, tid, afterSeq, playedFrom, playedTo, limit, order }) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (screenId) { params.push(screenId); where.push(`screen_id=$${params.length}`); }
      if (tid) { params.push(tid); where.push(`tid=$${params.length}`); }
      if (afterSeq !== undefined) { params.push(afterSeq); where.push(`seq>$${params.length}`); }
      if (playedFrom) { params.push(playedFrom); where.push(`played_at>=$${params.length}`); }
      if (playedTo) { params.push(playedTo); where.push(`played_at<=$${params.length}`); }
      params.push(limit);
      const result = await pool().query(
        `select * from governance_ledger ${where.length ? `where ${where.join(" and ")}` : ""} order by seq ${order === "desc" ? "desc" : "asc"} limit $${params.length}`,
        params,
      );
      return result.rows.map(ledgerFromRow);
    },
    async recordAction(a) {
      await pool().query(
        `insert into governance_actions(id,actor_id,actor_name,action,subject,detail,at) values($1,$2,$3,$4,$5,$6::jsonb,$7)`,
        [a.id, a.actorId, a.actorName, a.action, a.subject, JSON.stringify(a.actorOrganizationId ? { ...a.detail, [ACTOR_ORG]: a.actorOrganizationId } : a.detail), a.at],
      );
    },
    async listActions(limit, filter) {
      const result = filter
        ? await pool().query(
            `select * from governance_actions where subject = any($2::text[]) or actor_id = any($3::text[]) or ($4::text is not null and detail->>'${ACTOR_ORG}' = $4) order by at desc limit $1`,
            [limit, filter.subjects ?? [], filter.actorIds ?? [], filter.actorOrganizationId ?? null])
        : await pool().query(`select * from governance_actions order by at desc limit $1`, [limit]);
      return result.rows.map((row) => {
        const { [ACTOR_ORG]: actorOrganizationId, ...detail } = (row.detail ?? {}) as Record<string, unknown>;
        return {
          id: String(row.id), actorId: String(row.actor_id), actorName: String(row.actor_name), actorOrganizationId: typeof actorOrganizationId === "string" ? actorOrganizationId : null,
          action: String(row.action), subject: String(row.subject), detail, at: iso(row.at) ?? "",
        };
      });
    },
    async countActions({ action, since, subject, actorId }) {
      const result = await pool().query(
        `select count(*)::int n from governance_actions where action=$1 and at >= $2 and ($3::text is null or subject=$3) and ($4::text is null or actor_id=$4)`,
        [action, since, subject ?? null, actorId ?? null],
      );
      return Number(result.rows[0]?.n ?? 0);
    },
    async playTotals({ from, to, tids, screenIds }) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`played_at >= $${params.length}`); }
      if (to) { params.push(to); where.push(`played_at < $${params.length}`); }
      if (tids) { params.push(tids); where.push(`tid = any($${params.length})`); }
      if (screenIds) { params.push(screenIds); where.push(`screen_id = any($${params.length}::text[])`); }
      const result = await pool().query(
        `select screen_id, tid, outcome, count(*)::int plays, coalesce(sum(duration_ms),0)::bigint duration_ms, max(played_at) last_played_at
         from governance_ledger ${where.length ? `where ${where.join(" and ")}` : ""} group by screen_id, tid, outcome`,
        params,
      );
      return result.rows.map((row) => ({
        screenId: String(row.screen_id), tid: (row.tid as string | null) ?? null, outcome: row.outcome as PlayTotal["outcome"],
        plays: Number(row.plays), durationMs: Number(row.duration_ms), lastPlayedAt: String(row.last_played_at),
      }));
    },
    async playsByDay({ from, to, tids }) {
      if (!tids.length) return [];
      const where = ["outcome = 'played'", "tid = any($1)"];
      const params: unknown[] = [tids];
      if (from) { params.push(from); where.push(`played_at >= $${params.length}`); }
      if (to) { params.push(to); where.push(`played_at < $${params.length}`); }
      const result = await pool().query(
        `select tid, to_char(played_at::timestamptz at time zone 'Asia/Dubai', 'YYYY-MM-DD') play_day, count(*)::int plays
         from governance_ledger where ${where.join(" and ")} group by 1, 2 order by 2`,
        params,
      );
      return result.rows.map((row) => ({ tid: String(row.tid), date: String(row.play_day), plays: Number(row.plays) }));
    },
  };
}

let store: GovernanceStore | null = null;

export function governanceStore(): GovernanceStore {
  if (!store) store = databaseConfigured() ? createPostgresStore() : createMemoryStore();
  return store;
}

export function setGovernanceStoreForTests(next: GovernanceStore | null): void {
  store = next;
}
