import { createHash, createPublicKey, sign, verify, type KeyObject } from "node:crypto";

/**
 * Approval tokens. A regulator's approval is turned into a short signed token
 * that names one creative (by its SHA-256), the screens it may play on and
 * when. Screens refuse any file without a valid token, so the decision is
 * enforced on the screen, not only recorded on paper.
 *
 * Format: "ogt1.<base64url(JSON claims)>.<base64url(Ed25519 signature)>",
 * where the signature covers the text "ogt1.<payload>".
 */

export const TOKEN_PREFIX = "ogt1";

export type DailyHours = { start: string; end: string };

export type ApprovalClaims = {
  tid: string;
  kid: string;
  creativeId: string;
  creativeSha256: string;
  title: string;
  screens: string[];
  validFrom: string;
  validTo: string;
  /** Allowed hours each day, in UAE time (UTC+4). End may be before start for overnight windows. */
  dailyHours?: DailyHours;
  permitRef?: string;
  campaignId?: string;
  /** Approved moment rule: the server only lists the ad while it holds (show), hides it while it holds (pause) or lists it twice (boost). */
  moment?: { action: "show" | "pause" | "boost"; conditions: { signal: string; op: string; value: number | string | boolean }[]; description: string };
  /** Approved live text drawn over the ad; the screen fills in only the values. */
  liveLine?: { template: string; position: "top" | "bottom" };
  /** Minutes ahead of UTC for dailyHours: the screen's local time. Absent means UAE time (240). */
  utcOffsetMinutes?: number;
  /** Versions of the same ad resized for some screens. Each listed screen plays its version instead of the main file. */
  versions?: Array<{ creativeId: string; sha256: string; screens: string[] }>;
  /**
   * Seconds each screen shows the ad for, as booked: a picture stays up this long and a video is cut here.
   * Absent on older approvals and for screens not listed: the player then uses its own defaults.
   */
  slotSeconds?: Record<string, number>;
  issuedBy: { name: string; organization: string };
  issuedAt: string;
};

/** The file a screen plays under this approval: its own resized version, or the main file. */
export function fileFor(claims: Pick<ApprovalClaims, "creativeId" | "creativeSha256" | "versions">, screenId: string): { creativeId: string; sha256: string } {
  const version = claims.versions?.find((v) => Array.isArray(v.screens) && v.screens.includes(screenId));
  return version ? { creativeId: version.creativeId, sha256: version.sha256 } : { creativeId: claims.creativeId, sha256: claims.creativeSha256 };
}

/** Slot lengths a screen may be booked for, in seconds. */
export const SLOT_SECONDS_MIN = 1;
export const SLOT_SECONDS_MAX = 300;

/**
 * The slot lengths that go into an approval: only screens in the approval, only whole seconds in range.
 * Returns an object to spread into the claims, empty when there is nothing to carry.
 */
export function slotClaim(input: unknown, screenIds: string[]): Pick<ApprovalClaims, "slotSeconds"> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, number> = {};
  for (const id of screenIds) {
    if (!Object.prototype.hasOwnProperty.call(input, id)) continue;
    const value = (input as Record<string, unknown>)[id];
    if (typeof value === "number" && Number.isInteger(value) && value >= SLOT_SECONDS_MIN && value <= SLOT_SECONDS_MAX) out[id] = value;
  }
  return Object.keys(out).length ? { slotSeconds: out } : {};
}

/** How long a screen shows this ad, in seconds, or null when the approval doesn't say (older approvals). */
export function slotSecondsFor(claims: Pick<ApprovalClaims, "slotSeconds">, screenId: string): number | null {
  const slots = claims.slotSeconds;
  if (!slots || typeof slots !== "object" || !Object.prototype.hasOwnProperty.call(slots, screenId)) return null;
  const value = slots[screenId];
  return typeof value === "number" && Number.isFinite(value) && value >= SLOT_SECONDS_MIN && value <= SLOT_SECONDS_MAX ? value : null;
}

/** What the player does: a picture shows for its slot (10 s when none), a video is cut at its slot (60 s when none). */
export const DEFAULT_IMAGE_SECONDS = 10;
export const DEFAULT_VIDEO_MAX_SECONDS = 60;
export function playSecondsFor(claims: Pick<ApprovalClaims, "slotSeconds">, screenId: string, isVideo: boolean): number {
  return slotSecondsFor(claims, screenId) ?? (isVideo ? DEFAULT_VIDEO_MAX_SECONDS : DEFAULT_IMAGE_SECONDS);
}

/** JSON with sorted keys, so the same claims always produce the same bytes. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

export function sha256Hex(data: string | Buffer | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function signApproval(claims: ApprovalClaims, privateKey: KeyObject): string {
  const payload = Buffer.from(canonicalJson(claims)).toString("base64url");
  const signed = `${TOKEN_PREFIX}.${payload}`;
  const signature = sign(null, Buffer.from(signed), privateKey).toString("base64url");
  return `${signed}.${signature}`;
}

export type VerifyResult = { ok: true; claims: ApprovalClaims } | { ok: false; reason: string };

export function publicKeyFromRaw(rawBase64Url: string): KeyObject {
  return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: rawBase64Url }, format: "jwk" });
}

export function verifyApproval(token: string, publicKey: KeyObject): VerifyResult {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return { ok: false, reason: "not an approval token" };
  const [prefix, payload, signature] = parts as [string, string, string];
  let valid = false;
  try {
    valid = verify(null, Buffer.from(`${prefix}.${payload}`), publicKey, Buffer.from(signature, "base64url"));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: "signature does not match" };
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as ApprovalClaims;
    if (!claims.tid || !claims.creativeSha256 || !Array.isArray(claims.screens) || !claims.validFrom || !claims.validTo)
      return { ok: false, reason: "token is missing required fields" };
    return { ok: true, claims };
  } catch {
    return { ok: false, reason: "token payload is unreadable" };
  }
}

const UAE_OFFSET_MS = 4 * 3_600_000;

function minutesOfDay(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function validDailyHours(hours: DailyHours | undefined): boolean {
  if (!hours) return true;
  const start = minutesOfDay(hours.start);
  const end = minutesOfDay(hours.end);
  return start !== null && end !== null && start !== end;
}

/** Why this approval does not allow a play on this screen at this time, or null if it does. */
export function playBlockedReason(claims: ApprovalClaims, screenId: string, at: Date): string | null {
  if (!claims.screens.includes(screenId)) return "this screen is not covered by the approval";
  const time = at.getTime();
  if (time < Date.parse(claims.validFrom)) return "the approval has not started yet";
  if (time >= Date.parse(claims.validTo)) return "the approval has ended";
  if (claims.dailyHours) {
    const start = minutesOfDay(claims.dailyHours.start);
    const end = minutesOfDay(claims.dailyHours.end);
    if (start === null || end === null) return "the approval's hours are unreadable";
    const offset = claims.utcOffsetMinutes === undefined ? UAE_OFFSET_MS : claims.utcOffsetMinutes * 60_000;
    const local = new Date(time + offset);
    const now = local.getUTCHours() * 60 + local.getUTCMinutes();
    const inside = start < end ? now >= start && now < end : now >= start || now < end;
    if (!inside) return `outside the approved hours (${claims.dailyHours.start} to ${claims.dailyHours.end} ${claims.utcOffsetMinutes === undefined ? "UAE" : "local"} time)`;
  }
  return null;
}
