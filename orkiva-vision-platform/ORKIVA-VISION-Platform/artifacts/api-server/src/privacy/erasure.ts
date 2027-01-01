import { createHash } from "node:crypto";
import { databaseConfigured, getPool } from "@workspace/db";
import { logger } from "../lib/logger";
import { emailCanSend, queueEmail } from "../email/mailer";
import { emails } from "../email/templates";
import { revokeAllSessionsFor } from "../auth/session";
import { approveMemoryDeletion, eraseMemoryAccount, memoryDeletionRequests } from "../auth/accounts";
import { removePayoutAccountsBy } from "../marketplace/payout-account";
import { erasureDays, erasureDueAt } from "./erasure-schedule";

/**
 * Carries out deletion requests (the right to erasure under the UAE, Saudi and Qatari data laws).
 *
 * A request runs when an ORKIVA Super Admin approves it, or by itself when it falls due
 * (erasure-schedule.ts). Running it:
 *  - deletes what only serves the person: sessions, one-time links, preferences, memberships,
 *    queued emails to them, and their messages from the website's contact form;
 *  - deletes the sealed bank account for payouts that the person entered, since it may name them and
 *    can't be searched; their company enters it again before its next payout;
 *  - keeps the identity row, under a pseudonym (erased-…@erased.invalid, "Deleted user"), with no
 *    password, authenticator key or sign-in method, so ads, bookings, invoices and approvals that
 *    point to it keep working without naming the person;
 *  - replaces the person's email address and name inside kept records (invoices, credit notes,
 *    bookings, support tickets, settings, plans and saved workspace state) with the same pseudonym;
 *  - leaves the security record and the add-only records (play record, regulator actions, audit
 *    trail, evidence, install photos, link scans) as they are: they are kept for their stated time
 *    and refer to people by account number, apart from the regulator action log, which keeps the
 *    reviewer's name as part of the approval record;
 *  - writes privacy.deletion.completed to the security record and, where email is on, emails the person once.
 */

export const ERASED_NAME = "Deleted user";

/** The same stand-in every time for one account, so the kept records of one person still belong together. */
export function pseudonymFor(accountId: string): { email: string; name: string } {
  const tag = createHash("sha256").update(`orkiva-erasure:${accountId}`).digest("hex").slice(0, 16);
  return { email: `erased-${tag}@erased.invalid`, name: ERASED_NAME };
}

export type DeletionStatus = "waiting" | "approved" | "completed";
export type DeletionRequest = {
  accountId: string; requestedAt: string; dueAt: string;
  approvedAt: string | null; completedAt: string | null; status: DeletionStatus;
};
export type ErasureOutcome = { accountId: string; completedAt: string; reason: "approved" | "due"; changed: Record<string, number> };

export class ErasureError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}

const statusOf = (approvedAt: string | null, completedAt: string | null): DeletionStatus =>
  completedAt ? "completed" : approvedAt ? "approved" : "waiting";

/** Escapes a value for a PostgreSQL regular expression. */
const regexLiteral = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Matches the whole address only, not the end of a longer one. */
const emailPattern = (email: string) => `(?<![A-Za-z0-9._%+-])${regexLiteral(email)}(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`;

type Client = { query: (sql: string, values?: unknown[]) => Promise<{ rowCount: number | null }> };

/** JSON columns of kept records that may hold a person's email address or name. */
const JSON_COLUMNS: Array<[table: string, column: string]> = [
  ["orkiva_records", "data"],
  ["tenant_state_snapshots", "state"],
  ["ai_plans", "brief"],
  ["ai_plans", "plan"],
];

/**
 * In a record that names the person (their email address or account number appears in it), their
 * email address and name are replaced wherever they appear, inside text too. In any other record
 * only a value that is exactly their name is replaced, so another person's record that merely
 * mentions the same words is left alone.
 */
async function scrubJson(client: Client, table: string, column: string, person: { id: string; email: string; name: string }, pseudonym: { email: string; name: string }): Promise<number> {
  const name = person.name.length >= 3 ? person.name : null;
  const nameInText = name ? `(?<![[:alnum:]_])${regexLiteral(JSON.stringify(name).slice(1, -1))}(?![[:alnum:]_])` : null;
  const linked = await client.query(
    `update ${table} set ${column} = (case when $4::text is null then regexp_replace(${column}::text, $1, $2, 'gi')
        else regexp_replace(regexp_replace(${column}::text, $1, $2, 'gi'), $4, $5, 'gi') end)::jsonb
     where ${column} is not null and (${column}::text ~* $1 or strpos(${column}::text, $3) > 0)`,
    [emailPattern(person.email), pseudonym.email, JSON.stringify(person.id), nameInText, pseudonym.name],
  );
  if (!name) return linked.rowCount ?? 0;
  const named = await client.query(
    `update ${table} set ${column} = replace(${column}::text, $1, $2)::jsonb where ${column} is not null and strpos(${column}::text, $1) > 0`,
    [JSON.stringify(name), JSON.stringify(pseudonym.name)],
  );
  return (linked.rowCount ?? 0) + (named.rowCount ?? 0);
}

async function erasePostgres(accountId: string, reason: "approved" | "due"): Promise<ErasureOutcome | null> {
  const pseudonym = pseudonymFor(accountId);
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const found = await client.query<{ email: string; display_name: string; deletion_requested_at: Date | null; deletion_completed_at: Date | null }>(
      "select email, display_name, deletion_requested_at, deletion_completed_at from identities where id=$1 for update", [accountId]);
    const row = found.rows[0];
    if (!row?.deletion_requested_at || row.deletion_completed_at) { await client.query("rollback"); return null; }
    const email = row.email.toLowerCase();
    const name = row.display_name;
    const changed: Record<string, number> = {};
    const run = async (label: string, sql: string, values: unknown[]) => { changed[label] = (await client.query(sql, values)).rowCount ?? 0; };

    await run("sessions", "delete from sessions where identity_id=$1", [accountId]);
    await run("auth_tokens", "delete from auth_tokens where identity_id=$1 or lower(email)=$2", [accountId, email]);
    await run("user_preferences", "delete from user_preferences where identity_id=$1", [accountId]);
    await run("memberships", "delete from memberships where identity_id=$1", [accountId]);
    await run("email_outbox", "delete from email_outbox where lower(to_email)=$1", [email]);
    await run("contact_requests", "delete from contact_requests where lower(email)=$1", [email]);
    if (name.length >= 3) await run("contact_requests_handled_by", "update contact_requests set handled_by=$2 where handled_by=$1", [name, pseudonym.name]);
    await run("payout_accounts", "delete from orkiva_records where kind='setting' and id like 'payout-account:%' and data->'updatedBy'->>'id'=$1", [accountId]);
    await run("crm_notes", "update crm_notes set author_name=$2 where author_id=$1", [accountId, pseudonym.name]);
    for (const [table, column] of JSON_COLUMNS) changed[`${table}.${column}`] = await scrubJson(client, table, column, { id: accountId, email, name }, pseudonym);
    await run("identities", `update identities set email=$2, display_name=$3, password_hash=null, oidc_subject=null, status='deleted',
        signin_code_required=false, totp_secret=null, totp_enabled_at=null, totp_last_step=null, totp_recovery_hashes='{}',
        totp_pending_secret=null, totp_pending_at=null, marketing_emails=false, marketing_emails_at=now(),
        deletion_completed_at=now(), updated_at=now() where id=$1`, [accountId, pseudonym.email, pseudonym.name]);
    await client.query("commit");
    // The person hears once, at the address they used. That email leaves the outbox a week after it is sent.
    // With email off nothing is queued: it would only keep the address of someone just erased.
    if (emailCanSend()) await queueEmail(emails.deletionCompleted(email));
    return { accountId, completedAt: new Date().toISOString(), reason, changed };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

async function eraseMemory(accountId: string, reason: "approved" | "due"): Promise<ErasureOutcome | null> {
  const before = memoryDeletionRequests().find((a) => a.id === accountId && !a.deletionCompletedAt);
  if (!before || !eraseMemoryAccount(accountId, pseudonymFor(accountId))) return null;
  await removePayoutAccountsBy(accountId);
  if (emailCanSend()) await queueEmail(emails.deletionCompleted(before.email));
  return { accountId, completedAt: new Date().toISOString(), reason, changed: { identities: 1 } };
}

/** Runs one open deletion request. Null when the account has no open request (none, or already done). */
export async function eraseAccount(accountId: string, reason: "approved" | "due"): Promise<ErasureOutcome | null> {
  const outcome = databaseConfigured() ? await erasePostgres(accountId, reason) : await eraseMemory(accountId, reason);
  if (!outcome) return null;
  await revokeAllSessionsFor(accountId).catch(() => undefined);
  const count = Object.values(outcome.changed).reduce((sum, n) => sum + n, 0);
  logger.info({ event: "privacy.deletion.completed", actorId: accountId, reason, count }, "Account deletion carried out");
  return outcome;
}

/** Every deletion request, open ones first, for the Super Admin's list. Only account numbers and dates: no names or emails. */
export async function listDeletionRequests(limit = 200): Promise<DeletionRequest[]> {
  const rows = databaseConfigured()
    ? (await getPool().query<{ id: string; deletion_requested_at: Date; deletion_approved_at: Date | null; deletion_completed_at: Date | null }>(
        `select id, deletion_requested_at, deletion_approved_at, deletion_completed_at from identities
         where deletion_requested_at is not null
         order by (deletion_completed_at is null) desc, deletion_requested_at asc limit $1`, [limit])).rows
        .map((r) => ({ id: r.id, requestedAt: r.deletion_requested_at.toISOString(), approvedAt: r.deletion_approved_at?.toISOString() ?? null, completedAt: r.deletion_completed_at?.toISOString() ?? null }))
    : memoryDeletionRequests().map((a) => ({ id: a.id, requestedAt: a.deletionRequestedAt!, approvedAt: a.deletionApprovedAt ?? null, completedAt: a.deletionCompletedAt ?? null }))
        .sort((x, y) => Number(Boolean(x.completedAt)) - Number(Boolean(y.completedAt)) || x.requestedAt.localeCompare(y.requestedAt)).slice(0, limit);
  return rows.map((r) => ({
    accountId: r.id, requestedAt: r.requestedAt, dueAt: erasureDueAt(r.requestedAt),
    approvedAt: r.approvedAt, completedAt: r.completedAt, status: statusOf(r.approvedAt, r.completedAt),
  }));
}

/** A Super Admin approves a request: it is marked approved and carried out at once. Callers check the role. */
export async function approveDeletionRequest(actor: { sub: string }, accountId: string): Promise<ErasureOutcome> {
  if (!accountId) throw new ErasureError(422, "ACCOUNT_REQUIRED", "Choose the request to run.");
  if (accountId === actor.sub) throw new ErasureError(409, "OWN_ACCOUNT", "Another Super Admin has to run the deletion of your own account.");
  const approved = databaseConfigured()
    ? ((await getPool().query(
        `update identities set deletion_approved_at=coalesce(deletion_approved_at, now()), deletion_approved_by=coalesce(deletion_approved_by, $2)
         where id=$1 and deletion_requested_at is not null and deletion_completed_at is null`, [accountId, actor.sub])).rowCount ?? 0) > 0
    : approveMemoryDeletion(accountId);
  if (!approved) throw new ErasureError(404, "NO_OPEN_REQUEST", "This account has no open deletion request.");
  logger.info({ event: "privacy.deletion.approved", actorId: actor.sub, target: accountId }, "Account deletion approved");
  const outcome = await eraseAccount(accountId, "approved");
  if (!outcome) throw new ErasureError(409, "NO_OPEN_REQUEST", "This deletion request was already carried out.");
  return outcome;
}

/**
 * The scheduled job: runs every approved request, and every request older than erasureDays().
 * One failure doesn't stop the rest; it is logged and tried again on the next run.
 */
export async function runErasureSweep(now = Date.now()): Promise<{ erased: number; failed: number }> {
  const cutoff = now - erasureDays() * 86_400_000;
  const due = databaseConfigured()
    ? (await getPool().query<{ id: string; approved: boolean }>(
        `select id, deletion_approved_at is not null approved from identities
         where deletion_requested_at is not null and deletion_completed_at is null
           and (deletion_approved_at is not null or deletion_requested_at <= to_timestamp($1::double precision/1000))
         order by deletion_requested_at limit 100`, [cutoff])).rows
    : memoryDeletionRequests().filter((a) => !a.deletionCompletedAt && (a.deletionApprovedAt || Date.parse(a.deletionRequestedAt!) <= cutoff))
        .map((a) => ({ id: a.id, approved: Boolean(a.deletionApprovedAt) }));
  let erased = 0;
  let failed = 0;
  for (const { id, approved } of due) {
    try { if (await eraseAccount(id, approved ? "approved" : "due")) erased += 1; } catch (error) {
      failed += 1;
      logger.error({ err: error, event: "privacy.deletion.failed", actorId: id }, "An account deletion could not be carried out; it is tried again on the next run");
    }
  }
  return { erased, failed };
}
