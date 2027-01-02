import { randomBytes } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { emailOfIdentity, emailsForOrganization } from "../auth/accounts";
import { queueEmails } from "../email/mailer";
import { emails } from "../email/templates";
import { logger } from "../lib/logger";
import { governanceStore } from "../governance/store";
import { clean, contentMatchesType, GovernanceError, logAction } from "../governance/service";
import { sha256Hex } from "../governance/token";
import { recordStore, type StoredRecord, withLock } from "./records";
import { proofStore, type ProofPhoto } from "./proof-store";
import { spaceOf } from "./spaces";
import { countryOr, type Country } from "./countries";
import { regulatorCountries } from "./regulators";
import { shortLinkFor } from "./links";
import type { Booking, Invoice, Listing } from "./commerce";
import type { Submission } from "./submissions";

/**
 * Printed billboards. Once the regulator approves an ad booked on a printed
 * board, the board's owner gets a job: print the poster once the brand has
 * paid, put it up before the start date with a photo as proof, and take it
 * down at the end with a second photo. The brand sees each step and the
 * photos. A photo can prove only one job, and the owner's phone can add where
 * it was taken, which is checked against the board's pin on the map.
 */

export type InstallStatus = "awaiting_payment" | "to_print" | "printed" | "up" | "down" | "cancelled";

/** Plain words for a print job's step, for messages people read. */
const INSTALL_STATUS_WORDS: Record<string, string> = { to_print: "to print", printed: "printed", up: "up", down: "down" };
export type InstallStep = {
  step: InstallStatus;
  at: string;
  by: { id: string; name: string };
  note?: string;
  photoId?: string;
  /** How far from the board's pin the photo was taken, when the owner's phone shared where it was. */
  distanceM?: number | null;
};
export type Install = {
  submissionId: string;
  bookingId: string;
  screenId: string;
  screenName: string;
  /** The screen's Arabic name and area when booked, for Arabic pages. */
  screenNameAr?: string | null;
  areaAr?: string | null;
  area: string;
  country: Country;
  ownerOrganizationId: string;
  ownerName: string;
  brandOrganizationId: string;
  brandName: string;
  title: string;
  creativeId: string;
  mime: string;
  from: string;
  to: string;
  printAed: number;
  leadDays: number;
  /** The short link and QR code to print on the poster, when the brand gave a website. */
  link?: { code: string; url: string };
  steps: InstallStep[];
  /** The poster went up after the start date. */
  late?: boolean;
};

const DAY = 86_400_000;
const MAX_PHOTO = 8 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const FAR_METRES = 300;

async function installsOf(submissionId: string) {
  return (await recordStore().list<Install>("install", { limit: "all" })).filter((row) => row.data.submissionId === submissionId);
}

async function tell(work: () => Promise<Parameters<typeof queueEmails>[0]>) {
  try { await queueEmails(await work()); } catch (error) { logger.error({ err: error, event: "email.notify_failed" }, "A print job email could not be prepared"); }
}

/** After approval: one job for each printed board in the booking. */
export async function createInstalls(session: SessionClaims, submission: StoredRecord<Submission>, invoice: StoredRecord<Invoice> | null) {
  if (!submission.data.bookingId) return [];
  const booking = await recordStore().get<Booking>("booking", submission.data.bookingId);
  const printed = (booking?.data.lines ?? []).filter((line) => line.format === "printed");
  if (!booking || !printed.length) return [];
  const paid = !invoice || invoice.status === "paid" || invoice.data.totalAed <= 0;
  const at = new Date().toISOString();
  const made: Array<StoredRecord<Install>> = [];
  for (const line of printed) {
    const code = submission.data.links?.find((link) => link.screenId === line.screenId)?.code;
    const record: StoredRecord<Install> = {
      kind: "install", id: `ins-${randomBytes(6).toString("hex")}`, organizationId: line.ownerOrganizationId,
      status: paid ? "to_print" : "awaiting_payment", createdAt: at, updatedAt: at,
      data: {
        submissionId: submission.id, bookingId: booking.id, screenId: line.screenId, screenName: line.screenName, area: line.area, screenNameAr: line.screenNameAr ?? null, areaAr: line.areaAr ?? null,
        country: countryOr(submission.data.country), ownerOrganizationId: line.ownerOrganizationId, ownerName: line.ownerName,
        brandOrganizationId: submission.organizationId, brandName: submission.data.submittedBy.organization, title: submission.data.title,
        creativeId: submission.data.creativeId, mime: submission.data.mime, from: submission.data.validFrom, to: submission.data.validTo,
        printAed: line.printAed ?? 0, leadDays: line.leadDays ?? 0,
        ...(code ? { link: { code, url: shortLinkFor(code) } } : {}),
        steps: [{ step: paid ? "to_print" : "awaiting_payment", at, by: { id: session.sub, name: session.name } }],
      },
    };
    await recordStore().put(record);
    made.push(record);
  }
  if (paid) await tellOwners(made);
  return made;
}

async function tellOwners(jobs: Array<StoredRecord<Install>>) {
  const byOwner = new Map<string, Array<StoredRecord<Install>>>();
  for (const job of jobs) byOwner.set(job.organizationId, [...(byOwner.get(job.organizationId) ?? []), job]);
  await tell(async () => {
    const out = [];
    for (const [owner, own] of byOwner)
      for (const to of await emailsForOrganization(owner, ["publisher", "workspace-admin"]))
        out.push(emails.printJob(to, own[0]!.data.title, own.map((job) => job.data.screenName), own[0]!.data.from, own[0]!.data.to));
    return out;
  });
}

/** The brand paid: the owners can print now. */
export async function installsPaid(submissionId: string | null | undefined) {
  if (!submissionId) return;
  const at = new Date().toISOString();
  const ready: Array<StoredRecord<Install>> = [];
  for (const job of await installsOf(submissionId)) {
    if (job.status !== "awaiting_payment") continue;
    const next: StoredRecord<Install> = { ...job, status: "to_print", updatedAt: at, data: { ...job.data, steps: [...job.data.steps, { step: "to_print", at, by: { id: "system", name: "Payment received" } }] } };
    await recordStore().put(next);
    ready.push(next);
  }
  if (ready.length) await tellOwners(ready);
}

/** The ad was cancelled before it started: jobs that weren't put up stop. With screen ids, only the jobs on those boards. */
export async function cancelInstalls(session: SessionClaims, submissionId: string, screenIds?: ReadonlySet<string>) {
  const at = new Date().toISOString();
  for (const job of await installsOf(submissionId)) {
    if (job.status === "cancelled" || job.status === "down" || (screenIds && !screenIds.has(job.data.screenId))) continue;
    await recordStore().put({ ...job, status: "cancelled", updatedAt: at, data: { ...job.data, steps: [...job.data.steps, { step: "cancelled", at, by: { id: session.sub, name: session.name } }] } });
  }
}

async function canSee(session: SessionClaims, job: StoredRecord<Install>) {
  const space = spaceOf(session);
  if (space === "team") return true;
  if (space === "owners") return job.organizationId === session.organizationId;
  if (space === "brands") return job.data.brandOrganizationId === session.organizationId;
  return (await regulatorCountries(session.organizationId)).includes(job.data.country);
}

/** Whether the regulator has pulled the approved ad behind each submission. */
async function pulledAds(submissionIds: Iterable<string>): Promise<Set<string>> {
  const pulled = new Set<string>();
  const records = recordStore();
  for (const id of new Set(submissionIds)) {
    const tid = (await records.get<Submission>("submission", id))?.data.decision?.tid;
    if (tid && (await governanceStore().getApproval(tid))?.status === "pulled") pulled.add(id);
  }
  return pulled;
}

export function installView(job: StoredRecord<Install>, now = new Date(), pulled = false) {
  const up = job.data.steps.find((step) => step.step === "up");
  const down = job.data.steps.find((step) => step.step === "down");
  const start = Math.max(Date.parse(job.data.from), up ? Date.parse(up.at) : Infinity);
  const end = Math.min(Date.parse(job.data.to), down ? Date.parse(down.at) : now.getTime());
  return {
    ...job,
    printBy: new Date(Date.parse(job.data.from)).toISOString().slice(0, 10),
    daysOnDisplay: up && end > start ? Math.max(1, Math.round((end - start) / DAY)) : 0,
    /** The regulator pulled the ad: nothing more goes up, and a poster that is up comes down now. */
    pulled,
    canTakeDown: job.status === "up" && (pulled || now.getTime() >= Date.parse(job.data.to) - DAY),
  };
}

export async function listInstalls(session: SessionClaims, submissionId?: string) {
  const space = spaceOf(session);
  const rows = await recordStore().list<Install>("install", { organizationId: space === "owners" ? session.organizationId : undefined, limit: 2_000 });
  const seen = [];
  for (const row of rows) if ((!submissionId || row.data.submissionId === submissionId) && await canSee(session, row)) seen.push(row);
  const pulled = await pulledAds(seen.filter((row) => row.status !== "cancelled" && row.status !== "down").map((row) => row.data.submissionId));
  const now = new Date();
  return seen.map((row) => installView(row, now, pulled.has(row.data.submissionId)));
}

function metresBetween(a: [number, number], b: [number, number]) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

function readPhoto(input: unknown): { mime: ProofPhoto["mime"]; bytes: Buffer } {
  const match = typeof input === "string" ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(input) : null;
  if (!match || !PHOTO_TYPES.has(match[1]!)) throw new GovernanceError(422, "PHOTO_REQUIRED", "Add a photo of the board (PNG, JPEG or WebP).");
  const bytes = Buffer.from(match[2]!.replace(/\s/g, ""), "base64");
  if (!bytes.length || bytes.length > MAX_PHOTO) throw new GovernanceError(413, "PHOTO_SIZE", "The photo must be under 8 MB.");
  if (!contentMatchesType(bytes, match[1]!)) throw new GovernanceError(415, "PHOTO_CONTENT", "That file isn't a real photo. Send a PNG, JPEG or WebP picture.");
  return { mime: match[1] as ProofPhoto["mime"], bytes };
}

/**
 * The owner moves a job on: printed, poster up (with a photo), poster down
 * (with a photo, from the last day). Steps can't be skipped backwards.
 */
export async function advanceInstall(session: SessionClaims, id: string, input: Record<string, unknown>) {
  return withLock(`install:${clean(id, 40)}`, () => advanceNow(session, id, input));
}

async function advanceNow(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the board's owner can update a print job.");
  const records = recordStore();
  const job = await records.get<Install>("install", clean(id, 40));
  if (!job || job.organizationId !== session.organizationId) throw new GovernanceError(404, "INSTALL_NOT_FOUND", "That print job was not found.");
  const step = input.step === "printed" || input.step === "up" || input.step === "down" ? input.step : null;
  if (!step) throw new GovernanceError(422, "STEP_INVALID", "Say whether the poster is printed, up or down.");
  const allowed: Record<typeof step, InstallStatus[]> = { printed: ["to_print"], up: ["to_print", "printed"], down: ["up"] };
  if (!allowed[step].includes(job.status as InstallStatus)) {
    const why = job.status === "awaiting_payment" ? "The brand hasn't paid yet, so don't print it yet."
      : job.status === "cancelled" ? "This booking was cancelled."
      : step === "down" && job.status !== "down" ? "This poster isn't marked as up yet."
      : `This poster is already marked as ${INSTALL_STATUS_WORDS[job.status] ?? job.status.replace(/_/g, " ")}.`;
    throw new GovernanceError(409, "STEP_NOT_ALLOWED", why);
  }
  const pulled = (await pulledAds([job.data.submissionId])).has(job.data.submissionId);
  if (pulled && step !== "down")
    throw new GovernanceError(409, "AD_PULLED", "The approval for this ad was withdrawn, so don't print it or put it up.");
  const now = new Date();
  if (step === "down" && !pulled && now.getTime() < Date.parse(job.data.to) - DAY)
    throw new GovernanceError(409, "TOO_EARLY", `The booking runs until ${job.data.to.slice(0, 10)}. Take the poster down on its last day or after.`);
  const at = now.toISOString();
  const note = clean(input.note, 300) || undefined;
  const entry: InstallStep = { step, at, by: { id: session.sub, name: session.name }, ...(note ? { note } : {}) };
  if (step === "up" || step === "down") {
    const photo = readPhoto(input.photo);
    const sha256 = sha256Hex(photo.bytes);
    const store = proofStore();
    if (await store.photoWithHash(sha256)) throw new GovernanceError(409, "PHOTO_REUSED", "That photo was already used as proof. Take a new photo of the board.");
    const lat = Number(input.latitude);
    const lng = Number(input.longitude);
    const listing = (await records.get<Listing>("listing", job.data.screenId))?.data;
    const pinned = listing?.latitude != null && listing.longitude != null;
    entry.distanceM = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && pinned
      ? metresBetween([lat, lng], [listing!.latitude!, listing!.longitude!]) : null;
    const photoId = `ph-${randomBytes(8).toString("hex")}`;
    try {
      await store.addPhoto({ id: photoId, installId: job.id, step, mime: photo.mime, sha256, size: photo.bytes.length, bytes: photo.bytes, uploadedAt: at, uploadedBy: session.sub });
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new GovernanceError(409, "PHOTO_REUSED", "That photo was already used as proof. Take a new photo of the board.");
      throw error;
    }
    entry.photoId = photoId;
  }
  const late = step === "up" && now.getTime() > Date.parse(job.data.from) + 12 * 3_600_000;
  const next: StoredRecord<Install> = { ...job, status: step, updatedAt: at, data: { ...job.data, steps: [...job.data.steps, entry], ...(late ? { late: true } : {}) } };
  await records.put(next);
  await logAction(session, `install.${step}`, job.id, { screenId: job.data.screenId, photoId: entry.photoId ?? null, distanceM: entry.distanceM ?? null });
  if (step === "up") {
    const submission = await records.get<Submission>("submission", job.data.submissionId);
    await tell(async () => {
      const own = submission ? await emailOfIdentity(submission.data.submittedBy.id) : null;
      const to = own ? [own] : await emailsForOrganization(job.data.brandOrganizationId, ["advertiser", "agency", "workspace-admin"]);
      return to.map((address) => emails.posterUp(address, job.data.title, job.data.screenName, late));
    });
  }
  return { ...installView(next, now, pulled), far: typeof entry.distanceM === "number" && entry.distanceM > FAR_METRES };
}

/** A proof photo, for the board's owner, the brand, the country's regulator and the ORKIVA team. */
export async function proofPhoto(session: SessionClaims, photoId: string) {
  const photo = await proofStore().getPhoto(clean(photoId, 40));
  const job = photo ? await recordStore().get<Install>("install", photo.installId) : null;
  if (!photo || !job || !(await canSee(session, job))) throw new GovernanceError(404, "PHOTO_NOT_FOUND", "Photo not found");
  return photo;
}

/** The brand's artwork, for the board's owner to print, once the brand has paid. */
export async function artworkFor(session: SessionClaims, installId: string) {
  const job = await recordStore().get<Install>("install", clean(installId, 40));
  if (!job || spaceOf(session) !== "owners" || job.organizationId !== session.organizationId) throw new GovernanceError(404, "INSTALL_NOT_FOUND", "That print job was not found.");
  if (job.status === "awaiting_payment" || job.status === "cancelled") throw new GovernanceError(409, "NOT_PAID", "The artwork opens once the brand has paid.");
  const creative = await governanceStore().getCreative(job.data.creativeId);
  if (!creative) throw new GovernanceError(404, "CREATIVE_NOT_FOUND", "File not found");
  return creative;
}
