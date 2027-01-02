import { inflateSync } from "node:zlib";
import { arabicOf } from "../marketplace/place-names";
import type { SessionClaims } from "../auth/session";
import { COUNTRIES } from "../marketplace/countries";
import { canSeeAllScreens, clean, GovernanceError, permitStatus, readPermitFile, renewalWaiting, reviewsCountry, uaeToday } from "./service";
import { canReview, isRegulatorSession } from "../marketplace/approval-authority";
import { governanceStore, type PermitFile, type PermitFileInfo, type ScreenRecord } from "./store";
import { documentText } from "../ocr/document-text";
import { expiryIn, permitNumberIn, squash } from "../ocr/document-fields";

/**
 * The government side of a permit: the file the owner sent, and checks the
 * platform runs before a reviewer opens it. The checks only point things out;
 * the reviewer always decides.
 */

export type PermitCheck = { id: string; ok: boolean | null; title: string; detail: string };

const isRegulator = (session: SessionClaims) => isRegulatorSession(session);

/** Text a simple PDF holds: its plain and zipped streams, with the strings inside text blocks. Empty when it can't be read. */
export function pdfText(bytes: Buffer): string {
  const raw = bytes.toString("latin1");
  const text: string[] = [];
  let kept = 0;
  let unzipped = 0;
  let from = 0;
  // The file comes from anyone with an account, so every step moves forward through it once: no pattern here
  // may look at the same bytes again and again, and what is unzipped has a limit for the file as a whole.
  for (let streams = 0; streams < 40 && kept < 60_000; streams++) {
    const mark = raw.indexOf("stream", from);
    if (mark < 0) break;
    let start = mark + 6;
    if (raw[start] === "\r") start += 1;
    if (raw[start] !== "\n") { from = mark + 6; streams -= 1; continue; }
    start += 1;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    from = end + 9;
    let stop = end;
    if (raw[stop - 1] === "\n") stop -= 1;
    if (raw[stop - 1] === "\r") stop -= 1;
    if (stop <= start) continue;
    let part = raw.slice(start, stop);
    if (unzipped < MAX_PDF_UNZIPPED) {
      try {
        const out = inflateSync(bytes.subarray(start, stop), { maxOutputLength: 2_000_000 });
        unzipped += out.length;
        part = out.toString("latin1");
      } catch { /* not a zipped stream, or one too big to be a permit's text */ }
    }
    for (const value of pdfStrings(part)) {
      text.push(value);
      kept += value.length + 1;
      if (kept > 60_000) break;
    }
  }
  return text.join(" ").replace(/\s+/g, " ").slice(0, 20_000);
}
const MAX_PDF_UNZIPPED = 12_000_000;

/** The (strings) in a PDF's text, each from its first bracket to the next closing one that isn't escaped. */
function* pdfStrings(part: string): Generator<string> {
  let at = part.indexOf("(");
  while (at >= 0) {
    let end = at + 1;
    while (end < part.length && part[end] !== ")") end += part[end] === "\\" ? 2 : 1;
    if (end >= part.length) return;
    yield part.slice(at + 1, end).replace(/\\([()\\])/g, "$1");
    at = part.indexOf("(", end + 1);
  }
}

function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Checks for one screen's permit, against every other screen and file. */
export function permitChecks(screen: ScreenRecord, file: (PermitFileInfo & { text?: string; textSource?: "pdf" | "ocr" }) | null, others: ScreenRecord[], files: PermitFileInfo[], today = uaeToday()): PermitCheck[] {
  const checks: PermitCheck[] = [];
  checks.push(file
    ? { id: "file", ok: true, title: "Permit file attached", detail: `${file.fileName}, ${Math.max(1, Math.round(file.size / 1024))} KB` }
    : { id: "file", ok: false, title: "No permit file", detail: "Ask the owner to attach the permit before you accept it." });
  if (file && screen.permitRef) {
    if (!file.text && file.mime !== "application/pdf") {
      checks.push({ id: "number-in-file", ok: null, title: "Photo of the permit", detail: `Check that it shows permit ${screen.permitRef} and the expiry date.` });
    } else if (!file.text) {
      checks.push({ id: "number-in-file", ok: null, title: "The PDF has no readable text", detail: `It may be a scan. Check that it shows permit ${screen.permitRef}.` });
    } else {
      const found = squash(file.text).includes(squash(screen.permitRef));
      checks.push(found
        ? { id: "number-in-file", ok: true, title: "Permit number matches the file", detail: `${screen.permitRef} appears in the document${file.textSource === "ocr" ? ", read from the photo or scan" : ""}.` }
        : { id: "number-in-file", ok: false, title: "Permit number not found in the file", detail: `The document doesn't mention ${screen.permitRef}.` });
      if (screen.permitExpiresOn) {
        const [y, m, d] = screen.permitExpiresOn.split("-");
        const forms = [`${y}-${m}-${d}`, `${d}/${m}/${y}`, `${d}-${m}-${y}`, `${d}.${m}.${y}`];
        const dated = forms.some((form) => file.text!.includes(form));
        checks.push(dated
          ? { id: "date-in-file", ok: true, title: "Expiry date matches the file", detail: `${screen.permitExpiresOn} appears in the document.` }
          : { id: "date-in-file", ok: null, title: "Expiry date not found in the file", detail: `Check the date on the document against ${screen.permitExpiresOn}.` });
      }
    }
  }
  if (screen.permitExpiresOn) {
    const days = daysUntil(screen.permitExpiresOn, today);
    checks.push(days >= 30
      ? { id: "expiry", ok: true, title: "Valid for more than a month", detail: `Until ${screen.permitExpiresOn}, ${days} days from today.` }
      : { id: "expiry", ok: false, title: "Ends soon", detail: `${days < 0 ? "It has already ended." : days === 0 ? "It ends today." : days === 1 ? "Only 1 day left." : `Only ${days} days left.`} The owner will need to renew it.` });
  }
  const sameNumber = screen.permitRef ? others.filter((s) => s.id !== screen.id && s.permitRef && squash(s.permitRef) === squash(screen.permitRef!)) : [];
  checks.push(sameNumber.length
    ? { id: "duplicate-number", ok: false, title: "Number used on another screen", detail: sameNumber.slice(0, 3).map((s) => `${s.name} (${s.ownerOrganizationName})`).join(", ") }
    : { id: "duplicate-number", ok: true, title: "Number used only here", detail: "No other screen has this permit number." });
  if (file) {
    const sameFile = files.filter((f) => f.screenId !== screen.id && f.sha256 === file.sha256);
    const names = sameFile.map((f) => others.find((s) => s.id === f.screenId)?.name ?? f.screenId);
    checks.push(sameFile.length
      ? { id: "duplicate-file", ok: false, title: "Same file sent for another screen", detail: names.slice(0, 3).join(", ") }
      : { id: "duplicate-file", ok: true, title: "File sent only for this screen", detail: "No other screen uses this document." });
  }
  const history = others.filter((s) => s.id !== screen.id && s.ownerOrganizationId === screen.ownerOrganizationId);
  const accepted = history.filter((s) => s.permitReview === "accepted").length;
  const refused = history.filter((s) => s.permitReview === "refused").length;
  checks.push({ id: "owner", ok: refused === 0 ? true : null, title: "Owner's record", detail: `${screen.ownerOrganizationName}: ${accepted} accepted, ${refused} refused before.` });
  return checks;
}

async function fileWithText(screenId: string): Promise<(PermitFileInfo & { text?: string; textSource?: "pdf" | "ocr" }) | null> {
  const file = await governanceStore().getPermitFile(screenId);
  if (!file) return null;
  const { bytes, ...info } = file;
  // A photo or a scan is read with OCR too, so the reviewer sees whether the number on it matches.
  const read = await documentText({ mime: file.mime, bytes }, pdfText);
  return { ...info, text: read.text || undefined, textSource: read.source === "none" ? undefined : read.source };
}

/** Permits waiting in this reviewer's countries (every country for ORKIVA Verification), each with its file and checks. */
export async function permitsToCheck(session: SessionClaims) {
  if (!(await canReview(session))) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer checks permits");
  const store = governanceStore();
  const [screens, files] = await Promise.all([store.listScreens(), store.listPermitFiles()]);
  const now = new Date();
  const waiting: Array<{ screen: ScreenRecord; file: PermitFileInfo | null; checks: PermitCheck[] }> = [];
  for (const screen of screens) {
    if ((permitStatus(screen, now) !== "unchecked" && !renewalWaiting(screen, now)) || !(await reviewsCountry(session, screen.country))) continue;
    const file = await fileWithText(screen.id);
    const checks = permitChecks(screen, file, screens, files);
    const { text: _text, textSource: _source, ...info } = file ?? ({} as PermitFileInfo & { text?: string; textSource?: string });
    waiting.push({ screen, file: file ? (info as PermitFileInfo) : null, checks });
  }
  return {
    permits: waiting.map(({ screen, file, checks }) => ({
      id: screen.id, name: screen.name, area: screen.area, venue: screen.venue, ...arabicOf(screen), ownerOrganizationName: screen.ownerOrganizationName,
      country: screen.country, countryName: COUNTRIES[screen.country].name, permitRef: screen.permitRef, permitExpiresOn: screen.permitExpiresOn,
      registeredAt: screen.registeredAt,
      // A renewal: the screen stays bookable on its current permit, which ends on acceptedUntil.
      renewal: renewalWaiting(screen, now), acceptedUntil: screen.acceptedUntil ?? null,
      file: file ? { name: file.fileName, mime: file.mime, size: file.size, uploadedAt: file.uploadedAt } : null,
      checks, flagged: checks.filter((c) => c.ok === false).length,
    })),
  };
}

/** The permit file itself: for the screen's owner, its country's reviewers, and ORKIVA staff who watch. */
export async function permitFileFor(session: SessionClaims, screenId: string): Promise<PermitFile> {
  const store = governanceStore();
  const screen = await store.getScreen(clean(screenId, 20));
  const allowed = screen && (screen.ownerOrganizationId === session.organizationId
    || (isRegulator(session) ? await reviewsCountry(session, screen.country) : canSeeAllScreens(session)));
  const file = allowed ? await store.getPermitFile(screen.id) : null;
  if (!file) throw new GovernanceError(404, "PERMIT_FILE_NOT_FOUND", "No permit file for that screen");
  return file;
}


/**
 * Reads a permit document the owner picked and suggests its number and expiry date, so the form fills itself.
 * A PDF's own text is read first; a photo or a scan goes through OCR on the platform. The file is never sent
 * anywhere, and the owner confirms both values.
 */
export async function readPermitDetails(input: unknown): Promise<{ permitRef: string | null; expiresOn: string | null; readable: boolean; note: string }> {
  const file = readPermitFile(input);
  const read = await documentText({ mime: file.mime, bytes: file.bytes }, pdfText);
  if (read.source === "none") return { permitRef: null, expiresOn: null, readable: false, note: `${read.note ?? "This file couldn't be read automatically."} Type the number and date from the permit.` };
  const permitRef = permitNumberIn(read.text);
  const expiresOn = expiryIn(read.text);
  const found = [permitRef && "the permit number", expiresOn && "the expiry date"].filter(Boolean).join(" and ");
  const from = read.source === "ocr" ? (file.mime === "application/pdf" ? "the scan" : "the photo") : null;
  return { permitRef, expiresOn, readable: true, note: found ? `Read ${found} from ${from ?? "the document"}. Check ${permitRef && expiresOn ? "them" : "it"} before you send.` : `Couldn't find a permit number or date in ${from ?? "this document"}. Type them from the permit.` };
}
