import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { logger } from "../lib/logger";
import { recordStore } from "../marketplace/records";
import { accountByEmail, accountById, issueSessionFor, type Account } from "./accounts";

/**
 * Sign in with UAE PASS, the UAE's national digital identity, as a second way in beside email and password.
 * It follows the UAE PASS web authentication guide and its standard implementation guidelines:
 * - authorization code flow against the idshub endpoints, with the general profile scope and the web acr value;
 * - SOP1 (unverified) accounts are turned away with UAE PASS's own message;
 * - an ORKIVA account is linked once, on first sign-in, by the verified email, then always by the UAE PASS UUID;
 * - no password is asked for or changed through UAE PASS, and the local sign-in keeps working on its own;
 * - signing out of ORKIVA also signs out of UAE PASS.
 * Off until UAEPASS_ENABLED=true with the client id and secret UAE PASS issues after approving the use case.
 */

const ENDPOINTS = {
  staging: "https://stg-id.uaepass.ae/idshub",
  production: "https://id.uaepass.ae/idshub",
} as const;
export const UAEPASS_SCOPE = "urn:uae:digitalid:profile:general";
export const UAEPASS_ACR_WEB = "urn:safelayer:tws:policies:authentication:level:low";

const env = (name: string) => process.env[name]?.trim() || "";
const base = () => ENDPOINTS[env("UAEPASS_ENV") === "production" ? "production" : "staging"];
const siteUrl = () => (env("PUBLIC_SITE_URL") || "https://digital.orkiva.io").replace(/\/+$/, "");
const redirectUri = () => env("UAEPASS_REDIRECT_URI") || `${env("PUBLIC_API_URL") || "https://api-digital.orkiva.io"}/api/auth/uaepass/callback`;

export function uaePassConfigured(): boolean {
  return env("UAEPASS_ENABLED") === "true" && Boolean(env("UAEPASS_CLIENT_ID") && env("UAEPASS_CLIENT_SECRET"));
}

// ------------------------------------------------------------------ state (CSRF protection)

const STATE_TTL_MS = 10 * 60 * 1000;
const COOKIE = "orkiva_uaepass_state";
function secret() {
  const value = process.env["ORKIVA_SESSION_SECRET"];
  if (!value) throw new Error("ORKIVA_SESSION_SECRET is required for UAE PASS state protection");
  return value;
}
const sign = (payload: string) => createHmac("sha256", secret()).update(`uaepass:${payload}`).digest("base64url");
function issueState(locale: "en" | "ar"): string {
  const payload = Buffer.from(JSON.stringify({ n: randomBytes(24).toString("base64url"), t: Date.now(), l: locale })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}
function readState(token: string): { l: "en" | "ar" } | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const a = Buffer.from(signature); const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { t: number; l: "en" | "ar" };
    return Number.isFinite(value.t) && Date.now() - value.t <= STATE_TTL_MS ? { l: value.l === "ar" ? "ar" : "en" } : null;
  } catch { return null; }
}
function cookieOf(req: Request, name: string): string | undefined {
  const part = (req.headers.cookie || "").split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : undefined;
}
function secureFlag(): string {
  const url = new URL(redirectUri());
  if (url.protocol === "https:") return "; Secure";
  if (process.env["NODE_ENV"] !== "production" && ["localhost", "127.0.0.1"].includes(url.hostname)) return "";
  throw new Error("The UAE PASS redirect address must use HTTPS");
}

// ------------------------------------------------------------------ what UAE PASS says about the person

export type UaePassProfile = { uuid: string; email: string; userType: string; name: string };

/** The messages UAE PASS's design guidelines give for each case, shown on the sign-in page. */
export const UAEPASS_MESSAGES = {
  cancelled: "User cancelled the login.",
  sop1: "You are not eligible to access this service. Your account is either not upgraded or you have a visitor account. Please contact ORKIVA VISION to access the services.",
  not_registered: "This Service is only for registered users, please contact ORKIVA VISION in order to access the services",
  failed: "Something went wrong during the login, please try again later!",
  suspended: "This ORKIVA VISION account is suspended. Contact ORKIVA support.",
} as const;
export type UaePassOutcome = { ok: true; account: Account } | { ok: false; reason: Exclude<keyof typeof UAEPASS_MESSAGES, "cancelled"> };

export function profileFrom(info: Record<string, unknown>): UaePassProfile {
  const text = (key: string) => (typeof info[key] === "string" ? (info[key] as string).trim() : "");
  return {
    uuid: text("uuid") || text("sub"),
    email: text("email").toLowerCase(),
    userType: text("userType").toUpperCase(),
    name: text("fullnameEN") || [text("firstnameEN"), text("lastnameEN")].filter(Boolean).join(" "),
  };
}

/** Matches a UAE PASS person to an ORKIVA account: by the stored UUID, or once, by the verified email. */
export async function accountForProfile(profile: UaePassProfile): Promise<UaePassOutcome> {
  if (!profile.uuid) return { ok: false, reason: "failed" };
  if (profile.userType !== "SOP2" && profile.userType !== "SOP3") return { ok: false, reason: "sop1" };
  const links = recordStore();
  const linked = await links.get<{ accountId: string; linkedAt: string }>("identity-link", `uaepass:${profile.uuid}`);
  let account = linked ? await accountById(linked.data.accountId) : null;
  if (!account && profile.email) {
    account = await accountByEmail(profile.email);
    if (account) {
      const at = new Date().toISOString();
      await links.put({ kind: "identity-link", id: `uaepass:${profile.uuid}`, organizationId: account.memberships[0]?.organizationId ?? "none", status: "linked", data: { accountId: account.id, linkedAt: at }, createdAt: at, updatedAt: at });
      logger.info({ event: "auth.uaepass.linked", actorId: account.id }, "UAE PASS account linked");
    }
  }
  if (!account) return { ok: false, reason: "not_registered" };
  if (account.status === "suspended") return { ok: false, reason: "suspended" };
  return { ok: true, account };
}

// ------------------------------------------------------------------ the two routes

export function startUaePass(req: Request, res: Response) {
  if (!uaePassConfigured()) return res.status(503).json({ error: "Sign in with UAE PASS isn't switched on yet", code: "UAEPASS_OFF" });
  const locale = req.query["lang"] === "ar" ? "ar" : "en";
  const state = issueState(locale);
  const url = new URL(`${base()}/authorize`);
  url.search = new URLSearchParams({
    response_type: "code", client_id: env("UAEPASS_CLIENT_ID"), scope: UAEPASS_SCOPE, state,
    redirect_uri: redirectUri(), acr_values: UAEPASS_ACR_WEB, ui_locales: locale,
  }).toString();
  res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(state)}; Max-Age=600; Path=/api/auth/uaepass; HttpOnly; SameSite=Lax${secureFlag()}`);
  return res.redirect(302, url.toString());
}

const back = (res: Response, reason: keyof typeof UAEPASS_MESSAGES) => res.redirect(302, `${siteUrl()}/sign-in?uaepass_error=${reason}`);

export async function finishUaePass(req: Request, res: Response) {
  if (!uaePassConfigured()) return back(res, "failed");
  const state = typeof req.query["state"] === "string" ? req.query["state"] : "";
  const valid = state && readState(state) && cookieOf(req, COOKIE) === state;
  res.setHeader("Set-Cookie", `${COOKIE}=; Max-Age=0; Path=/api/auth/uaepass; HttpOnly; SameSite=Lax${secureFlag()}`);
  if (req.query["error"] === "access_denied") return back(res, "cancelled");
  const code = typeof req.query["code"] === "string" ? req.query["code"] : "";
  if (!valid || !code) return back(res, "failed");
  try {
    const basic = Buffer.from(`${env("UAEPASS_CLIENT_ID")}:${env("UAEPASS_CLIENT_SECRET")}`).toString("base64");
    const tokenResponse = await fetch(`${base()}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${basic}` },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri() }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenResponse.ok) throw new Error(`UAE PASS token request failed with HTTP ${tokenResponse.status}`);
    const accessToken = ((await tokenResponse.json()) as { access_token?: string }).access_token;
    if (!accessToken) throw new Error("UAE PASS gave no access token");
    const infoResponse = await fetch(`${base()}/userinfo`, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000) });
    if (!infoResponse.ok) throw new Error(`UAE PASS user info failed with HTTP ${infoResponse.status}`);
    const outcome = await accountForProfile(profileFrom((await infoResponse.json()) as Record<string, unknown>));
    if (!outcome.ok) return back(res, outcome.reason);
    const issued = await issueSessionFor(outcome.account);
    logger.info({ event: "auth.uaepass.signed_in", actorId: outcome.account.id }, "Signed in with UAE PASS");
    return res.redirect(302, `${siteUrl()}/sign-in#orkiva_token=${encodeURIComponent(issued.token)}&via=uaepass`);
  } catch (error) {
    logger.warn({ event: "auth.uaepass.failed", message: error instanceof Error ? error.message : String(error) }, "UAE PASS sign-in failed");
    return back(res, "failed");
  }
}

/** Signing out of ORKIVA after a UAE PASS sign-in also ends the UAE PASS session, then comes back to the sign-in page. */
export function uaePassLogoutUrl(): string {
  return `${base()}/logout?redirect_uri=${encodeURIComponent(`${siteUrl()}/sign-in`)}`;
}
