import { randomBytes, sign, verify, type KeyObject } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { notifyScreens } from "../governance/events";
import { signingKey } from "../governance/keys";
import { clean, GovernanceError, logAction } from "../governance/service";
import { governanceStore } from "../governance/store";
import { canonicalJson } from "../governance/token";
import { recordStore, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";

/**
 * Emergency messages. The regulator writes one message, picks areas (or all
 * screens) and how long it lasts. It is signed with the same key as ad
 * approvals, so a screen shows it only if the signature checks out, and it
 * covers the whole screen until it ends or is ended early.
 */

export const ALERT_PREFIX = "oga1";
const MAX_MINUTES = 24 * 60;

export type AlertClaims = {
  aid: string;
  kid: string;
  kind: "alert";
  severity: "emergency" | "warning" | "information";
  headline: string;
  message: string;
  /** The same message in Arabic, if given. */
  messageAr?: string;
  areas: string[];
  screens: string[];
  validFrom: string;
  validTo: string;
  issuedBy: { name: string; organization: string };
  issuedAt: string;
};

export type AlertRecord = { token: string; claims: AlertClaims; endedBy?: { name: string; at: string } };

export function signAlert(claims: AlertClaims, privateKey: KeyObject): string {
  const payload = Buffer.from(canonicalJson(claims)).toString("base64url");
  const signed = `${ALERT_PREFIX}.${payload}`;
  return `${signed}.${sign(null, Buffer.from(signed), privateKey).toString("base64url")}`;
}

export function verifyAlert(token: string, publicKey: KeyObject): AlertClaims | null {
  const [prefix, payload, signature] = token.split(".");
  if (prefix !== ALERT_PREFIX || !payload || !signature) return null;
  try {
    if (!verify(null, Buffer.from(`${prefix}.${payload}`), publicKey, Buffer.from(signature, "base64url"))) return null;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AlertClaims;
    return claims.kind === "alert" && claims.aid && Array.isArray(claims.screens) ? claims : null;
  } catch {
    return null;
  }
}

export async function issueAlert(session: SessionClaims, input: Record<string, unknown>): Promise<StoredRecord<AlertRecord>> {
  if (spaceOf(session) !== "government") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the regulator can send emergency messages");
  const headline = clean(input.headline, 80);
  const message = clean(input.message, 280);
  const messageAr = clean(input.messageAr, 280) || undefined;
  if (!headline || !message) throw new GovernanceError(422, "ALERT_FIELDS_REQUIRED", "Write a headline and a message");
  const severity = (["emergency", "warning", "information"] as const).find((value) => value === input.severity) ?? "emergency";
  const minutes = Math.round(Number(input.minutes));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_MINUTES) throw new GovernanceError(422, "ALERT_DURATION", "Choose between 1 minute and 24 hours");
  const wantedAreas = Array.isArray(input.areas) ? [...new Set(input.areas.map((area) => clean(area, 80)).filter(Boolean))] : [];
  const screens = (await governanceStore().listScreens()).filter((screen) => !wantedAreas.length || wantedAreas.includes(screen.area));
  if (!screens.length) throw new GovernanceError(422, "ALERT_NO_SCREENS", "No registered screens are in those areas");
  const key = signingKey();
  const now = new Date();
  const claims: AlertClaims = {
    aid: `alr-${randomBytes(6).toString("hex")}`, kid: key.kid, kind: "alert", severity, headline, message, messageAr,
    areas: wantedAreas, screens: screens.map((screen) => screen.id),
    validFrom: now.toISOString(), validTo: new Date(now.getTime() + minutes * 60_000).toISOString(),
    issuedBy: { name: session.name, organization: session.organizationName }, issuedAt: now.toISOString(),
  };
  const token = signAlert(claims, key.privateKey);
  const record: StoredRecord<AlertRecord> = {
    kind: "alert", id: claims.aid, organizationId: session.organizationId, status: "live",
    createdAt: claims.issuedAt, updatedAt: claims.issuedAt, data: { token, claims },
  };
  await recordStore().put(record);
  await logAction(session, "alert.sent", claims.aid, { severity, screens: claims.screens.length, areas: wantedAreas, minutes });
  const reached = notifyScreens(claims.screens, { type: "alert", aid: claims.aid, token, at: claims.issuedAt });
  return { ...record, data: { ...record.data, reachedNow: reached } as AlertRecord };
}

export async function endAlert(session: SessionClaims, aid: string): Promise<StoredRecord<AlertRecord>> {
  if (spaceOf(session) !== "government") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the regulator can end emergency messages");
  const records = recordStore();
  const found = await records.get<AlertRecord>("alert", clean(aid, 40));
  if (!found) throw new GovernanceError(404, "ALERT_NOT_FOUND", "That message was not found");
  if (found.status !== "live") return found;
  const at = new Date().toISOString();
  const updated = { ...found, status: "ended", updatedAt: at, data: { ...found.data, endedBy: { name: session.name, at } } };
  await records.put(updated);
  await logAction(session, "alert.ended", found.id, {});
  notifyScreens(found.data.claims.screens, { type: "alert-end", aid: found.id, at });
  return updated;
}

/** Live messages, with ones whose time has run out marked as ended. */
export async function listAlerts(limit = 50): Promise<Array<StoredRecord<AlertRecord>>> {
  const now = Date.now();
  return (await recordStore().list<AlertRecord>("alert", { limit })).map((record) =>
    record.status === "live" && Date.parse(record.data.claims.validTo) <= now ? { ...record, status: "ended" } : record);
}

/** What a screen should be showing now. */
export async function alertsForScreen(screenId: string): Promise<Array<{ aid: string; token: string }>> {
  const now = Date.now();
  return (await recordStore().list<AlertRecord>("alert", { statuses: ["live"], limit: 100 }))
    .filter((record) => record.data.claims.screens.includes(screenId) && Date.parse(record.data.claims.validTo) > now)
    .map((record) => ({ aid: record.id, token: record.data.token }));
}
