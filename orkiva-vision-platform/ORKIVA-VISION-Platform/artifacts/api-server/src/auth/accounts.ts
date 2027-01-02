import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { regulatorDisabled, ROLE_DISABLED_MESSAGE } from "../marketplace/approval-authority";
import { databaseConfigured, getPool } from "@workspace/db";
import { logger } from "../lib/logger";
import { emailCanSend, emailReady, isEmailAddress, queueEmail, smtpConfigured, wasEmailedLately } from "../email/mailer";
import { emails, siteUrl } from "../email/templates";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords";
import { listSecurityEvents } from "../security/events";
import { recordStore } from "../marketplace/records";
import type { Ticket } from "../marketplace/assistant";
import { provisionOidcSuperAdmin } from "../persistence/auth-repository";
import { organizationSuspended, suspendedOrganizations } from "./organizations";
import { open, seal, secretBoxReady, SecretBoxUnavailable } from "../security/secret-box";
import { erasureDueAt } from "../privacy/erasure-schedule";
import { newRecoveryCodes, newTotpSecret, normalizeRecoveryCode, otpauthUri, base32Encode, recoveryCodeHash, verifyTotp } from "./totp";
import {
  createSession, demoIdentities, isSampleIdentity, perspectiveFor, persistSession, rememberIdentity, revokeAllSessionsFor,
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

/** Said where the second step needs an emailed code and email is off: no code is on its way. */
export const CODE_EMAIL_OFF = "Signing in needs a code by email, and our emails aren't switched on yet. Contact us and we'll help you sign in.";

export type AccountType = "advertiser" | "agency" | "publisher";
export type Membership = { organizationId: string; organizationName: string; portal: PortalId; role: string; profile?: PerspectiveAssignment["profile"] };
export type Account = {
  id: string; email: string; name: string; passwordHash: string | null;
  status: "active" | "invited" | "suspended"; emailVerifiedAt: string | null;
  memberships: Membership[];
  /** The person chose to confirm every sign-in with an emailed code. */
  signinCodeRequired?: boolean;
  /** Sign-ins are confirmed with a code from an authenticator app (instead of an emailed code). */
  totpEnabled?: boolean;
  termsVersion?: string | null; termsAcceptedAt?: string | null; deletionRequestedAt?: string | null;
  marketingEmails?: boolean; marketingEmailsAt?: string | null;
  /** Without a database only: the erasure job's progress (the database keeps it in identities). */
  deletionApprovedAt?: string | null; deletionCompletedAt?: string | null;
};

/** The version of the Terms and Privacy Notice a new account agrees to. Change it when either page changes. */
export const TERMS_VERSION = "2027-01";
type PrivacyPatch = { signinCodeRequired?: boolean; termsVersion?: string; deletionRequested?: boolean; marketingEmails?: boolean };
type Purpose = "signup" | "reset" | "invite" | "signin";
type SignupPayload = { name: string; company: string; accountType: AccountType; passwordHash: string; codeHash?: string; marketingEmails?: boolean; method?: SignInMethod; /** The invitation link was copied by hand, so nothing shows that the address is theirs. */ copied?: boolean };
/** How the second step of a sign-in is confirmed: a code from an authenticator app, or one we email. */
export type SignInMethod = "app" | "email";
/**
 * An account's authenticator app. secret and pendingSecret are sealed (security/secret-box.ts);
 * recoveryHashes are SHA-256 only. lastStep is the newest 30-second step a code was accepted for,
 * so the same code can't be used twice.
 */
type TotpState = { secret: string | null; enabledAt: string | null; lastStep: number | null; recoveryHashes: string[]; pendingSecret: string | null; pendingAt: number | null };
/** One account in the Super Admin's list. No password, secret or recovery code, ever. */
export type AccountListRow = {
  id: string; name: string; email: string; status: Account["status"]; emailVerified: boolean; authenticatorApp: boolean;
  organizations: Array<{ id: string; name: string; portal: string; role: string; /** Filled in by listAccounts. */ suspended?: boolean }>;
  /** One of the person's companies is suspended, so it is closed to them (see setOrganizationSuspended). */
  organizationSuspended?: boolean;
};
type AccountListQuery = { q: string; status: Account["status"] | null; limit: number; offset: number };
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
  /** Ends one person's place in an organization. */
  endMembership(identityId: string, organizationId: string): Promise<void>;
  /** Gives back a place that was ended there. False when the person never had one in this organization. */
  returnMembership(identityId: string, organizationId: string): Promise<boolean>;
  /** Active people in one organization, with every role they hold there. For workflows: sign-offs and alerts stay inside the company. */
  peopleOf(organizationId: string): Promise<OrganizationPerson[]>;
  /** Every organization with an account here, for the ORKIVA team's customer list. */
  organizations(): Promise<OrganizationSummary[]>;
  /** Accounts for the Super Admin's list, newest first. */
  listAccounts(query: AccountListQuery): Promise<{ rows: AccountListRow[]; total: number }>;
  totpState(id: string): Promise<TotpState | null>;
  /** Keeps a new sealed secret while the person adds it to their app; null forgets it. */
  setTotpPending(id: string, sealed: string | null): Promise<void>;
  /** Turns the app on with the pending secret. False when the pending secret changed meanwhile. */
  enableTotp(id: string, sealed: string, step: number, recoveryHashes: string[]): Promise<boolean>;
  disableTotp(id: string): Promise<void>;
  /** Records that a code for this step was used. False when this step or a later one was already used. */
  useTotpStep(id: string, step: number): Promise<boolean>;
  /** Uses up one recovery code. False when it isn't one of the account's unused codes. */
  useRecoveryCode(id: string, hash: string): Promise<boolean>;
  setRecoveryCodes(id: string, hashes: string[]): Promise<void>;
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

export type TeamMember = { id: string; name: string; email: string; role: string; status: "active" | "invited" };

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
    if (!row || row.usedAt || row.expiresAt <= Date.now() || row.failedAttempts >= MAX_LINK_ATTEMPTS) return false;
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
  /** The demo's sample people sign in without an account row, so the lists of people add them. Empty outside the demo. */
  private everyone(): Account[] {
    const real = [...this.accounts.values()];
    const taken = new Set(real.map((a) => a.email));
    return [...demoIdentities.filter((person) => !taken.has(person.email)).map((person): Account => ({
      id: person.sub, email: person.email, name: person.name, passwordHash: null, status: "active", emailVerifiedAt: "2026-12-01T08:00:00.000Z",
      memberships: (person.perspectives ?? [{ organizationId: person.organizationId, organizationName: person.organizationName, portal: person.portal, role: person.role, profile: "Specialist" as const }])
        .map(({ organizationId, organizationName, portal, role, profile }) => ({ organizationId, organizationName, portal, role, profile })),
    })), ...real];
  }
  async membersOf(organizationId: string) {
    const seen = new Map<string, TeamMember>();
    for (const a of this.everyone()) for (const m of a.memberships)
      if (m.organizationId === organizationId && a.status !== "suspended" && !seen.has(a.email))
        seen.set(a.email, { id: a.id, name: a.name, email: a.email, role: a.memberships.some((x) => x.organizationId === organizationId && x.role === "Organization Owner") ? "Owner" : "Member", status: a.status === "active" ? "active" : "invited" });
    return [...seen.values()];
  }
  async endMembership(identityId: string, organizationId: string) {
    const account = this.accounts.get(identityId);
    if (!account) return;
    this.ended.set(`${identityId}|${organizationId}`, account.memberships.filter((m) => m.organizationId === organizationId));
    account.memberships = account.memberships.filter((m) => m.organizationId !== organizationId);
  }
  private ended = new Map<string, Membership[]>();
  async returnMembership(identityId: string, organizationId: string) {
    const account = this.accounts.get(identityId);
    const before = this.ended.get(`${identityId}|${organizationId}`);
    if (!account || !before?.length) return false;
    account.memberships.push(...before);
    this.ended.set(`${identityId}|${organizationId}`, []);
    return true;
  }
  async peopleOf(organizationId: string) {
    return this.everyone().filter((a) => a.status === "active").flatMap((a): OrganizationPerson[] => {
      const own = a.memberships.filter((m) => m.organizationId === organizationId);
      if (!own.length) return [];
      return [{ id: a.id, name: a.name, email: a.email, roles: [...new Set(own.map((m) => m.role))], manager: own.some((m) => m.role === "Organization Owner" || MANAGER_PROFILES.has(m.profile ?? "")) }];
    });
  }
  async organizations() {
    const found = new Map<string, OrganizationSummary & { members: Set<string> }>();
    for (const a of this.everyone()) for (const m of a.memberships) {
      const org = found.get(m.organizationId) ?? { id: m.organizationId, name: m.organizationName, kind: "", status: "active", createdAt: null, people: 0, portals: [], members: new Set<string>() };
      if (!org.portals.includes(m.portal)) org.portals.push(m.portal);
      org.kind ||= KIND_OF_PORTAL[m.portal] ?? "";
      if (a.status !== "suspended") org.members.add(a.id);
      found.set(m.organizationId, org);
    }
    return [...found.values()].map(({ members, ...org }) => ({ ...org, people: members.size }));
  }
  totp = new Map<string, TotpState>();
  async listAccounts(query: AccountListQuery) {
    const q = query.q.toLowerCase();
    const matched = this.everyone().reverse().filter((a) =>
      (!query.status || a.status === query.status)
      && (!q || a.email.includes(q) || a.name.toLowerCase().includes(q) || a.memberships.some((m) => m.organizationName.toLowerCase().includes(q))));
    return {
      total: matched.length,
      rows: matched.slice(query.offset, query.offset + query.limit).map((a): AccountListRow => ({
        id: a.id, name: a.name, email: a.email, status: a.status, emailVerified: Boolean(a.emailVerifiedAt), authenticatorApp: Boolean(a.totpEnabled),
        organizations: a.memberships.map((m) => ({ id: m.organizationId, name: m.organizationName, portal: m.portal, role: m.role })),
      })),
    };
  }
  private totpOf(id: string): TotpState {
    let state = this.totp.get(id);
    if (!state) { state = { secret: null, enabledAt: null, lastStep: null, recoveryHashes: [], pendingSecret: null, pendingAt: null }; this.totp.set(id, state); }
    return state;
  }
  async totpState(id: string) { return this.accounts.has(id) ? structuredClone(this.totpOf(id)) : null; }
  async setTotpPending(id: string, sealed: string | null) {
    const state = this.totpOf(id);
    state.pendingSecret = sealed;
    state.pendingAt = sealed ? Date.now() : null;
  }
  async enableTotp(id: string, sealed: string, step: number, recoveryHashes: string[]) {
    const state = this.totpOf(id);
    const account = this.accounts.get(id);
    if (!account || state.pendingSecret !== sealed) return false;
    Object.assign(state, { secret: sealed, enabledAt: new Date().toISOString(), lastStep: step, recoveryHashes: [...recoveryHashes], pendingSecret: null, pendingAt: null });
    account.totpEnabled = true;
    return true;
  }
  async disableTotp(id: string) {
    this.totp.delete(id);
    const account = this.accounts.get(id);
    if (account) account.totpEnabled = false;
  }
  async useTotpStep(id: string, step: number) {
    const state = this.totpOf(id);
    if (state.lastStep !== null && state.lastStep >= step) return false;
    state.lastStep = step;
    return true;
  }
  async useRecoveryCode(id: string, hash: string) {
    const state = this.totpOf(id);
    const index = state.recoveryHashes.indexOf(hash);
    if (index < 0) return false;
    state.recoveryHashes.splice(index, 1);
    return true;
  }
  async setRecoveryCodes(id: string, hashes: string[]) { this.totpOf(id).recoveryHashes = [...hashes]; }
}

class PostgresAccounts implements AccountStore {
  private async load(where: string, value: string): Promise<Account | null> {
    const pool = getPool();
    const found = await pool.query<{ id: string; email: string; display_name: string; password_hash: string | null; status: string; email_verified_at: Date | null;
      signin_code_required: boolean | null; terms_version: string | null; terms_accepted_at: Date | null; deletion_requested_at: Date | null;
      marketing_emails: boolean | null; marketing_emails_at: Date | null; totp_enabled: boolean | null }>(
      `select id, email, display_name, password_hash, status, email_verified_at, signin_code_required, terms_version, terms_accepted_at, deletion_requested_at,
              marketing_emails, marketing_emails_at, (totp_enabled_at is not null and totp_secret is not null) totp_enabled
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
      signinCodeRequired: Boolean(row.signin_code_required), totpEnabled: Boolean(row.totp_enabled), termsVersion: row.terms_version,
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
    const result = await getPool().query("update auth_tokens set used_at=now() where token_hash=$1 and used_at is null and expires_at>now() and failed_attempts<$2", [hash, MAX_LINK_ATTEMPTS]);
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
    const result = await getPool().query<{ id: string; name: string; email: string; owner: boolean; status: string }>(
      `select i.id, i.display_name name, i.email, bool_or(m.role='Organization Owner') owner, i.status
       from memberships m join identities i on i.id=m.identity_id
       where m.organization_id=$1 and m.status='active' and i.status<>'suspended'
       group by i.id order by min(m.created_at)`, [organizationId]);
    return result.rows.map((r): TeamMember => ({ id: r.id, name: r.name, email: r.email, role: r.owner ? "Owner" : "Member", status: r.status === "active" ? "active" : "invited" }));
  }
  async endMembership(identityId: string, organizationId: string) {
    await getPool().query("update memberships set status='removed' where identity_id=$1 and organization_id=$2 and status='active'", [identityId, organizationId]);
  }
  async returnMembership(identityId: string, organizationId: string) {
    const result = await getPool().query("update memberships set status='active' where identity_id=$1 and organization_id=$2 and status='removed'", [identityId, organizationId]);
    return (result.rowCount ?? 0) > 0;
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
  async listAccounts(query: AccountListQuery) {
    const like = query.q ? `%${query.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const where = `($1::text is null or lower(i.email) like $1 or lower(i.display_name) like $1
         or exists (select 1 from memberships m2 join organizations o2 on o2.id=m2.organization_id where m2.identity_id=i.id and lower(o2.name) like $1))
       and ($2::text is null or i.status=$2)`;
    const pool = getPool();
    const count = await pool.query<{ total: number }>(`select count(*)::int total from identities i where ${where}`, [like, query.status]);
    const result = await pool.query<{ id: string; name: string; email: string; status: string; email_verified_at: Date | null; totp_enabled: boolean;
      organizations: Array<{ id: string; name: string; portal: string; role: string }> | null }>(
      `select i.id, i.display_name name, i.email, i.status, i.email_verified_at, (i.totp_enabled_at is not null and i.totp_secret is not null) totp_enabled,
              (select json_agg(json_build_object('id', m.organization_id, 'name', o.name, 'portal', m.portal, 'role', m.role) order by m.created_at)
                 from memberships m join organizations o on o.id=m.organization_id where m.identity_id=i.id and m.status='active') organizations
       from identities i where ${where} order by i.created_at desc, i.id limit $3 offset $4`, [like, query.status, query.limit, query.offset]);
    return {
      total: count.rows[0]?.total ?? 0,
      rows: result.rows.map((r): AccountListRow => ({
        id: r.id, name: r.name, email: r.email, status: r.status === "active" ? "active" : r.status === "invited" ? "invited" : "suspended",
        emailVerified: Boolean(r.email_verified_at), authenticatorApp: Boolean(r.totp_enabled), organizations: r.organizations ?? [],
      })),
    };
  }
  async totpState(id: string) {
    const result = await getPool().query<{ totp_secret: string | null; totp_enabled_at: Date | null; totp_last_step: string | null; totp_recovery_hashes: string[] | null; totp_pending_secret: string | null; totp_pending_at: Date | null }>(
      `select totp_secret, totp_enabled_at, totp_last_step, totp_recovery_hashes, totp_pending_secret, totp_pending_at from identities where id=$1`, [id]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      secret: row.totp_secret, enabledAt: row.totp_enabled_at?.toISOString() ?? null, lastStep: row.totp_last_step === null ? null : Number(row.totp_last_step),
      recoveryHashes: row.totp_recovery_hashes ?? [], pendingSecret: row.totp_pending_secret, pendingAt: row.totp_pending_at?.getTime() ?? null,
    };
  }
  async setTotpPending(id: string, sealed: string | null) {
    await getPool().query(`update identities set totp_pending_secret=$2, totp_pending_at=case when $2::text is null then null else now() end, updated_at=now() where id=$1`, [id, sealed]);
  }
  async enableTotp(id: string, sealed: string, step: number, recoveryHashes: string[]) {
    const result = await getPool().query(
      `update identities set totp_secret=$2, totp_enabled_at=now(), totp_last_step=$3, totp_recovery_hashes=$4, totp_pending_secret=null, totp_pending_at=null, updated_at=now()
       where id=$1 and totp_pending_secret=$2`, [id, sealed, step, recoveryHashes]);
    return result.rowCount === 1;
  }
  async disableTotp(id: string) {
    await getPool().query(
      `update identities set totp_secret=null, totp_enabled_at=null, totp_last_step=null, totp_recovery_hashes='{}', totp_pending_secret=null, totp_pending_at=null, updated_at=now() where id=$1`, [id]);
  }
  async useTotpStep(id: string, step: number) {
    const result = await getPool().query(
      `update identities set totp_last_step=$2 where id=$1 and (totp_last_step is null or totp_last_step < $2)`, [id, step]);
    return result.rowCount === 1;
  }
  async useRecoveryCode(id: string, hash: string) {
    const result = await getPool().query(
      `update identities set totp_recovery_hashes=array_remove(totp_recovery_hashes, $2), updated_at=now() where id=$1 and $2 = any(totp_recovery_hashes)`, [id, hash]);
    return result.rowCount === 1;
  }
  async setRecoveryCodes(id: string, hashes: string[]) {
    await getPool().query(`update identities set totp_recovery_hashes=$2, updated_at=now() where id=$1`, [id, hashes]);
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

// Without a database, the erasure job (privacy/erasure.ts) works on the accounts kept in memory.
/** Open deletion requests kept in memory. */
export function memoryDeletionRequests(): Account[] {
  return [...(memoryStore ??= new MemoryAccounts()).accounts.values()].filter((a) => a.deletionRequestedAt).map((a) => structuredClone(a));
}
/** Marks an in-memory request as approved to run now. False when there is no open request. */
export function approveMemoryDeletion(id: string): boolean {
  const account = (memoryStore ??= new MemoryAccounts()).accounts.get(id);
  if (!account?.deletionRequestedAt || account.deletionCompletedAt) return false;
  account.deletionApprovedAt ??= new Date().toISOString();
  return true;
}
/** Removes an in-memory account's personal data and keeps it under a pseudonym. */
export function eraseMemoryAccount(id: string, pseudonym: { email: string; name: string }): boolean {
  const store = (memoryStore ??= new MemoryAccounts());
  const account = store.accounts.get(id);
  if (!account?.deletionRequestedAt || account.deletionCompletedAt) return false;
  for (const [hash, row] of store.tokens) if (row.identityId === id || row.email === account.email) store.tokens.delete(hash);
  store.totp.delete(id);
  Object.assign(account, {
    email: pseudonym.email, name: pseudonym.name, passwordHash: null, status: "suspended", memberships: [],
    signinCodeRequired: false, totpEnabled: false, marketingEmails: false, marketingEmailsAt: new Date().toISOString(),
    deletionCompletedAt: new Date().toISOString(),
  } satisfies Partial<Account>);
  return true;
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

/** Suspended themselves, or with no company left that isn't. They are told the same thing either way. */
async function shutOut(account: Account): Promise<boolean> {
  if (account.status === "suspended") return true;
  const suspended = await suspendedOrganizations();
  return suspended.size > 0 && account.memberships.length > 0 && account.memberships.every((m) => suspended.has(m.organizationId));
}
const SHUT_OUT = () => new AccountError(403, "ACCOUNT_SUSPENDED", "This account is suspended. Contact ORKIVA support.");

export async function issueSessionFor(person: Account): Promise<{ token: string; session: SessionClaims }> {
  if (await shutOut(person)) throw SHUT_OUT();
  // Someone in two companies can still use the one that isn't suspended.
  const suspended = await suspendedOrganizations();
  const account = suspended.size ? { ...person, memberships: person.memberships.filter((m) => !suspended.has(m.organizationId)) } : person;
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
  | { ok: false; code: "CODE_REQUIRED"; challenge: string; method: SignInMethod };

/** What finishing a password link gives: a session, or, where sign-in codes apply, the code step first. */
export type CodeChallenge = { code: "CODE_REQUIRED"; challenge: string; method: SignInMethod };

/** How this account confirms the second step: its authenticator app when one is on, otherwise an emailed code. */
export const signInMethodOf = (account: Pick<Account, "totpEnabled">): SignInMethod => (account.totpEnabled ? "app" : "email");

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
export function needsSignInCode(account: Pick<Account, "memberships"> & { signinCodeRequired?: boolean; totpEnabled?: boolean }, policy?: Pick<SignInPolicy, "everyone">): boolean {
  // An authenticator app, once on, confirms every sign-in, whatever the other settings say.
  if (account.totpEnabled) return true;
  if (account.signinCodeRequired) return true;
  if (policy?.everyone) return true;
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
    if (await shutOut(account)) return { ok: false, code: "ACCOUNT_SUSPENDED" };
    if (account.status === "invited") await store().update(account.id, { status: "active", verified: true });
    if (needsSignInCode(account, await signInPolicy())) return { ok: false, code: "CODE_REQUIRED", challenge: await startSignInChallenge(account), method: signInMethodOf(account) };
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
 * Starts the second step of a sign-in and answers with its challenge. Used after a password, a password
 * link, Microsoft sign-in and UAE PASS: every way in ends here where codes apply. With an authenticator
 * app on, no email is sent: the person enters the code from the app (or a recovery code). Otherwise a
 * one-time code is emailed.
 */
export async function startSignInChallenge(account: Account): Promise<string> {
  if (await shutOut(account)) throw SHUT_OUT();
  if (await codesLocked(account)) throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
  const challenge = newToken();
  const method = signInMethodOf(account);
  const emailed = method === "email" ? newSignInCode(account, challenge) : null;
  const payload: SignupPayload = emailed?.payload ?? { name: account.name, company: "", accountType: "advertiser", passwordHash: "", method: "app" };
  await store().dropTokens(account.email, "signin");
  await store().addToken({
    tokenHash: tokenHash(challenge), purpose: "signin", email: account.email, identityId: account.id,
    payload, failedAttempts: 0, expiresAt: Date.now() + CODE_LIFETIME, usedAt: null, createdAt: Date.now(),
  });
  if (emailed) {
    await queueEmail(emails.signInCode(account.email, emailed.code));
    logger.info({ event: "auth.signin_code.sent", actorId: account.id }, "Sign-in code sent");
  } else logger.info({ event: "auth.totp.challenge", actorId: account.id }, "Sign-in waiting for the authenticator app code");
  return challenge;
}

/**
 * Sends a new code for the same challenge, for when the first email didn't arrive. Wrong tries so far still count.
 * An account with an authenticator app gets no emailed code: someone who knows the password and can read the
 * mailbox must still not get past the app. A lost phone is what the recovery codes are for.
 */
export async function resendSignInCode(input: Record<string, unknown>): Promise<void> {
  const challenge = typeof input.challenge === "string" ? input.challenge.trim() : "";
  const hash = tokenHash(challenge);
  const row = challenge ? await store().getToken(hash, "signin") : null;
  const account = row?.identityId ? await store().findById(row.identityId) : null;
  if (!row || !account || await shutOut(account))
    throw new AccountError(410, "CODE_EXPIRED", "This code has expired. Sign in again to get a new one.");
  if (await codesLocked(account)) throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
  if (account.totpEnabled) throw new AccountError(409, "CODE_BY_APP", "This account uses an authenticator app. Enter the code from the app, or use a recovery code.");
  const { code, payload } = newSignInCode(account, challenge);
  if (!(await store().refreshToken(hash, payload, Date.now() + CODE_LIFETIME)))
    throw new AccountError(410, "CODE_EXPIRED", "This code has expired. Sign in again to get a new one.");
  await queueEmail(emails.signInCode(account.email, code));
  logger.info({ event: "auth.signin_code.resent", actorId: account.id }, "Sign-in code sent again");
}

/** A wrong code, app code or recovery code on a challenge: it counts towards the account's lock-out. */
async function wrongCode(account: Account, hash: string, code: string, message: string): Promise<never> {
  const failures = await store().failToken(hash);
  logger.warn({ event: "auth.signin_code.wrong", actorId: account.id, attempt: failures }, "Wrong sign-in code");
  if (await codesLocked(account)) {
    logger.warn({ event: "security.signin_code.locked", actorId: account.id }, "Sign-in codes paused after too many wrong tries");
    throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
  }
  if (failures >= MAX_LINK_ATTEMPTS) throw new AccountError(410, "CODE_EXPIRED", "Too many wrong codes. Sign in again to get a new one.");
  throw new AccountError(401, code, message);
}

let clock: () => number = () => Date.now();
/** Tests fix the time an authenticator code is checked against. */
export function setTotpClockForTests(now: (() => number) | null): void {
  clock = now ?? (() => Date.now());
}

const TOTP_UNAVAILABLE = "Authenticator app codes can't be checked right now. Use a recovery code, or contact ORKIVA support.";

/** The step a current app code belongs to, or null when it doesn't match. Throws when the app's key can't be opened. */
function appCodeStep(account: Pick<Account, "id">, sealed: string, code: string): number | null {
  let secret: Buffer;
  try { secret = open(sealed, `totp:${account.id}`); } catch (error) {
    logger.error({ event: "security.totp.unreadable", actorId: account.id, reason: error instanceof SecretBoxUnavailable ? "key_missing" : "key_mismatch" }, "An authenticator app key could not be opened");
    throw new AccountError(503, "TOTP_UNAVAILABLE", TOTP_UNAVAILABLE);
  }
  return verifyTotp(secret, code, clock());
}

/** Uses up one recovery code, records it and tells the person by email. */
async function useRecoveryCode(account: Account, code: unknown): Promise<boolean> {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== 10 || !(await store().useRecoveryCode(account.id, recoveryCodeHash(account.id, normalized)))) return false;
  const left = (await store().totpState(account.id))?.recoveryHashes.length ?? 0;
  logger.info({ event: "security.totp.recovery_code_used", actorId: account.id, count: left }, "A recovery code was used");
  await queueEmail(emails.securityChanged(account.email, left === 1
    ? "A recovery code was used to sign in to your account. You have 1 recovery code left."
    : `A recovery code was used to sign in to your account. You have ${left} recovery codes left.`));
  return true;
}

/**
 * Second step of a sign-in. With an authenticator app on: the 6-digit code from the app (each code
 * works once), or one of the recovery codes. Otherwise: the 6-digit code from the email.
 */
export async function finishCodeSignIn(input: Record<string, unknown>): Promise<{ token: string; session: SessionClaims }> {
  const challenge = typeof input.challenge === "string" ? input.challenge.trim() : "";
  const code = typeof input.code === "string" ? input.code.replace(/\s/g, "") : "";
  const recovery = typeof input.recoveryCode === "string" ? input.recoveryCode : "";
  const hash = tokenHash(challenge);
  const row = challenge ? await store().getToken(hash, "signin") : null;
  const account = row?.identityId ? await store().findById(row.identityId) : null;
  if (!row?.payload || !account || await shutOut(account) || (!account.totpEnabled && !row.payload.codeHash))
    throw new AccountError(410, "CODE_EXPIRED", "This code has expired. Sign in again to get a new one.");
  if (await codesLocked(account)) throw new AccountError(429, "CODE_LOCKED", CODE_LOCKED_MESSAGE);
  let secondStep: "email_code" | "authenticator_app" | "recovery_code" = "email_code";
  if (account.totpEnabled && recovery) {
    if (!(await useRecoveryCode(account, recovery)))
      return wrongCode(account, hash, "RECOVERY_CODE_WRONG", "That recovery code isn't right, or it was already used.");
    secondStep = "recovery_code";
  } else if (account.totpEnabled) {
    const state = await store().totpState(account.id);
    if (!state?.secret) throw new AccountError(410, "CODE_EXPIRED", "This code has expired. Sign in again to get a new one.");
    const step = appCodeStep(account, state.secret, code);
    if (step === null) return wrongCode(account, hash, "CODE_WRONG", "That code isn't right. Enter the newest code from your authenticator app.");
    if (!(await store().useTotpStep(account.id, step)))
      return wrongCode(account, hash, "CODE_REUSED", "That code was already used. Wait for the next code in your authenticator app.");
    secondStep = "authenticator_app";
  } else {
    const expected = Buffer.from(row.payload.codeHash!, "hex");
    const given = Buffer.from(tokenHash(`${challenge}:${code}`), "hex");
    if (!/^\d{6}$/.test(code) || !timingSafeEqual(expected, given))
      return wrongCode(account, hash, "CODE_WRONG", "That code isn't right. Check the newest email from ORKIVA.");
  }
  if (!(await store().useToken(hash))) throw new AccountError(410, "CODE_EXPIRED", "This code was already used. Sign in again.");
  logger.info({ event: "auth.signin_code.accepted", actorId: account.id, secondStep }, "Sign-in code accepted");
  return issueSessionFor(account);
}

// ------------------------------------------------------------------ privacy and security choices

const CONFIRM_TRIES = 10;
const CONFIRM_WINDOW_MS = 15 * 60_000;
const confirmTries = new Map<string, { count: number; startedAt: number }>();

async function confirmPassword(sub: string, password: unknown): Promise<Account> {
  const account = await store().findById(sub);
  if (!account || account.status !== "active") throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't change these settings. Sign in again.");
  // Counted before the check, so a stolen session can't be used to guess the password here.
  if (confirmTries.size > 10_000) for (const [id, row] of confirmTries) if (Date.now() - row.startedAt > CONFIRM_WINDOW_MS) confirmTries.delete(id);
  const before = confirmTries.get(sub);
  const tries = before && Date.now() - before.startedAt <= CONFIRM_WINDOW_MS ? before : { count: 0, startedAt: Date.now() };
  if (tries.count >= CONFIRM_TRIES) throw new AccountError(429, "RATE_LIMITED", "Too many tries. Try again in 15 minutes.");
  tries.count += 1;
  confirmTries.set(sub, tries);
  if (typeof password !== "string" || !(await verifyPassword(password, account.passwordHash)))
    throw new AccountError(401, "PASSWORD_WRONG", "That isn't your current password.");
  confirmTries.delete(sub);
  return account;
}

export async function privacySettings(sub: string) {
  const account = await store().findById(sub);
  if (!account) return null;
  const policy = await signInPolicy();
  const totp = account.totpEnabled ? await store().totpState(sub) : null;
  return {
    // Emailed codes as such: an authenticator app, when on, takes their place (see authenticatorApp).
    signinCode: needsSignInCode({ ...account, totpEnabled: false }, policy), signinCodeChosen: Boolean(account.signinCodeRequired),
    authenticatorApp: {
      enabled: Boolean(account.totpEnabled), enabledAt: totp?.enabledAt ?? null,
      recoveryCodesLeft: totp ? totp.recoveryHashes.length : 0,
      // False on a live site whose ORKIVA_TOTP_KEY isn't set yet: the app can't be turned on there.
      available: secretBoxReady(),
    },
    // True when the person can't turn codes off: their role needs them, or ORKIVA asks them of everyone.
    signinCodeRequiredByRole: needsSignInCode({ memberships: account.memberships }, policy),
    signinCodeRequiredByPolicy: policy.everyone,
    termsVersion: account.termsVersion ?? null, termsAcceptedAt: account.termsAcceptedAt ?? null,
    deletionRequestedAt: account.deletionRequestedAt ?? null, currentTermsVersion: TERMS_VERSION,
    // The day the request runs by itself, unless ORKIVA runs it sooner.
    deletionDueAt: account.deletionRequestedAt ? erasureDueAt(account.deletionRequestedAt) : null,
    // False for someone who only signs in with Microsoft or UAE PASS: there is no password here to change.
    hasPassword: Boolean(account.passwordHash),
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
  // Without working email the code never arrives, and turning codes on would lock the person out.
  if (enabled && !account.totpEnabled && !emailCanSend())
    throw new AccountError(409, "EMAIL_OFF", "Sign-in codes come by email, and our emails aren't switched on yet. Use an authenticator app instead.");
  await store().updatePrivacy(sub, { signinCodeRequired: enabled });
  await queueEmail(emails.securityChanged(account.email, enabled
    ? "Sign-in codes are now on. Each time you sign in, we'll email you a code to finish."
    : "Sign-in codes are now off. You'll sign in with your password only."));
  logger.info({ event: "security.signin_code.changed", actorId: sub, enabled }, "Sign-in code setting changed");
}

// ------------------------------------------------------------------ authenticator app (TOTP)

const SETUP_LIFETIME = 15 * 60_000;
/** Without a password (Microsoft or UAE PASS only), a sign-in this recent stands in for one. */
const RECENT_SIGN_IN_SECONDS = 10 * 60;

/** The password again, or for an account without one, a sign-in in the last 10 minutes. */
async function confirmIdentity(session: Pick<SessionClaims, "sub" | "authTime">, password: unknown): Promise<Account> {
  const account = await store().findById(session.sub);
  if (!account || account.status !== "active") throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't change these settings. Sign in again.");
  if (account.passwordHash) return confirmPassword(session.sub, password);
  if (Math.floor(Date.now() / 1000) - session.authTime > RECENT_SIGN_IN_SECONDS)
    throw new AccountError(401, "SIGN_IN_AGAIN", "For your safety, sign out and sign in again, then try this within 10 minutes.");
  return account;
}

/**
 * The same check before another sensitive action, such as a screen's new player key: the password again,
 * or for an account without one a sign-in in the last 10 minutes. The self-serve demo's sample people
 * have no account or password of their own (visitors pick them with one tap), so nothing is asked there.
 */
export async function confirmSensitiveAction(session: Pick<SessionClaims, "sub" | "authTime">, password: unknown): Promise<void> {
  if (isSampleIdentity(session.sub)) return;
  await confirmIdentity(session, password);
}

const SETUP_CODE_WRONG = "That code isn't right. Check that the time on your phone is set automatically, then enter the newest code.";

/**
 * First step of turning on an authenticator app: a new random key, kept sealed until the person
 * proves their app has it by entering a code. Answers the key (base32) and the otpauth:// address.
 */
export async function startTotpSetup(session: Pick<SessionClaims, "sub" | "authTime">, password: unknown): Promise<{ key: string; uri: string }> {
  if (!secretBoxReady()) throw new AccountError(503, "TOTP_NOT_READY", "The authenticator app can't be turned on yet. ORKIVA has to finish setting it up first.");
  const account = await confirmIdentity(session, password);
  if (account.totpEnabled) throw new AccountError(409, "TOTP_ALREADY_ON", "An authenticator app is already on for this account.");
  const secret = newTotpSecret();
  await store().setTotpPending(account.id, seal(secret, `totp:${account.id}`));
  logger.info({ event: "security.totp.setup_started", actorId: account.id }, "Authenticator app setup started");
  return { key: base32Encode(secret), uri: otpauthUri(secret, account.email) };
}

/** Second step: a current code from the app turns it on. Answers ten recovery codes, shown this once. */
export async function confirmTotpSetup(session: Pick<SessionClaims, "sub">, codeInput: unknown): Promise<{ recoveryCodes: string[] }> {
  const account = await store().findById(session.sub);
  if (!account || account.status !== "active") throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't change these settings. Sign in again.");
  if (account.totpEnabled) throw new AccountError(409, "TOTP_ALREADY_ON", "An authenticator app is already on for this account.");
  const state = await store().totpState(account.id);
  if (!state?.pendingSecret || !state.pendingAt || Date.now() - state.pendingAt > SETUP_LIFETIME)
    throw new AccountError(410, "TOTP_SETUP_EXPIRED", "This setup has expired. Start again to get a new key.");
  const code = typeof codeInput === "string" ? codeInput.replace(/\s/g, "") : "";
  const step = appCodeStep(account, state.pendingSecret, code);
  if (step === null) throw new AccountError(401, "CODE_WRONG", SETUP_CODE_WRONG);
  const recoveryCodes = newRecoveryCodes();
  if (!(await store().enableTotp(account.id, state.pendingSecret, step, recoveryCodes.map((c) => recoveryCodeHash(account.id, c)))))
    throw new AccountError(410, "TOTP_SETUP_EXPIRED", "This setup has expired. Start again to get a new key.");
  await queueEmail(emails.securityChanged(account.email, "An authenticator app is now on. Each time you sign in, enter the code from the app to finish."));
  logger.info({ event: "security.totp.enabled", actorId: account.id, enabled: true }, "Authenticator app turned on");
  return { recoveryCodes };
}

/** A current app code (used up, like at sign-in) or a recovery code, for turning the app off or making new recovery codes. */
async function confirmSecondFactor(account: Account, input: Record<string, unknown>): Promise<void> {
  if (typeof input.recoveryCode === "string" && input.recoveryCode.trim()) {
    if (!(await useRecoveryCode(account, input.recoveryCode))) throw new AccountError(401, "RECOVERY_CODE_WRONG", "That recovery code isn't right, or it was already used.");
    return;
  }
  const state = await store().totpState(account.id);
  const code = typeof input.code === "string" ? input.code.replace(/\s/g, "") : "";
  const step = state?.secret ? appCodeStep(account, state.secret, code) : null;
  if (step === null) throw new AccountError(401, "CODE_WRONG", "That code isn't right. Enter the newest code from your authenticator app.");
  if (!(await store().useTotpStep(account.id, step))) throw new AccountError(401, "CODE_REUSED", "That code was already used. Wait for the next code in your authenticator app.");
}

/** Turns the authenticator app off: the password, then a code from the app or a recovery code. */
export async function disableTotp(session: Pick<SessionClaims, "sub" | "authTime">, input: Record<string, unknown>): Promise<void> {
  const account = await confirmIdentity(session, input.password);
  if (!account.totpEnabled) throw new AccountError(409, "TOTP_NOT_ON", "No authenticator app is on for this account.");
  await confirmSecondFactor(account, input);
  await store().disableTotp(account.id);
  await queueEmail(emails.securityChanged(account.email, needsSignInCode({ ...account, totpEnabled: false }, await signInPolicy())
    ? "Your authenticator app is now off. We'll email you a code each time you sign in."
    : "Your authenticator app is now off. You'll sign in with your password only."));
  logger.info({ event: "security.totp.disabled", actorId: account.id, enabled: false }, "Authenticator app turned off");
}

/** Ten new recovery codes in place of the old ones (all of which stop working). */
export async function renewRecoveryCodes(session: Pick<SessionClaims, "sub" | "authTime">, input: Record<string, unknown>): Promise<{ recoveryCodes: string[] }> {
  const account = await confirmIdentity(session, input.password);
  if (!account.totpEnabled) throw new AccountError(409, "TOTP_NOT_ON", "No authenticator app is on for this account.");
  await confirmSecondFactor(account, { code: input.code });
  const recoveryCodes = newRecoveryCodes();
  await store().setRecoveryCodes(account.id, recoveryCodes.map((c) => recoveryCodeHash(account.id, c)));
  await queueEmail(emails.securityChanged(account.email, "You made new recovery codes. The earlier ones no longer work."));
  logger.info({ event: "security.totp.recovery_codes_renewed", actorId: account.id }, "New recovery codes made");
  return { recoveryCodes };
}

/** Everything ORKIVA keeps about a person's account, as one file (the UAE PDPL right of access and portability). */
export async function exportAccountData(sub: string) {
  const account = await store().findById(sub);
  if (!account) throw new AccountError(404, "ACCOUNT_NOT_FOUND", "This account can't be found. Sign in again.");
  const events = await listSecurityEvents({ actorId: sub, limit: 500 });
  const tickets = (await recordStore().list<Ticket>("support", { limit: "all" })).filter((row) => row.data.createdBy?.id === sub && !row.data.guest);
  return {
    exportedAt: new Date().toISOString(),
    about: "Your ORKIVA VISION account data. Campaigns, screens and invoices belong to your organization and can be downloaded from those pages.",
    account: {
      id: account.id, name: account.name, email: account.email, status: account.status, emailVerifiedAt: account.emailVerifiedAt,
      signinCode: needsSignInCode(account, await signInPolicy()), authenticatorApp: Boolean(account.totpEnabled),
      termsVersion: account.termsVersion ?? null, termsAcceptedAt: account.termsAcceptedAt ?? null,
      deletionRequestedAt: account.deletionRequestedAt ?? null,
      marketingEmails: Boolean(account.marketingEmails), marketingEmailsAt: account.marketingEmailsAt ?? null,
    },
    memberships: account.memberships.map((m) => ({ organization: m.organizationName, portal: m.portal, role: m.role })),
    // The person's own support requests. Names of the ORKIVA team are left out.
    supportRequests: tickets.map((row) => ({
      id: row.id, openedAt: row.createdAt, status: row.status, subject: row.data.subject, category: row.data.category ?? null,
      messages: row.data.messages.map((m) => ({ at: m.at, from: m.from === "team" ? "ORKIVA team" : m.name, text: m.text })),
      ...(row.data.chat?.length ? { helpChat: row.data.chat } : {}),
    })),
    securityRecord: events.map((e) => ({ at: e.at, event: e.event, detail: e.detail })),
  };
}

/** The UAE PDPL right to erasure: records the request, signs the person out everywhere, and tells them and the ORKIVA team. */
export async function requestAccountDeletion(sub: string, password: unknown): Promise<{ requestedAt: string; dueAt: string }> {
  const account = await confirmPassword(sub, password);
  await store().updatePrivacy(sub, { deletionRequested: true });
  await revokeAllSessionsFor(sub);
  const requestedAt = (await store().findById(sub))?.deletionRequestedAt ?? new Date().toISOString();
  const dueAt = erasureDueAt(requestedAt);
  await queueEmail(emails.deletionRequested(account.email, dueAt));
  for (const email of await store().emailsFor({ roles: ["Super Admin"] })) await queueEmail(emails.deletionWaiting(email, account.id, dueAt));
  logger.info({ event: "privacy.deletion.requested", actorId: sub }, "Account deletion requested");
  return { requestedAt, dueAt };
}

/**
 * A signed-in person changes their own password: the current one first, then a new one that passes the
 * same rules as sign-up. The route signs out their other devices; this one stays signed in.
 */
export async function changePassword(sub: string, input: Record<string, unknown>): Promise<void> {
  const account = await confirmPassword(sub, input.currentPassword);
  const next = typeof input.newPassword === "string" ? input.newPassword : "";
  const problem = passwordProblem(next, account.email, account.name);
  if (problem) throw new AccountError(422, "PASSWORD_WEAK", problem);
  if (await verifyPassword(next, account.passwordHash)) throw new AccountError(422, "PASSWORD_SAME", "Choose a password you don't use here already.");
  await store().update(account.id, { passwordHash: await hashPassword(next) });
  await dropLinks(account.email);
  await queueEmail(emails.passwordChanged(account.email));
  logger.info({ event: "security.password.changed", actorId: sub }, "Password changed");
}

// ------------------------------------------------------------------ password reset and invitations

/** Once a password is set, every link and code sent before it stops working. */
async function dropLinks(email: string): Promise<void> {
  for (const purpose of ["signin", "reset", "invite"] as const) await store().dropTokens(email, purpose);
}

export async function startPasswordReset(emailInput: unknown): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!isEmailAddress(email)) return;
  const account = await store().findByEmail(email);
  if (!account || account.memberships.length === 0 || await shutOut(account)) return;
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
  if (!row || !account || account.memberships.length === 0 || await shutOut(account))
    throw new AccountError(410, "LINK_EXPIRED", purpose === "invite" ? "This invitation has expired or was already used. Ask for a new one." : "This reset link has expired or was already used. Ask for a new one.");
  const problem = passwordProblem(password, account.email, account.name);
  if (problem) throw new AccountError(422, "PASSWORD_WEAK", problem);
  if (purpose === "invite" && input.acceptTerms !== true)
    throw new AccountError(422, "TERMS_REQUIRED", "Tick the box to agree to the terms and the privacy notice.");
  if (!(await store().useToken(hash))) throw new AccountError(410, "LINK_EXPIRED", "This link was already used. Ask for a new one.");
  const hadPassword = Boolean(account.passwordHash);
  await store().update(account.id, { passwordHash: await hashPassword(password), status: "active", verified: row.payload?.copied !== true });
  await dropLinks(account.email);
  if (purpose === "invite") {
    await store().updatePrivacy(account.id, { termsVersion: TERMS_VERSION });
    logger.info({ event: "privacy.consent.recorded", actorId: account.id, kind: "terms", target: TERMS_VERSION }, "Terms and privacy notice accepted");
  }
  await revokeAllSessionsFor(account.id);
  if (hadPassword) await queueEmail(emails.passwordChanged(account.email));
  logger.info({ event: `auth.${purpose}.completed`, actorId: account.id }, "Password set from a one-time link");
  const fresh = (await store().findById(account.id)) ?? { ...account, status: "active" as const };
  if (needsSignInCode(fresh, await signInPolicy())) return { code: "CODE_REQUIRED", challenge: await startSignInChallenge(fresh), method: signInMethodOf(fresh) };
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
  // Someone who signs in only with Microsoft or UAE PASS has no password here, and was never waiting on an invitation.
  const status: Account["status"] = account.passwordHash || account.emailVerifiedAt ? "active" : "invited";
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

/**
 * The company's owner takes a colleague out of the company, for someone who left. They are signed out at once and
 * can't come back in; what they did stays on record under their name. The owner's own place can't be ended here.
 */
export async function removeColleague(actor: SessionClaims, idInput: unknown): Promise<{ id: string; name: string }> {
  if (!["advertiser", "agency", "publisher", "workspace-admin"].includes(actor.portal)) throw new AccountError(403, "ROLE_FORBIDDEN", "Only brand, agency and screen owner companies have a team here.");
  const self = await store().findById(actor.sub);
  const own = (self?.memberships ?? (isSampleIdentity(actor.sub) ? actor.perspectives : [])).filter((m) => m.organizationId === actor.organizationId);
  if (!own.some((m) => m.role === "Organization Owner")) throw new AccountError(403, "ROLE_FORBIDDEN", "Only your company's owner can remove colleagues.");
  const id = typeof idInput === "string" ? idInput.trim().slice(0, 120) : "";
  if (id === actor.sub) throw new AccountError(409, "OWN_ACCOUNT", "You can't remove yourself. Ask ORKIVA if the company needs a new owner.");
  const person = id ? await store().findById(id) : null;
  const theirs = person?.memberships.filter((m) => m.organizationId === actor.organizationId) ?? [];
  if (!person || !theirs.length) {
    if (isSampleIdentity(id)) throw new AccountError(409, "SAMPLE_PERSON", "Sample people stay in the demo. Invite someone to try this.");
    throw new AccountError(404, "ACCOUNT_NOT_FOUND", "That person isn't in your company.");
  }
  if (theirs.some((m) => m.role === "Organization Owner")) throw new AccountError(409, "OWNER_STAYS", "An owner can't be removed here. Ask ORKIVA if the company needs a new owner.");
  await store().endMembership(person.id, actor.organizationId);
  await revokeAllSessionsFor(person.id);
  await dropLinks(person.email);
  logger.info({ event: "account.removed_from_company", actorId: actor.sub, organizationId: actor.organizationId, target: person.id }, "A colleague was removed from the company and signed out");
  return { id: person.id, name: person.name };
}

const COMPANY_SUSPENDED = () => new AccountError(409, "ORGANIZATION_SUSPENDED", "This company is suspended, so nobody can be invited to it. Lift the suspension first.");

export type InviteKind = "regulator" | "team" | "colleague";
/** link: only when email isn't set up, the one-time link for the inviter to pass on themselves. */
export type Invited = { email: string; kind: InviteKind; organizationId: string; organizationName: string; link?: string };

/** office: an existing government office the reviewer joins (the route looked it up), instead of a new one. */
export async function inviteMember(invitedBy: SessionClaims, input: Record<string, unknown>, office?: { organizationId: string; name: string }): Promise<Invited> {
  const email = normalizeEmail(input.email);
  const name = text(input.name, 80);
  const kind: InviteKind | null = input.kind === "team" ? "team" : input.kind === "regulator" ? "regulator" : input.kind === "colleague" ? "colleague" : null;
  if (kind === "colleague") return inviteColleague(invitedBy, email, name);
  if (invitedBy.role !== "Super Admin") throw new AccountError(403, "ROLE_FORBIDDEN", "Only an ORKIVA administrator can invite reviewers or ORKIVA staff.");
  const organizationName = kind === "team" ? "ORKIVA" : office?.name ?? text(input.organizationName, 120);
  if (!isEmailAddress(email)) throw new AccountError(422, "EMAIL_INVALID", "Enter a valid email address.");
  if (name.length < 2) throw new AccountError(422, "NAME_REQUIRED", "Enter the person's full name.");
  if (!kind) throw new AccountError(422, "KIND_INVALID", "Choose a government reviewer or an ORKIVA team member.");
  if (organizationName.length < 2) throw new AccountError(422, "ORGANIZATION_REQUIRED", "Enter the government body they review for.");
  if (kind === "team" && input.teamRole !== undefined && input.teamRole !== "support" && input.teamRole !== "finance") throw new AccountError(422, "TEAM_ROLE_INVALID", "Choose support or finance for the team member.");
  const finance = kind === "team" && input.teamRole === "finance";
  const membership: Membership = kind === "team"
    ? { organizationId: "org-orkiva", organizationName: "ORKIVA", portal: finance ? "finance" : "operations", role: finance ? "ORKIVA Finance Admin" : "Support Agent", profile: finance ? "Administrator" : "Operator" }
    : { organizationId: office?.organizationId ?? `org-gov-${randomUUID()}`, organizationName, portal: "compliance", role: "Regulator", profile: "Reviewer" };
  if (await organizationSuspended(membership.organizationId)) throw COMPANY_SUSPENDED();
  const account: Account = { id: `usr-${randomUUID()}`, email, name, passwordHash: null, status: "invited", emailVerifiedAt: null, memberships: [membership] };
  await store().create(account, kind === "team" ? "platform" : "authority");
  const link = await sendInvite(account, invitedBy.name);
  logInvite(invitedBy, kind, account.id, Boolean(link));
  return { email, kind, organizationId: membership.organizationId, organizationName: membership.organizationName, ...(link ? { link } : {}) };
}

/**
 * A company owner (brand, agency or screen owner) invites a colleague into their own
 * company. The colleague gets the same kind of access as the company itself, never an
 * owner, reviewer or ORKIVA role.
 */
async function inviteColleague(invitedBy: SessionClaims, email: string, name: string): Promise<Invited> {
  if (!isEmailAddress(email)) throw new AccountError(422, "EMAIL_INVALID", "Enter a valid email address.");
  if (name.length < 2) throw new AccountError(422, "NAME_REQUIRED", "Enter the person's full name.");
  const inviter = await store().findById(invitedBy.sub);
  const memberships: Membership[] = inviter?.memberships ?? (isSampleIdentity(invitedBy.sub) ? invitedBy.perspectives : []);
  const own = memberships.filter((m) => m.organizationId === invitedBy.organizationId);
  if (!own.some((m) => m.role === "Organization Owner"))
    throw new AccountError(403, "ROLE_FORBIDDEN", "Only your company's owner can invite colleagues.");
  const main = own.find((m) => m.portal === "advertiser" || m.portal === "agency" || m.portal === "publisher");
  if (!main) throw new AccountError(403, "ROLE_FORBIDDEN", "Only brand, agency and screen owner companies can invite colleagues here.");
  if (await organizationSuspended(main.organizationId)) throw COMPANY_SUSPENDED();
  const existing = await store().findByEmail(email);
  // Someone who was removed from this same company can be let back in; they sign in with the password they had.
  if (existing && existing.status === "active" && !existing.memberships.length && await store().returnMembership(existing.id, main.organizationId)) {
    await queueEmail(emails.securityChanged(existing.email, `${invitedBy.name} added you back to ${main.organizationName}. Sign in with the password you had.`));
    logInvite(invitedBy, "colleague", existing.id, false);
    return { email, kind: "colleague", organizationId: main.organizationId, organizationName: main.organizationName };
  }
  if (existing && !isUnclaimed(existing)) throw new AccountError(409, "ACCOUNT_EXISTS", "This person already has an ORKIVA account. They can't join a second company yet.");
  const account: Account = {
    id: `usr-${randomUUID()}`, email, name, passwordHash: null, status: "invited", emailVerifiedAt: null,
    memberships: [{ organizationId: main.organizationId, organizationName: main.organizationName, portal: main.portal, role: main.role, profile: "Operator" }],
  };
  await store().create(account, main.portal === "publisher" ? "publisher" : main.portal);
  const link = await sendInvite(account, invitedBy.name);
  logInvite(invitedBy, "colleague", account.id, Boolean(link));
  return { email, kind: "colleague", organizationId: main.organizationId, organizationName: main.organizationName, ...(link ? { link } : {}) };
}

function logInvite(invitedBy: SessionClaims, kind: InviteKind, target: string, copied: boolean) {
  logger.info({ event: copied ? "auth.invite.link_made" : "auth.invite.sent", actorId: invitedBy.sub, organizationId: invitedBy.organizationId, kind, target }, copied ? "Invitation link made to copy: email isn't set up" : "Invitation sent");
}

/** Emails the invitation. When email isn't set up it can't go, so the one-time link is handed back for the inviter to pass on. */
async function sendInvite(account: Account, invitedBy: string, mayCopy = true): Promise<string | null> {
  const copied = mayCopy && !emailReady();
  const token = newToken();
  await store().dropTokens(account.email, "invite");
  await store().addToken({ tokenHash: tokenHash(token), purpose: "invite", email: account.email, identityId: account.id, payload: !copied ? null : { name: account.name, company: "", accountType: "advertiser", passwordHash: "", copied: true }, failedAttempts: 0, expiresAt: Date.now() + LIFETIME.invite, usedAt: null, createdAt: Date.now() });
  const membership = account.memberships[0]!;
  const label = membership.role === "Regulator" ? "a government reviewer" : membership.role === "Super Admin" ? "an ORKIVA administrator" : "a member of the team";
  if (copied) return `${siteUrl()}/auth/accept-invite#token=${token}`;
  await queueEmail(emails.invite(account.email, account.name, label, membership.organizationName, invitedBy, token));
  return null;
}

/**
 * The first ORKIVA administrator. When ORKIVA_ADMIN_EMAIL is set and no
 * account uses that address yet, an invitation is sent to it at start-up.
 */
export async function bootstrapAdministrator(): Promise<void> {
  const email = normalizeEmail(process.env["ORKIVA_ADMIN_EMAIL"]);
  if (!email) return;
  if (!isEmailAddress(email)) { logger.warn({ event: "auth.bootstrap.invalid" }, "ORKIVA_ADMIN_EMAIL is not a valid email address"); return; }
  const existing = await store().findByEmail(email);
  if (existing) {
    // An invitation made while email was off is dropped from the outbox after an hour, so once email is on
    // (that takes a restart) the administrator who never got one is invited again.
    if (existing.status === "invited" && !existing.passwordHash && smtpConfigured() && !(await wasEmailedLately(email))) {
      await sendInvite(existing, "ORKIVA VISION");
      logger.info({ event: "auth.bootstrap.invited_again" }, "Invitation sent again to the first ORKIVA administrator");
    }
    return;
  }
  const account: Account = {
    id: `usr-${randomUUID()}`, email, name: text(process.env["ORKIVA_ADMIN_NAME"], 80) || "ORKIVA administrator", passwordHash: null, status: "invited", emailVerifiedAt: null,
    memberships: [{ organizationId: "org-orkiva", organizationName: "ORKIVA", portal: "admin", role: "Super Admin", profile: "Administrator" }],
  };
  await store().create(account, "platform");
  // Nobody is there to hand a link to, so this one always waits in the outbox until email works.
  await sendInvite(account, "ORKIVA VISION", false);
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

/**
 * Accounts for the Super Admin's list (the route checks the role): 50 a page, searched by name,
 * email or company, and optionally by status. Never a password, key or recovery code.
 */
export async function listAccounts(input: Record<string, unknown>): Promise<{ accounts: AccountListRow[]; total: number; page: number; pages: number }> {
  const q = text(input.q, 120);
  const status = input.status === "active" || input.status === "invited" || input.status === "suspended" ? input.status : null;
  const limit = 50;
  const page = Math.max(1, Math.min(1000, Number.parseInt(String(input.page ?? "1"), 10) || 1));
  const { rows, total } = await store().listAccounts({ q, status, limit, offset: (page - 1) * limit });
  const suspended = await suspendedOrganizations();
  const accounts = rows.map((row) => {
    const organizations = row.organizations.map((org) => ({ ...org, suspended: suspended.has(org.id) }));
    return { ...row, organizations, organizationSuspended: organizations.some((org) => org.suspended) };
  });
  return { accounts, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** Every organization with an account. Only for the ORKIVA team's customer list: callers check the team role first. */
export async function listOrganizations(): Promise<OrganizationSummary[]> {
  const suspended = await suspendedOrganizations();
  return (await store().organizations()).map((org) => (suspended.has(org.id) ? { ...org, status: "suspended" } : org));
}

/** Signs out everyone in a company and cancels their open sign-in codes and password links. For suspending it. */
export async function signOutOrganization(organizationId: string): Promise<number> {
  const people = await store().membersOf(organizationId);
  for (const person of people) {
    await revokeAllSessionsFor(person.id);
    for (const purpose of ["signin", "reset"] as const) await store().dropTokens(person.email, purpose);
  }
  return people.length;
}

export async function emailOfIdentity(identityId: string): Promise<string | null> {
  return store().emailOf(identityId);
}

/** For sign-in through another provider (UAE PASS): look an account up without a password. */
export const accountByEmail = (email: string) => store().findByEmail(normalizeEmail(email));
export const accountById = (id: string) => store().findById(id);
