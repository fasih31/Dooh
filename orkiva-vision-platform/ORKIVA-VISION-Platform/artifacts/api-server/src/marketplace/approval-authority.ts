import type { NextFunction, Request, Response } from "express";
import { effectiveRoleOf, getSessionClaims, type SessionClaims } from "../auth/session";
import { recordStore, withLock, type RecordStore, type StoredRecord } from "./records";
import { allCountries, countrySettings } from "./country-registry";

/**
 * Who reviews ads, permits and emergency messages: the government's own
 * reviewers, or ORKIVA's own verification team. ORKIVA decides. Before any
 * government has signed on, the team switches government review off: the
 * government reviewer role is then refused, and the ORKIVA team reviews every
 * country under the name "ORKIVA Verification". Government review is the
 * default, so nothing changes until a Super Admin switches it.
 *
 * Each country can also follow its own setting (Admin settings, Countries):
 * "default" follows this platform-wide switch, or the country names government
 * review or ORKIVA Verification for itself. A government reviewer whose every
 * country is reviewed by ORKIVA Verification is refused, as with the switch.
 *
 * This file imports nothing from governance/, so the governance service can use it.
 */

export type ApprovalMode = "government" | "orkiva";
export type ApprovalAuthority = { mode: ApprovalMode; updatedBy: { name: string; at: string } | null };

const SETTING_ID = "approval-authority";
const FRESH_MS = 5_000;

/** ORKIVA team roles that review when ORKIVA Verification is on: administrators and compliance staff, not support or finance. */
export const TEAM_REVIEW_ROLES = ["ORKIVA Admin", "Compliance Reviewer"] as const;

let cache: { value: ApprovalAuthority; at: number; store: RecordStore } | null = null;

const readMode = (value: unknown): ApprovalMode => (value === "orkiva" ? "orkiva" : "government");

/** The current setting. Read again every few seconds, so every server follows a change quickly. */
export async function approvalAuthority(): Promise<ApprovalAuthority> {
  const store = recordStore();
  if (cache && cache.store === store && Date.now() - cache.at < FRESH_MS) return cache.value;
  const found = await store.get<Partial<ApprovalAuthority>>("setting", SETTING_ID);
  const value: ApprovalAuthority = { mode: readMode(found?.data.mode), updatedBy: found?.data.updatedBy ?? null };
  cache = { value, at: Date.now(), store };
  return value;
}

export async function approvalMode(): Promise<ApprovalMode> {
  return (await approvalAuthority()).mode;
}

/** Who reviews in one country: its own setting, or the platform-wide switch when it follows that. */
export async function approvalModeFor(country: unknown): Promise<ApprovalMode> {
  const own = countrySettings(typeof country === "string" && country ? country : "AE")?.approvalMode;
  return own === "government" || own === "orkiva" ? own : approvalMode();
}

/** The countries each kind of reviewer covers right now: government offices and ORKIVA Verification. */
export async function countriesReviewedBy(mode: ApprovalMode): Promise<string[]> {
  const global = await approvalMode();
  return allCountries().filter((c) => (c.approvalMode === "government" || c.approvalMode === "orkiva" ? c.approvalMode : global) === mode).map((c) => c.code);
}

/** The last mode read, for wording built where nothing can wait (email texts). Government until read. */
export function cachedApprovalMode(): ApprovalMode {
  return cache?.value.mode ?? "government";
}

/** Who reviews, in a sentence: "the government" or "ORKIVA Verification". */
export function reviewerName(mode: ApprovalMode = cachedApprovalMode()): string {
  return mode === "orkiva" ? "ORKIVA Verification" : "the government";
}

/** The same, at the start of a sentence. */
export function ReviewerName(mode: ApprovalMode = cachedApprovalMode()): string {
  return mode === "orkiva" ? "ORKIVA Verification" : "The government";
}

/** The reviewer's role as people see it: "Government reviewer" or "ORKIVA Verification". */
export function reviewerRoleName(mode: ApprovalMode = cachedApprovalMode()): string {
  return mode === "orkiva" ? "ORKIVA Verification" : "Government reviewer";
}

export const isRegulatorSession = (session: Pick<SessionClaims, "role">) => effectiveRoleOf(session.role) === "Regulator";

/** Someone on the ORKIVA team who may review when ORKIVA Verification is on. */
export function isTeamReviewer(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return session.organizationId.startsWith("org-orkiva") && !isRegulatorSession(session)
    && (TEAM_REVIEW_ROLES as readonly string[]).includes(effectiveRoleOf(session.role));
}

export function isSuperAdmin(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return session.role === "Super Admin" && session.organizationId.startsWith("org-orkiva");
}

/**
 * Whether this person may approve or refuse ads, check permits, issue or pull
 * approvals and send emergency messages right now. Which countries they may
 * act in is checked separately (government offices review their own countries;
 * ORKIVA Verification reviews every country).
 */
export async function canReview(session: Pick<SessionClaims, "role" | "organizationId">, country?: string): Promise<boolean> {
  if (country) {
    const mode = await approvalModeFor(country);
    return mode === "government" ? isRegulatorSession(session) : isTeamReviewer(session);
  }
  // With no country named: whether this person reviews in at least one country.
  if (isRegulatorSession(session)) return (await countriesReviewedBy("government")).length > 0;
  if (isTeamReviewer(session)) return (await countriesReviewedBy("orkiva")).length > 0;
  return false;
}

/** Which countries a government office reviews. Set at start-up by regulators.ts, so this file stays free of it. */
let officeCountries: ((organizationId: string) => Promise<string[]>) | null = null;
export function setOfficeCountryLookup(lookup: (organizationId: string) => Promise<string[]>) { officeCountries = lookup; }

/**
 * A government reviewer signed in while government review is switched off for every country
 * their office reviews (or for every country, when their office isn't known yet).
 */
export async function regulatorDisabled(session: Pick<SessionClaims, "role"> & { organizationId?: string }): Promise<boolean> {
  if (!isRegulatorSession(session)) return false;
  const government = await countriesReviewedBy("government");
  if (!government.length) return true;
  if (!officeCountries || !session.organizationId) return false;
  const mine = await officeCountries(session.organizationId);
  // No country on record yet isn't the same as switched off: that office just has nothing to review.
  return mine.length > 0 && !mine.some((code) => government.includes(code));
}

export const ROLE_DISABLED_MESSAGE = "Government review is switched off. ORKIVA Verification reviews ads for now.";

/**
 * Express middleware: while government review is switched off, a government reviewer's
 * requests are refused with 403 ROLE_DISABLED. Mounted on /governance and /market.
 */
export async function refuseDisabledReviewer(req: Request, res: Response, next: NextFunction) {
  try {
    const session = getSessionClaims(req);
    if (session && (await regulatorDisabled(session))) {
      res.status(403).json({ error: ROLE_DISABLED_MESSAGE, code: "ROLE_DISABLED" });
      return;
    }
  } catch (error) {
    next(error);
    return;
  }
  next();
}

/** What anyone may read, signed in or not: only the mode and the names to show. Never who changed it. */
export async function publicApprovalAuthority() {
  const { mode } = await approvalAuthority();
  return { mode, reviewerName: reviewerRoleName(mode), governmentReview: mode === "government" };
}

/** For the ORKIVA team's settings page: the mode, who changed it last and when. */
export async function approvalAuthorityFor(session: SessionClaims) {
  const current = await approvalAuthority();
  const team = session.organizationId.startsWith("org-orkiva") && !isRegulatorSession(session);
  return { ...(await publicApprovalAuthority()), canChange: isSuperAdmin(session), ...(team ? { updatedBy: current.updatedBy } : {}) };
}

/** A Super Admin switches who reviews. Logged in the audit record. */
export async function setApprovalAuthority(session: SessionClaims, input: Record<string, unknown>) {
  // Loaded here, not at the top: the governance service reads this file.
  const { GovernanceError, logAction } = await import("../governance/service");
  if (!isSuperAdmin(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA Super Admin can change who reviews ads");
  if (input.mode !== "government" && input.mode !== "orkiva") throw new GovernanceError(422, "MODE_INVALID", "Choose government review or ORKIVA Verification");
  const mode: ApprovalMode = input.mode;
  const before = await withLock(`setting:${SETTING_ID}`, async () => {
    const store = recordStore();
    const existing = await store.get<ApprovalAuthority>("setting", SETTING_ID);
    const from = readMode(existing?.data.mode);
    const at = new Date().toISOString();
    const updatedBy = { name: session.name, at };
    const record: StoredRecord<ApprovalAuthority> = {
      kind: "setting", id: SETTING_ID, organizationId: "orkiva", status: "active",
      createdAt: existing?.createdAt ?? at, updatedAt: at, data: { mode, updatedBy },
    };
    await store.put(record);
    cache = { value: { mode, updatedBy }, at: Date.now(), store };
    return from;
  });
  await logAction(session, "approval_authority.changed", SETTING_ID, { from: before, to: mode });
  return approvalAuthorityFor(session);
}

/** For tests: forget the last read. */
export function forgetApprovalAuthority() {
  cache = null;
}
