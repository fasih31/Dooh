import { createHash, randomBytes, randomInt } from "node:crypto";
import { isIP } from "node:net";
import qrcode from "qrcode-generator";
import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError } from "../governance/service";
import { governanceStore } from "../governance/store";
import { proofStore } from "./proof-store";
import { recordStore, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";
import type { Booking } from "./commerce";
import type { Submission } from "./submissions";

/**
 * Tracked short links and QR codes. When a brand gives a website with its ad,
 * every screen in the booking gets its own short link, so a scan or a tap
 * shows which screen it came from. The link adds utm tags, so the brand's own
 * website statistics show visits by screen and area as well.
 *
 * A link only forwards once the regulator has approved the ad (the website is
 * part of what they approve). No address is stored: each scan keeps a one-way
 * value that changes every day, used only to count the same phone once.
 */

export type ShortLink = { submissionId: string; screenId: string; url: string; createdAt: string };

// No 0/O, 1/l/I, so a code read off a poster is typed right.
const ALPHABET = "23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE = /^[2-9a-km-zA-HJ-NP-Z]{7}$/;
const REPEAT_WINDOW_MS = 30 * 60_000;

function newCode(): string {
  let code = "";
  for (let i = 0; i < 7; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

export const validCode = (code: string) => CODE.test(code);

/** The website a brand sends people to. Web addresses only, on a public host, with no sign-in details in them. */
export function readLandingUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  const raw = clean(value, 500);
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new GovernanceError(422, "LINK_INVALID", "Give the website as an address like https://example.com/offer"); }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (url.protocol !== "https:") throw new GovernanceError(422, "LINK_NOT_SECURE", "The website must start with https://");
  if (url.username || url.password) throw new GovernanceError(422, "LINK_INVALID", "The website address can't contain a user name or password");
  if (isIP(host.replace(/^\[|\]$/g, "")) || !host.includes(".") || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(host))
    throw new GovernanceError(422, "LINK_INVALID", "Give a public website address, like https://example.com");
  if (url.port && url.port !== "443") throw new GovernanceError(422, "LINK_INVALID", "Give the website without a port number");
  url.hash = "";
  return url.toString();
}

export function shortLinkOrigin(): string {
  const set = (process.env["ORKIVA_SHORT_LINK_ORIGIN"] ?? "").trim();
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(set)) return set.replace(/\/+$/, "");
  return (process.env["PUBLIC_SITE_URL"]?.trim() || "https://digital.orkiva.io").replace(/\/+$/, "");
}
export const shortLinkFor = (code: string) => `${shortLinkOrigin()}/go/${code}`;

/** Makes one short link for each screen of a new ad. */
export async function createLinks(submissionId: string, organizationId: string, screens: string[], url: string) {
  const records = recordStore();
  const at = new Date().toISOString();
  const links: Array<{ screenId: string; code: string }> = [];
  for (const screenId of screens) {
    let code = newCode();
    while (await records.get("link", code)) code = newCode();
    await records.put<ShortLink>({ kind: "link", id: code, organizationId, status: "active", createdAt: at, updatedAt: at, data: { submissionId, screenId, url, createdAt: at } });
    links.push({ screenId, code });
  }
  return links;
}

/** Where a scan goes: the brand's website with utm tags naming the screen. */
export function destinationFor(link: ShortLink, area?: string): string {
  const url = new URL(link.url);
  const tag = (key: string, value: string) => { if (!url.searchParams.has(key)) url.searchParams.set(key, value); };
  tag("utm_source", "orkiva");
  tag("utm_medium", "dooh");
  tag("utm_campaign", link.submissionId);
  tag("utm_content", area ? `${link.screenId}-${area.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}` : link.screenId);
  return url.toString();
}

// ------------------------------------------------------------------ following a link

let dailySecret = (process.env["ORKIVA_SESSION_SECRET"] ?? "").trim() || randomBytes(32).toString("hex");
export function setLinkSecretForTests(secret: string) { dailySecret = secret; }

/** A one-way value for this phone today. Tomorrow the same phone gives a different one. */
export function visitorOf(address: string, userAgent: string, at = new Date()): string {
  return createHash("sha256").update(`${dailySecret}|${at.toISOString().slice(0, 10)}|${address}|${userAgent}`).digest("hex").slice(0, 32);
}

// Link previews, crawlers and scanners that open links before a person does.
const NOT_A_PERSON = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype|linkedin|embedly|quora|pinterest|vkshare|curl|wget|python|java\/|okhttp|go-http|headless|lighthouse|monitor|scan(?:ner)?\b/i;

export type Visit = { address: string; userAgent: string; method: string; purpose?: string };

export function countsAsPerson(visit: Visit): boolean {
  if (visit.method !== "GET") return false;
  if (!visit.userAgent || NOT_A_PERSON.test(visit.userAgent)) return false;
  // Browsers that load a page ahead of a tap say so; it isn't a visit yet.
  if (visit.purpose && /prefetch|prerender|preview/i.test(visit.purpose)) return false;
  return true;
}

/**
 * The address a scan should go to, or null when the link isn't live (unknown,
 * the ad wasn't approved, its dates are over, or the regulator pulled it). A person's first scan
 * within half an hour counts.
 */
export async function follow(code: string, visit: Visit, at = new Date()): Promise<string | null> {
  if (!validCode(code)) return null;
  const records = recordStore();
  const link = await records.get<ShortLink>("link", code);
  if (!link || link.status !== "active") return null;
  const submission = await records.get<Submission>("submission", link.data.submissionId);
  if (!submission || submission.status !== "approved") return null;
  if (!(await approvalActive(submission, at))) return null;
  if (countsAsPerson(visit)) {
    const visitor = visitorOf(visit.address, visit.userAgent, at);
    const store = proofStore();
    if (!(await store.scannedSince(code, visitor, new Date(at.getTime() - REPEAT_WINDOW_MS).toISOString())))
      await store.addScan({ code, submissionId: link.data.submissionId, screenId: link.data.screenId, visitor, scannedAt: at.toISOString() });
  }
  const area = (await records.get<{ area?: string }>("listing", link.data.screenId))?.data.area;
  return destinationFor(link.data, area);
}

/** An approved ad stays live until its last day is over or the regulator pulls its approval: the website was approved for those dates only. */
async function approvalActive(submission: StoredRecord<Submission>, at = new Date()): Promise<boolean> {
  if (Date.parse(submission.data.validTo) <= at.getTime()) return false;
  const tid = submission.data.decision?.tid;
  if (!tid) return true;
  return (await governanceStore().getApproval(tid))?.status === "active";
}

// ------------------------------------------------------------------ QR codes

/** The QR code as rows of 1 (dark) and 0 (light), for the screen player to draw. */
export function qrRows(text: string): string[] {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const size = qr.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => (qr.isDark(row, col) ? "1" : "0")).join(""));
}

/** A QR code as a print-ready SVG, with the quiet border scanners need. */
export function qrSvg(text: string, caption?: string): string {
  const rows = qrRows(text);
  const size = rows.length;
  const quiet = 4;
  const full = size + quiet * 2;
  const captionHeight = caption ? 6 : 0;
  let path = "";
  rows.forEach((line, y) => {
    for (let x = 0; x < line.length; x += 1) if (line[x] === "1") path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  });
  const safe = (caption ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full + captionHeight}" width="${(full) * 10}" height="${(full + captionHeight) * 10}" shape-rendering="crispEdges">`
    + `<rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/>`
    + (caption ? `<text x="${full / 2}" y="${full + 3.5}" font-family="Arial, sans-serif" font-size="3" text-anchor="middle" fill="#000">${safe}</text>` : "")
    + `</svg>`;
}

// ------------------------------------------------------------------ results

async function readableLink(session: SessionClaims, code: string) {
  if (!validCode(code)) throw new GovernanceError(404, "LINK_NOT_FOUND", "That link was not found");
  const records = recordStore();
  const link = await records.get<ShortLink>("link", code);
  if (!link) throw new GovernanceError(404, "LINK_NOT_FOUND", "That link was not found");
  const space = spaceOf(session);
  if (space === "team" || (space === "brands" && link.organizationId === session.organizationId)) return link;
  // The owner of the screen gets the code to print on their board.
  if (space === "owners") {
    const listing = await records.get<{ ownerOrganizationId?: string }>("listing", link.data.screenId);
    if (listing?.data.ownerOrganizationId === session.organizationId) return link;
  }
  throw new GovernanceError(404, "LINK_NOT_FOUND", "That link was not found");
}

export async function qrFor(session: SessionClaims, code: string): Promise<string> {
  await readableLink(session, code);
  return qrSvg(shortLinkFor(code), shortLinkFor(code).replace(/^https:\/\//, ""));
}

/** Scans of one ad, by screen and by day, with the scan rate against the views the booking expected. */
export async function linkResults(session: SessionClaims, submissionId: string) {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Link results are for the brand that booked");
  const records = recordStore();
  const submission = await records.get<Submission>("submission", clean(submissionId, 40));
  if (!submission || (space === "brands" && submission.organizationId !== session.organizationId)) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That ad was not found");
  const links = submission.data.links ?? [];
  const counts = links.length ? await proofStore().scanCounts(submission.id) : [];
  const booking = submission.data.bookingId ? await records.get<Booking>("booking", submission.data.bookingId) : null;
  const lineOf = new Map((booking?.data.lines ?? []).map((line) => [line.screenId, line]));
  const screens = links.map(({ screenId, code }) => {
    const own = counts.filter((row) => row.code === code);
    const scans = own.reduce((sum, row) => sum + row.scans, 0);
    const line = lineOf.get(screenId);
    const expected = line?.views ?? 0;
    return {
      screenId, screenName: line?.screenName ?? screenId, area: line?.area ?? "", screenNameAr: line?.screenNameAr ?? null, areaAr: line?.areaAr ?? null, code, link: shortLinkFor(code),
      scans, visitors: own.reduce((sum, row) => sum + row.visitors, 0), views: expected,
      perThousandViews: expected > 0 ? Math.round((scans / expected) * 1000 * 100) / 100 : null,
    };
  }).sort((a, b) => b.scans - a.scans);
  const days = [...new Set(counts.map((row) => row.day))].sort().map((day) => ({ day, scans: counts.filter((row) => row.day === day).reduce((sum, row) => sum + row.scans, 0) }));
  return {
    submissionId: submission.id, title: submission.data.title, landingUrl: submission.data.landingUrl ?? null, live: submission.status === "approved" && await approvalActive(submission),
    totalScans: screens.reduce((sum, s) => sum + s.scans, 0), totalViews: screens.reduce((sum, s) => sum + s.views, 0), screens, days,
    utm: { source: "orkiva", medium: "dooh", campaign: submission.id },
  };
}

export function linkResultsCsv(results: Awaited<ReturnType<typeof linkResults>>): string {
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [["Screen", "Area", "Short link", "Scans", "Different phones", "Expected views", "Scans per 1000 views"].join(","),
    ...results.screens.map((s) => [s.screenName, s.area, s.link, s.scans, s.visitors, s.views, s.perThousandViews ?? ""].map(cell).join(","))].join("\n");
}

