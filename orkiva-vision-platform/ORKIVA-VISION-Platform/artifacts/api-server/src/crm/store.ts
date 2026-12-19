import { randomUUID } from "node:crypto";
import { databaseConfigured, getPool } from "@workspace/db";

/**
 * The only things customer management keeps of its own: a stage, tags and a
 * notes timeline for each customer (tables crm_profiles and crm_notes,
 * migration 0021). Postgres when DATABASE_URL is set, otherwise memory, like
 * the rest of the platform.
 *
 * Every call takes the list's owner (listOwner): "org-orkiva" for the ORKIVA
 * team, or a screen owner's own organization. Nothing here reads across
 * lists, so one company can never reach another company's notes.
 */

export type CrmProfileRow = { listOwner: string; customerId: string; stage: string | null; tags: string[]; updatedBy: string | null; updatedAt: string };
export type CrmNoteKind = "note" | "stage" | "tags";
export type CrmNoteRow = { id: string; listOwner: string; customerId: string; kind: CrmNoteKind; body: string; authorId: string; authorName: string; createdAt: string };

export interface CrmStore {
  profiles(listOwner: string): Promise<CrmProfileRow[]>;
  profile(listOwner: string, customerId: string): Promise<CrmProfileRow | null>;
  saveProfile(row: Omit<CrmProfileRow, "updatedAt">): Promise<CrmProfileRow>;
  addNote(row: Omit<CrmNoteRow, "id" | "createdAt">): Promise<CrmNoteRow>;
  notes(listOwner: string, customerId: string, limit: number): Promise<CrmNoteRow[]>;
  /** The newest notes across one list, for its dashboard. */
  recentNotes(listOwner: string, limit: number): Promise<CrmNoteRow[]>;
}

function createMemoryCrm(): CrmStore {
  const profiles = new Map<string, CrmProfileRow>();
  const notes: CrmNoteRow[] = [];
  const key = (owner: string, customer: string) => `${owner}\u0000${customer}`;
  return {
    async profiles(listOwner) { return [...profiles.values()].filter((p) => p.listOwner === listOwner).map((p) => structuredClone(p)); },
    async profile(listOwner, customerId) { const found = profiles.get(key(listOwner, customerId)); return found ? structuredClone(found) : null; },
    async saveProfile(row) {
      const saved = { ...row, tags: [...row.tags], updatedAt: new Date().toISOString() };
      profiles.set(key(row.listOwner, row.customerId), saved);
      return structuredClone(saved);
    },
    async addNote(row) {
      const saved: CrmNoteRow = { ...row, id: `crm-${randomUUID()}`, createdAt: new Date().toISOString() };
      notes.push(saved);
      return { ...saved };
    },
    // Newest first: notes are kept in the order they were written.
    async notes(listOwner, customerId, limit) {
      return notes.filter((n) => n.listOwner === listOwner && n.customerId === customerId).reverse().slice(0, limit).map((n) => ({ ...n }));
    },
    async recentNotes(listOwner, limit) {
      return notes.filter((n) => n.listOwner === listOwner).reverse().slice(0, limit).map((n) => ({ ...n }));
    },
  };
}

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value));
const tagsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((t): t is string => typeof t === "string") : []);

function createPostgresCrm(): CrmStore {
  const profileOf = (row: Record<string, unknown>): CrmProfileRow => ({
    listOwner: String(row.owner_organization_id), customerId: String(row.customer_id), stage: row.stage === null ? null : String(row.stage),
    tags: tagsOf(row.tags), updatedBy: row.updated_by === null ? null : String(row.updated_by), updatedAt: iso(row.updated_at),
  });
  const noteOf = (row: Record<string, unknown>): CrmNoteRow => ({
    id: String(row.id), listOwner: String(row.owner_organization_id), customerId: String(row.customer_id), kind: row.kind as CrmNoteKind,
    body: String(row.body), authorId: String(row.author_id), authorName: String(row.author_name), createdAt: iso(row.created_at),
  });
  return {
    async profiles(listOwner) {
      const result = await getPool().query(`select * from crm_profiles where owner_organization_id=$1`, [listOwner]);
      return result.rows.map(profileOf);
    },
    async profile(listOwner, customerId) {
      const result = await getPool().query(`select * from crm_profiles where owner_organization_id=$1 and customer_id=$2`, [listOwner, customerId]);
      return result.rows[0] ? profileOf(result.rows[0]) : null;
    },
    async saveProfile(row) {
      const result = await getPool().query(
        `insert into crm_profiles(owner_organization_id,customer_id,stage,tags,updated_by,updated_at) values($1,$2,$3,$4::jsonb,$5,now())
         on conflict (owner_organization_id,customer_id) do update set stage=excluded.stage, tags=excluded.tags, updated_by=excluded.updated_by, updated_at=now()
         returning *`,
        [row.listOwner, row.customerId, row.stage, JSON.stringify(row.tags), row.updatedBy]);
      return profileOf(result.rows[0]);
    },
    async addNote(row) {
      const result = await getPool().query(
        `insert into crm_notes(id,owner_organization_id,customer_id,kind,body,author_id,author_name) values($1,$2,$3,$4,$5,$6,$7) returning *`,
        [`crm-${randomUUID()}`, row.listOwner, row.customerId, row.kind, row.body, row.authorId, row.authorName]);
      return noteOf(result.rows[0]);
    },
    async notes(listOwner, customerId, limit) {
      const result = await getPool().query(
        `select * from crm_notes where owner_organization_id=$1 and customer_id=$2 order by created_at desc, id desc limit $3`, [listOwner, customerId, limit]);
      return result.rows.map(noteOf);
    },
    async recentNotes(listOwner, limit) {
      const result = await getPool().query(
        `select * from crm_notes where owner_organization_id=$1 order by created_at desc, id desc limit $2`, [listOwner, limit]);
      return result.rows.map(noteOf);
    },
  };
}

let crm: CrmStore | null = null;

export function crmStore(): CrmStore {
  if (!crm) crm = databaseConfigured() ? createPostgresCrm() : createMemoryCrm();
  return crm;
}

/** Tests start each case with an empty memory store (pass null). */
export function setCrmStoreForTests(next: CrmStore | null): void {
  crm = next;
}
