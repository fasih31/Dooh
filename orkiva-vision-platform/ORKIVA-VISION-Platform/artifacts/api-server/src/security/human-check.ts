import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/**
 * ORKIVA's own human check (a CAPTCHA with no outside service).
 *
 * The browser asks for a challenge, then searches for a number that makes
 * SHA-256(salt + ":" + number) start with a set count of zero bits. A person's
 * browser does this once in about a second; a script that sends thousands of
 * sign-ups or password resets has to pay that cost for every single one.
 *
 * Challenges are signed with a key held only by the API, expire after five
 * minutes, and work once. Nothing is sent to Google, Cloudflare or anyone else.
 */

export type HumanCheckPurpose = "signup" | "resend" | "forgot" | "contact" | "login" | "support";
const PURPOSES = new Set<HumanCheckPurpose>(["signup", "resend", "forgot", "contact", "login", "support"]);
const TTL_MS = 5 * 60_000;
const MAX_USED = 50_000;

const key = (() => {
  const configured = process.env["ORKIVA_HUMAN_CHECK_KEY"]?.trim();
  if (configured && Buffer.byteLength(configured) >= 32) return Buffer.from(configured);
  // A key made at start-up. Challenges given out before a restart stop working,
  // which only means the browser asks for a new one.
  return randomBytes(32);
})();

/** On unless ORKIVA_HUMAN_CHECK=off. Tests and local scripts switch it off. */
export function humanCheckEnabled(): boolean {
  return (process.env["ORKIVA_HUMAN_CHECK"] ?? "on").trim().toLowerCase() !== "off";
}

function difficulty(): number {
  const configured = Number.parseInt(process.env["ORKIVA_HUMAN_CHECK_BITS"] ?? "", 10);
  return Number.isInteger(configured) && configured >= 8 && configured <= 24 ? configured : 19;
}

const used = new Map<string, number>();
function remember(id: string, expiresAt: number) {
  const now = Date.now();
  if (used.size >= MAX_USED) for (const [k, v] of used) if (v <= now) used.delete(k);
  while (used.size >= MAX_USED) {
    const oldest = used.keys().next().value as string | undefined;
    if (!oldest) break;
    used.delete(oldest);
  }
  used.set(id, expiresAt);
}

const sign = (body: string) => createHmac("sha256", key).update(body).digest("base64url");

export function issueChallenge(purpose: HumanCheckPurpose) {
  const salt = randomBytes(16).toString("base64url");
  const bits = difficulty();
  const expiresAt = Date.now() + TTL_MS;
  const body = Buffer.from(JSON.stringify({ p: purpose, s: salt, b: bits, e: expiresAt })).toString("base64url");
  return { token: `${body}.${sign(body)}`, salt, bits, expiresAt: new Date(expiresAt).toISOString() };
}

function leadingZeroBits(digest: Buffer): number {
  let bits = 0;
  for (const byte of digest) {
    if (byte === 0) { bits += 8; continue; }
    return bits + Math.clz32(byte) - 24;
  }
  return bits;
}

export type HumanCheckResult = { ok: true } | { ok: false; code: "HUMAN_CHECK_REQUIRED" | "HUMAN_CHECK_FAILED" | "HUMAN_CHECK_EXPIRED" };

/** Checks a solved challenge once. A solved challenge cannot be used a second time. */
export function verifyHumanCheck(value: unknown, purpose: HumanCheckPurpose): HumanCheckResult {
  if (!value || typeof value !== "object") return { ok: false, code: "HUMAN_CHECK_REQUIRED" };
  const { token, nonce } = value as { token?: unknown; nonce?: unknown };
  if (typeof token !== "string" || typeof nonce !== "string" || token.length > 600 || !/^\d{1,12}$/.test(nonce)) return { ok: false, code: "HUMAN_CHECK_FAILED" };
  const [body, mac] = token.split(".");
  if (!body || !mac) return { ok: false, code: "HUMAN_CHECK_FAILED" };
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, code: "HUMAN_CHECK_FAILED" };
  let claims: { p?: string; s?: string; b?: number; e?: number };
  try { claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return { ok: false, code: "HUMAN_CHECK_FAILED" }; }
  if (claims.p !== purpose || typeof claims.s !== "string" || typeof claims.b !== "number" || typeof claims.e !== "number") return { ok: false, code: "HUMAN_CHECK_FAILED" };
  if (claims.e <= Date.now()) return { ok: false, code: "HUMAN_CHECK_EXPIRED" };
  if (used.has(mac)) return { ok: false, code: "HUMAN_CHECK_FAILED" };
  const digest = createHash("sha256").update(`${claims.s}:${nonce}`).digest();
  if (leadingZeroBits(digest) < claims.b) return { ok: false, code: "HUMAN_CHECK_FAILED" };
  remember(mac, claims.e);
  return { ok: true };
}

const MESSAGES: Record<Exclude<HumanCheckResult, { ok: true }>["code"], string> = {
  HUMAN_CHECK_REQUIRED: "Please wait a moment while your browser finishes the security check, then try again.",
  HUMAN_CHECK_FAILED: "The security check didn't pass. Reload the page and try again.",
  HUMAN_CHECK_EXPIRED: "The security check ran out of time. Try again.",
};

/** Express guard: the request body must carry a solved challenge in `humanCheck`. */
export function requireHumanCheck(purpose: HumanCheckPurpose) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!humanCheckEnabled()) return next();
    const result = verifyHumanCheck(req.body?.humanCheck, purpose);
    if (result.ok) return next();
    return res.status(428).json({ error: MESSAGES[result.code], code: result.code });
  };
}

/** For routes that decide by themselves when the check is needed (sign-in after failed tries). */
export function humanCheckProblem(value: unknown, purpose: HumanCheckPurpose): { status: number; error: string; code: string } | null {
  if (!humanCheckEnabled()) return null;
  const result = verifyHumanCheck(value, purpose);
  return result.ok ? null : { status: 428, error: MESSAGES[result.code], code: result.code };
}

export function readPurpose(value: unknown): HumanCheckPurpose | null {
  return typeof value === "string" && PURPOSES.has(value as HumanCheckPurpose) ? (value as HumanCheckPurpose) : null;
}
