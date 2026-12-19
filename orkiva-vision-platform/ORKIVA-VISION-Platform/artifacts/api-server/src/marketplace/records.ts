import { databaseConfigured, getPool } from "@workspace/db";

/**
 * One small store for the simple marketplace's own records: ad submissions,
 * emergency messages and support questions. Postgres when DATABASE_URL is
 * set, otherwise memory, like the rest of the platform.
 */

export type RecordKind = "submission" | "alert" | "support" | "listing" | "booking" | "invoice" | "payout" | "setting" | "partner" | "study" | "audience" | "partner-order" | "identity-link" | "install" | "link" | "credit_note" | "company_check" | "screen_block" | "refund_request" | "screen_media" | "workflow" | "workflow_run" | "workflow_step" | "guardrail" | "guardrail_log" | "deal_request";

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
  statuses?: string[];
  /** How many, newest first. "all" reads every match in pages, for money, slot counts and sweeps that must not miss old rows. */
  limit?: number | "all";
};

export interface RecordStore {
  put<T>(record: StoredRecord<T>): Promise<void>;
  /** Writes a new record only if none has that id yet. False means one was already there, and it is left as it was. */
  create<T>(record: StoredRecord<T>): Promise<boolean>;
  get<T>(kind: RecordKind, id: string): Promise<StoredRecord<T> | null>;
  list<T>(kind: RecordKind, filter?: ListFilter): Promise<Array<StoredRecord<T>>>;
  /** Takes a record away for good: only for records that are a person's own settings or a capped log, never money or approvals. */
  remove?(kind: RecordKind, id: string): Promise<void>;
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
    async list<T>(kind: RecordKind, filter: ListFilter = {}) {
      return [...rows.values()]
        .filter((row) => row.kind === kind)
        .filter((row) => !filter.organizationId || row.organizationId === filter.organizationId)
        .filter((row) => !filter.organizationPrefix || row.organizationId.startsWith(filter.organizationPrefix))
        .filter((row) => !filter.statuses?.length || filter.statuses.includes(row.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
        .slice(0, filter.limit === "all" ? undefined : filter.limit ?? 500)
        .map((row) => structuredClone(row) as StoredRecord<T>);
    },
    async remove(kind, id) {
      rows.delete(key(kind, id));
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
    async list<T>(kind: RecordKind, filter: ListFilter = {}) {
      const params: unknown[] = [kind];
      const where = ["kind=$1"];
      if (filter.organizationId) { params.push(filter.organizationId); where.push(`organization_id=$${params.length}`); }
      if (filter.organizationPrefix) { params.push(`${filter.organizationPrefix.replace(/[\\%_]/gu, (c) => `\\${c}`)}%`); where.push(`organization_id like $${params.length}`); }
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
 * does. The local queue comes first so waiters don't tie up database connections.
 */
export async function withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = localQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => { release = resolve; });
  const chained = before.then(() => mine);
  localQueues.set(key, chained);
  await before.catch(() => undefined);
  try {
    if (!databaseConfigured()) return await work();
    const client = await getPool().connect();
    try {
      await client.query("select pg_advisory_lock(hashtext($1))", [`orkiva:${key}`]);
      try { return await work(); } finally { await client.query("select pg_advisory_unlock(hashtext($1))", [`orkiva:${key}`]).catch(() => undefined); }
    } finally { client.release(); }
  } finally {
    release();
    if (localQueues.get(key) === chained) localQueues.delete(key);
  }
}
