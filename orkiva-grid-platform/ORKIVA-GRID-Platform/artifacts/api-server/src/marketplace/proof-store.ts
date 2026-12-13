import { databaseConfigured, getPool } from "@workspace/db";

/**
 * Two add-only stores: photos that prove a printed poster went up or came
 * down, and counted scans of short links. Postgres when DATABASE_URL is set,
 * otherwise memory, like the rest of the platform. Neither can change or
 * delete a row.
 */

export type ProofPhoto = {
  id: string;
  installId: string;
  step: "up" | "down";
  mime: "image/png" | "image/jpeg" | "image/webp";
  sha256: string;
  size: number;
  bytes: Buffer;
  uploadedAt: string;
  uploadedBy: string;
};

export type LinkScan = { code: string; submissionId: string; screenId: string; visitor: string; scannedAt: string };
export type ScanCount = { code: string; screenId: string; day: string; scans: number; visitors: number };

export interface ProofStore {
  addPhoto(photo: ProofPhoto): Promise<void>;
  getPhoto(id: string): Promise<ProofPhoto | null>;
  photoWithHash(sha256: string): Promise<{ id: string; installId: string } | null>;
  addScan(scan: LinkScan): Promise<void>;
  /** True when this visitor already scanned this code since the given time. */
  scannedSince(code: string, visitor: string, since: string): Promise<boolean>;
  /** Scans of one ad's links, by code and day (UTC). */
  scanCounts(submissionId: string): Promise<ScanCount[]>;
}

function createMemoryProofStore(): ProofStore {
  const photos = new Map<string, ProofPhoto>();
  const scans: LinkScan[] = [];
  return {
    async addPhoto(photo) {
      if ([...photos.values()].some((p) => p.sha256 === photo.sha256)) throw Object.assign(new Error("duplicate photo"), { code: "23505" });
      photos.set(photo.id, { ...photo, bytes: Buffer.from(photo.bytes) });
    },
    async getPhoto(id) {
      const found = photos.get(id);
      return found ? { ...found, bytes: Buffer.from(found.bytes) } : null;
    },
    async photoWithHash(sha256) {
      const found = [...photos.values()].find((p) => p.sha256 === sha256);
      return found ? { id: found.id, installId: found.installId } : null;
    },
    async addScan(scan) { scans.push({ ...scan }); },
    async scannedSince(code, visitor, since) {
      return scans.some((s) => s.code === code && s.visitor === visitor && s.scannedAt >= since);
    },
    async scanCounts(submissionId) {
      const groups = new Map<string, { row: ScanCount; visitors: Set<string> }>();
      for (const scan of scans.filter((s) => s.submissionId === submissionId)) {
        const day = scan.scannedAt.slice(0, 10);
        const key = `${scan.code}|${day}`;
        const group = groups.get(key) ?? { row: { code: scan.code, screenId: scan.screenId, day, scans: 0, visitors: 0 }, visitors: new Set<string>() };
        group.row.scans += 1;
        group.visitors.add(scan.visitor);
        group.row.visitors = group.visitors.size;
        groups.set(key, group);
      }
      return [...groups.values()].map((g) => g.row).sort((a, b) => a.day.localeCompare(b.day) || a.code.localeCompare(b.code));
    },
  };
}

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value));

function createPostgresProofStore(): ProofStore {
  return {
    async addPhoto(p) {
      await getPool().query(
        `insert into orkiva_proof_photos(id,install_id,step,mime,sha256,size,bytes,uploaded_at,uploaded_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [p.id, p.installId, p.step, p.mime, p.sha256, p.size, p.bytes, p.uploadedAt, p.uploadedBy],
      );
    },
    async getPhoto(id) {
      const row = (await getPool().query(`select * from orkiva_proof_photos where id=$1`, [id])).rows[0];
      return row ? {
        id: String(row.id), installId: String(row.install_id), step: row.step, mime: row.mime, sha256: String(row.sha256),
        size: Number(row.size), bytes: row.bytes as Buffer, uploadedAt: iso(row.uploaded_at), uploadedBy: String(row.uploaded_by),
      } : null;
    },
    async photoWithHash(sha256) {
      const row = (await getPool().query(`select id, install_id from orkiva_proof_photos where sha256=$1`, [sha256])).rows[0];
      return row ? { id: String(row.id), installId: String(row.install_id) } : null;
    },
    async addScan(s) {
      await getPool().query(
        `insert into orkiva_link_scans(code,submission_id,screen_id,visitor,scanned_at) values($1,$2,$3,$4,$5)`,
        [s.code, s.submissionId, s.screenId, s.visitor, s.scannedAt],
      );
    },
    async scannedSince(code, visitor, since) {
      const result = await getPool().query(`select 1 from orkiva_link_scans where code=$1 and visitor=$2 and scanned_at >= $3 limit 1`, [code, visitor, since]);
      return Boolean(result.rowCount);
    },
    async scanCounts(submissionId) {
      const result = await getPool().query(
        `select code, screen_id, to_char(scanned_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as scans, count(distinct visitor)::int as visitors
           from orkiva_link_scans where submission_id=$1 group by code, screen_id, day order by day, code`,
        [submissionId],
      );
      return result.rows.map((row) => ({ code: String(row.code), screenId: String(row.screen_id), day: String(row.day), scans: Number(row.scans), visitors: Number(row.visitors) }));
    },
  };
}

let store: ProofStore | null = null;

export function proofStore(): ProofStore {
  if (!store) store = databaseConfigured() ? createPostgresProofStore() : createMemoryProofStore();
  return store;
}

export function setProofStoreForTests(next: ProofStore | null): void {
  store = next;
}
