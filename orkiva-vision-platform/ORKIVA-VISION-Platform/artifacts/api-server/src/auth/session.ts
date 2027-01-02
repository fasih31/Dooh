import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { databaseConfigured, getPool } from "@workspace/db";
import { purposeKey } from "../security/purpose-key";
import { suspendedOrganizations } from "./organizations";

export type PortalId =
  | "advertiser"
  | "agency"
  | "publisher"
  | "creative"
  | "approver"
  | "finance"
  | "operations"
  | "compliance"
  | "ai-admin"
  | "workspace-admin"
  | "admin";

export type PerspectiveAssignment = {
  id: string;
  label: string;
  role: string;
  portal: PortalId;
  homePath: string;
  profile: "Owner" | "Administrator" | "Operator" | "Specialist" | "Reviewer" | "Viewer";
  organizationId: string;
  organizationName: string;
};

export type SessionClaims = {
  sub: string;
  email: string;
  name: string;
  initials: string;
  role: string;
  portal: PortalId;
  organizationId: string;
  organizationName: string;
  homePath: string;
  activePerspectiveId: string;
  profile: PerspectiveAssignment["profile"];
  perspectives: PerspectiveAssignment[];
  sessionId: string;
  authTime: number;
  issuedAt: number;
  exp: number;
};

export type DemoIdentity = Omit<SessionClaims, "activePerspectiveId" | "profile" | "perspectives" | "sessionId" | "authTime" | "issuedAt" | "exp"> & {
  password: string;
  perspectives?: readonly PerspectiveAssignment[];
};

const referenceBuild = process.env["ORKIVA_REFERENCE_BUILD"] === "true";
const DEMO_PASSWORD = process.env["ORKIVA_DEMO_PASSWORD"] ?? "";
const SESSION_TTL_SECONDS = 2 * 60 * 60;
const SESSION_IDLE_SECONDS = 45 * 60;
const DEV_SECRET = "orkiva-grid-reference-session-key-change-before-deployment";
const revokedSessions = new Set<string>();
const activeSessions = new Map<string, { sub: string; authTime: number; lastSeenAt: number; expiresAt: number }>();
const registeredIdentities = new Map<string, DemoIdentity>();
const requestSession = Symbol("orkiva.request.session");
type SessionRequest = Request & { [requestSession]?: SessionClaims | null };

export const demoIdentities: readonly DemoIdentity[] = process.env["ORKIVA_REFERENCE_BUILD"] === "true" ? [
  { sub: "usr-advertiser", email: "advertiser@northstar.demo", password: DEMO_PASSWORD, name: "Mara Sato", initials: "MS", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail", homePath: "/app/advertiser" },
  {
    sub: "usr-advertiser-smb", email: "smb@harborcoffee.demo", password: DEMO_PASSWORD, name: "Rami Aziz", initials: "RA", role: "Advertiser — Individual / SMB", portal: "advertiser", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee", homePath: "/app/advertiser",
    perspectives: [
      { id: "harbor-advertiser", label: "Advertiser", role: "Advertiser — Individual / SMB", portal: "advertiser", homePath: "/app/advertiser", profile: "Owner", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee" },
      { id: "harbor-workspace-owner", label: "Workspace administration", role: "Organization Owner", portal: "workspace-admin", homePath: "/app/workspace-admin", profile: "Owner", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee" },
      { id: "harbor-creative", label: "Creative", role: "Creative / Designer", portal: "creative", homePath: "/app/creative", profile: "Specialist", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee" },
      { id: "harbor-approver", label: "Approvals", role: "Client Approver", portal: "approver", homePath: "/app/approvals", profile: "Reviewer", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee" },
      { id: "harbor-finance", label: "Finance", role: "Finance / Billing User", portal: "finance", homePath: "/app/finance", profile: "Specialist", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee" },
    ],
  },
  { sub: "usr-advertiser-brand", email: "brand@northstar.demo", password: DEMO_PASSWORD, name: "Sofia Bennett", initials: "SB", role: "Advertiser — Brand", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail", homePath: "/app/advertiser", perspectives: [
      { id: "northstar-main", label: "Advertiser", role: "Advertiser — Brand", portal: "advertiser", homePath: "/app/advertiser", profile: "Owner", organizationId: "org-northstar", organizationName: "Northstar Retail" },
      { id: "northstar-workspace-owner", label: "Workspace administration", role: "Organization Owner", portal: "workspace-admin", homePath: "/app/workspace-admin", profile: "Owner", organizationId: "org-northstar", organizationName: "Northstar Retail" },
    ] },
  { sub: "usr-advertiser-enterprise", email: "enterprise@meridian.demo", password: DEMO_PASSWORD, name: "Kenji Watanabe", initials: "KW", role: "Advertiser — Enterprise", portal: "advertiser", organizationId: "org-meridian", organizationName: "Meridian Global", homePath: "/app/advertiser" },
  { sub: "usr-agency-user", email: "agency-user@atlas.demo", password: DEMO_PASSWORD, name: "Noor Saleh", initials: "NS", role: "Agency User", portal: "agency", organizationId: "org-atlas", organizationName: "Atlas Media Partners", homePath: "/app/agency" },
  { sub: "usr-agency", email: "agency@atlas.demo", password: DEMO_PASSWORD, name: "Daniel Cho", initials: "DC", role: "Agency Manager", portal: "agency", organizationId: "org-atlas", organizationName: "Atlas Media Partners", homePath: "/app/agency", perspectives: [
      { id: "atlas-main", label: "Agency", role: "Agency Manager", portal: "agency", homePath: "/app/agency", profile: "Owner", organizationId: "org-atlas", organizationName: "Atlas Media Partners" },
      { id: "atlas-workspace-owner", label: "Workspace administration", role: "Organization Owner", portal: "workspace-admin", homePath: "/app/workspace-admin", profile: "Owner", organizationId: "org-atlas", organizationName: "Atlas Media Partners" },
    ] },
  { sub: "usr-agency-admin", email: "agency-admin@atlas.demo", password: DEMO_PASSWORD, name: "Priya Raman", initials: "PR", role: "Agency Administrator", portal: "agency", organizationId: "org-atlas", organizationName: "Atlas Media Partners", homePath: "/app/agency" },
  { sub: "usr-media-owner", email: "owner@marinamedia.demo", password: DEMO_PASSWORD, name: "Yousef Mansour", initials: "YM", role: "Publisher / Media Owner", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network", homePath: "/app/publisher", perspectives: [
      { id: "marina-main", label: "Screen owner", role: "Publisher / Media Owner", portal: "publisher", homePath: "/app/publisher", profile: "Owner", organizationId: "org-marina", organizationName: "Marina Media Network" },
      { id: "marina-workspace-owner", label: "Workspace administration", role: "Organization Owner", portal: "workspace-admin", homePath: "/app/workspace-admin", profile: "Owner", organizationId: "org-marina", organizationName: "Marina Media Network" },
    ] },
  { sub: "usr-publisher", email: "publisher@marinamedia.demo", password: DEMO_PASSWORD, name: "Omar Khalid", initials: "OK", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network", homePath: "/app/publisher" },
  { sub: "usr-publisher-admin", email: "publisher-admin@marinamedia.demo", password: DEMO_PASSWORD, name: "Hana Qureshi", initials: "HQ", role: "Publisher Administrator", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network", homePath: "/app/publisher" },
  { sub: "usr-venue-owner", email: "venue@assemblyhouse.demo", password: DEMO_PASSWORD, name: "Elias Moore", initials: "EM", role: "Venue Owner / Partner", portal: "publisher", organizationId: "org-assembly-house", organizationName: "Assembly House", homePath: "/app/publisher" },
  { sub: "usr-creative", email: "creative@northstar.demo", password: DEMO_PASSWORD, name: "Layla Noor", initials: "LN", role: "Creative / Designer", portal: "creative", organizationId: "org-northstar", organizationName: "Northstar Retail", homePath: "/app/creative" },
  { sub: "usr-approver", email: "approver@northstar.demo", password: DEMO_PASSWORD, name: "Amira Haddad", initials: "AH", role: "Client Approver", portal: "approver", organizationId: "org-northstar", organizationName: "Northstar Retail", homePath: "/app/approvals" },
  { sub: "usr-billing", email: "billing@northstar.demo", password: DEMO_PASSWORD, name: "Luca Rossi", initials: "LR", role: "Finance / Billing User", portal: "finance", organizationId: "org-northstar", organizationName: "Northstar Retail", homePath: "/app/finance" },
  { sub: "usr-finance", email: "finance@marinamedia.demo", password: DEMO_PASSWORD, name: "Sara Malik", initials: "SM", role: "Publisher Finance User", portal: "finance", organizationId: "org-marina", organizationName: "Marina Media Network", homePath: "/app/finance" },
  { sub: "usr-compliance-reviewer", email: "reviewer@northstar.demo", password: DEMO_PASSWORD, name: "Mina Park", initials: "MP", role: "Compliance Reviewer", portal: "compliance", organizationId: "org-northstar", organizationName: "Northstar Retail", homePath: "/app/compliance" },
  { sub: "usr-noc", email: "noc@orkiva.demo", password: DEMO_PASSWORD, name: "Nadia Rahman", initials: "NR", role: "Operations / NOC User", portal: "operations", organizationId: "org-orkiva-ops", organizationName: "ORKIVA Operations", homePath: "/app/operations" },
  { sub: "usr-support", email: "support@orkiva.demo", password: DEMO_PASSWORD, name: "Jon Bell", initials: "JB", role: "Support Agent", portal: "operations", organizationId: "org-orkiva-ops", organizationName: "ORKIVA Operations", homePath: "/app/operations" },
  { sub: "usr-internal-admin", email: "internal-admin@orkiva.demo", password: DEMO_PASSWORD, name: "Ava Morgan", initials: "AM", role: "Internal ORKIVA Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA", homePath: "/app/admin" },
  { sub: "usr-finance-admin", email: "finance-admin@orkiva.demo", password: DEMO_PASSWORD, name: "Tariq Bashir", initials: "TB", role: "ORKIVA Finance Admin", portal: "finance", organizationId: "org-orkiva", organizationName: "ORKIVA", homePath: "/app/finance" },
  { sub: "usr-compliance", email: "compliance@orkiva.demo", password: DEMO_PASSWORD, name: "Zara Rahim", initials: "ZR", role: "ORKIVA Compliance Admin", portal: "compliance", organizationId: "org-orkiva", organizationName: "ORKIVA", homePath: "/app/compliance" },
  { sub: "usr-ai-admin", email: "ai-admin@orkiva.demo", password: DEMO_PASSWORD, name: "Leena Shah", initials: "LS", role: "ORKIVA AI Administrator", portal: "ai-admin", organizationId: "org-orkiva", organizationName: "ORKIVA", homePath: "/app/ai-control" },
  { sub: "usr-admin", email: "admin@orkiva.demo", password: DEMO_PASSWORD, name: "Farid Rahman", initials: "FR", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA", homePath: "/app/admin" },
  { sub: "usr-regulator", email: "regulator@authority.demo", password: DEMO_PASSWORD, name: "Khalid Al Mansoori", initials: "KA", role: "Regulator", portal: "compliance", organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator" },
  // A second government office for the demo, set to review Saudi Arabia (deploy/sandbox/seed.mjs).
  { sub: "usr-regulator-sa", email: "reviewer-sa@authority.demo", password: DEMO_PASSWORD, name: "Faisal Al Qahtani", initials: "FQ", role: "Regulator", portal: "compliance", organizationId: "org-demo-authority-sa", organizationName: "Demo Saudi Advertising Authority", homePath: "/app/regulator" },
  { sub: "usr-super-admin", email: "super-admin@orkiva.demo", password: DEMO_PASSWORD, name: "Maya Chen", initials: "MC", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA", homePath: "/app/admin" },
] as const : [];

function secret(): string {
  const configured = process.env["ORKIVA_SESSION_SECRET"];
  if (!configured && process.env["NODE_ENV"] === "production") throw new Error("ORKIVA_SESSION_SECRET is required in production");
  return configured ?? DEV_SECRET;
}

function encode(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function sign(payload: string): string {
  return createHmac("sha256", purposeKey(secret(), "session")).update(payload).digest("base64url");
}

const startedAt = Date.now();
/** Sessions signed before each purpose had its own key still work. None of them outlives the first two hours after a start. */
function signedRight(payload: string, signature: string): boolean {
  if (constantTimeEqual(signature, sign(payload))) return true;
  return Date.now() - startedAt < SESSION_TTL_SECONDS * 1000 && constantTimeEqual(signature, createHmac("sha256", secret()).update(payload).digest("base64url"));
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function assignmentId(portal: PortalId, role: string, organizationId: string): string {
  // Encode the complete membership tuple; no organization or role is truncated.
  return `membership-${Buffer.from(JSON.stringify([organizationId, portal, role])).toString("base64url")}`;
}

function profileFor(role: string, portal: PortalId): PerspectiveAssignment["profile"] {
  if (role === "Organization Owner" || role.includes("Individual / SMB")) return "Owner";
  if (role.includes("Administrator") || role === "Super Admin" || role.includes("Admin")) return "Administrator";
  if (portal === "operations" || portal === "publisher") return "Operator";
  if (portal === "approver" || portal === "compliance") return "Reviewer";
  return "Specialist";
}

function labelFor(portal: PortalId): string {
  return ({
    advertiser: "Advertiser", agency: "Agency", publisher: "Publisher operations", creative: "Creative", approver: "Approvals", finance: "Finance", operations: "Network operations", compliance: "Compliance", "ai-admin": "AI governance", "workspace-admin": "Workspace administration", admin: "Platform administration",
  } satisfies Record<PortalId, string>)[portal];
}

function perspectivesForIdentity(identity: DemoIdentity): PerspectiveAssignment[] {
  if (identity.perspectives?.length) return identity.perspectives.map((item) => ({ ...item }));
  return [{
    id: assignmentId(identity.portal, identity.role, identity.organizationId),
    label: labelFor(identity.portal),
    role: identity.role,
    portal: identity.portal,
    homePath: identity.homePath,
    profile: profileFor(identity.role, identity.portal),
    organizationId: identity.organizationId,
    organizationName: identity.organizationName,
  }];
}

/** One of the self-serve demo's sample people. Always false outside the reference build, where the list is empty. */
export const isSampleIdentity = (sub: string): boolean => demoIdentities.some((candidate) => candidate.sub === sub);

function identityBySub(sub: string): DemoIdentity | undefined {
  return demoIdentities.find((candidate) => candidate.sub === sub) ?? registeredIdentities.get(sub);
}

export function createSession(identity: DemoIdentity, perspectiveId?: string, inheritedAuthTime?: number): { token: string; session: SessionClaims } {
  const now = Math.floor(Date.now() / 1000);
  const perspectives = perspectivesForIdentity(identity);
  const matches = perspectiveId === undefined ? perspectives.slice(0, 1) : perspectives.filter((item) => item.id === perspectiveId);
  const active = matches.length === 1 ? matches[0] : undefined;
  if (!active) throw new Error("At least one authorized perspective is required");
  const session: SessionClaims = {
    sub: identity.sub,
    email: identity.email,
    name: identity.name,
    initials: identity.initials,
    role: active.role,
    portal: active.portal,
    organizationId: active.organizationId,
    organizationName: active.organizationName,
    homePath: active.homePath,
    activePerspectiveId: active.id,
    profile: active.profile,
    perspectives,
    sessionId: randomUUID(),
    authTime: inheritedAuthTime ?? now,
    issuedAt: now,
    // Counted from the sign-in itself, so switching role never makes a session last longer.
    exp: (inheritedAuthTime ?? now) + SESSION_TTL_SECONDS,
  };
  activeSessions.set(session.sessionId, { sub: session.sub, authTime: session.authTime, lastSeenAt: now, expiresAt: session.exp });
  const payload = encode(session);
  return { token: `${payload}.${sign(payload)}`, session };
}

export function verifySessionToken(token: string): SessionClaims | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra || !signedRight(payload, signature)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionClaims;
    const now = Math.floor(Date.now() / 1000);
    if (!claims.sessionId || !claims.sub || !claims.role || !claims.portal || !claims.activePerspectiveId || claims.exp <= now) return null;
    if (revokedSessions.has(claims.sessionId)) return null;
    const registry = activeSessions.get(claims.sessionId);
    if (!registry || registry.sub !== claims.sub || registry.expiresAt <= now || now - registry.lastSeenAt > SESSION_IDLE_SECONDS) {
      activeSessions.delete(claims.sessionId);
      return null;
    }
    const identity = identityBySub(claims.sub);
    if (!identity) return null;
    const currentPerspectives = perspectivesForIdentity(identity);
    const current = currentPerspectives.find((item) => item.id === claims.activePerspectiveId);
    if (!current || current.role !== claims.role || current.portal !== claims.portal || current.organizationId !== claims.organizationId) return null;
    registry.lastSeenAt = now;
    claims.perspectives = currentPerspectives;
    return claims;
  } catch {
    return null;
  }
}

function decodeVerifiedClaims(token: string): SessionClaims | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra || !signedRight(payload, signature)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SessionClaims;
    const now = Math.floor(Date.now() / 1000);
    if (!claims.sessionId || !claims.sub || !claims.role || !claims.portal || !claims.activePerspectiveId || claims.exp <= now) return null;
    return claims;
  } catch { return null; }
}

async function resolveDatabaseSession(token: string): Promise<SessionClaims | null> {
  const claims = decodeVerifiedClaims(token);
  if (!claims) return null;
  const result = await getPool().query<{
    sessionId: string; identityId: string; email: string; displayName: string; organizationId: string; organizationName: string;
    portal: PortalId; role: string; profile: PerspectiveAssignment["profile"]; seenLately: boolean;
  }>(`select s.id::text as "sessionId", s.last_seen_at > now()-interval '1 minute' as "seenLately", i.id as "identityId", i.email, i.display_name as "displayName",
      m.organization_id as "organizationId", o.name as "organizationName", m.portal, m.role, m.profile
    from sessions s join identities i on i.id=s.identity_id join memberships m on m.identity_id=i.id join organizations o on o.id=m.organization_id
    where s.id=$1::uuid and s.identity_id=$2 and s.revoked_at is null and s.expires_at>now() and s.last_seen_at>now()-interval '45 minutes'
      and i.status='active' and m.status='active'
      and not exists (select 1 from orkiva_records r where r.kind='setting' and r.id='suspended-organization:'||m.organization_id and r.status='organization-suspended')
    order by m.created_at`, [claims.sessionId, claims.sub]);
  if (!result.rows.length) return null;
  const active = result.rows.find((row) => row.organizationId === claims.organizationId && row.portal === claims.portal && row.role === claims.role);
  if (!active) return null;
  const perspectives = result.rows.map((row) => ({
    id: assignmentId(row.portal, row.role, row.organizationId), label: labelFor(row.portal), role: row.role, portal: row.portal,
    homePath: homePathFor(row.portal, row.role),
    profile: row.profile, organizationId: row.organizationId, organizationName: row.organizationName,
  }));
  // Written at most once a minute: a page that sends ten requests at once needs one note that the person is here.
  if (!active.seenLately) await getPool().query("update sessions set last_seen_at=now() where id=$1::uuid", [claims.sessionId]);
  return { ...claims, activePerspectiveId: assignmentId(active.portal, active.role, active.organizationId), email: active.email, name: active.displayName, initials: active.displayName.split(/\s+/).slice(0,2).map((part) => part[0]?.toUpperCase()).join(""), organizationName: active.organizationName, profile: active.profile, perspectives };
}

/** Without a database: a session in a suspended company is no session, and the person's other companies stay open to them. */
async function withoutSuspended(claims: SessionClaims | null): Promise<SessionClaims | null> {
  if (!claims) return null;
  const suspended = await suspendedOrganizations();
  if (suspended.has(claims.organizationId)) return null;
  return suspended.size ? { ...claims, perspectives: claims.perspectives.filter((item) => !suspended.has(item.organizationId)) } : claims;
}

export async function resolveRequestSession(req: Request, _res: Response, next: NextFunction) {
  const authorization = req.header("authorization");
  if (!authorization?.startsWith("Bearer ")) { (req as SessionRequest)[requestSession] = null; return next(); }
  try {
    (req as SessionRequest)[requestSession] = databaseConfigured()
      ? await resolveDatabaseSession(authorization.slice(7).trim())
      : await withoutSuspended(verifySessionToken(authorization.slice(7).trim()));
    return next();
  } catch (error) { return next(error); }
}

export async function persistSession(session: SessionClaims): Promise<void> {
  if (!databaseConfigured()) return;
  await getPool().query(`insert into sessions(id,identity_id,organization_id,active_portal,auth_time,last_seen_at,expires_at)
    values($1::uuid,$2,$3,$4,to_timestamp($5),now(),to_timestamp($6))
    on conflict(id) do update set organization_id=excluded.organization_id,active_portal=excluded.active_portal,last_seen_at=now(),expires_at=excluded.expires_at,revoked_at=null`,
    [session.sessionId, session.sub, session.organizationId, session.portal, session.authTime, session.exp]);
}

export async function persistSessionRevocation(session: SessionClaims): Promise<void> {
  if (!databaseConfigured()) return;
  await getPool().query("update sessions set revoked_at=now() where id=$1::uuid and identity_id=$2", [session.sessionId, session.sub]);
}

export function authenticateDemoIdentity(email: string, password: string): DemoIdentity | null {
  const normalizedEmail = email.trim().toLowerCase();
  const identity = demoIdentities.find((candidate) => candidate.email.toLowerCase() === normalizedEmail)
    ?? [...registeredIdentities.values()].find((candidate) => candidate.email.toLowerCase() === normalizedEmail);
  // An identity with no password set (a self-registered or switched account, or a demo
  // persona when no demo password is configured) never signs in with a password.
  const usable = Boolean(identity?.password) && password.length > 0;
  const valid = constantTimeEqual(password, usable ? identity!.password : `\u0000${randomUUID()}`);
  return identity && usable && valid ? identity : null;
}

export function getSessionClaims(req: Request): SessionClaims | null {
  const resolved = (req as SessionRequest)[requestSession];
  if (resolved !== undefined) return resolved;
  const authorization = req.header("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  return verifySessionToken(authorization.slice(7).trim());
}

export function requireSession(req: Request, res: Response): SessionClaims | null {
  const session = getSessionClaims(req);
  if (!session) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="ORKIVA VISION"');
    res.status(401).json({ error: "A valid ORKIVA session is required", code: "AUTH_REQUIRED" });
    return null;
  }
  return session;
}

const ROLE_ALIASES: Record<string, string> = {
  "Advertiser — Individual / SMB": "Campaign Manager",
  "Advertiser — Brand": "Campaign Manager",
  "Advertiser — Enterprise": "Campaign Manager",
  "Agency User": "Campaign Manager",
  "Agency Manager": "Campaign Manager",
  "Agency Administrator": "Campaign Manager",
  "Publisher / Media Owner": "Publisher Operations",
  "Venue Owner / Partner": "Publisher Operations",
  "Publisher Operations User": "Publisher Operations",
  "Publisher Administrator": "Publisher Operations",
  "Publisher Finance User": "Publisher Finance",
  "Finance / Billing User": "Publisher Finance",
  "ORKIVA Finance Admin": "Publisher Finance",
  "Operations / NOC User": "Operations / NOC",
  "Support Agent": "Operations / NOC",
  "ORKIVA AI Administrator": "AI Administrator",
  "ORKIVA Platform Administrator": "ORKIVA Admin",
  "Internal ORKIVA Admin": "ORKIVA Admin",
  "ORKIVA Compliance Admin": "Compliance Reviewer",
  "Super Admin": "ORKIVA Admin",
};

export function effectiveRoleOf(role: string): string {
  return ROLE_ALIASES[role] ?? role;
}

export function requireRoles(req: Request, res: Response, allowedRoles: readonly string[]): SessionClaims | null {
  const session = requireSession(req, res);
  if (!session) return null;
  const effectiveRole = effectiveRoleOf(session.role);
  if (!allowedRoles.includes(session.role) && !allowedRoles.includes(effectiveRole)) {
    res.status(403).json({ error: "Your assigned role does not permit this action", code: "ROLE_FORBIDDEN", required: allowedRoles });
    return null;
  }
  return session;
}

export function revokeSession(session: SessionClaims): void {
  revokedSessions.add(session.sessionId);
  activeSessions.delete(session.sessionId);
}

export function switchSessionPerspective(session: SessionClaims, perspectiveId: string): { token: string; session: SessionClaims } | null {
  const identity = identityBySub(session.sub);
  if (!identity || perspectivesForIdentity(identity).filter((item) => item.id === perspectiveId).length !== 1) return null;
  revokeSession(session);
  return createSession(identity, perspectiveId, session.authTime);
}

export async function switchDurableSessionPerspective(session: SessionClaims, perspectiveId: string): Promise<{ token: string; session: SessionClaims } | null> {
  const targets = session.perspectives.filter((item) => item.id === perspectiveId);
  if (targets.length !== 1) return null;
  const target = targets[0]!;
  await persistSessionRevocation(session);
  revokeSession(session);
  const identity: DemoIdentity = {
    sub: session.sub, email: session.email, password: "", name: session.name, initials: session.initials,
    role: target.role, portal: target.portal, organizationId: target.organizationId, organizationName: target.organizationName,
    homePath: target.homePath, perspectives: session.perspectives,
  };
  registeredIdentities.set(identity.sub, identity);
  const issued = createSession(identity, perspectiveId, session.authTime);
  await persistSession(issued.session);
  return issued;
}

export function sessionSecurity(session: SessionClaims) {
  const registry = activeSessions.get(session.sessionId);
  return {
    authentication: "Signed bearer session",
    rotation: "Rotated on perspective switch",
    absoluteExpiresAt: new Date(session.exp * 1000).toISOString(),
    idleTimeoutMinutes: SESSION_IDLE_SECONDS / 60,
    lastSeenAt: registry ? new Date(registry.lastSeenAt * 1000).toISOString() : null,
    activePerspectiveId: session.activePerspectiveId,
    assignedPerspectiveCount: session.perspectives.length,
  };
}

export function publicDemoIdentities() {
  return demoIdentities.map(({ password: _password, perspectives: _perspectives, ...identity }) => ({ ...identity, perspectives: perspectivesForIdentity({ ...identity, password: "", perspectives: _perspectives }) }));
}

export function createReferenceRegistration(input: { name: string; email: string; company: string; accountType: "advertiser" | "agency" | "publisher" }) {
  const portal = input.accountType;
  const role = portal === "agency" ? "Agency Administrator" : portal === "publisher" ? "Publisher Administrator" : "Advertiser — Brand";
  // Ids never come from the email: an address like admin@ must not land on an existing account or the ORKIVA team's ids.
  const suffix = `reg-${randomUUID()}`;
  const initials = input.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "OR";
  const organizationId = `org-${suffix}`;
  const identity: DemoIdentity = {
    sub: `usr-${suffix}`,
    email: input.email,
    password: "",
    name: input.name,
    initials,
    role,
    portal,
    organizationId,
    organizationName: input.company,
    homePath: `/app/${portal}`,
    perspectives: [
      { id: `${suffix}-${portal}`, label: labelFor(portal), role, portal, homePath: `/app/${portal}`, profile: "Administrator", organizationId, organizationName: input.company },
      { id: `${suffix}-workspace-owner`, label: "Workspace administration", role: "Organization Owner", portal: "workspace-admin", homePath: "/app/workspace-admin", profile: "Owner", organizationId, organizationName: input.company },
    ],
  };
  registeredIdentities.set(identity.sub, identity);
  return createSession(identity);
}

export const demoPassword = DEMO_PASSWORD;

/** Home page for a portal, the same rule the database sessions use. */
export function homePathFor(portal: PortalId, role = ""): string {
  if (role === "Regulator") return "/app/regulator";
  return portal === "admin" ? "/app/admin" : portal === "workspace-admin" ? "/app/workspace-admin" : `/app/${portal}`;
}

/** A perspective built the same way database sessions build theirs, so both modes agree on ids. */
export function perspectiveFor(input: { portal: PortalId; role: string; profile?: PerspectiveAssignment["profile"]; organizationId: string; organizationName: string }): PerspectiveAssignment {
  return {
    id: assignmentId(input.portal, input.role, input.organizationId),
    label: labelFor(input.portal),
    role: input.role,
    portal: input.portal,
    homePath: homePathFor(input.portal, input.role),
    profile: input.profile ?? profileFor(input.role, input.portal),
    organizationId: input.organizationId,
    organizationName: input.organizationName,
  };
}

/** Keep an account in memory so its signed sessions verify when no database is configured. */
export function rememberIdentity(identity: DemoIdentity): void {
  registeredIdentities.set(identity.sub, identity);
}

/** End every other session of one person and keep the one they are using ("sign out other devices"). */
export async function revokeOtherSessionsFor(sub: string, keepSessionId: string): Promise<number> {
  let count = 0;
  for (const [sessionId, entry] of activeSessions) {
    if (entry.sub !== sub || sessionId === keepSessionId) continue;
    activeSessions.delete(sessionId);
    revokedSessions.add(sessionId);
    count += 1;
  }
  if (databaseConfigured()) {
    const result = await getPool().query("update sessions set revoked_at=now() where identity_id=$1 and revoked_at is null and id<>$2::uuid", [sub, keepSessionId]);
    count = Math.max(count, result.rowCount ?? 0);
  }
  return count;
}

/** End every session of one person, for example after a password change. */
export async function revokeAllSessionsFor(sub: string): Promise<void> {
  for (const [sessionId, entry] of activeSessions) {
    if (entry.sub !== sub) continue;
    activeSessions.delete(sessionId);
    revokedSessions.add(sessionId);
  }
  if (databaseConfigured()) await getPool().query("update sessions set revoked_at=now() where identity_id=$1 and revoked_at is null", [sub]);
}
