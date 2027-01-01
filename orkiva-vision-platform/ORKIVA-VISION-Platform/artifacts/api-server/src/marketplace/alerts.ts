import { randomBytes, sign, verify, type KeyObject } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { notifyScreens } from "../governance/events";
import { signingKey } from "../governance/keys";
import { clean, GovernanceError, logAction } from "../governance/service";
import { governanceStore } from "../governance/store";
import { canonicalJson } from "../governance/token";
import { recordStore, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";
import { canReview, isRegulatorSession } from "./approval-authority";
import { reviewCountriesFor, regulatorCountries } from "./regulators";
import type { Listing } from "./commerce";
import { COUNTRIES, type Country } from "./countries";

/**
 * Emergency messages. The reviewer (the government office, or ORKIVA
 * Verification while government review is switched off) writes one message,
 * picks areas (or all screens in the countries it covers) and how long it lasts. It is signed with the same key as ad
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
  /** The same in Arabic. Every message sent since 2 January 2027 has both; older ones may have neither. */
  headlineAr?: string;
  messageAr?: string;
  areas: string[];
  screens: string[];
  validFrom: string;
  validTo: string;
  issuedBy: { name: string; organization: string };
  issuedAt: string;
};

/** countries: the countries of the screens it went to, so each office sees and ends only its own. */
export type AlertRecord = { token: string; claims: AlertClaims; endedBy?: { name: string; at: string }; countries?: Country[] };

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
  if (!(await canReview(session))) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer can send emergency messages");
  const countries = new Set(await reviewCountriesFor(session));
  const headline = clean(input.headline, 80);
  const message = clean(input.message, 280);
  const headlineAr = clean(input.headlineAr, 80);
  const messageAr = clean(input.messageAr, 280);
  if (!headline || !message || !headlineAr || !messageAr) throw new GovernanceError(422, "ALERT_FIELDS_REQUIRED", "Write the headline and the message in English and in Arabic");
  if (!/[\u0600-\u06FF]/.test(headlineAr) || !/[\u0600-\u06FF]/.test(messageAr)) throw new GovernanceError(422, "ALERT_ARABIC", "Write the Arabic headline and message in Arabic letters");
  const severity = (["emergency", "warning", "information"] as const).find((value) => value === input.severity) ?? "emergency";
  const minutes = Math.round(Number(input.minutes));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_MINUTES) throw new GovernanceError(422, "ALERT_DURATION", "Choose between 1 minute and 24 hours");
  const wantedAreas = Array.isArray(input.areas) ? [...new Set(input.areas.map((area) => clean(area, 80)).filter(Boolean))] : [];
  // Every screen is a choice of its own, never what happens when the areas are forgotten or failed to load.
  if (!wantedAreas.length && input.everyScreen !== true) throw new GovernanceError(422, "ALERT_WHERE", "Choose every screen, or pick at least one area");
  // A printed billboard can't show a message, so it is never counted among the screens that do.
  const printed = new Set((await recordStore().list<Listing>("listing", { limit: "all" })).filter((row) => row.data.details?.format === "printed").map((row) => row.id));
  // Only screens in the countries this reviewer covers: a Saudi office never reaches a UAE screen.
  const screens = (await governanceStore().listScreens()).filter((screen) => countries.has(screen.country) && !printed.has(screen.id) && (!wantedAreas.length || wantedAreas.includes(screen.area)));
  if (!screens.length) throw new GovernanceError(422, "ALERT_NO_SCREENS", "No digital screens are in those areas");
  const key = signingKey();
  const now = new Date();
  const claims: AlertClaims = {
    aid: `alr-${randomBytes(6).toString("hex")}`, kid: key.kid, kind: "alert", severity, headline, message, headlineAr, messageAr,
    areas: wantedAreas, screens: screens.map((screen) => screen.id),
    validFrom: now.toISOString(), validTo: new Date(now.getTime() + minutes * 60_000).toISOString(),
    issuedBy: { name: session.name, organization: session.organizationName }, issuedAt: now.toISOString(),
  };
  const token = signAlert(claims, key.privateKey);
  const record: StoredRecord<AlertRecord> = {
    kind: "alert", id: claims.aid, organizationId: session.organizationId, status: "live",
    createdAt: claims.issuedAt, updatedAt: claims.issuedAt, data: { token, claims, countries: [...new Set(screens.map((screen) => screen.country))] },
  };
  await recordStore().put(record);
  await logAction(session, "alert.sent", claims.aid, { severity, screens: claims.screens.length, areas: wantedAreas, minutes });
  const reached = notifyScreens(claims.screens, { type: "alert", aid: claims.aid, token, at: claims.issuedAt });
  return { ...record, data: { ...record.data, reachedNow: reached } as AlertRecord };
}

export async function endAlert(session: SessionClaims, aid: string): Promise<StoredRecord<AlertRecord>> {
  if (!(await canReview(session))) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer can end emergency messages");
  const records = recordStore();
  const found = await records.get<AlertRecord>("alert", clean(aid, 40));
  // Another country's message is not this office's to end.
  if (!found || !covers(await reviewCountriesFor(session), await alertCountries(found))) throw new GovernanceError(404, "ALERT_NOT_FOUND", "That message was not found");
  if (found.status !== "live") return found;
  const at = new Date().toISOString();
  const updated = { ...found, status: "ended", updatedAt: at, data: { ...found.data, endedBy: { name: session.name, at } } };
  await records.put(updated);
  await logAction(session, "alert.ended", found.id, {});
  notifyScreens(found.data.claims.screens, { type: "alert-end", aid: found.id, at });
  return updated;
}

/** The countries an emergency message went to. Older messages are worked out from their screens. */
async function alertCountries(record: StoredRecord<AlertRecord>, byScreen?: Map<string, Country>): Promise<Country[]> {
  if (record.data.countries?.length) return record.data.countries;
  const map = byScreen ?? new Map((await governanceStore().listScreens()).map((screen) => [screen.id, screen.country]));
  return [...new Set(record.data.claims.screens.map((id) => map.get(id) ?? "AE"))];
}

const covers = (mine: Country[], theirs: Country[]) => theirs.length > 0 && theirs.every((country) => mine.includes(country));

/**
 * The messages this person may see: the ORKIVA team sees every message; a government office those
 * for its own countries, even while government review is switched off. Anyone else none.
 */
export async function listAlertsFor(session: SessionClaims, limit = 100): Promise<Array<StoredRecord<AlertRecord>>> {
  const space = spaceOf(session);
  if (space !== "government" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Emergency messages are for the reviewer");
  const all = await listAlerts(limit);
  if (space === "team") return all;
  const mine = isRegulatorSession(session) ? await regulatorCountries(session.organizationId) : (Object.keys(COUNTRIES) as Country[]);
  const byScreen = new Map((await governanceStore().listScreens()).map((screen) => [screen.id, screen.country]));
  const out: Array<StoredRecord<AlertRecord>> = [];
  // A message that reached any of this office's screens is listed; ending one needs every country (endAlert).
  for (const record of all) if ((await alertCountries(record, byScreen)).some((country) => mine.includes(country))) out.push(record);
  return out;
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
