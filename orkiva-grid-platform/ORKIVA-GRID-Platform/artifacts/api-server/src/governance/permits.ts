import { inflateSync } from "node:zlib";
import { arabicOf } from "../marketplace/place-names";
import type { SessionClaims } from "../auth/session";
import { COUNTRIES } from "../marketplace/countries";
import { canSeeAllScreens, clean, GovernanceError, permitStatus, readPermitFile, renewalWaiting, REGULATOR_ROLES, reviewsCountry, uaeToday } from "./service";
import { governanceStore, type PermitFile, type PermitFileInfo, type ScreenRecord } from "./store";

/**
 * The government side of a permit: the file the owner sent, and checks the
 * platform runs before a reviewer opens it. The checks only point things out;
 * the reviewer always decides.
 */

export type PermitCheck = { id: string; ok: boolean | null; title: string; detail: string };

const isRegulator = (session: SessionClaims) => (REGULATOR_ROLES as readonly string[]).includes(session.role);

/** Text a simple PDF holds: its plain and zipped streams, with the strings inside text blocks. Empty when it can't be read. */
export function pdfText(bytes: Buffer): string {
  const raw = bytes.toString("latin1");
  const parts: string[] = [];
  const streams = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let budget = 40;
  while ((match = streams.exec(raw)) && budget-- > 0) {
    const body = Buffer.from(match[1]!, "latin1");
    try { parts.push(inflateSync(body, { maxOutputLength: 2_000_000 }).toString("latin1")); } catch { parts.push(match[1]!); }
  }
  const text: string[] = [];
  for (const part of parts) {
    const strings = part.match(/\((?:\\.|[^\\)])*\)/g) ?? [];
    for (const value of strings) text.push(value.slice(1, -1).replace(/\\([()\\])/g, "$1"));
  }
  return text.join(" ").replace(/\s+/g, " ").slice(0, 20_000);
}

const squash = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Checks for one screen's permit, against every other screen and file. */
export function permitChecks(screen: ScreenRecord, file: (PermitFileInfo & { text?: string }) | null, others: ScreenRecord[], files: PermitFileInfo[], today = uaeToday()): PermitCheck[] {
  const checks: PermitCheck[] = [];
  checks.push(file
    ? { id: "file", ok: true, title: "Permit file attached", detail: `${file.fileName}, ${Math.max(1, Math.round(file.size / 1024))} KB` }
    : { id: "file", ok: false, title: "No permit file", detail: "Ask the owner to attach the permit before you accept it." });
  if (file && screen.permitRef) {
    if (file.mime !== "application/pdf") {
      checks.push({ id: "number-in-file", ok: null, title: "Photo of the permit", detail: `Check that it shows permit ${screen.permitRef} and the expiry date.` });
    } else if (!file.text) {
      checks.push({ id: "number-in-file", ok: null, title: "The PDF has no readable text", detail: `It may be a scan. Check that it shows permit ${screen.permitRef}.` });
    } else {
      const found = squash(file.text).includes(squash(screen.permitRef));
      checks.push(found
        ? { id: "number-in-file", ok: true, title: "Permit number matches the file", detail: `${screen.permitRef} appears in the document.` }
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

async function fileWithText(screenId: string): Promise<(PermitFileInfo & { text?: string }) | null> {
  const file = await governanceStore().getPermitFile(screenId);
  if (!file) return null;
  const { bytes, ...info } = file;
  return { ...info, text: file.mime === "application/pdf" ? pdfText(bytes) : undefined };
}

/** Permits waiting in this reviewer's countries, each with its file and checks. */
export async function permitsToCheck(session: SessionClaims) {
  if (!isRegulator(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only a government reviewer checks permits");
  const store = governanceStore();
  const [screens, files] = await Promise.all([store.listScreens(), store.listPermitFiles()]);
  const now = new Date();
  const waiting: Array<{ screen: ScreenRecord; file: PermitFileInfo | null; checks: PermitCheck[] }> = [];
  for (const screen of screens) {
    if ((permitStatus(screen, now) !== "unchecked" && !renewalWaiting(screen, now)) || !(await reviewsCountry(session, screen.country))) continue;
    const file = await fileWithText(screen.id);
    const checks = permitChecks(screen, file, screens, files);
    const { text: _text, ...info } = file ?? ({} as PermitFileInfo & { text?: string });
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


const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Every date written in the text, as YYYY-MM-DD, in the order they appear. Day-first, as permits in the Gulf are written. */
function datesIn(text: string): Array<{ date: string; at: number }> {
  const found: Array<{ date: string; at: number }> = [];
  const push = (y: number, m: number, d: number, at: number) => {
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return;
    found.push({ date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, at });
  };
  for (const m of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) push(+m[1]!, +m[2]!, +m[3]!, m.index!);
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) push(+m[3]!, +m[2]!, +m[1]!, m.index!);
  for (const m of text.matchAll(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})\b/g)) push(+m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!, m.index!);
  return found.sort((a, b) => a.at - b.at);
}

/**
 * Reads a permit document the owner picked and suggests its number and expiry date, so the form fills itself.
 * It runs on the platform with plain text rules, never sends the file anywhere, and the owner confirms both values.
 */
export function readPermitDetails(input: unknown): { permitRef: string | null; expiresOn: string | null; readable: boolean; note: string } {
  const file = readPermitFile(input);
  if (file.mime !== "application/pdf") return { permitRef: null, expiresOn: null, readable: false, note: "Photos can't be read automatically yet. Type the number and date from the permit." };
  const text = pdfText(file.bytes);
  if (!text.trim()) return { permitRef: null, expiresOn: null, readable: false, note: "This PDF has no text to read, so it may be a scan. Type the number and date from the permit." };
  const label = /(?:permit|licen[cs]e|ref(?:erence)?)\s*(?:no\.?|number|#)?\s*[:.]?\s*([A-Z]{1,6}(?:[-/][A-Z]{1,6})*[-/ ]?\d[\w/-]{1,20})/i.exec(text);
  const loose = /\b([A-Z]{1,6}(?:-[A-Z]{1,6})*-\d[\w-]{1,20})\b/.exec(text);
  const permitRef = (label?.[1] ?? loose?.[1] ?? "").replace(/[.,;]$/, "").trim() || null;
  const dates = datesIn(text);
  const expiryWord = /(?:valid\s+(?:until|till|to)|expir\w*|ends?\s+on)/i.exec(text);
  const afterWord = expiryWord ? dates.find((d) => d.at >= expiryWord.index) : undefined;
  const expiresOn = afterWord?.date ?? (dates.length ? [...dates].sort((a, b) => b.date.localeCompare(a.date))[0]!.date : null);
  const found = [permitRef && "the permit number", expiresOn && "the expiry date"].filter(Boolean).join(" and ");
  return { permitRef, expiresOn, readable: true, note: found ? `Read ${found} from the document. Check ${permitRef && expiresOn ? "them" : "it"} before you send.` : "Couldn't find a permit number or date in this document. Type them from the permit." };
}
