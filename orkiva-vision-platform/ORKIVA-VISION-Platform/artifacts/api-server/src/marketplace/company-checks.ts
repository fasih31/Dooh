import { fireCompanyCheck } from "./workflows";
import type { SessionClaims } from "../auth/session";
import { clean, contentMatchesType, GovernanceError, logAction, MAX_MEDIA_BYTES, uaeToday } from "../governance/service";
import { sha256Hex } from "../governance/token";
import { COUNTRY_ADJECTIVE, isCountry, type Country } from "./countries";
import { allCountries, countrySettings, taxIdMatches } from "./country-registry";
import { notifyCompanyCheckDecided, notifyCompanyCheckSent } from "./notify";
import { recordStore, type StoredRecord, withLock } from "./records";
import { isOrkivaAdministrator, spaceOf } from "./spaces";
import { pdfText } from "../governance/permits";
import { documentText, type DocumentText } from "../ocr/document-text";
import { authorityIn, companyNameIn, companyNumberIn, expiryIn, squash } from "../ocr/document-fields";

/**
 * Company checks: before a brand books its first ad, or an owner takes its
 * first payout, the ORKIVA team checks the company's trade licence (UAE,
 * Qatar) or commercial registration (Saudi Arabia).
 *
 * The company sends its registered name, number, issuing authority, expiry
 * date and a copy of the document. A few checks run straight away (the
 * number's format, the expiry date, the name against the tax details, and
 * that no other company on ORKIVA uses the same number, and whether the
 * number appears in the document, read on the platform with OCR when it is a
 * photo or a scan). A person on the team then opens the document and
 * verifies or refuses it.
 *
 * The team can switch each rule off on the website. ORKIVA_COMPANY_CHECKS=off
 * switches both off, for local testing only.
 */

export type CheckKind = "brand" | "owner";
export type AutoCheck = { name: string; passed: boolean; blocking: boolean; detail: string };
export type CompanyFile = { name: string; mimeType: string; size: number; sha256: string; uploadedAt: string };
export type CompanyCheck = {
  kind: CheckKind;
  organizationName: string;
  legalName: string;
  country: Country;
  number: string;
  /** The company's tax number, when it gave one: checked against its country's rule. */
  taxNumber?: string;
  authority: string;
  expiresOn: string;
  file: CompanyFile;
  checks: AutoCheck[];
  sentBy: { name: string; at: string };
  decision?: { by: string; at: string; note: string };
};
export type CheckStatus = "missing" | "waiting" | "verified" | "refused" | "expired";
export type CheckSettings = { brandsBeforeAd: boolean; ownersBeforePayout: boolean; updatedBy?: { name: string; at: string } };

const SETTINGS_ID = "company-checks-settings";
const FILE_MIME = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);

/** What each country calls the document, and who issues it. */
const BUILT_IN_DOCUMENTS: Record<string, { document: string; numberHint: string; authorities: string[] }> = {
  AE: { document: "Trade licence", numberHint: "The licence number, as printed on it", authorities: ["Dubai Department of Economy and Tourism", "Abu Dhabi Department of Economic Development", "Sharjah Economic Development Department", "A free zone authority", "Another emirate's economic department"] },
  SA: { document: "Commercial registration", numberHint: "10 digits, starting with 1 to 7", authorities: ["Ministry of Commerce"] },
  QA: { document: "Commercial registration", numberHint: "The registration number, as printed on it", authorities: ["Ministry of Commerce and Industry", "Qatar Financial Centre", "Qatar Free Zones Authority"] },
};

/** Each onboarded country's document; a country added later asks for its commercial registration. */
export const documentsFor = (country: Country) => BUILT_IN_DOCUMENTS[country] ?? { document: "Commercial registration", numberHint: "The registration number, as printed on it", authorities: [] };
export function documentsByCountry(): Record<string, { document: string; numberHint: string; authorities: string[]; taxIdLabel: string; taxIdHint: string }> {
  return Object.fromEntries(allCountries().map((c) => [c.code, { ...documentsFor(c.code), taxIdLabel: c.taxIdLabelEn, taxIdHint: c.taxIdHintEn }]));
}
/** Kept for older callers: the documents of every onboarded country. */
export const DOCUMENTS = new Proxy({} as Record<string, { document: string; numberHint: string; authorities: string[] }>, {
  get: (_target, key) => (typeof key === "string" ? documentsFor(key) : undefined),
});

const checksOff = () => process.env.ORKIVA_COMPANY_CHECKS?.toLowerCase() === "off";

function kindOf(session: SessionClaims): CheckKind {
  const space = spaceOf(session);
  if (space === "brands") return "brand";
  if (space === "owners") return "owner";
  throw new GovernanceError(403, "ROLE_FORBIDDEN", "Company checks are for brands and screen owners");
}

function teamOnly(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team checks companies");
}

export function statusOf(record: StoredRecord<CompanyCheck> | null, now = new Date()): CheckStatus {
  if (!record) return "missing";
  if (record.status === "verified" && record.data.expiresOn < uaeToday(now)) return "expired";
  return record.status as CheckStatus;
}

/** Whether the ORKIVA team has verified this company, and its document hasn't expired. In local testing with checks off, every company counts. */
export async function companyIsChecked(organizationId: string): Promise<boolean> {
  return checksOff() || statusOf(await recordStore().get<CompanyCheck>("company_check", organizationId)) === "verified";
}

const normalizedNumber = (value: string) => value.replace(/[\s-]/gu, "").toUpperCase();
const simpleName = (value: string) => value.toLowerCase().replace(/\b(llc|l\.l\.c|fze|fzco|fz-llc|fzc|co|company|ltd|limited|est|establishment|trading)\b/gu, "").replace(/[^\p{L}\p{N}]+/gu, "");

export function validNumber(country: Country, number: string): boolean {
  const value = normalizedNumber(number);
  if (country === "SA") return /^[1-7]\d{9}$/u.test(value);
  return /^[A-Z0-9]{4,20}$/u.test(value);
}

function readFile(input: unknown): { file: Omit<CompanyFile, "uploadedAt">; dataBase64: string } {
  const given = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const mimeType = clean(given.mimeType, 40);
  if (!FILE_MIME.has(mimeType)) throw new GovernanceError(422, "FILE_TYPE", "Send the document as a PDF, PNG, JPEG or WebP file");
  const dataBase64 = typeof given.dataBase64 === "string" ? given.dataBase64.replace(/^data:[^,]*,/u, "") : "";
  if (!dataBase64 || !/^[A-Za-z0-9+/=\s]+$/u.test(dataBase64)) throw new GovernanceError(422, "FILE_REQUIRED", "Add a copy of the document");
  const bytes = Buffer.from(dataBase64, "base64");
  if (bytes.length < 100) throw new GovernanceError(422, "FILE_REQUIRED", "Add a copy of the document");
  if (bytes.length > MAX_MEDIA_BYTES) throw new GovernanceError(413, "FILE_TOO_LARGE", "The document can be up to 8 MB");
  const isPdf = bytes.subarray(0, 5).toString("latin1") === "%PDF-";
  if (mimeType === "application/pdf" ? !isPdf : !contentMatchesType(bytes, mimeType)) throw new GovernanceError(422, "FILE_TYPE", "That file isn't the type it says it is");
  const name = clean(given.name, 120).replace(/[\\/]/gu, "_") || "document";
  return { file: { name, mimeType, size: bytes.length, sha256: sha256Hex(bytes) }, dataBase64: bytes.toString("base64") };
}

export async function checkSettings(): Promise<CheckSettings> {
  const stored = await recordStore().get<CheckSettings>("setting", SETTINGS_ID);
  return stored?.data ?? { brandsBeforeAd: true, ownersBeforePayout: true };
}

/** Who may switch the company checks on or off; listCompanyChecks carries it as canChangeSettings for the web. */
export function canSetCheckSettings(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return spaceOf(session) === "team" && isOrkivaAdministrator(session);
}

export async function setCheckSettings(session: SessionClaims, input: Record<string, unknown>) {
  teamOnly(session);
  // Switching a check off removes a control before ads and payouts, so only a Super Admin may.
  if (!canSetCheckSettings(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA Super Admin changes when company checks are needed");
  const current = await checkSettings();
  const at = new Date().toISOString();
  const next: CheckSettings = {
    brandsBeforeAd: typeof input.brandsBeforeAd === "boolean" ? input.brandsBeforeAd : current.brandsBeforeAd,
    ownersBeforePayout: typeof input.ownersBeforePayout === "boolean" ? input.ownersBeforePayout : current.ownersBeforePayout,
    updatedBy: { name: session.name, at },
  };
  await recordStore().put({ kind: "setting", id: SETTINGS_ID, organizationId: session.organizationId, status: "active", createdAt: at, updatedAt: at, data: next });
  await logAction(session, "company-check.settings", SETTINGS_ID, { brandsBeforeAd: next.brandsBeforeAd, ownersBeforePayout: next.ownersBeforePayout });
  return next;
}

/** Stops a brand's ad or an owner's payout until the company is verified, when the team's rule is on. */
export async function requireCompanyCheck(session: SessionClaims, kind: CheckKind): Promise<void> {
  if (checksOff()) return;
  const settings = await checkSettings();
  if (kind === "brand" && !settings.brandsBeforeAd) return;
  if (kind === "owner" && !settings.ownersBeforePayout) return;
  const status = statusOf(await recordStore().get<CompanyCheck>("company_check", session.organizationId));
  if (status === "verified") return;
  const what = kind === "brand" ? "send ads" : "take payouts";
  const message = {
    missing: `Send your trade licence or commercial registration under ${kind === "brand" ? "Bills" : "Earnings"} before you ${what}. The ORKIVA team checks it once.`,
    waiting: `The ORKIVA team is still checking your trade licence or commercial registration. You can ${what} once it's verified.`,
    refused: `Your trade licence or commercial registration wasn't accepted. Send it again under ${kind === "brand" ? "Bills" : "Earnings"} before you ${what}.`,
    expired: `Your trade licence or commercial registration has expired. Send the renewed one under ${kind === "brand" ? "Bills" : "Earnings"} before you ${what}.`,
  }[status];
  throw new GovernanceError(403, "COMPANY_CHECK_REQUIRED", message);
}

async function autoChecks(organizationId: string, country: Country, number: string, legalName: string, expiresOn: string, read?: DocumentText, taxNumber = ""): Promise<AutoCheck[]> {
  const today = uaeToday();
  const checks: AutoCheck[] = [];
  checks.push({
    name: "Number format", passed: validNumber(country, number), blocking: true,
    detail: validNumber(country, number) ? `Looks like a ${COUNTRY_ADJECTIVE[country]} number` : documentsFor(country).numberHint,
  });
  if (taxNumber) {
    // The tax number follows the rule set for the country under Admin settings, Countries.
    const settings = countrySettings(country);
    const ok = taxIdMatches(settings, taxNumber);
    checks.push({ name: "Tax number format", passed: ok, blocking: true, detail: ok ? `Matches the ${settings?.taxIdLabelEn ?? "tax number"} rule` : settings?.taxIdHintEn || "Check the tax number" });
  }
  const daysLeft = Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  checks.push({
    name: "Expiry date", passed: daysLeft >= 0, blocking: true,
    detail: daysLeft < 0 ? "The document has expired" : daysLeft === 0 ? "Still valid, but ends today" : daysLeft < 30 ? `Still valid, but ends in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}` : `Still valid until ${expiresOn}`,
  });
  if (read && read.source !== "none") {
    const shown = squash(read.text).includes(squash(number));
    checks.push({
      name: "Number on the document", passed: shown, blocking: false,
      detail: shown ? `The number appears in the document${read.source === "ocr" ? ", read from the photo or scan" : ""}` : "The number wasn't found in the document. Check it by eye.",
    });
  }
  const tax = await recordStore().get<{ legalName?: string }>("setting", `tax-details:${organizationId}`);
  const taxName = tax?.data.legalName ?? "";
  if (taxName) {
    const same = simpleName(taxName) === simpleName(legalName);
    checks.push({ name: "Name matches tax details", passed: same, blocking: false, detail: same ? "Same as the name on the tax details" : `The tax details say "${taxName}"` });
  }
  const others = (await recordStore().list<CompanyCheck>("company_check", { statuses: ["waiting", "verified"] }))
    .filter((other) => other.id !== organizationId && other.data.country === country && normalizedNumber(other.data.number) === normalizedNumber(number));
  checks.push({
    name: "Not used by another company", passed: others.length === 0, blocking: false,
    detail: others.length === 0 ? "No other company on ORKIVA uses this number" : `Also sent by ${others.map((other) => other.data.organizationName).join(", ")}`,
  });
  return checks;
}

const view = (record: StoredRecord<CompanyCheck> | null) => record ? { status: statusOf(record), check: record.data, updatedAt: record.updatedAt } : { status: "missing" as CheckStatus, check: null, updatedAt: null };

/** The company's own check, what each country asks for, and whether it is needed now. */
export async function myCompanyCheck(session: SessionClaims) {
  const kind = kindOf(session);
  const settings = await checkSettings();
  const required = !checksOff() && (kind === "brand" ? settings.brandsBeforeAd : settings.ownersBeforePayout);
  return { ...view(await recordStore().get<CompanyCheck>("company_check", session.organizationId)), kind, required, documents: documentsByCountry() };
}

const readsByCompany = new Map<string, number[]>();
const READS_PER_HOUR = 30;

/**
 * Reads the document a company picked and suggests its number, expiry date, registered name and issuer,
 * so the form fills itself. Runs on the platform (OCR for photos and scans); nothing is saved or sent anywhere,
 * and the company checks every value before it sends.
 */
export async function readCompanyDocument(session: SessionClaims, input: Record<string, unknown>) {
  kindOf(session);
  const country: Country = isCountry(input.country) ? input.country : "AE";
  const now = Date.now();
  const recent = (readsByCompany.get(session.organizationId) ?? []).filter((at) => now - at < 3_600_000);
  if (recent.length >= READS_PER_HOUR) throw new GovernanceError(429, "READ_LIMIT", "That's a lot of documents in an hour. Type the details, or try again later.");
  recent.push(now);
  readsByCompany.set(session.organizationId, recent);
  if (readsByCompany.size > 5_000) readsByCompany.delete(readsByCompany.keys().next().value!);
  const { file, dataBase64 } = readFile(input.file);
  const read = await documentText({ mime: file.mimeType, bytes: Buffer.from(dataBase64, "base64") }, pdfText);
  if (read.source === "none") return { number: null, expiresOn: null, legalName: null, authority: null, readable: false, note: `${read.note ?? "This file couldn't be read automatically."} Type the details from the document.` };
  const number = companyNumberIn(read.text, country);
  const suggestion = {
    number: number && validNumber(country, number) ? normalizedNumber(number) : null,
    expiresOn: expiryIn(read.text),
    legalName: companyNameIn(read.text),
    authority: authorityIn(read.text, country),
  };
  const any = Object.values(suggestion).some(Boolean);
  return { ...suggestion, readable: true, note: any ? "Filled in what could be read from the document. Check each one before you send." : "Couldn't find the details in this file. Type them from the document." };
}

export async function sendCompanyCheck(session: SessionClaims, input: Record<string, unknown>) {
  const kind = kindOf(session);
  if (!isCountry(input.country)) throw new GovernanceError(422, "COUNTRY_INVALID", "Pick the country that issued the document");
  const country = input.country;
  const legalName = clean(input.legalName, 120).replace(/\s+/gu, " ");
  if (legalName.length < 2) throw new GovernanceError(422, "LEGAL_NAME_REQUIRED", "Give your company's registered name, as it is on the document");
  const number = clean(input.number, 30);
  if (!validNumber(country, number)) throw new GovernanceError(422, "NUMBER_INVALID", `That number doesn't look right. ${documentsFor(country).numberHint}.`);
  const taxNumber = clean(input.taxNumber, 30).replace(/[\s-]/gu, "");
  if (taxNumber && !taxIdMatches(countrySettings(country), taxNumber)) {
    const settings = countrySettings(country);
    throw new GovernanceError(422, "TAX_ID_INVALID", settings?.taxIdHintEn ? `That tax number doesn't look right: ${settings.taxIdHintEn}` : "That tax number doesn't look right");
  }
  const authority = clean(input.authority, 100);
  if (authority.length < 2) throw new GovernanceError(422, "AUTHORITY_REQUIRED", "Say who issued the document");
  const expiresOn = clean(input.expiresOn, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(expiresOn) || Number.isNaN(Date.parse(`${expiresOn}T00:00:00Z`))) throw new GovernanceError(422, "EXPIRY_INVALID", "Give the expiry date");
  if (expiresOn < uaeToday()) throw new GovernanceError(422, "EXPIRY_PAST", "This document has expired. Send the renewed one.");
  const { file, dataBase64 } = readFile(input.file);
  const read = await documentText({ mime: file.mimeType, bytes: Buffer.from(dataBase64, "base64") }, pdfText);

  return withLock(`company-check:${session.organizationId}`, async () => {
    const at = new Date().toISOString();
    const existing = await recordStore().get<CompanyCheck>("company_check", session.organizationId);
    const checks = await autoChecks(session.organizationId, country, number, legalName, expiresOn, read, taxNumber);
    const record: StoredRecord<CompanyCheck> = {
      kind: "company_check", id: session.organizationId, organizationId: session.organizationId, status: "waiting",
      createdAt: existing?.createdAt ?? at, updatedAt: at,
      data: { kind, organizationName: session.organizationName, legalName, country, number: normalizedNumber(number), ...(taxNumber ? { taxNumber } : {}), authority, expiresOn, file: { ...file, uploadedAt: at }, checks, sentBy: { name: session.name, at } },
    };
    await recordStore().put({ kind: "company_check", id: `file:${session.organizationId}`, organizationId: session.organizationId, status: "file", createdAt: at, updatedAt: at, data: { dataBase64 } });
    await recordStore().put(record);
    await logAction(session, "company-check.sent", session.organizationId, { country, kind, size: file.size });
    void notifyCompanyCheckSent(record);
    await fireCompanyCheck(record);
    return view(record);
  });
}

/** The team's list: waiting first, then the rest, newest first. */
export async function listCompanyChecks(session: SessionClaims) {
  teamOnly(session);
  const records = (await recordStore().list<CompanyCheck>("company_check", { statuses: ["waiting", "verified", "refused"] }))
    .filter((record) => !record.id.startsWith("file:"));
  const order = { waiting: 0, expired: 1, refused: 2, verified: 3, missing: 4 } as const;
  const rows = records.map((record) => ({ organizationId: record.id, status: statusOf(record), check: record.data, updatedAt: record.updatedAt }))
    .sort((a, b) => order[a.status] - order[b.status] || b.updatedAt.localeCompare(a.updatedAt));
  return { checks: rows, settings: await checkSettings(), off: checksOff(), canChangeSettings: canSetCheckSettings(session) };
}

export async function decideCompanyCheck(session: SessionClaims, organizationId: string, input: Record<string, unknown>) {
  teamOnly(session);
  const decision = input.decision === "verify" ? "verified" : input.decision === "refuse" ? "refused" : null;
  if (!decision) throw new GovernanceError(422, "DECISION_INVALID", "Choose verify or refuse");
  const note = clean(input.note, 500);
  if (decision === "refused" && note.length < 3) throw new GovernanceError(422, "NOTE_REQUIRED", "Say why, so the company knows what to fix");
  return withLock(`company-check:${organizationId}`, async () => {
    const found = await recordStore().get<CompanyCheck>("company_check", clean(organizationId, 80));
    if (!found || found.id.startsWith("file:")) throw new GovernanceError(404, "CHECK_NOT_FOUND", "There's no company check for that company");
    if (found.status !== "waiting") throw new GovernanceError(409, "CHECK_DECIDED", "This check has already been decided");
    if (decision === "verified" && found.data.checks.some((check) => check.blocking && !check.passed)) {
      throw new GovernanceError(422, "CHECK_FAILED", "An automatic check failed, so this can't be verified. Refuse it and say what to fix.");
    }
    const at = new Date().toISOString();
    const updated: StoredRecord<CompanyCheck> = { ...found, status: decision, updatedAt: at, data: { ...found.data, decision: { by: session.name, at, note } } };
    await recordStore().put(updated);
    await logAction(session, `company-check.${decision}`, found.id, { note: note.slice(0, 120) });
    void notifyCompanyCheckDecided(updated);
    return view(updated);
  });
}

/** The document itself, for the company that sent it and for the team. */
export async function companyCheckFile(session: SessionClaims, organizationId: string) {
  const id = clean(organizationId, 80);
  if (spaceOf(session) !== "team" && session.organizationId !== id) throw new GovernanceError(403, "ROLE_FORBIDDEN", "You can only open your own company's document");
  const record = await recordStore().get<CompanyCheck>("company_check", id);
  const file = await recordStore().get<{ dataBase64: string }>("company_check", `file:${id}`);
  if (!record || !file) throw new GovernanceError(404, "FILE_NOT_FOUND", "There's no document for that company");
  return { name: record.data.file.name, mimeType: record.data.file.mimeType, bytes: Buffer.from(file.data.dataBase64, "base64") };
}
