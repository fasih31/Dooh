import { createHash, randomBytes, randomUUID } from "node:crypto";
import { databaseConfigured, getPool } from "@workspace/db";
import { logger } from "../lib/logger";
import { isEmailAddress, queueEmail } from "../email/mailer";
import { emails } from "../email/templates";
import { hashPassword, passwordProblem, verifyPassword } from "./passwords";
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
};
type Purpose = "signup" | "reset" | "invite";
type SignupPayload = { name: string; company: string; accountType: AccountType; passwordHash: string };
type TokenRow = { tokenHash: string; purpose: Purpose; email: string; identityId: string | null; payload: SignupPayload | null; failedAttempts: number; expiresAt: number; usedAt: number | null; createdAt: number };

const HOUR = 3_600_000;
const LIFETIME: Record<Purpose, number> = { signup: 24 * HOUR, reset: HOUR, invite: 7 * 24 * HOUR };
const MAX_LINK_ATTEMPTS = 5;

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
export const normalizeEmail = (email: unknown) => (typeof email === "string" ? email.trim().toLowerCase() : "");

// ------------------------------------------------------------------ storage

interface AccountStore {
  findByEmail(email: string): Promise<Account | null>;
  findById(id: string): Promise<Account | null>;
  create(account: Account, organizationKind: string): Promise<void>;
  update(id: string, patch: { passwordHash?: string; status?: Account["status"]; verified?: boolean }): Promise<void>;
  addToken(row: TokenRow): Promise<void>;
  getToken(hash: string, purpose: Purpose): Promise<TokenRow | null>;
  /** Marks a link used; false when someone else used it first or it expired. */
  useToken(hash: string): Promise<boolean>;
  failToken(hash: string): Promise<number>;
  dropTokens(email: string, purpose: Purpose): Promise<void>;
  latestSignup(email: string): Promise<TokenRow | null>;
  emailsFor(filter: { organizationId?: string; portals?: PortalId[]; roles?: string[] }): Promise<string[]>;
  emailOf(identityId: string): Promise<string | null>;
}

class MemoryAccounts implements AccountStore {
  accounts = new Map<string, Account>();
  tokens = new Map<string, TokenRow>();
  async findByEmail(email: string) { return [...this.accounts.values()].find((a) => a.email === email) ?? null; }
  async findById(id: string) { return this.accounts.get(id) ?? null; }
  async create(account: Account) {
    if (await this.findByEmail(account.email)) throw new AccountError(409, "ACCOUNT_EXISTS", "An account with this email already exists. Sign in instead.");
    this.accounts.set(account.id, structuredClone(account));
  }
  async update(id: string, patch: { passwordHash?: string; status?: Account["status"]; verified?: boolean }) {
    const account = this.accounts.get(id);
    if (!account) return;
    if (patch.passwordHash) account.passwordHash = patch.passwordHash;
    if (patch.status) account.status = patch.status;
    if (patch.verified && !account.emailVerifiedAt) account.emailVerifiedAt = new Date().toISOString();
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
  async emailOf(identityId: string) { return this.accounts.get(identityId)?.email ?? null; }
}

class PostgresAccounts implements AccountStore {
  private async load(where: string, value: string): Promise<Account | null> {
    const pool = getPool();
    const found = await pool.query<{ id: string; email: string; display_name: string; password_hash: string | null; status: string; email_verified_at: Date | null }>(
      `select id, email, display_name, password_hash, status, email_verified_at from identities where ${where} limit 1`, [value]);
    const row = found.rows[0];
    if (!row) return null;
    const memberships = await pool.query<{ organization_id: string; name: string; portal: PortalId; role: string; profile: PerspectiveAssignment["profile"] }>(
      `select m.organization_id, o.name, m.portal, m.role, m.profile from memberships m join organizations o on o.id=m.organization_id
       where m.identity_id=$1 and m.status='active' order by case when m.portal='workspace-admin' then 1 else 0 end, m.created_at`, [row.id]);
    return {
      id: row.id, email: row.email, name: row.display_name, passwordHash: row.password_hash,
      status: row.status === "active" ? "active" : row.status === "invited" ? "invited" : "suspended",
      emailVerifiedAt: row.email_verified_at?.toISOString() ?? null,
      memberships: memberships.rows.map((m) => ({ organizationId: m.organization_id, organizationName: m.name, portal: m.portal, role: m.role, profile: m.profile })),
    };
  }
  findByEmail(email: string) { return this.load("lower(email)=$1", email); }
  findById(id: string) { return this.load("id=$1", id); }
  async create(account: Account, organizationKind: string) {
    const client = await getPool().connect();
    try {
      await client.query("begin");
      const taken = await client.query("select 1 from identities where lower(email)=$1 for update", [account.email]);
      if (taken.rowCount) throw new AccountError(409, "ACCOUNT_EXISTS", "An account with this email already exists. Sign in instead.");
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
  async emailOf(identityId: string) {
    const result = await getPool().query<{ email: string }>("select email from identities where id=$1 and status='active'", [identityId]);
    return result.rows[0]?.email ?? null;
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
  const problem = passwordProblem(password, email, name);
  if (problem) throw new AccountError(422, "PASSWORD_WEAK", problem);
  // Hash before looking the email up, so both answers take the same time.
  const passwordHash = await hashPassword(password);
  if (await store().findByEmail(email)) {
    await queueEmail(emails.alreadyRegistered(email));
    return;
  }
  const token = newToken();
  await store().addToken({
    tokenHash: tokenHash(token), purpose: "signup", email, identityId: null,
    payload: { name, company, accountType, passwordHash }, failedAttempts: 0,
    expiresAt: Date.now() + LIFETIME.signup, usedAt: null, createdAt: Date.now(),
  });
  await queueEmail(emails.verify(email, name, token));
  logger.info({ event: "auth.signup.started", accountType }, "Sign-up waiting for email confirmation");
}

/** Sends a fresh confirmation link for the newest unfinished sign-up, if there is one. */
export async function resendSignup(emailInput: unknown): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!isEmailAddress(email)) return;
  if (await store().findByEmail(email)) return;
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
  await store().dropTokens(row.email, "signup");
  await queueEmail(emails.welcome(account.email, account.name, row.payload.accountType));
  logger.info({ event: "auth.signup.completed", actorId: account.id, organizationId }, "Account created after email confirmation");
  return issueSessionFor(account);
}

// ------------------------------------------------------------------ sign-in

export type SignInResult =
  | { ok: true; issued: { token: string; session: SessionClaims } }
  | { ok: false; code: "INVALID_CREDENTIALS" | "EMAIL_NOT_VERIFIED" | "ACCOUNT_SUSPENDED" | "INVITE_PENDING" };

export async function signInWithPassword(emailInput: unknown, password: string): Promise<SignInResult> {
  const email = normalizeEmail(emailInput);
  const account = isEmailAddress(email) ? await store().findByEmail(email) : null;
  const valid = await verifyPassword(password, account?.passwordHash ?? null);
  if (account && valid) {
    if (account.status === "suspended") return { ok: false, code: "ACCOUNT_SUSPENDED" };
    if (account.status === "invited") await store().update(account.id, { status: "active", verified: true });
    return { ok: true, issued: await issueSessionFor({ ...account, status: "active" }) };
  }
  if (account?.status === "invited" && !account.passwordHash) return { ok: false, code: "INVITE_PENDING" };
  if (!account && isEmailAddress(email)) {
    const pending = await store().latestSignup(email);
    if (pending?.payload && (await verifyPassword(password, pending.payload.passwordHash))) return { ok: false, code: "EMAIL_NOT_VERIFIED" };
  }
  return { ok: false, code: "INVALID_CREDENTIALS" };
}

// ------------------------------------------------------------------ password reset and invitations

export async function startPasswordReset(emailInput: unknown): Promise<void> {
  const email = normalizeEmail(emailInput);
  if (!isEmailAddress(email)) return;
  const account = await store().findByEmail(email);
  if (!account || account.status === "suspended") return;
  await store().dropTokens(email, "reset");
  const token = newToken();
  await store().addToken({ tokenHash: tokenHash(token), purpose: "reset", email, identityId: account.id, payload: null, failedAttempts: 0, expiresAt: Date.now() + LIFETIME.reset, usedAt: null, createdAt: Date.now() });
  await queueEmail(emails.reset(email, token));
}

/** Sets a new password from a reset or invitation link, signs the person in, and ends their other sessions. */
export async function finishPasswordLink(input: Record<string, unknown>, purpose: "reset" | "invite"): Promise<{ token: string; session: SessionClaims }> {
  const raw = typeof input.token === "string" ? input.token.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const hash = tokenHash(raw);
  const row = raw ? await store().getToken(hash, purpose) : null;
  const account = row?.identityId ? await store().findById(row.identityId) : null;
  if (!row || !account || account.status === "suspended")
    throw new AccountError(410, "LINK_EXPIRED", purpose === "invite" ? "This invitation has expired or was already used. Ask for a new one." : "This reset link has expired or was already used. Ask for a new one.");
  const problem = passwordProblem(password, account.email, account.name);
  if (problem) throw new AccountError(422, "PASSWORD_WEAK", problem);
  if (!(await store().useToken(hash))) throw new AccountError(410, "LINK_EXPIRED", "This link was already used. Ask for a new one.");
  const hadPassword = Boolean(account.passwordHash);
  await store().update(account.id, { passwordHash: await hashPassword(password), status: "active", verified: true });
  await store().dropTokens(account.email, purpose);
  await revokeAllSessionsFor(account.id);
  if (hadPassword) await queueEmail(emails.passwordChanged(account.email));
  logger.info({ event: `auth.${purpose}.completed`, actorId: account.id }, "Password set from a one-time link");
  const fresh = await store().findById(account.id);
  return issueSessionFor(fresh ?? { ...account, status: "active" });
}

export type InviteKind = "regulator" | "team";

export async function inviteMember(invitedBy: SessionClaims, input: Record<string, unknown>): Promise<{ email: string; kind: InviteKind }> {
  const email = normalizeEmail(input.email);
  const name = text(input.name, 80);
  const kind = input.kind === "team" ? "team" : input.kind === "regulator" ? "regulator" : null;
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
  return { email, kind };
}

async function sendInvite(account: Account, invitedBy: string) {
  const token = newToken();
  await store().dropTokens(account.email, "invite");
  await store().addToken({ tokenHash: tokenHash(token), purpose: "invite", email: account.email, identityId: account.id, payload: null, failedAttempts: 0, expiresAt: Date.now() + LIFETIME.invite, usedAt: null, createdAt: Date.now() });
  const membership = account.memberships[0]!;
  const label = membership.role === "Regulator" ? "a government reviewer" : "an ORKIVA administrator";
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
  await sendInvite(account, "ORKIVA GRID");
  logger.info({ event: "auth.bootstrap.invited" }, "Invitation sent to the first ORKIVA administrator");
}

// ------------------------------------------------------------------ who to email

export async function emailsForOrganization(organizationId: string, portals?: PortalId[]): Promise<string[]> {
  return store().emailsFor({ organizationId, portals });
}

export async function emailsForRole(roles: string[]): Promise<string[]> {
  return store().emailsFor({ roles });
}

export async function emailOfIdentity(identityId: string): Promise<string | null> {
  return store().emailOf(identityId);
}
