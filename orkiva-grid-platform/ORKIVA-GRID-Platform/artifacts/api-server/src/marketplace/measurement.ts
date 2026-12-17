import { randomBytes } from "node:crypto";
import { arabicOf } from "./place-names";
import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { governanceStore } from "../governance/store";
import { loadCounts, reachFor, viewsFromPlays } from "./audience";
import { detailsOf, type Listing } from "./commerce";
import { recordStore, withLock, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";
import type { Submission } from "./submissions";

/**
 * Measurement that goes beyond plays: an exposure log a brand can hand to a
 * mobile data partner to reach the same people again on their phones
 * (retargeting), and footfall studies that ask whether people who passed the
 * screens later visited the brand's stores.
 *
 * The exposure log is privacy safe by design: it lists when and where an ad
 * played and how many people were likely in front of it, per screen and hour,
 * and holds no data about any person or device. The partner matches it to
 * their own consented location data. Footfall studies are run by such a
 * partner; ORKIVA records the request and the result.
 */

const MAX_ENTRIES = 100_000;

async function ownedSubmission(session: SessionClaims, id: string): Promise<StoredRecord<Submission>> {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Exposure logs are for the brand that ran the ad");
  const row = await recordStore().get<Submission>("submission", clean(id, 40));
  if (!row || (space === "brands" && row.organizationId !== session.organizationId)) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "No ad with that id");
  if (!row.data.decision?.tid) throw new GovernanceError(409, "NOT_APPROVED", "The ad has no approval yet, so it hasn't played");
  return row;
}

export type ExposureRow = { screenId: string; screenName: string; area: string; screenNameAr?: string | null; areaAr?: string | null; latitude: number | null; longitude: number | null; hourStartUae: string; plays: number; seconds: number; estimatedViews: number };

export async function exposureLog(session: SessionClaims, submissionId: string) {
  const submission = await ownedSubmission(session, submissionId);
  const tid = submission.data.decision!.tid!;
  const store = governanceStore();
  const entries = [];
  let after: number | undefined;
  for (;;) {
    const page = await store.listLedger({ tid, afterSeq: after, limit: 5_000, order: "asc" });
    entries.push(...page.filter((entry) => entry.outcome === "played"));
    if (page.length < 5_000 || entries.length >= MAX_ENTRIES) break;
    after = page.at(-1)!.seq;
  }
  const screens = new Map((await store.listScreens()).map((screen) => [screen.id, screen]));
  const listings = new Map((await recordStore().list<Listing>("listing", { limit: "all" })).map((row) => [row.id, row.data]));
  const counts = await loadCounts();
  const buckets = new Map<string, { screenId: string; hour: string; plays: number; ms: number }>();
  for (const entry of entries) {
    const hour = `${new Date(Date.parse(entry.playedAt) + 4 * 3_600_000).toISOString().slice(0, 13)}:00`;
    const key = `${entry.screenId}|${hour}`;
    const bucket = buckets.get(key) ?? { screenId: entry.screenId, hour, plays: 0, ms: 0 };
    bucket.plays += 1;
    bucket.ms += entry.durationMs;
    buckets.set(key, bucket);
  }
  const reach = new Map<string, Awaited<ReturnType<typeof reachFor>>>();
  const rows: ExposureRow[] = [];
  for (const bucket of [...buckets.values()].sort((a, b) => a.hour.localeCompare(b.hour) || a.screenId.localeCompare(b.screenId))) {
    const screen = screens.get(bucket.screenId);
    const listing = listings.get(bucket.screenId);
    const details = detailsOf(listing);
    if (screen && !reach.has(screen.id)) reach.set(screen.id, await reachFor(screen, listing?.audience, details.openHours, new Date(), counts));
    const screenReach = reach.get(bucket.screenId);
    rows.push({
      screenId: bucket.screenId, screenName: screen?.name ?? bucket.screenId, area: screen?.area ?? "",
      ...(({ nameAr, areaAr }) => ({ screenNameAr: nameAr, areaAr }))(arabicOf({ area: screen?.area, nameAr: screen?.nameAr, areaAr: screen?.areaAr })),
      latitude: listing?.latitude ?? null, longitude: listing?.longitude ?? null,
      hourStartUae: bucket.hour, plays: bucket.plays, seconds: Math.round(bucket.ms / 1000),
      estimatedViews: screenReach ? viewsFromPlays(screenReach, bucket.plays, bucket.ms, details.spotSeconds, details.openHours) : 0,
    });
  }
  await logAction(session, "exposure.exported", submission.id, { rows: rows.length });
  return { submissionId: submission.id, title: submission.data.title, approvalId: tid, truncated: entries.length >= MAX_ENTRIES, rows };
}

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function exposureCsv(log: Awaited<ReturnType<typeof exposureLog>>): string {
  const head = ["screen_id", "screen_name", "area", "latitude", "longitude", "hour_start_uae", "plays", "seconds_on_screen", "estimated_views"];
  const lines = log.rows.map((row) => [row.screenId, row.screenName, row.area, row.latitude, row.longitude, row.hourStartUae, row.plays, row.seconds, row.estimatedViews].map(csvCell).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}

// ------------------------------------------------------------------ footfall studies

export type Study = {
  submissionId: string;
  title: string;
  /** Where the brand's stores or sites are, in their words. */
  places: string;
  note: string;
  requestedBy: { id: string; name: string; organization: string };
  result?: { summary: string; visitsExposed: number | null; visitsControl: number | null; liftPercent: number | null; provider: string; by: string; at: string };
};
export type StudyStatus = "requested" | "running" | "done" | "declined";

const STUDY_STATUSES: StudyStatus[] = ["requested", "running", "done", "declined"];

export async function requestStudy(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Brands ask for footfall studies on their own ads");
  const submission = await ownedSubmission(session, clean(input.submissionId, 40));
  const places = clean(input.places, 600);
  if (places.length < 5) throw new GovernanceError(422, "STUDY_PLACES", "Say which stores or sites to measure visits to");
  const at = new Date().toISOString();
  const row: StoredRecord<Study> = {
    kind: "study", id: `stu-${randomBytes(5).toString("hex")}`, organizationId: session.organizationId, status: "requested", createdAt: at, updatedAt: at,
    data: { submissionId: submission.id, title: submission.data.title, places, note: clean(input.note, 400), requestedBy: { id: session.sub, name: session.name, organization: session.organizationName } },
  };
  await recordStore().put(row);
  await logAction(session, "study.requested", row.id, { submissionId: submission.id });
  return row;
}

export async function listStudies(session: SessionClaims) {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Footfall studies are for brands and the ORKIVA team");
  return recordStore().list<Study>("study", { organizationId: space === "brands" ? session.organizationId : undefined, limit: 300 });
}

/** The team moves a study along and attaches the partner's result. */
export async function updateStudy(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team updates studies");
  const status = input.status as StudyStatus;
  if (!STUDY_STATUSES.includes(status)) throw new GovernanceError(422, "STUDY_STATUS", "Status must be requested, running, done or declined");
  return withLock(`study:${id}`, async () => {
    const row = await recordStore().get<Study>("study", clean(id, 40));
    if (!row) throw new GovernanceError(404, "STUDY_NOT_FOUND", "No study with that id");
    const at = new Date().toISOString();
    if (status === "done") {
      const summary = clean(input.summary, 1200);
      if (summary.length < 10) throw new GovernanceError(422, "STUDY_SUMMARY", "Write what the study found");
      const count = (value: unknown) => (value === undefined || value === null || value === "" ? null : Math.max(0, Math.round(Number(value))));
      const visitsExposed = count(input.visitsExposed);
      const visitsControl = count(input.visitsControl);
      if ([visitsExposed, visitsControl].some((v) => v !== null && !Number.isFinite(v))) throw new GovernanceError(422, "STUDY_NUMBERS", "Visit counts must be numbers");
      // Lift is worked out here from the two counts (same-size groups), so it can't be typed in wrong.
      const liftPercent = visitsExposed !== null && visitsControl ? Math.round(((visitsExposed - visitsControl) / visitsControl) * 1000) / 10 : null;
      row.data.result = { summary, visitsExposed, visitsControl, liftPercent, provider: clean(input.provider, 80), by: session.name, at };
    }
    row.status = status;
    row.updatedAt = at;
    await recordStore().put(row);
    await logAction(session, "study.updated", row.id, { status });
    return row;
  });
}
