import { randomUUID } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { isEmailAddress, queueEmail } from "../email/mailer";
import { GovernanceError, logAction } from "../governance/service";
import { logger } from "../lib/logger";
import { COUNTRIES, isCountry, type Country } from "./countries";
import { recordStore, type StoredRecord, withLock } from "./records";
import { spaceOf } from "./spaces";

/**
 * "Need a custom deal?" on the pricing page. Anyone can ask, with or without an
 * account; the ORKIVA team follows each request from new to won or lost and
 * keeps its own note on it. A deal that is agreed is then set as that company's
 * own rate (see commission.ts), once the company has an account.
 */

export const DEAL_ROLES = ["brand", "agency", "owner", "government", "other"] as const;
export type DealRole = (typeof DEAL_ROLES)[number];
export const DEAL_STATUSES = ["new", "contacted", "quoted", "won", "lost"] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export type DealRequest = {
  name: string;
  email: string;
  company: string;
  phone: string;
  role: DealRole;
  country: Country;
  /** Expected monthly spend, or how many screens. In the person's own words. */
  volume: string;
  message: string;
  /** The team's own note. Never shown outside the team. */
  note: string;
  history: Array<{ status: DealStatus; by: string; at: string }>;
};

export const DEAL_LIMITS = { name: 120, email: 254, company: 180, phone: 30, volume: 120, message: 2000, note: 1000 } as const;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\+?[0-9][0-9 ()-]{5,28}$/;
const invalid = (code: string, message: string) => new GovernanceError(422, code, message);

function text(value: unknown, max: number, what: string, multiline = false): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw invalid("DEAL_INVALID", `${what} must be text`);
  const cleaned = value.normalize("NFKC")
    .replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ")
    .trim();
  if (cleaned.length > max) throw invalid("DEAL_TOO_LONG", `${what} is too long. Keep it to ${max} characters.`);
  return cleaned;
}

/** Checks a request from the pricing page. The honeypot and the human check are handled by the route. */
export function readDealRequest(input: Record<string, unknown>): Omit<DealRequest, "note" | "history"> {
  const name = text(input.name, DEAL_LIMITS.name, "Name");
  const email = text(input.email, DEAL_LIMITS.email, "Work email").toLowerCase();
  const company = text(input.company, DEAL_LIMITS.company, "Company");
  const phone = text(input.phone, DEAL_LIMITS.phone, "Phone");
  const volume = text(input.volume, DEAL_LIMITS.volume, "Expected spend or screens");
  const message = text(input.message, DEAL_LIMITS.message, "Message", true);
  const role = DEAL_ROLES.find((row) => row === input.role);
  if (name.length < 2) throw invalid("DEAL_NAME_REQUIRED", "Add your name");
  if (!emailPattern.test(email)) throw invalid("DEAL_EMAIL_INVALID", "Add a work email we can reply to");
  if (company.length < 2) throw invalid("DEAL_COMPANY_REQUIRED", "Add your company name");
  if (phone && !phonePattern.test(phone)) throw invalid("DEAL_PHONE_INVALID", "Check the phone number, or leave it empty");
  if (!role) throw invalid("DEAL_ROLE_REQUIRED", "Say whether you are a brand, agency, screen owner, government office or other");
  if (!isCountry(input.country)) throw invalid("DEAL_COUNTRY_REQUIRED", "Pick the UAE, Saudi Arabia or Qatar");
  return { name, email, company, phone, role, country: input.country, volume, message };
}

const ROLE_WORDS: Record<DealRole, string> = { brand: "Brand", agency: "Agency", owner: "Screen owner", government: "Government", other: "Other" };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/**
 * Tells the team at ORKIVA_ADMIN_EMAIL, through the same email outbox the
 * contact form uses. Nothing is sent when that address isn't set.
 */
async function alertTeam(id: string, request: Omit<DealRequest, "note" | "history">) {
  const to = String(process.env["ORKIVA_ADMIN_EMAIL"] ?? "").trim().toLowerCase();
  if (!isEmailAddress(to)) return;
  const lines = [
    "Custom deal request from the Orkiva Vision pricing page", "",
    `Name: ${request.name}`, `Email: ${request.email}`, `Company: ${request.company}`, `Phone: ${request.phone || "Not given"}`,
    `Role: ${ROLE_WORDS[request.role]}`, `Country: ${COUNTRIES[request.country].name}`, `Expected spend or screens: ${request.volume || "Not given"}`, "",
    request.message || "(No message)", "", `Reference: ${id}`, "Follow it up under Admin, Custom deal requests.",
  ];
  await queueEmail({
    to,
    subject: `Custom deal request: ${request.company}`.slice(0, 200),
    text: lines.join("\n"),
    html: lines.map((row) => row ? `<p>${escapeHtml(row)}</p>` : "").join(""),
  });
}

export async function createDealRequest(input: Record<string, unknown>, correlationId?: string) {
  const request = readDealRequest(input);
  const id = randomUUID();
  const at = new Date().toISOString();
  const record: StoredRecord<DealRequest> = {
    kind: "deal_request", id, organizationId: "orkiva", status: "new", createdAt: at, updatedAt: at,
    data: { ...request, note: "", history: [{ status: "new", by: "Website", at }] },
  };
  await recordStore().put(record);
  logger.info({ event: "deal_request.created", reference: id, requestId: correlationId }, "A custom deal request came in from the pricing page");
  await alertTeam(id, request).catch((error) => logger.warn({ event: "deal_request.alert_failed", err: error }, "The deal request was saved, but the team alert could not be queued"));
  return { accepted: true, reference: id };
}

function teamOnly(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team sees custom deal requests");
}

export async function listDealRequests(session: SessionClaims, statuses?: string[]) {
  teamOnly(session);
  const wanted = statuses?.filter((row): row is DealStatus => (DEAL_STATUSES as readonly string[]).includes(row));
  return recordStore().list<DealRequest>("deal_request", { statuses: wanted?.length ? wanted : undefined, limit: 500 });
}

/** The team moves a request along and keeps a note on it. Every change goes in the audit log. */
export async function updateDealRequest(session: SessionClaims, id: string, input: Record<string, unknown>) {
  teamOnly(session);
  const key = typeof id === "string" && /^[0-9a-f-]{36}$/.test(id) ? id : "";
  if (!key) throw new GovernanceError(404, "DEAL_NOT_FOUND", "That request was not found");
  const status = input.status === undefined ? undefined : DEAL_STATUSES.find((row) => row === input.status);
  if (input.status !== undefined && !status) throw invalid("DEAL_STATUS_INVALID", "Pick new, contacted, quoted, won or lost");
  const note = input.note === undefined ? undefined : text(input.note, DEAL_LIMITS.note, "Note", true);
  return withLock(`deal_request:${key}`, async () => {
    const found = await recordStore().get<DealRequest>("deal_request", key);
    if (!found) throw new GovernanceError(404, "DEAL_NOT_FOUND", "That request was not found");
    const at = new Date().toISOString();
    const nextStatus = status ?? (found.status as DealStatus);
    const changedStatus = nextStatus !== found.status;
    const changedNote = note !== undefined && note !== found.data.note;
    if (!changedStatus && !changedNote) return found;
    const next: StoredRecord<DealRequest> = {
      ...found, status: nextStatus, updatedAt: at,
      data: {
        ...found.data,
        note: note ?? found.data.note,
        history: changedStatus ? [...(found.data.history ?? []), { status: nextStatus, by: session.name, at }].slice(-50) : found.data.history ?? [],
      },
    };
    await recordStore().put(next);
    await logAction(session, "deal_request.updated", key, {
      company: found.data.company,
      ...(changedStatus ? { status: { from: found.status, to: nextStatus } } : {}),
      ...(changedNote ? { noteChanged: true } : {}),
    });
    return next;
  });
}
