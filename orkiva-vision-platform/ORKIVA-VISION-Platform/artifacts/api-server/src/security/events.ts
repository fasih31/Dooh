import { createHmac } from "node:crypto";
import { databaseConfigured, getPool } from "@workspace/db";

/**
 * The security record: sign-ins, failed tries, lock-outs, password and access
 * changes, and personal-data requests. It follows the logging and monitoring
 * controls of the UAE Information Assurance Regulation.
 *
 * Events reach it from the structured log (see lib/logger.ts), so every place
 * that already logs `auth.*`, `security.*`, `privacy.*` or `account.*` is
 * recorded without extra calls. Addresses are stored as a keyed hash, never in
 * plain form, and only a short list of detail fields is kept, so the record
 * holds no passwords, tokens or message text.
 */

export type SecurityEvent = {
  id: number;
  at: string;
  event: string;
  actorId: string | null;
  organizationId: string | null;
  requestId: string | null;
  source: string | null;
  detail: Record<string, string | number | boolean>;
};

const RECORDED = /^(auth|security|privacy|account)\./u;
const DETAIL_KEYS = ["role", "portal", "code", "attempt", "secondStep", "accountType", "kind", "reason", "count", "enabled", "target"] as const;
const MEMORY_LIMIT = 5_000;
const memory: SecurityEvent[] = [];
let nextId = 1;

function sourceKey(): string {
  return process.env["ORKIVA_SESSION_SECRET"] ?? "orkiva-local-security-record";
}

/** A keyed hash of a network address, so repeated tries can be linked without keeping the address. */
export function hashSource(address: unknown): string | null {
  if (typeof address !== "string" || !address) return null;
  return createHmac("sha256", sourceKey()).update(address).digest("hex").slice(0, 16);
}

function clean(value: unknown, max = 120): string | null {
  return typeof value === "string" && value ? value.replace(/[\u0000-\u001f\u007f]/gu, " ").slice(0, max) : null;
}

export function isRecordedEvent(event: unknown): event is string {
  return typeof event === "string" && RECORDED.test(event);
}

/** Records one event. Never throws: a logging fault must not stop a sign-in. */
export function recordSecurityEvent(fields: Record<string, unknown>): void {
  if (!isRecordedEvent(fields.event)) return;
  const detail: SecurityEvent["detail"] = {};
  for (const key of DETAIL_KEYS) {
    const value = fields[key];
    if (typeof value === "number" || typeof value === "boolean") detail[key] = value;
    else if (typeof value === "string" && value) detail[key] = value.slice(0, 80);
  }
  const entry: SecurityEvent = {
    id: nextId++,
    at: new Date().toISOString(),
    event: fields.event.slice(0, 80),
    actorId: clean(fields.actorId),
    organizationId: clean(fields.organizationId),
    requestId: clean(fields.requestId),
    source: hashSource(fields.sourceIp),
    detail,
  };
  memory.push(entry);
  if (memory.length > MEMORY_LIMIT) memory.splice(0, memory.length - MEMORY_LIMIT);
  if (!databaseConfigured()) return;
  getPool()
    .query(
      `insert into security_events(at,event,actor_id,organization_id,request_id,source,detail) values($1,$2,$3,$4,$5,$6,$7)`,
      [entry.at, entry.event, entry.actorId, entry.organizationId, entry.requestId, entry.source, JSON.stringify(entry.detail)],
    )
    .catch(() => undefined);
}

export type SecurityEventFilter = { organizationId?: string | null; actorId?: string | null; limit?: number };

/** Newest first. Admins read the whole record; everyone else reads only their own events. */
export async function listSecurityEvents(filter: SecurityEventFilter = {}): Promise<SecurityEvent[]> {
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 100), 1), 500);
  if (!databaseConfigured()) {
    return memory
      .filter((e) => (!filter.organizationId || e.organizationId === filter.organizationId) && (!filter.actorId || e.actorId === filter.actorId))
      .slice(-limit)
      .reverse();
  }
  const result = await getPool().query<{ id: string; at: Date; event: string; actor_id: string | null; organization_id: string | null; request_id: string | null; source: string | null; detail: SecurityEvent["detail"] }>(
    `select * from security_events where ($1::text is null or organization_id=$1) and ($2::text is null or actor_id=$2) order by at desc limit $3`,
    [filter.organizationId ?? null, filter.actorId ?? null, limit],
  );
  return result.rows.map((row) => ({
    id: Number(row.id), at: row.at.toISOString(), event: row.event, actorId: row.actor_id, organizationId: row.organization_id,
    requestId: row.request_id, source: row.source, detail: row.detail ?? {},
  }));
}

/** How long the record is kept. One year by default; set ORKIVA_SECURITY_LOG_DAYS to change it (30 to 3650). */
export function securityRecordDays(): number {
  const days = Number.parseInt(process.env["ORKIVA_SECURITY_LOG_DAYS"] ?? "", 10);
  return Number.isInteger(days) && days >= 30 && days <= 3650 ? days : 365;
}

export async function purgeOldSecurityEvents(): Promise<number> {
  const cutoff = Date.now() - securityRecordDays() * 86_400_000;
  const before = memory.length;
  for (let i = memory.length - 1; i >= 0; i -= 1) if (Date.parse(memory[i]!.at) < cutoff) memory.splice(i, 1);
  if (!databaseConfigured()) return before - memory.length;
  const result = await getPool().query("delete from security_events where at < to_timestamp($1::double precision/1000)", [cutoff]);
  return result.rowCount ?? 0;
}

export function resetSecurityEventsForTests(): void {
  memory.length = 0;
  nextId = 1;
}
