import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { regulatorDisabled, ROLE_DISABLED_MESSAGE } from "../marketplace/approval-authority";
import { databaseConfigured, getPool } from "@workspace/db";
import { logger } from "../lib/logger";
import { isEmailAddress, queueEmail } from "../email/mailer";
import { emails } from "../email/templates";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords";
import { listSecurityEvents } from "../security/events";
import { recordStore } from "../marketplace/records";
import { provisionOidcSuperAdmin } from "../persistence/auth-repository";
import {
  createSession, perspectiveFor, persistSession, rememberIdentity, revokeAllSessionsFor,
  type DemoIdentity, type PerspectiveAssignment, type PortalId, type SessionClaims,
} from "./session";

/**
 * Email and password accounts. A sign-up is held as a one-time link until the
 * person confirms their email *and* re-enters the password they chose; only
 * then is the account created. That stops someone from claiming another
 * person's address in advance. Password resets and invitations are one-time
 * links too, and every link is stored as a SHA-256 only.
 */
export class AccountError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}

export type AccountType = "advertiser" | "agency" | "publisher";
export type Membership = { organizationId: string; organizationName: string; portal: PortalId; role: string; profile?: PerspectiveAssignment["profile"] };
export type Account = {
  id: string; email: string; name: string; passwordHash: string | null;
  status: "active" | "invited" | "suspended"; emailVerifiedAt: string | null;
  memberships: Membership[];
  /** The person chose to confirm every sign-in with an emailed code. */
  signinCodeRequired?: boolean;
  termsVersion?: string | null; termsAcceptedAt?: string | null; deletionRequestedAt?: string | null;
  marketingEmails?: boolean; marketingEmailsAt?: string | null;
};

/** The version of the Terms and Privacy Notice a new account agrees to. Change it when either page changes. */
export const TERMS_VERSION = "2026-12";
type PrivacyPatch = { signinCodeRequired?: boolean; termsVersion?: string; deletionRequested?: boolean; marketingEmails?: boolean };
type Purpose = "signup" | "reset" | "invite" | "signin";
type SignupPayload = { name: string; company: string; accountType: AccountType; passwordHash: string; codeHash?: string; marketingEmails?: boolean };
type TokenRow = { tokenHash: string; purpose: Purpose; email: string; identityId: string | null; payload: SignupPayload | null; failedAttempts: number; expiresAt: number; usedAt: number | null; createdAt: number };

const HOUR = 3_600_000;
const LIFETIME: Record<Purpose, number> = { signup: 24 * HOUR, reset: HOUR, invite: 7 * 24 * HOUR, signin: 10 * 60_000 };
const MAX_LINK_ATTEMPTS = 5;

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
export const normalizeEmail = (email: unknown) => (typeof email === "string" ? email.trim().toLowerCase() : "");

/**
 * An address that a customer's invitation reserved but nobody accepted yet: no password,
 * never signed in, and no place except as a brand, agency or screen owner colleague.
 * Its real owner may still sign up with it, so no customer can lock an address out.
 * Invitations from ORKIVA itself (reviewers and staff) keep the address.
 */
const CUSTOMER_PORTALS = new Set(["advertiser", "agency", "publisher"]);
export function isUnclaimed(account: Account | null): boolean {
  return Boolean(account && !account.passwordHash && account.status === "invited"
    && account.memberships.every((m) => CUSTOMER_PORTALS.has(m.portal) && m.role !== "Organization Owner"));
}

// ------------------------------------------------------------------ storage

interface AccountStore {
  findByEmail(email: string): Promise<Account | null>;
  findById(id: string): Promise<Account | null>;
  create(account: Account, organizationKind: string): Promise<void>;
  update(id: string, patch: { passwordHash?: string; status?: Account["status"]; verified?: boolean }): Promise<void>;
  updatePrivacy(id: string, patch: PrivacyPatch): Promise<void>;
  addToken(row: TokenRow): Promise<void>;
  getToken(hash: string, purpose: Purpose): Promise<TokenRow | null>;
  /** Marks a link used; false when someone else used it first or it expired. */
  useToken(hash: string): Promise<boolean>;
  failToken(hash: string): Promise<number>;
  /** Gives an unused, unexpired link a new payload and expiry (a new sign-in code on the same challenge). False when it can't be used any more. */
  refreshToken(hash: string, payload: SignupPayload, expiresAt: number): Promise<boolean>;
  /** Wrong sign-in codes for one account since a time, counted across every challenge, so a new challenge doesn't start the count again. */
  codeFailuresSince(identityId: string, since: number): Promise<number>;
  dropTokens(email: string, purpose: Purpose): Promise<void>;
  latestSignup(email: string): Promise<TokenRow | null>;
  emailsFor(filter: { organizationId?: string; portals?: PortalId[]; roles?: string[] }): Promise<string[]>;
  /** Each active member with one of these roles, with the organization the role is held in. */
  membersWithRole(roles: string[]): Promise<Array<{ email: string; organizationId: string }>>;
  emailOf(identityId: string): Promise<string | null>;
  membersOf(organizationId: string): Promise<TeamMember[]>;
  /** Active people in one organization, with every role they hold there. For workflows: sign-offs and alerts stay inside the company. */
  peopleOf(organizationId: string): Promise<OrganizationPerson[]>;
  /** Every organization with an account here, for the ORKIVA team's customer list. */
  organizations(): Promise<OrganizationSummary[]>;
}

/**
 * One organization as the accounts know it. kind is what it signed up as
 * (advertiser, agency, publisher, authority, platform); status is the
 * organization's own (pending, active, suspended). createdAt is unknown
 * without a database.
 */
export type OrganizationSummary = { id: string; name: string; kind: string; status: string; createdAt: string | null; people: number; portals: string[] };
const KIND_OF_PORTAL: Record<string, string> = { advertiser: "advertiser", agency: "agency", publisher: "publisher", compliance: "authority", admin: "platform" };

export type OrganizationPerson = { id: string; name: string; email: string; roles: string[]; manager: boolean };
const MANAGER_PROFILES = new Set(["Owner", "Administrator"]);

export type TeamMember = { name: string; email: string; role: string; status: "active" | "invited" };

class MemoryAccounts implements AccountStore {
  accounts = new Map<string, Account>();
  tokens = new Map<string, TokenRow>();
  async findByEmail(email: string) { return [...this.accounts.values()].find((a) => a.email === email) ?? null; }
  async findById(id: string) { return this.accounts.get(id) ?? null; }
  async create(account: Account) {
    const existing = await this.findByEmail(account.email);
    if (existing && isUnclaimed(existing)) this.accounts.delete(existing.id);
    else if (existing) throw new AccountError(409, "ACCOUNT_EXISTS", "An account with this email already exists. Sign in instead.");
    this.accounts.set(account.id, structuredClone(account));
  }
  async update(id: string, patch: { passwordHash?: string; status?: Account["status"]; verified?: boolean }) {
    const account = this.accounts.get(id);
    if (!account) return;
    if (patch.passwordHash) account.passwordHash = patch.passwordHash;
    if (patch.status) account.status = patch.status;
    if (patch.verified && !account.emailVerifiedAt) account.emailVerifiedAt = new Date().toISOString();
  }
  async updatePrivacy(id: string, patch: PrivacyPatch) {
    const account = this.accounts.get(id);
    if (!account) return;
    if (patch.signinCodeRequired !== undefined) account.signinCodeRequired = patch.signinCodeRequired;
    if (patch.termsVersion) { account.termsVersion = patch.termsVersion; account.termsAcceptedAt = new Date().toISOString(); }
    if (patch.deletionRequested) account.deletionRequestedAt ??= new Date().toISOString();
    if (patch.marketingEmails !== undefined) { account.marketingEmails = patch.marketingEmails; account.marketingEmailsAt = new Date().toISOString(); }
  }
  async addToken(row: TokenRow) { this.tokens.set(row.tokenHash, { ...row }); }
  async getToken(hash: string, purpose: Purpose) {
    const row = this.tokens.get(hash);
    return row && row.purpose === purpose && !row.usedAt && row.expiresAt > Date.now() && row.failedAttempts < MAX_LINK_ATTEMPTS ? { ...row } : null;
  }
  async useToken(hash: string) {
    const row = this.tokens.get(hash);
    if (!row || row.usedAt || row.expiresAt <= Date.now()) return false;
    row.usedAt = Date.now();
    return true;
  }
  async failToken(hash: string) {
    const row = this.tokens.get(hash);
    if (!row) return MAX_LINK_ATTEMPTS;
    row.failedAttempts += 1;
    return row.failedAttempts;
  }
  async refreshToken(hash: string, payload: SignupPayload, expiresAt: number) {
    const row = this.tokens.get(hash);
    if (!row || row.usedAt || row.expiresAt <= Date.now() || row.failedAttempts >= MAX_LINK_ATTEMPTS) return false;
    row.payload = { ...payload };
    row.expiresAt = expiresAt;
    return true;
  }
  async codeFailuresSince(identityId: string, since: number) {
    return [...this.tokens.values()].filter((row) => row.purpose === "signin" && row.identityId === identityId && row.createdAt >= since)
      .reduce((sum, row) => sum + row.failedAttempts, 0);
  }
  async dropTokens(email: string, purpose: Purpose) {
    for (const row of this.tokens.values()) if (row.email === email && row.purpose === purpose && !row.usedAt) row.usedAt = Date.now();
  }
  async latestSignup(email: string) {
    return [...this.tokens.values()].filter((row) => row.email === email && row.purpose === "signup" && !row.usedAt && row.expiresAt > Date.now())
      .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
  }
  async emailsFor(filter: { organizationId?: string; portals?: PortalId[]; roles?: string[] }) {
    return [...this.accounts.values()]
      .filter((a) => a.status === "active" && a.memberships.some((m) =>
        (!filter.organizationId || m.organizationId === filter.organizationId)
        && (!filter.portals || filter.portals.includes(m.portal))
        && (!filter.roles || filter.roles.includes(m.role))))
      .map((a) => a.email);
  }
  async membersWithRole(roles: string[]) {
    return [...this.accounts.values()].filter((a) => a.status === "active")
      .flatMap((a) => a.memberships.filter((m) => roles.includes(m.role)).map((m) => ({ email: a.email, organizationId: m.organizationId })));
  }
  async emailOf(identityId: string) { return this.accounts.get(identityId)?.email ?? null; }
  async membersOf(organizationId: string) {
    const seen = new Map<string, TeamMember>();
    for (const a of this.accounts.values()) for (const m of a.memberships)
      if (m.organizationId === organizationId && a.status !== "suspended" && !seen.has(a.email))
        seen.set(a.email, { name: a.name, email: a.email, role: a.memberships.some((x) => x.organizationId === organizationId && x.role === "Organization Owner") ? "Owner" : "Member", status: a.status === "active" ? "active" : "invited" });
    return [...seen.values()];
  }
  async peopleOf(organizationId: string) {
    return [...this.accounts.values()].filter((a) => a.status === "active").flatMap((a): OrganizationPerson[] => {
      const own = a.memberships.filter((m) => m.organizationId === organizationId);
      if (!own.length) return [];
      return [{ id: a.id, name: a.name, email: a.email, roles: [...new Set(own.map((m) => m.role))], manager: own.some((m) => m.role === "Organization Owner" || MANAGER_PROFILES.has(m.profile ?? "")) }];
    });
  }
  async organizations() {
    const found = new Map<string, OrganizationSummary & { members: Set<string> }>();
    for (const a of this.accounts.values()) for (const m of a.memberships) {
      const org = found.get(m.organizationId) ?? { id: m.organizationId, name: m.organizationName, kind: "", status: "active", createdAt: null, people: 0, portals: [], members: new Set<string>() };
      if (!org.portals.includes(m.portal)) org.portals.push(m.portal);
      org.kind ||= KIND_OF_PORTAL[m.portal] ?? "";
      if (a.status !== "suspended") org.members.add(a.id);
      found.set(m.organizationId, org);
    }
    return [...found.values()].map(({ members, ...org }) => ({ ...org, people: members.size }));
  }
}

class PostgresAccounts implements AccountStore {
  private async load(where: string, value: string): Promise<Account | null> {
    const pool = getPool();
    const found = await pool.query<{ id: string; email: string; display_name: string; password_hash: string | null; status: string; email_verified_at: Date | null;
      signin_code_required: boolean | null; terms_version: string | null; terms_accepted_at: Date | null; deletion_requested_at: Date | null;
      marketing_emails: boolean | null; marketing_emails_at: Date | null }>(
      `select id, email, display_name, password_hash, status, email_verified_at, signin_code_required, terms_version, terms_accepted_at, deletion_requested_at,
              marketing_emails, marketing_emails_at
       from identities where ${where} limit 1`, [value]);
    const row = found.rows[0];
    if (!row) return null;
    const memberships = await pool.query<{ organization_id: string; name: string; portal: PortalId; role: string; profile: PerspectiveAssignment["profile"] }>(
      `select m.organization_id, o.name, m.portal, m.role, m.profile from memberships m join organizations o on o.id=m.organization_id
       where m.identity_id=$1 and m.status='active' order by case when m.portal='workspace-admin' then 1 else 0 end, m.created_at`, [row.id]);
    return {
      id: row.id, email: row.email, name: row.display_name, passwordHash: row.password_hash,
      status: row.status === "active" ? "active" : row.status === "invited" ? "invited" : "suspended",
      emailVerifiedAt: row.email_verified_at?.toISOString() ?? null,
      signinCodeRequired: Boolean(row.signin_code_required), termsVersion: row.terms_version,
      termsAcceptedAt: row.terms_accepted_at?.toISOString() ?? null, deletionRequestedAt: row.deletion_requested_at?.toISOString() ?? null,
      marketingEmails: Boolean(row.marketing_emails), marketingEmailsAt: row.marketing_emails_at?.toISOString() ?? null,
      memberships: memberships.rows.map((m) => ({ organizationId: m.organization_id, organizationName: m.name, portal: m.portal, role: m.role, profile: m.profile })),
    };
  }
  findByEmail(email: string) { return this.load("lower(email)=$1", email); }
  findById(id: string) { return this.load("id=$1", id); }
  async create(account: Account, organizationKind: string) {
    const client = await getPool().connect();
    try {
      await client.query("begin");
      const taken = await client.query<{ id: string; unclaimed: boolean }>(
        `select id, (password_hash is null and status='invited'
           and not exists (select 1 from memberships m where m.identity_id=identities.id and m.status='active'
             and (m.portal not in ('advertiser','agency','publisher') or m.role='Organization Owner'))) unclaimed
         from identities where lower(email)=$1 for update`, [account.email]);
      const existing = taken.rows[0];
      if (existing && !existing.unclaimed) throw new AccountError(409, "ACCOUNT_EXISTS", "An account with this email already exists. Sign in instead.");
      if (existing) {
        // Left by an invitation that was never sent or accepted: the real owner of the address takes it over.
        await client.query("delete from memberships where identity_id=$1", [existing.id]);
        await client.query("delete from user_preferences where identity_id=$1", [existing.id]);
        await client.query("delete from identities where id=$1", [existing.id]);
      }
      for (const org of new Map(account.memberships.map((m) => [m.organizationId, m])).values()) {
        await client.query(
          `insert into organizations(id,name,slug,kind,status) values($1,$2,$3,$4,'active') on conflict do nothing`,
          [org.organizationId, org.organizationName, `${org.organizationId.replace(/^org-/, "")}`.slice(0, 60), organizationKind]);
      }
      await client.query(
        `insert into identities(id,email,display_name,status,password_hash,email_verified_at,password_changed_at)
         values($1,$2,$3,$4,$5,$6,case when $5::text is null then null else now() end)`,
        [account.id, account.email, account.name, account.status, account.passwordHash, account.emailVerifiedAt]);
      for (const [index, m] of account.memberships.entries()) {
        await client.query(
          `insert into memberships(organization_id,identity_id,portal,role,profile,status,created_at) values($1,$2,$3,$4,$5,'active',now()+($6::int * interval '1 millisecond'))`,
          [m.organizationId, account.id, m.portal, m.role, m.profile ?? perspectiveFor(m).profile, index]);
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      if ((error as { code?: string }).code === "23505") throw new AccountError(409, "ACCOUNT_EXISTS", "An account with this email already exists. Sign in instead.");
      throw error;
    } finally { client.release(); }
  }
  async update(id: string, patch: { passwordHash?: string; status?: Account["status"]; verified?: boolean }) {
    await getPool().query(
      `update identities set password_hash=coalesce($2,password_hash), password_changed_at=case when $2::text is null then password_changed_at else now() end,
       status=coalesce($3,status), email_verified_at=case when $4 then coalesce(email_verified_at,now()) else email_verified_at end, updated_at=now() where id=$1`,
      [id, patch.passwordHash ?? null, patch.status ?? null, Boolean(patch.verified)]);
  }
  async updatePrivacy(id: string, patch: PrivacyPatch) {
    await getPool().query(
      `update identities set signin_code_required=coalesce($2,signin_code_required),
         terms_version=coalesce($3,terms_version), terms_accepted_at=case when $3::text is null then terms_accepted_at else now() end,
         deletion_requested_at=case when $4 then coalesce(deletion_requested_at,now()) else deletion_requested_at end,
         marketing_emails=coalesce($5,marketing_emails), marketing_emails_at=case when $5::boolean is null then marketing_emails_at else now() end,
         updated_at=now() where id=$1`,
      [id, patch.signinCodeRequired ?? null, patch.termsVersion ?? null, Boolean(patch.deletionRequested), patch.marketingEmails ?? null]);
  }
  async addToken(row: TokenRow) {
    await getPool().query(
      `insert into auth_tokens(token_hash,purpose,email,identity_id,payload,expires_at) values($1,$2,$3,$4,$5,to_timestamp($6::double precision/1000))`,
      [row.tokenHash, row.purpose, row.email, row.identityId, row.payload ? JSON.stringify(row.payload) : null, row.expiresAt]);
  }
  private map(row: { token_hash: string; purpose: Purpose; email: string; identity_id: string | null; payload: SignupPayload | null; failed_attempts: number; expires_at: Date; used_at: Date | null; created_at: Date }): TokenRow {
    return { tokenHash: row.token_hash, purpose: row.purpose, email: row.email, identityId: row.identity_id, payload: row.payload, failedAttempts: row.failed_attempts, expiresAt: row.expires_at.getTime(), usedAt: row.used_at?.getTime() ?? null, createdAt: row.created_at.getTime() };
  }
  async getToken(hash: string, purpose: Purpose) {
    const result = await getPool().query(
      `select * from auth_tokens where token_hash=$1 and purpose=$2 and used_at is null and expires_at>now() and failed_attempts<$3`, [hash, purpose, MAX_LINK_ATTEMPTS]);
    return result.rows[0] ? this.map(result.rows[0]) : null;
  }
  async useToken(hash: string) {
    const result = await getPool().query("update auth_tokens set used_at=now() where token_hash=$1 and used_at is null and expires_at>now()", [hash]);
    return result.rowCount === 1;
  }
  async failToken(hash: string) {
    const result = await getPool().query<{ failed_attempts: number }>("update auth_tokens set failed_attempts=failed_attempts+1 where token_hash=$1 returning failed_attempts", [hash]);
    return result.rows[0]?.failed_attempts ?? MAX_LINK_ATTEMPTS;
  }
  async refreshToken(hash: string, payload: SignupPayload, expiresAt: number) {
    const result = await getPool().query(
      `update auth_tokens set payload=$2, expires_at=to_timestamp($3::double precision/1000)
       where token_hash=$1 and used_at is null and expires_at>now() and failed_attempts<$4`,
      [hash, JSON.stringify(payload), expiresAt, MAX_LINK_ATTEMPTS]);
    return result.rowCount === 1;
  }
  async codeFailuresSince(identityId: string, since: number) {
    const result = await getPool().query<{ failures: number }>(
      `select coalesce(sum(failed_attempts),0)::int failures from auth_tokens
       where identity_id=$1 and purpose='signin' and created_at>=to_timestamp($2::double precision/1000)`, [identityId, since]);
    return result.rows[0]?.failures ?? 0;
  }
  async dropTokens(email: string, purpose: Purpose) {
    await getPool().query("update auth_tokens set used_at=now() where lower(email)=$1 and purpose=$2 and used_at is null", [email, purpose]);
  }
  async latestSignup(email: string) {
    const result = await getPool().query(
      `select * from auth_tokens where lower(email)=$1 and purpose='signup' and used_at is null and expires_at>now() order by created_at desc limit 1`, [email]);
    return result.rows[0] ? this.map(result.rows[0]) : null;
  }
  async emailsFor(filter: { organizationId?: string; portals?: PortalId[]; roles?: string[] }) {
    const result = await getPool().query<{ email: string }>(
      `select distinct i.email from identities i join memberships m on m.identity_id=i.id
       where i.status='active' and m.status='active' and ($1::text is null or m.organization_id=$1)
         and ($2::text[] is null or m.portal=any($2)) and ($3::text[] is null or m.role=any($3))`,
      [filter.organizationId ?? null, filter.portals ?? null, filter.roles ?? null]);
    return result.rows.map((row) => row.email);
  }
  async membersWithRole(roles: string[]) {
    const result = await getPool().query<{ email: string; organization_id: string }>(
      `select distinct i.email, m.organization_id from identities i join memberships m on m.identity_id=i.id
       where i.status='active' and m.status='active' and m.role=any($1)`, [roles]);
    return result.rows.map((row) => ({ email: row.email, organizationId: row.organization_id }));
  }
  async emailOf(identityId: string) {
    const result = await getPool().query<{ email: string }>("select email from identities where id=$1 and status='active'", [identityId]);
    return result.rows[0]?.email ?? null;
  }
  async membersOf(organizationId: string) {
    const result = await getPool().query<{ name: string; email: string; owner: boolean; status: string }>(
      `select i.display_name name, i.email, bool_or(m.role='Organization Owner') owner, i.status
       from memberships m join identities i on i.id=m.identity_id
       where m.organization_id=$1 and m.status='active' and i.status<>'suspended'
       group by i.id order by min(m.created_at)`, [organizationId]);
    return result.rows.map((r): TeamMember => ({ name: r.name, email: r.email, role: r.owner ? "Owner" : "Member", status: r.status === "active" ? "active" : "invited" }));
  }
  async peopleOf(organizationId: string) {
    const result = await getPool().query<{ id: string; name: string; email: string; roles: string[]; manager: boolean }>(
      `select i.id, i.display_name name, i.email, array_agg(distinct m.role) roles,
              bool_or(m.role='Organization Owner' or m.profile in ('Owner','Administrator')) manager
       from memberships m join identities i on i.id=m.identity_id
       where m.organization_id=$1 and m.status='active' and i.status='active'
       group by i.id order by min(m.created_at)`, [organizationId]);
    return result.rows.map((r): OrganizationPerson => ({ id: r.id, name: r.name, email: r.email, roles: r.roles ?? [], manager: Boolean(r.manager) }));
  }
  async organizations() {
    const result = await getPool().query<{ id: string; name: string; kind: string; status: string; created_at: Date; people: number; portals: string[] | null }>(
      `select o.id, o.name, o.kind, o.status::text status, o.created_at,
              count(distinct m.identity_id) filter (where m.status='active')::int people,
              array_agg(distinct m.portal) filter (where m.status='active') portals
       from organizations o left join memberships m on m.organization_id=o.id
       group by o.id order by o.created_at desc`);
    return result.rows.map((r): OrganizationSummary => ({ id: r.id, name: r.name, kind: r.kind, status: r.status, createdAt: r.created_at?.toISOString() ?? null, people: r.people ?? 0, portals: r.portals ?? [] }));
  }
}

let memoryStore: MemoryAccounts | null = null;
let postgresStore: PostgresAccounts | null = null;
function store(): AccountStore {
  if (databaseConfigured()) return (postgresStore ??= new PostgresAccounts());
  return (memoryStore ??= new MemoryAccounts());
}

export function resetAccountsForTests(): void {
  memoryStore = new MemoryAccounts();
}

// ------------------------------------------------------------------ sessions

function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "OR";
}

function identityFor(account: Account): DemoIdentity {
  const perspectives = account.memberships.map((m) => perspectiveFor(m));
  const first = perspectives[0];
  if (!first) throw new AccountError(403, "NO_ACCESS", "This account has no workspace yet. Contact ORKIVA support.");
  return {
    sub: account.id, email: account.email, password: "", name: account.name, initials: initialsOf(account.name),
    role: first.role, portal: first.portal, organizationId: first.organizationId, organizationName: first.organizationName,
    homePath: first.homePath, perspectives,
  };
}

export async function issueSessionFor(account: Account): Promise<{ token: string; session: SessionClaims }> {
  const identity = identityFor(account);
  rememberIdentity(identity);
  const issued = createSession(identity);
  // While ORKIVA does the reviewing itself, a government reviewer can't sign in.
  if (await regulatorDisabled(issued.session)) throw new AccountError(403, "ROLE_DISABLED", ROLE_DISABLED_MESSAGE);
  await persistSession(issued.session);
  return issued;
}

// ------------------------------------------------------------------ sign-up

const ACCOUNT_TYPES: Record<AccountType, { portal: PortalId; role: string; kind: string }> = {
  advertiser: { portal: "advertiser", role: "Advertiser — Brand", kind: "advertiser" },
  agency: { portal: "agency", role: "Agency Administrator", kind: "agency" },
  publisher: { portal: "publisher", role: "Publisher Administrator", kind: "publisher" },
};

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export async function startSignup(input: Record<string, unknown>): Promise<void> {
  const name = text(input.name, 80);
  const email = normalizeEmail(input.email);
  const company = text(input.company, 120);
  const accountType = input.accountType as AccountType;
  const password = typeof input.password === "string" ? input.password : "";
  if (name.length < 2) throw new AccountError(422, "NAME_REQUIRED", "Enter your full name.");
  if (!isEmailAddress(email)) throw new AccountError(422, "EMAIL_INVALID", "Enter a valid email address.");
  if (company.length < 2) throw new AccountError(422, "COMPANY_REQUIRED", "Enter your company or network name.");
  if (!ACCOUNT_TYPES[accountType]) throw new AccountError(422, "ACCOUNT_TYPE_INVALID", "Choose brand, agency or screen owner.");
  if (input.acceptTerms !== true) throw new AccountError(422, "TERMS_REQUIRED", "Tick the box to agree to the terms and the privacy notice.");
  const marketingEmails = input.marketingEmails === true;
  const problem = passwordProblem(password, email, name);
  if (problem) throw new AccountError(422, "PASSWORD_WEAK", problem);
  // Hash before looking the email up, so both answers take the same time.
  const passwordHash = await hashPassword(password);
  const existing = await store().findByEmail(email);
  if (existing && !isUnclaimed(existing)) {
    await queueEmail(emails.alreadyRegistered(email));
    return;
  }
  const token = newToken();
  await store().addToken({
    tokenHash: tokenHash(token), purpose: "signup", email, identityId: null,
    payload: { name, company, accountType, passwordHash, marketingEmails }, failedAttempts: 0,
    expiresAt: Date.now() + LIFETIME.signup, usedAt: null, createdAt: Date.now(),
  });
  await queueEmail(emails.verify(email, name, token));
  logger.info({ event: "auth.signup.started", accountType }, "Sign-up waiting for email confirmation");
}

/** Sends a fresh confirmation link for the newest unfinished sign-up, if there is one. */
export async function resendSignup(emailInput: unknown): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!isEmailAddress(email)) return;
  const existing = await store().findByEmail(email);
  if (existing && !isUnclaimed(existing)) return;
  const latest = await store().latestSignup(email);
  if (!latest?.payload) return;
  const token = newToken();
  await store().addToken({ ...latest, tokenHash: tokenHash(token), failedAttempts: 0, expiresAt: Date.now() + LIFETIME.signup, usedAt: null, createdAt: Date.now() });
  await queueEmail(emails.verify(email, latest.payload.name, token));
}

async function wrongPassword(hash: string): Promise<never> {
  const failures = await store().failToken(hash);
  if (failures >= MAX_LINK_ATTEMPTS) throw new AccountError(410, "LINK_EXPIRED", "This link has stopped working after too many wrong passwords. Sign up again to get a new one.");
  throw new AccountError(401, "PASSWORD_MISMATCH", "That isn't the password you chose when you signed up. If you signed up more than once, use the link from your newest email.");
}

export async function finishSignup(input: Record<string, unknown>): Promise<{ token: string; session: SessionClaims }> {
  const raw = typeof input.token === "string" ? input.token.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const hash = tokenHash(raw);
  const row = raw ? await store().getToken(hash, "signup") : null;
  if (!row?.payload) throw new AccountError(410, "LINK_EXPIRED", "This confirmation link has expired or was already used. Sign in, or sign up again for a new link.");
  if (!(await verifyPassword(password, row.payload.passwordHash))) return wrongPassword(hash);
  if (!(await store().useToken(hash))) throw new AccountError(410, "LINK_EXPIRED", "This confirmation link was already used. Sign in instead.");
  const type = ACCOUNT_TYPES[row.payload.accountType];
  const organizationId = `org-${randomUUID()}`;
  const memberships: Membership[] = [
    { organizationId, organizationName: row.payload.company, portal: type.portal, role: type.role, profile: "Administrator" },
    { organizationId, organizationName: row.payload.company, portal: "workspace-admin", role: "Organization Owner", profile: "Owner" },
  ];
  const account: Account = {
    id: `usr-${randomUUID()}`, email: row.email, name: row.payload.name, passwordHash: row.payload.passwordHash,
    status: "active", emailVerifiedAt: new Date().toISOString(), memberships,
  };
  await store().create(account, type.kind);
  const marketingEmails = row.payload.marketingEmails === true;
  await store().updatePrivacy(account.id, { termsVersion: TERMS_VERSION, marketingEmails });
  logger.info({ event: "privacy.consent.recorded", actorId: account.id, kind: "terms", target: TERMS_VERSION }, "Terms and privacy notice accepted");
  logger.info({ event: "privacy.consent.recorded", actorId: account.id, kind: "marketing", enabled: marketingEmails }, "Email offers choice recorded");
  await store().dropTokens(row.email, "signup");
  await queueEmail(emails.welcome(account.email, account.name, row.payload.accountType));
  logger.info({ event: "auth.signup.completed", actorId: account.id, organizationId }, "Account created after email confirmation");
  return issueSessionFor(account);
}

// ------------------------------------------------------------------ sign-in

export type SignInResult =
  | { ok: true; issued: { token: string; session: SessionClaims } }
  | { ok: false; code: "INVALID_CREDENTIALS" | "EMAIL_NOT_VERIFIED" | "ACCOUNT_SUSPENDED" }
  | { ok: false; code: "CODE_REQUIRED"; challenge: string };

/** What finishing a password link gives: a session, or, where sign-in codes apply, the code step first. */
export type CodeChallenge = { code: "CODE_REQUIRED"; challenge: string };

/** The ORKIVA team and government reviewers confirm each sign-in with a code sent to their email. */
const STAFF_ROLES = new Set(["Super Admin", "Regulator", "Internal ORKIVA Admin", "ORKIVA Platform Administrator", "ORKIVA Admin"]);

/** An ORKIVA team, Super Admin or government reviewer account. */
export function isStaffAccount(account: Pick<Account, "memberships">): boolean {
  return account.memberships.some((m) => STAFF_ROLES.has(m.role) || m.organizationId === "org-orkiva" || m.portal === "admin" || m.portal === "compliance");
}

/** ORKIVA's own sign-in rule for every account, kept as a stored setting the team can change. */
export type SignInPolicy = { everyone: boolean; updatedAt: string | null; updatedBy: string | null };
const POLICY_ID = "signin-policy";

export async function signInPolicy(): Promise<SignInPolicy> {
  const found = await recordStore().get<{ everyone?: boolean; updatedBy?: string }>("setting", POLICY_ID);
  return { everyone: found?.data.everyone === true, updatedAt: found?.updatedAt ?? null, updatedBy: found?.data.updatedBy ?? null };
}

/** Turns sign-in codes for every account on or off. Callers check that the person is an ORKIVA Super Admin first. */
export async function setSignInPolicy(actor: Pick<SessionClaims, "sub" | "name">, everyone: boolean): Promise<SignInPolicy> {
  const existing = await recordStore().get<{ everyone?: boolean }>("setting", POLICY_ID);
  const at = new Date().toISOString();
  await recordStore().put({
    kind: "setting", id: POLICY_ID, organizationId: "org-orkiva", status: "active",
    data: { everyone, updatedBy: actor.name }, createdAt: existing?.createdAt ?? at, updatedAt: at,
  });
  logger.info({ event: "security.signin_policy.changed", actorId: actor.sub, organizationId: "org-orkiva", enabled: everyone, target: "everyone" }, "Sign-in code rule for every account changed");
  return signInPolicy();
}

/**
 * Whether a sign-in to this account must be confirmed with an emailed code: the person chose it,
 * ORKIVA asks it of every account (policy.everyone), or the account is staff or a reviewer.
 */
export function needsSignInCode(account: Pick<Account, "memberships"> & { signinCodeRequired?: boolean }, policy?: Pick<SignInPolicy, "everyone">): boolean {
  if (account.signinCodeRequired) return true;
  if (policy?.everyone) return true;
  if (process.env["ORKIVA_STAFF_SIGNIN_CODE"] === "off" && process.env["NODE_ENV"] !== "production") return false;
  return isStaffAccount(account);
}
const CODE_LIFETIME = 10 * 60_000;
/** Wrong codes allowed for one account in CODE_LOCK_WINDOW, across all its challenges, before codes stop working for a while. */
const MAX_ACCOUNT_CODE_FAILURES = 10;
const CODE_LOCK_WINDOW = 30 * 60_000;
const CODE_LOCKED_MESSAGE = "Too many wrong codes for this account. Wait 30 minutes, then sign in again.";

async function codesLocked(account: Account): Promise<boolean> {
  return (await store().codeFailuresSince(account.id, Date.now() - CODE_LOCK_WINDOW)) >= MAX_ACCOUNT_CODE_FAILURES;
}

export async function signInWithPassword(emailInput: unknown, password: string): Promise<SignInResult> {
  const email = normalizeEmail(emailInput);
  const account = isEmailAddress(email) ? await store().findByEmail(email) : null;
  const valid = await verifyPassword(password, account?.passwordHash ?? null);
  if (account && valid) {
    if (account.status === "suspended") return { ok: false, code: "ACCOUNT_SUSPENDED" };
    if (account.status === "invited") await store().update(account.id, { status: "active", verified: true });
    if (needsSignInCode(account, await signInPolicy())) return { ok: false, code: "CODE_REQUIRED", challenge: await startSignInChallenge(account) };
    return { ok: true, issued: await issueSessionFor({ ...account, status: "active" }) };
  }
  // An invitation nobody accepted yet answers like any wrong password, so sign-in can't be used to find invited addresses.
  if (!account && isEmailAddress(email)) {
    const pending = await store().latestSignup(email);
    if (pending?.payload && (await verifyPassword(password, pending.payload.passwordHash))) return { ok: false, code: "EMAIL_NOT_VERIFIED" };
  }
  return { ok: false, code: "INVALID_CREDENTIALS" };
}

function newSignInCode(account: Account, challenge: string): { code: string; payload: SignupPayload } {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  return { code, payload: { name: account.name, company: "", accountType: "advertiser", passwordHash: "", codeHash: tokenHash(`${challenge}:${code}`) } };
}

/**
 * Emails a one-time sign-in code and answers with the challenge the code belongs to. Used after a
 * password, a password link, Microsoft sign-in and UAE PASS: every way in ends here where codes apply.
 */
export async function startSignInChallenge(account: Account): Promise<string> {
  if (account.status === "suspended") throw new AccountError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact ORKIVA support.");
  if (await codesLocked(account)) throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
  const challenge = newToken();
  const { code, payload } = newSignInCode(account, challenge);
  await store().dropTokens(account.email, "signin");
  await store().addToken({
    tokenHash: tokenHash(challenge), purpose: "signin", email: account.email, identityId: account.id,
    payload, failedAttempts: 0, expiresAt: Date.now() + CODE_LIFETIME, usedAt: null, createdAt: Date.now(),
  });
  await queueEmail(emails.signInCode(account.email, code));
  logger.info({ event: "auth.signin_code.sent", actorId: account.id }, "Sign-in code sent");
  return challenge;
}

/** Sends a new code for the same challenge, for when the first email didn't arrive. Wrong tries so far still count. */
export async function resendSignInCode(input: Record<string, unknown>): Promise<void> {
  const challenge = typeof input.challenge === "string" ? input.challenge.trim() : "";
  const hash = tokenHash(challenge);
  const row = challenge ? await store().getToken(hash, "signin") : null;
  const account = row?.identityId ? await store().findById(row.identityId) : null;
  if (!row || !account || account.status === "suspended")
    throw new AccountError(410, "CODE_EXPIRED", "This code has expired. Sign in again to get a new one.");
  if (await codesLocked(account)) throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
  const { code, payload } = newSignInCode(account, challenge);
  if (!(await store().refreshToken(hash, payload, Date.now() + CODE_LIFETIME)))
    throw new AccountError(410, "CODE_EXPIRED", "This code has expired. Sign in again to get a new one.");
  await queueEmail(emails.signInCode(account.email, code));
  logger.info({ event: "auth.signin_code.resent", actorId: account.id }, "Sign-in code sent again");
}

/** Second step of a sign-in: the 6-digit code from the email. */
export async function finishCodeSignIn(input: Record<string, unknown>): Promise<{ token: string; session: SessionClaims }> {
  const challenge = typeof input.challenge === "string" ? input.challenge.trim() : "";
  const code = typeof input.code === "string" ? input.code.replace(/\s/g, "") : "";
  const hash = tokenHash(challenge);
  const row = challenge ? await store().getToken(hash, "signin") : null;
  const account = row?.identityId ? await store().findById(row.identityId) : null;
  if (!row?.payload?.codeHash || !account || account.status === "suspended")
    throw new AccountError(410, "CODE_EXPIRED", "This code has expired. Sign in again to get a new one.");
  if (await codesLocked(account)) throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
  const expected = Buffer.from(row.payload.codeHash, "hex");
  const given = Buffer.from(tokenHash(`${challenge}:${code}`), "hex");
  if (!/^\d{6}$/.test(code) || !timingSafeEqual(expected, given)) {
    const failures = await store().failToken(hash);
    logger.warn({ event: "auth.signin_code.wrong", actorId: account.id, attempt: failures }, "Wrong sign-in code");
    if (await codesLocked(account)) {
      logger.warn({ event: "security.signin_code.locked", actorId: account.id }, "Sign-in codes paused after too many wrong tries");
      throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
    }
    if (failures >= MAX_LINK_ATTEMPTS) throw new AccountError(410, "CODE_EXPIRED", "Too many wrong codes. Sign in again to get a new one.");
    throw new AccountError(401, "CODE_WRONG", "That code isn't right. Check the newest email from ORKIVA.");
  }
  if (!(await store().useToken(hash))) throw new AccountError(410, "CODE_EXPIRED", "This code was already used. Sign in again.");
  logger.info({ event: "auth.signin_code.accepted", actorId: account.id }, "Sign-in code accepted");
  return issueSessionFor(account);
}

// ------------------------------------------------------------------ privacy and security choices

async function confirmPassword(sub: string, password: unknown): Promise<Account> {
  const account = await store().findById(sub);
  if (!account || account.status !== "active") throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't change these settings. Sign in again.");
  if (typeof password !== "string" || !(await verifyPassword(password, account.passwordHash)))
    throw new AccountError(401, "PASSWORD_WRONG", "That isn't your current password.");
  return account;
}

export async function privacySettings(sub: string) {
  const account = await store().findById(sub);
  if (!account) return null;
  const policy = await signInPolicy();
  return {
    signinCode: needsSignInCode(account, policy), signinCodeChosen: Boolean(account.signinCodeRequired),
    // True when the person can't turn codes off: their role needs them, or ORKIVA asks them of everyone.
    signinCodeRequiredByRole: needsSignInCode({ memberships: account.memberships }, policy),
    signinCodeRequiredByPolicy: policy.everyone,
    termsVersion: account.termsVersion ?? null, termsAcceptedAt: account.termsAcceptedAt ?? null,
    deletionRequestedAt: account.deletionRequestedAt ?? null, currentTermsVersion: TERMS_VERSION,
    marketingEmails: Boolean(account.marketingEmails), marketingEmailsAt: account.marketingEmailsAt ?? null,
  };
}

/** Records that the person agreed to the current terms and privacy notice (after we change them). */
export async function acceptCurrentTerms(sub: string): Promise<void> {
  const account = await store().findById(sub);
  if (!account) throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't be found. Sign in again.");
  await store().updatePrivacy(sub, { termsVersion: TERMS_VERSION });
  logger.info({ event: "privacy.consent.recorded", actorId: sub, kind: "terms", target: TERMS_VERSION }, "Terms and privacy notice accepted");
}

/** News and offers by email: only with the person's yes, and they can take it back at any time. */
export async function setMarketingEmails(sub: string, enabled: boolean): Promise<void> {
  const account = await store().findById(sub);
  if (!account) throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't be found. Sign in again.");
  await store().updatePrivacy(sub, { marketingEmails: enabled });
  logger.info({ event: "privacy.consent.recorded", actorId: sub, kind: "marketing", enabled }, "Email offers choice changed");
}

/** Turns the emailed sign-in code on or off for one person. Staff always keep it. */
export async function setSignInCode(sub: string, enabled: boolean, password: unknown): Promise<void> {
  const account = await confirmPassword(sub, password);
  if (!enabled && needsSignInCode({ memberships: account.memberships }))
    throw new AccountError(409, "CODE_REQUIRED_BY_ROLE", "Your role always confirms sign-ins with a code, so it can't be turned off.");
  if (!enabled && (await signInPolicy()).everyone)
    throw new AccountError(409, "CODE_REQUIRED_BY_POLICY", "ORKIVA asks every account to confirm sign-ins with a code, so it can't be turned off.");
  await store().updatePrivacy(sub, { signinCodeRequired: enabled });
  await queueEmail(emails.securityChanged(account.email, enabled
    ? "Sign-in codes are now on. Each time you sign in, we'll email you a code to finish."
    : "Sign-in codes are now off. You'll sign in with your password only."));
  logger.info({ event: "security.signin_code.changed", actorId: sub, enabled }, "Sign-in code setting changed");
}

/** Everything ORKIVA keeps about a person's account, as one file (the UAE PDPL right of access and portability). */
export async function exportAccountData(sub: string) {
  const account = await store().findById(sub);
  if (!account) throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't be found. Sign in again.");
  const events = await listSecurityEvents({ actorId: sub, limit: 500 });
  return {
    exportedAt: new Date().toISOString(),
    about: "Your ORKIVA VISION account data. Campaigns, screens and invoices belong to your organization and can be downloaded from those pages.",
    account: {
      id: account.id, name: account.name, email: account.email, status: account.status, emailVerifiedAt: account.emailVerifiedAt,
      signinCode: needsSignInCode(account, await signInPolicy()), termsVersion: account.termsVersion ?? null, termsAcceptedAt: account.termsAcceptedAt ?? null,
      deletionRequestedAt: account.deletionRequestedAt ?? null,
      marketingEmails: Boolean(account.marketingEmails), marketingEmailsAt: account.marketingEmailsAt ?? null,
    },
    memberships: account.memberships.map((m) => ({ organization: m.organizationName, portal: m.portal, role: m.role })),
    securityRecord: events.map((e) => ({ at: e.at, event: e.event, detail: e.detail })),
  };
}

/** The UAE PDPL right to erasure: records the request, signs the person out everywhere, and tells them and the ORKIVA team. */
export async function requestAccountDeletion(sub: string, password: unknown): Promise<{ requestedAt: string }> {
  const account = await confirmPassword(sub, password);
  await store().updatePrivacy(sub, { deletionRequested: true });
  await revokeAllSessionsFor(sub);
  await queueEmail(emails.deletionRequested(account.email));
  for (const email of await store().emailsFor({ roles: ["Super Admin"] })) await queueEmail(emails.deletionWaiting(email, account.id));
  logger.info({ event: "privacy.deletion.requested", actorId: sub }, "Account deletion requested");
  return { requestedAt: (await store().findById(sub))?.deletionRequestedAt ?? new Date().toISOString() };
}

// ------------------------------------------------------------------ password reset and invitations

export async function startPasswordReset(emailInput: unknown): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!isEmailAddress(email)) return;
  const account = await store().findByEmail(email);
  if (!account || account.status === "suspended" || account.memberships.length === 0) return;
  await store().dropTokens(email, "reset");
  const token = newToken();
  await store().addToken({ tokenHash: tokenHash(token), purpose: "reset", email, identityId: account.id, payload: null, failedAttempts: 0, expiresAt: Date.now() + LIFETIME.reset, usedAt: null, createdAt: Date.now() });
  await queueEmail(emails.reset(email, token));
}

/**
 * Sets a new password from a reset or invitation link and ends the person's other sessions. Then signs
 * them in, or, where sign-in codes apply (staff, reviewers, their own choice or ORKIVA's rule), emails a
 * code and answers with its challenge: a link alone never opens such an account.
 */
export async function finishPasswordLink(input: Record<string, unknown>, purpose: "reset" | "invite"): Promise<{ token: string; session: SessionClaims } | CodeChallenge> {
  const raw = typeof input.token === "string" ? input.token.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const hash = tokenHash(raw);
  const row = raw ? await store().getToken(hash, purpose) : null;
  const account = row?.identityId ? await store().findById(row.identityId) : null;
  if (!row || !account || account.status === "suspended" || account.memberships.length === 0)
    throw new AccountError(410, "LINK_EXPIRED", purpose === "invite" ? "This invitation has expired or was already used. Ask for a new one." : "This reset link has expired or was already used. Ask for a new one.");
  const problem = passwordProblem(password, account.email, account.name);
  if (problem) throw new AccountError(422, "PASSWORD_WEAK", problem);
  if (purpose === "invite" && input.acceptTerms !== true)
    throw new AccountError(422, "TERMS_REQUIRED", "Tick the box to agree to the terms and the privacy notice.");
  if (!(await store().useToken(hash))) throw new AccountError(410, "LINK_EXPIRED", "This link was already used. Ask for a new one.");
  const hadPassword = Boolean(account.passwordHash);
  await store().update(account.id, { passwordHash: await hashPassword(password), status: "active", verified: true });
  await store().dropTokens(account.email, purpose);
  if (purpose === "invite") {
    await store().updatePrivacy(account.id, { termsVersion: TERMS_VERSION });
    logger.info({ event: "privacy.consent.recorded", actorId: account.id, kind: "terms", target: TERMS_VERSION }, "Terms and privacy notice accepted");
  }
  await revokeAllSessionsFor(account.id);
  if (hadPassword) await queueEmail(emails.passwordChanged(account.email));
  logger.info({ event: `auth.${purpose}.completed`, actorId: account.id }, "Password set from a one-time link");
  const fresh = (await store().findById(account.id)) ?? { ...account, status: "active" as const };
  if (needsSignInCode(fresh, await signInPolicy())) return { code: "CODE_REQUIRED", challenge: await startSignInChallenge(fresh) };
  return issueSessionFor(fresh);
}

// ------------------------------------------------------------------ suspending an account

/**
 * Suspends an account or takes the suspension back. Only for an ORKIVA Super Admin (the route checks).
 * Suspending ends every session at once and cancels its open sign-in codes and password links; the
 * person can't sign in again, by password, link, code, Microsoft or UAE PASS, until it is lifted.
 */
export async function setAccountSuspended(actor: Pick<SessionClaims, "sub">, input: Record<string, unknown>, suspended: boolean): Promise<{ id: string; email: string; status: Account["status"] }> {
  const id = typeof input.accountId === "string" ? input.accountId.trim() : "";
  const email = normalizeEmail(input.email);
  const account = id ? await store().findById(id) : isEmailAddress(email) ? await store().findByEmail(email) : null;
  if (!account) throw new AccountError(404, "ACCOUNT_NOT_FOUND", "No account has this email address.");
  if (account.id === actor.sub) throw new AccountError(409, "OWN_ACCOUNT", "You can't suspend your own account.");
  if (suspended) {
    if (account.status !== "suspended") {
      await store().update(account.id, { status: "suspended" });
      await revokeAllSessionsFor(account.id);
      for (const purpose of ["signin", "reset", "invite"] as const) await store().dropTokens(account.email, purpose);
      logger.info({ event: "account.suspended", actorId: actor.sub, target: account.id }, "Account suspended and signed out everywhere");
    }
    return { id: account.id, email: account.email, status: "suspended" };
  }
  const status: Account["status"] = account.passwordHash ? "active" : "invited";
  if (account.status === "suspended") {
    await store().update(account.id, { status });
    logger.info({ event: "account.reactivated", actorId: actor.sub, target: account.id }, "Account suspension lifted");
  }
  return { id: account.id, email: account.email, status: account.status === "suspended" ? status : account.status };
}

// ------------------------------------------------------------------ Microsoft (OIDC) sign-in

/**
 * The ORKIVA Super Admin account for a person Microsoft (or the organization's own sign-in server)
 * vouched for. It is created the first time; afterwards its status is left alone, so a suspended
 * account stays suspended.
 */
export async function provisionOidcAccount(input: { sub: string; email: string; name: string }): Promise<Account> {
  const id = `oidc-${input.sub}`;
  const email = normalizeEmail(input.email);
  const name = text(input.name, 80) || email;
  if (databaseConfigured()) await provisionOidcSuperAdmin({ id, oidcSubject: input.sub, email, name });
  else if (!(await store().findById(id))) {
    await store().create({
      id, email, name, passwordHash: null, status: "active", emailVerifiedAt: new Date().toISOString(),
      memberships: [{ organizationId: "org-orkiva", organizationName: "ORKIVA", portal: "admin", role: "Super Admin", profile: "Administrator" }],
    }, "platform");
  }
  const account = await store().findById(id);
  if (!account) throw new Error("The Microsoft account could not be set up");
  return account;
}

/** Everyone in the signed-in person's company, for its Team page. Only brand, agency and screen owner companies. */
export async function teamOf(session: SessionClaims): Promise<TeamMember[]> {
  if (!["advertiser", "agency", "publisher", "workspace-admin"].includes(session.portal)) throw new AccountError(403, "ROLE_FORBIDDEN", "Only brand, agency and screen owner companies have a team here.");
  return store().membersOf(session.organizationId);
}

export type InviteKind = "regulator" | "team" | "colleague";

export async function inviteMember(invitedBy: SessionClaims, input: Record<string, unknown>): Promise<{ email: string; kind: InviteKind; organizationId?: string; organizationName?: string }> {
  const email = normalizeEmail(input.email);
  const name = text(input.name, 80);
  const kind: InviteKind | null = input.kind === "team" ? "team" : input.kind === "regulator" ? "regulator" : input.kind === "colleague" ? "colleague" : null;
  if (kind === "colleague") return inviteColleague(invitedBy, email, name);
  if (invitedBy.role !== "Super Admin") throw new AccountError(403, "ROLE_FORBIDDEN", "Only an ORKIVA administrator can invite reviewers or ORKIVA staff.");
  const organizationName = kind === "team" ? "ORKIVA" : text(input.organizationName, 120);
  if (!isEmailAddress(email)) throw new AccountError(422, "EMAIL_INVALID", "Enter a valid email address.");
  if (name.length < 2) throw new AccountError(422, "NAME_REQUIRED", "Enter the person's full name.");
  if (!kind) throw new AccountError(422, "KIND_INVALID", "Choose a government reviewer or an ORKIVA team member.");
  if (organizationName.length < 2) throw new AccountError(422, "ORGANIZATION_REQUIRED", "Enter the government body they review for.");
  const membership: Membership = kind === "team"
    ? { organizationId: "org-orkiva", organizationName: "ORKIVA", portal: "admin", role: "Super Admin", profile: "Administrator" }
    : { organizationId: `org-gov-${randomUUID()}`, organizationName, portal: "compliance", role: "Regulator", profile: "Reviewer" };
  const account: Account = { id: `usr-${randomUUID()}`, email, name, passwordHash: null, status: "invited", emailVerifiedAt: null, memberships: [membership] };
  await store().create(account, kind === "team" ? "platform" : "authority");
  await sendInvite(account, invitedBy.name);
  logger.info({ event: "auth.invite.sent", actorId: invitedBy.sub, kind }, "Invitation sent");
  return { email, kind, organizationId: membership.organizationId, organizationName: membership.organizationName };
}

/**
 * A company owner (brand, agency or screen owner) invites a colleague into their own
 * company. The colleague gets the same kind of access as the company itself, never an
 * owner, reviewer or ORKIVA role.
 */
async function inviteColleague(invitedBy: SessionClaims, email: string, name: string): Promise<{ email: string; kind: InviteKind }> {
  if (!isEmailAddress(email)) throw new AccountError(422, "EMAIL_INVALID", "Enter a valid email address.");
  if (name.length < 2) throw new AccountError(422, "NAME_REQUIRED", "Enter the person's full name.");
  const inviter = await store().findById(invitedBy.sub);
  const own = inviter?.memberships.filter((m) => m.organizationId === invitedBy.organizationId) ?? [];
  if (!own.some((m) => m.role === "Organization Owner"))
    throw new AccountError(403, "ROLE_FORBIDDEN", "Only your company's owner can invite colleagues.");
  const main = own.find((m) => m.portal === "advertiser" || m.portal === "agency" || m.portal === "publisher");
  if (!main) throw new AccountError(403, "ROLE_FORBIDDEN", "Only brand, agency and screen owner companies can invite colleagues here.");
  const existing = await store().findByEmail(email);
  if (existing && !isUnclaimed(existing)) throw new AccountError(409, "ACCOUNT_EXISTS", "This person already has an ORKIVA account. They can't join a second company yet.");
  const account: Account = {
    id: `usr-${randomUUID()}`, email, name, passwordHash: null, status: "invited", emailVerifiedAt: null,
    memberships: [{ organizationId: main.organizationId, organizationName: main.organizationName, portal: main.portal, role: main.role, profile: "Operator" }],
  };
  await store().create(account, main.portal === "publisher" ? "publisher" : main.portal);
  await sendInvite(account, invitedBy.name);
  logger.info({ event: "auth.invite.sent", actorId: invitedBy.sub, kind: "colleague" }, "Invitation sent");
  return { email, kind: "colleague" };
}

async function sendInvite(account: Account, invitedBy: string) {
  const token = newToken();
  await store().dropTokens(account.email, "invite");
  await store().addToken({ tokenHash: tokenHash(token), purpose: "invite", email: account.email, identityId: account.id, payload: null, failedAttempts: 0, expiresAt: Date.now() + LIFETIME.invite, usedAt: null, createdAt: Date.now() });
  const membership = account.memberships[0]!;
  const label = membership.role === "Regulator" ? "a government reviewer" : membership.role === "Super Admin" ? "an ORKIVA administrator" : "a member of the team";
  await queueEmail(emails.invite(account.email, account.name, label, membership.organizationName, invitedBy, token));
}

/**
 * The first ORKIVA administrator. When ORKIVA_ADMIN_EMAIL is set and no
 * account uses that address yet, an invitation is sent to it at start-up.
 */
export async function bootstrapAdministrator(): Promise<void> {
  const email = normalizeEmail(process.env["ORKIVA_ADMIN_EMAIL"]);
  if (!email) return;
  if (!isEmailAddress(email)) { logger.warn({ event: "auth.bootstrap.invalid" }, "ORKIVA_ADMIN_EMAIL is not a valid email address"); return; }
  if (await store().findByEmail(email)) return;
  const account: Account = {
    id: `usr-${randomUUID()}`, email, name: text(process.env["ORKIVA_ADMIN_NAME"], 80) || "ORKIVA administrator", passwordHash: null, status: "invited", emailVerifiedAt: null,
    memberships: [{ organizationId: "org-orkiva", organizationName: "ORKIVA", portal: "admin", role: "Super Admin", profile: "Administrator" }],
  };
  await store().create(account, "platform");
  await sendInvite(account, "ORKIVA VISION");
  logger.info({ event: "auth.bootstrap.invited" }, "Invitation sent to the first ORKIVA administrator");
}

// ------------------------------------------------------------------ who to email

export async function emailsForOrganization(organizationId: string, portals?: PortalId[]): Promise<string[]> {
  return store().emailsFor({ organizationId, portals });
}

export async function emailsForRole(roles: string[]): Promise<string[]> {
  return store().emailsFor({ roles });
}

export async function membersWithRole(roles: string[]): Promise<Array<{ email: string; organizationId: string }>> {
  return store().membersWithRole(roles);
}

/** Active people in one organization and their roles there. Never people of another organization. */
export async function peopleOfOrganization(organizationId: string): Promise<OrganizationPerson[]> {
  return store().peopleOf(organizationId);
}

/** Every organization with an account. Only for the ORKIVA team's customer list: callers check the team role first. */
export async function listOrganizations(): Promise<OrganizationSummary[]> {
  return store().organizations();
}

export async function emailOfIdentity(identityId: string): Promise<string | null> {
  return store().emailOf(identityId);
}

/** For sign-in through another provider (UAE PASS): look an account up without a password. */
export const accountByEmail = (email: string) => store().findByEmail(normalizeEmail(email));
export const accountById = (id: string) => store().findById(id);
