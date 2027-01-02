import { AsyncLocalStorage } from "node:async_hooks";
import { databaseConfigured, getPool } from "@workspace/db";

/**
 * One small store for the simple marketplace's own records: ad submissions,
 * emergency messages and support questions. Postgres when DATABASE_URL is
 * set, otherwise memory, like the rest of the platform.
 */

export type RecordKind = "submission" | "alert" | "support" | "listing" | "booking" | "invoice" | "payout" | "setting" | "partner" | "study" | "audience" | "partner-order" | "identity-link" | "install" | "link" | "credit_note" | "company_check" | "screen_block" | "refund_request" | "screen_media" | "workflow" | "workflow_run" | "workflow_step" | "guardrail" | "guardrail_log" | "deal_request" | "idempotency";

export type StoredRecord<T> = {
  kind: RecordKind;
  id: string;
  organizationId: string;
  status: string;
  data: T;
  createdAt: string;
  updatedAt: string;
};

export type ListFilter = {
  organizationId?: string;
  /** Only organizations whose id starts with this, applied before the limit. */
  organizationPrefix?: string;
  /** Only these organizations. */
  organizationIds?: string[];
  statuses?: string[];
  /** Only bookings or bills with a line on a screen of this owner, picked out before the limit. */
  lineOwner?: string;
  /** Only records made at or after this time. */
  createdFrom?: string;
  /** Only records whose own end (data.to, an ISO time) is after this, like bookings that still hold a screen. */
  endsAfter?: string;
  /** How many, newest first. "all" reads every match in pages, for money, slot counts and sweeps that must not miss old rows. */
  limit?: number | "all";
};

export interface RecordStore {
  put<T>(record: StoredRecord<T>): Promise<void>;
  /** Writes a new record only if none has that id yet. False means one was already there, and it is left as it was. */
  create<T>(record: StoredRecord<T>): Promise<boolean>;
  get<T>(kind: RecordKind, id: string): Promise<StoredRecord<T> | null>;
  /** Several records in one read, by id. Ids that aren't there are left out. */
  getMany<T>(kind: RecordKind, ids: string[]): Promise<Map<string, StoredRecord<T>>>;
  list<T>(kind: RecordKind, filter?: ListFilter): Promise<Array<StoredRecord<T>>>;
  /** Takes a record away for good: only for records that are a person's own settings or a capped log, never money or approvals. */
  remove?(kind: RecordKind, id: string): Promise<void>;
  /** Takes away records of one kind last changed before a time, in these states. Only for short-lived bookkeeping, like "ran once" records. */
  removeOlder(kind: "idempotency", before: string, statuses: string[]): Promise<number>;
}

function createMemoryRecords(): RecordStore {
  const rows = new Map<string, StoredRecord<unknown>>();
  const key = (kind: RecordKind, id: string) => `${kind}:${id}`;
  return {
    async put(record) {
      rows.set(key(record.kind, record.id), structuredClone(record));
    },
    async create(record) {
      if (rows.has(key(record.kind, record.id))) return false;
      rows.set(key(record.kind, record.id), structuredClone(record));
      return true;
    },
    async get<T>(kind: RecordKind, id: string) {
      const found = rows.get(key(kind, id));
      return found ? (structuredClone(found) as StoredRecord<T>) : null;
    },
    async getMany<T>(kind: RecordKind, ids: string[]) {
      return new Map([...new Set(ids)].flatMap((id) => {
        const found = rows.get(key(kind, id));
        return found ? [[id, structuredClone(found) as StoredRecord<T>] as const] : [];
      }));
    },
    async list<T>(kind: RecordKind, filter: ListFilter = {}) {
      return [...rows.values()]
        .filter((row) => row.kind === kind)
        .filter((row) => !filter.organizationId || row.organizationId === filter.organizationId)
        .filter((row) => !filter.organizationPrefix || row.organizationId.startsWith(filter.organizationPrefix))
        .filter((row) => !filter.organizationIds || filter.organizationIds.includes(row.organizationId))
        .filter((row) => !filter.lineOwner || Boolean((row.data as { lines?: Array<{ ownerOrganizationId?: string }> }).lines?.some((line) => line.ownerOrganizationId === filter.lineOwner)))
        .filter((row) => !filter.createdFrom || row.createdAt >= filter.createdFrom)
        .filter((row) => !filter.endsAfter || String((row.data as { to?: unknown }).to ?? "") > filter.endsAfter)
        .filter((row) => !filter.statuses?.length || filter.statuses.includes(row.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
        .slice(0, filter.limit === "all" ? undefined : filter.limit ?? 500)
        .map((row) => structuredClone(row) as StoredRecord<T>);
    },
    async remove(kind, id) {
      rows.delete(key(kind, id));
    },
    async removeOlder(kind, before, statuses) {
      const old = [...rows.values()].filter((row) => row.kind === kind && row.updatedAt < before && statuses.includes(row.status));
      for (const row of old) rows.delete(key(row.kind, row.id));
      return old.length;
    },
  };
}

const PAGE = 1_000;

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value));

function createPostgresRecords(): RecordStore {
  const fromRow = <T>(row: Record<string, unknown>): StoredRecord<T> => ({
    kind: row.kind as RecordKind, id: String(row.id), organizationId: String(row.organization_id), status: String(row.status),
    data: row.data as T, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
  });
  return {
    async put(record) {
      await getPool().query(
        `insert into orkiva_records(kind,id,organization_id,status,data,created_at,updated_at) values($1,$2,$3,$4,$5::jsonb,$6,$7)
         on conflict (kind,id) do update set status=excluded.status, data=excluded.data, updated_at=excluded.updated_at`,
        [record.kind, record.id, record.organizationId, record.status, JSON.stringify(record.data), record.createdAt, record.updatedAt],
      );
    },
    async create(record) {
      const result = await getPool().query(
        `insert into orkiva_records(kind,id,organization_id,status,data,created_at,updated_at) values($1,$2,$3,$4,$5::jsonb,$6,$7)
         on conflict (kind,id) do nothing`,
        [record.kind, record.id, record.organizationId, record.status, JSON.stringify(record.data), record.createdAt, record.updatedAt],
      );
      return (result.rowCount ?? 0) > 0;
    },
    async get<T>(kind: RecordKind, id: string) {
      const result = await getPool().query(`select * from orkiva_records where kind=$1 and id=$2`, [kind, id]);
      return result.rows[0] ? fromRow<T>(result.rows[0]) : null;
    },
    async getMany<T>(kind: RecordKind, ids: string[]) {
      if (!ids.length) return new Map();
      const result = await getPool().query(`select * from orkiva_records where kind=$1 and id = any($2::text[])`, [kind, [...new Set(ids)]]);
      return new Map(result.rows.map((row) => [String(row.id), fromRow<T>(row)]));
    },
    async list<T>(kind: RecordKind, filter: ListFilter = {}) {
      const params: unknown[] = [kind];
      const where = ["kind=$1"];
      if (filter.organizationId) { params.push(filter.organizationId); where.push(`organization_id=$${params.length}`); }
      if (filter.organizationPrefix) { params.push(`${filter.organizationPrefix.replace(/[\\%_]/gu, (c) => `\\${c}`)}%`); where.push(`organization_id like $${params.length}`); }
      if (filter.organizationIds) { params.push(filter.organizationIds); where.push(`organization_id = any($${params.length}::text[])`); }
      if (filter.lineOwner) { params.push(JSON.stringify([{ ownerOrganizationId: filter.lineOwner }])); where.push(`data->'lines' @> $${params.length}::jsonb`); }
      if (filter.createdFrom) { params.push(filter.createdFrom); where.push(`created_at >= $${params.length}`); }
      // Both are ISO times in UTC with the same length, so they compare as text.
      if (filter.endsAfter) { params.push(filter.endsAfter); where.push(`data->>'to' > $${params.length}`); }
      if (filter.statuses?.length) { params.push(filter.statuses); where.push(`status = any($${params.length})`); }
      const wanted = filter.limit === "all" ? Infinity : Math.max(1, filter.limit ?? 500);
      // Read in pages, newest first, so a big ask never becomes one huge query
      // and no row is silently left out past a fixed cap.
      const out: Array<StoredRecord<T>> = [];
      let after: { at: unknown; id: string } | null = null;
      while (out.length < wanted) {
        const page = Math.min(PAGE, wanted - out.length);
        const pageParams = [...params];
        const pageWhere = [...where];
        if (after) {
          pageParams.push(after.at, after.id);
          pageWhere.push(`(created_at, id) < ($${pageParams.length - 1}, $${pageParams.length})`);
        }
        pageParams.push(page);
        const result = await getPool().query(
          `select * from orkiva_records where ${pageWhere.join(" and ")} order by created_at desc, id desc limit $${pageParams.length}`,
          pageParams,
        );
        for (const row of result.rows) out.push(fromRow<T>(row));
        if (result.rows.length < page) break;
        const last = result.rows[result.rows.length - 1]!;
        after = { at: last.created_at, id: String(last.id) };
      }
      return out;
    },
    async remove(kind, id) {
      await getPool().query(`delete from orkiva_records where kind=$1 and id=$2`, [kind, id]);
    },
    async removeOlder(kind, before, statuses) {
      // A few thousand at a time, so a long overdue clean-up never holds the table.
      let removed = 0;
      for (;;) {
        const result = await getPool().query(
          `delete from orkiva_records where kind=$1 and id in (select id from orkiva_records where kind=$1 and status = any($2) and updated_at < $3 limit 2000)`,
          [kind, statuses, before],
        );
        removed += result.rowCount ?? 0;
        if ((result.rowCount ?? 0) < 2000) return removed;
      }
    },
  };
}

let records: RecordStore | null = null;

export function recordStore(): RecordStore {
  if (!records) records = databaseConfigured() ? createPostgresRecords() : createMemoryRecords();
  return records;
}

export function setRecordStoreForTests(next: RecordStore | null): void {
  records = next;
}

// ------------------------------------------------------------------ one at a time

const localQueues = new Map<string, Promise<unknown>>();

/**
 * Run `work` while no other request holds the same key: two regulators deciding
 * the same ad, two brands booking the last slot, or a double press on Pay.
 * Inside one server a queue does it; across servers a Postgres advisory lock
 * does.
 */
// A request that holds locks keeps one pool connection for all of them, however many it takes, while its work borrows
// others. At most half of the pool may be kept that way (VIS-03), and a request takes its place and its connection
// before it queues for any key: otherwise it could sit in a key's queue holding nothing, in front of the one request
// that holds the last place and needs that key next, and both would wait for ever.
type PoolClient = { query: (text: string, values?: unknown[]) => Promise<unknown>; release: () => void };
type Chain = { client: PoolClient; holds: number };
const chains = new AsyncLocalStorage<Chain>();
let lockHolders = 0;
const lockSlotWaiters: Array<() => void> = [];
function lockSlots(): number {
  const configured = (getPool() as unknown as { options?: { max?: number } }).options?.max ?? Number(process.env.DB_POOL_MAX ?? "10");
  const max = Number.isFinite(configured) && configured > 0 ? configured : 10;
  return Math.max(1, Math.floor(max / 2));
}
function takeLockSlot(): Promise<void> {
  if (lockHolders < lockSlots()) { lockHolders++; return Promise.resolve(); }
  return new Promise<void>((resolve) => { lockSlotWaiters.push(resolve); });
}
function releaseLockSlot(): void {
  const next = lockSlotWaiters.shift();
  if (next) next(); else lockHolders = Math.max(0, lockHolders - 1);
}

/** Runs `work` when every earlier one in this server with the same key is over. */
async function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = localQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => { release = resolve; });
  const chained = before.then(() => mine);
  localQueues.set(key, chained);
  await before.catch(() => undefined);
  try { return await work(); } finally {
    release();
    if (localQueues.get(key) === chained) localQueues.delete(key);
  }
}

export async function withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  if (!databaseConfigured()) return inTurn(key, work);
  // Inside another lock's work: the same connection takes this key too. Work left running after its lock ended starts anew.
  const outer = chains.getStore();
  if (outer && outer.holds > 0) return holdKey(outer, key, work);
  await takeLockSlot();
  let client: PoolClient;
  try { client = await getPool().connect(); } catch (error) { releaseLockSlot(); throw error; }
  return holdKey({ client, holds: 0 }, key, work);
}

async function holdKey<T>(chain: Chain, key: string, work: () => Promise<T>): Promise<T> {
  chain.holds += 1;
  try {
    return await inTurn(key, async () => {
      await chain.client.query("select pg_advisory_lock(hashtext($1))", [`orkiva:${key}`]);
      try { return await chains.run(chain, work); } finally { await chain.client.query("select pg_advisory_unlock(hashtext($1))", [`orkiva:${key}`]).catch(() => undefined); }
    });
  } finally {
    chain.holds -= 1;
    if (chain.holds === 0) { chain.client.release(); releaseLockSlot(); }
  }
}
