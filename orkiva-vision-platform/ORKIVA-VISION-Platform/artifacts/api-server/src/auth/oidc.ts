import { purposeKey } from "../security/purpose-key";
import { createHmac, createPublicKey, createVerify, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { logger } from "../lib/logger";
import { AccountError, provisionOidcAccount, signInMethodOf, startSignInChallenge } from "./accounts";

const tenantId = () => process.env["ENTRA_TENANT_ID"]?.trim();
// On-premises: point OIDC_ISSUER at the organisation's own sign-in server (AD FS, Keycloak, UAE PASS or any
// OpenID Connect provider). The Microsoft cloud is then never called.
const issuerOverride = () => process.env["OIDC_ISSUER"]?.trim().replace(/\/$/, "") || "";
const clientId = () => (process.env["OIDC_CLIENT_ID"] ?? process.env["ENTRA_CLIENT_ID"])?.trim();
const clientSecret = () => (process.env["OIDC_CLIENT_SECRET"] ?? process.env["ENTRA_CLIENT_SECRET"])?.trim();

type Provider = { issuer: string; authorize: string; token: string; jwks: string; scope: string; microsoft: boolean };
let discovered: { issuer: string; value: Provider; at: number } | null = null;

/** Where to send people to sign in, from the Microsoft cloud tenant or from the issuer's own discovery document. */
async function provider(): Promise<Provider> {
  const issuer = issuerOverride();
  if (!issuer) {
    const tid = tenantId()!;
    return {
      issuer: `https://login.microsoftonline.com/${tid}/v2.0`,
      authorize: `https://login.microsoftonline.com/${tid}/oauth2/v2.0/authorize`,
      token: `https://login.microsoftonline.com/${tid}/oauth2/v2.0/token`,
      jwks: `https://login.microsoftonline.com/${tid}/discovery/v2.0/keys`,
      scope: "openid profile email User.Read",
      microsoft: true,
    };
  }
  if (discovered && discovered.issuer === issuer && Date.now() - discovered.at < 60 * 60 * 1000) return discovered.value;
  const response = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("Unable to load the sign-in server's settings");
  const doc = await response.json() as Record<string, unknown>;
  const pick = (key: string) => {
    const value = doc[key];
    if (typeof value !== "string" || !/^https:\/\//.test(value)) throw new Error(`Sign-in server settings lack ${key}`);
    return value;
  };
  if (String(doc["issuer"] ?? "").replace(/\/$/, "") !== issuer) throw new Error("Sign-in server issuer does not match OIDC_ISSUER");
  const value: Provider = { issuer: String(doc["issuer"]), authorize: pick("authorization_endpoint"), token: pick("token_endpoint"), jwks: pick("jwks_uri"), scope: "openid profile email", microsoft: false };
  discovered = { issuer, value, at: Date.now() };
  return value;
}

/**
 * True when single sign-on is set up, through the Microsoft cloud or an on-premises issuer. The group
 * whose members may sign in (ORKIVA_SUPER_ADMIN_GROUP_ID) is part of the setup: without it nobody can.
 */
export function oidcConfigured(): boolean {
  return Boolean((tenantId() || issuerOverride()) && clientId() && clientSecret() && requiredGroupId());
}
const redirectUri = () => (process.env["OIDC_REDIRECT_URI"] ?? process.env["ENTRA_REDIRECT_URI"])?.trim() || `${process.env["PUBLIC_API_URL"]?.trim() || "https://api-digital.orkiva.io"}/api/auth/oidc/callback`;
const siteUrl = () => process.env["PUBLIC_SITE_URL"]?.trim() || "https://digital.orkiva.io";
// No built-in fallback: if the group isn't set, single sign-on stays off (fail closed).
const requiredGroupId = () => (process.env["ORKIVA_SUPER_ADMIN_GROUP_ID"]?.trim() ?? "").toLowerCase();
const STATE_TTL_MS = 10 * 60 * 1000;

function stateSecret() {
  const value = process.env.ORKIVA_SESSION_SECRET;
  if (!value) throw new Error("ORKIVA_SESSION_SECRET is required for OIDC state protection");
  return value;
}

function issueState() {
  const payload = Buffer.from(JSON.stringify({ nonce: randomBytes(32).toString("base64url"), issuedAt: Date.now(), random: randomBytes(24).toString("base64url") })).toString("base64url");
  const signature = createHmac("sha256", purposeKey(stateSecret(), "oidc-state")).update(payload).digest("base64url");
  const token = `${payload}.${signature}`;
  return { token, nonce: (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { nonce: string }).nonce };
}

function verifyState(token: string): { nonce: string; issuedAt: number } | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", purposeKey(stateSecret(), "oidc-state")).update(payload).digest("base64url");
  const suppliedBytes = Buffer.from(signature); const expectedBytes = Buffer.from(expected);
  if (suppliedBytes.length !== expectedBytes.length || !timingSafeEqual(suppliedBytes, expectedBytes)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { nonce: string; issuedAt: number };
    return typeof value.nonce === "string" && Number.isFinite(value.issuedAt) && Date.now() - value.issuedAt <= STATE_TTL_MS ? value : null;
  } catch { return null; }
}

const configured = oidcConfigured;

/** Multi-factor sign-in at Microsoft is required on the live site unless ENTRA_REQUIRE_MFA=false says otherwise. */
export function mfaRequired(): boolean {
  const setting = process.env["ENTRA_REQUIRE_MFA"]?.trim().toLowerCase();
  if (setting === "true") return true;
  if (setting === "false") return false;
  return process.env["NODE_ENV"] === "production";
}

function mfaSatisfied(claims: Record<string, unknown>): boolean {
  if (!mfaRequired()) return true;
  const amr = Array.isArray(claims.amr) ? claims.amr.filter((item): item is string => typeof item === "string") : [];
  const acrs = Array.isArray(claims.acrs) ? claims.acrs.filter((item): item is string => typeof item === "string") : [];
  const requiredAcrs = (process.env.ENTRA_REQUIRED_ACRS ?? "c1").split(",").map((item) => item.trim()).filter(Boolean);
  return amr.includes("mfa") || requiredAcrs.some((value) => acrs.includes(value));
}

function cookieValue(req: Request, name: string): string | undefined {
  const raw = req.headers.cookie || "";
  const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : undefined;
}

function stateCookieSecurity(): string {
  const callback = new URL(redirectUri());
  if (callback.protocol === "https:") return "; Secure";
  const loopback = callback.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(callback.hostname);
  if (process.env.NODE_ENV !== "production" && loopback) return "";
  throw new Error("OIDC redirect URI must use HTTPS outside loopback development");
}

function clearStateCookie(res: Response) {
  res.setHeader("Set-Cookie", `orkiva_oidc_state=; Max-Age=0; Path=/api/auth; HttpOnly; SameSite=Lax${stateCookieSecurity()}`);
}

function b64Json(value: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Record<string, unknown>;
}

async function validateIdToken(token: string, nonce: string, idp: Provider): Promise<Record<string, unknown>> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed identity token");
  const header = b64Json(parts[0]);
  const claims = b64Json(parts[1]);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== idp.issuer || !audience.includes(clientId()) || claims.nonce !== nonce) throw new Error("Identity token claims rejected");
  if (typeof claims.exp !== "number" || claims.exp <= Math.floor(Date.now() / 1000)) throw new Error("Identity token expired");
  if (header.alg !== "RS256") throw new Error("Identity token algorithm rejected");
  const jwks = await fetch(idp.jwks, { signal: AbortSignal.timeout(10_000) }).then(async (response) => {
    if (!response.ok) throw new Error("Unable to load identity provider keys");
    return response.json() as Promise<{ keys?: Array<Record<string, unknown>> }>;
  });
  const jwk = jwks.keys?.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new Error("Identity token signing key not found");
  const key = cryptoKeyFromJwk(jwk);
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  if (!verifier.verify(key, Buffer.from(parts[2], "base64url"))) throw new Error("Identity token signature rejected");
  return claims;
}

function cryptoKeyFromJwk(jwk: Record<string, unknown>) {
  return createPublicKey({ key: jwk, format: "jwk" });
}

async function hasRequiredGroup(claims: Record<string, unknown>, accessToken: string, idp: Provider): Promise<boolean> {
  const expected = requiredGroupId();
  if (!expected) return false;
  const groups = Array.isArray(claims.groups) ? claims.groups.filter((item): item is string => typeof item === "string") : [];
  if (groups.some((item) => item.toLowerCase() === expected)) return true;
  // Group overage tokens omit groups and require a Graph lookup. Other sign-in servers must put groups in the token.
  if (!idp.microsoft) return false;
  const response = await fetch("https://graph.microsoft.com/v1.0/me/transitiveMemberOf/microsoft.graph.group?$select=id", { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) return false;
  const data = await response.json() as { value?: Array<{ id?: string }> };
  return Boolean(data.value?.some((item) => item.id?.toLowerCase() === expected));
}

export async function startOidc(req: Request, res: Response) {
  if (!configured() && (tenantId() || issuerOverride()) && !requiredGroupId())
    logger.warn({ event: "auth.oidc.group_missing" }, "Single sign-on is off: ORKIVA_SUPER_ADMIN_GROUP_ID is not set");
  if (!configured()) return res.status(503).json({ error: "Single sign-on is not set up", code: "OIDC_NOT_CONFIGURED" });
  let idp: Provider;
  try { idp = await provider(); } catch { return res.status(503).json({ error: "The sign-in server can't be reached", code: "OIDC_UNREACHABLE" }); }
  const { token: state, nonce } = issueState();
  const authorize = new URL(idp.authorize);
  authorize.search = new URLSearchParams({ client_id: clientId()!, response_type: "code", response_mode: "query", redirect_uri: redirectUri(), scope: idp.scope, state, nonce, prompt: "select_account" }).toString();
  res.setHeader("Set-Cookie", `orkiva_oidc_state=${encodeURIComponent(state)}; Max-Age=600; Path=/api/auth; HttpOnly; SameSite=Lax${stateCookieSecurity()}`);
  return res.redirect(302, authorize.toString());
}

export async function finishOidc(req: Request, res: Response) {
  if (!configured()) return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=not_configured`);
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const expected = verifyState(state);
  clearStateCookie(res);
  if (!state || !code || !expected || cookieValue(req, "orkiva_oidc_state") !== state) return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=state`);
  try {
    const idp = await provider();
    const tokenResponse = await fetch(idp.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId()!, client_secret: clientSecret()!, grant_type: "authorization_code", code, redirect_uri: redirectUri(), scope: idp.scope }), signal: AbortSignal.timeout(10_000) });
    if (!tokenResponse.ok) throw new Error("Code exchange failed");
    const tokens = await tokenResponse.json() as { id_token?: string; access_token?: string };
    if (!tokens.id_token || !tokens.access_token) throw new Error("Identity provider response incomplete");
    const claims = await validateIdToken(tokens.id_token, expected.nonce, idp);
    if (!mfaSatisfied(claims)) return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=mfa_required`);
    if (!(await hasRequiredGroup(claims, tokens.access_token, idp))) return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=not_authorized`);
    const email = String(claims.email || claims.preferred_username || "").trim().toLowerCase();
    const name = String(claims.name || email).trim();
    const sub = String(claims.oid || claims.sub || "").trim();
    if (!email || !sub) throw new Error("Identity profile incomplete");
    const account = await provisionOidcAccount({ sub, email, name });
    if (account.status === "suspended") return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=suspended`);
    // Microsoft vouches for the person; ORKIVA still asks for its own second step, as after a password:
    // the code from their authenticator app when one is on, otherwise a one-time code it emails.
    const challenge = await startSignInChallenge(account);
    const app = signInMethodOf(account) === "app";
    logger.info({ event: "auth.oidc.code_sent", actorId: account.id, secondStep: app ? "authenticator_app" : "email_code" }, "Microsoft sign-in waiting for the second step");
    return res.redirect(302, `${siteUrl()}/sign-in#orkiva_challenge=${encodeURIComponent(challenge)}&via=oidc${app ? "&method=app" : ""}`);
  } catch (error) {
    if (error instanceof AccountError && error.code === "CODE_LOCKED") return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=locked`);
    if (error instanceof AccountError && error.code === "ACCOUNT_SUSPENDED") return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=suspended`);
    return res.redirect(302, `${siteUrl()}/sign-in?oidc_error=exchange`);
  }
}
