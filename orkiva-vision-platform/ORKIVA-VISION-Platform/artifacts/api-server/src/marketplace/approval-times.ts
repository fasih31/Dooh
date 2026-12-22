import type { SessionClaims } from "../auth/session";
import { clean } from "../governance/service";
import { COUNTRIES, countryOr, isCountry, type Country } from "./countries";
import { recordStore } from "./records";
import type { Submission } from "./submissions";

/**
 * The approval-time meter: how long the regulator in each country is taking
 * right now, worked out from real decisions on ORKIVA. Brands see it before
 * they pick a start date, so an ad isn't booked to start before it can be
 * approved. Only counts and times are shown, never whose ads they were.
 */

export type ApprovalTimes = {
  country: Country;
  countryName: string;
  /** Decisions the numbers are based on. */
  decided: number;
  /** Days of decisions looked at: 30, or 90 when the last month had too few. */
  days: number;
  /** Half of ads are decided within this many hours. Null with too few decisions. */
  typicalHours: number | null;
  /** Four in five ads are decided within this many hours. */
  mostHours: number | null;
  /** Share of decided ads that were approved, 0 to 100. */
  approvedPercent: number | null;
  waiting: number;
  oldestWaitingHours: number | null;
  /** The queue is slower than usual: the oldest waiting ad is past the usual time. */
  slowerThanUsual: boolean;
  /** The earliest start we suggest for an ad sent now. */
  suggestedStart: string;
  /** One plain sentence about the numbers. */
  summary: string;
};

const HOUR = 3_600_000;
const MIN_DECISIONS = 3;
/** With no history, assume a working day, which is what reviewers aim for. */
const FALLBACK_HOURS = 24;

function percentile(sorted: number[], share: number): number {
  if (!sorted.length) return 0;
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
}

const roundHours = (hours: number) => (hours < 10 ? Math.max(0.5, Math.round(hours * 2) / 2) : Math.round(hours));

export function hoursText(hours: number): string {
  if (hours < 1) return "under an hour";
  if (hours < 36) { const h = roundHours(hours); return `${h} ${h === 1 ? "hour" : "hours"}`; }
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** "within 3 hours", or "in under an hour". */
const within = (hours: number) => (hours < 1 ? "in under an hour" : `within ${hoursText(hours)}`);

type Row = { status: string; createdAt: string; data: Submission };

/** Works the numbers out from submissions. Kept apart from the store so it can be tested on its own. */
export function approvalTimesFrom(rows: Row[], country: Country, now = new Date()): ApprovalTimes {
  const mine = rows.filter((row) => countryOr(row.data.country) === country);
  // Ads refused automatically because nobody reviewed them in time aren't reviewer decisions.
  const decidedWithin = (days: number) => mine.filter((row) => (row.status === "approved" || row.status === "refused") && row.data.decision?.at && row.data.decision.by !== "system-workflows"
    && now.getTime() - Date.parse(row.data.decision.at) <= days * 24 * HOUR);
  let days = 30;
  let decided = decidedWithin(days);
  if (decided.length < MIN_DECISIONS) { days = 90; decided = decidedWithin(days); }
  const hours = decided
    .map((row) => (Date.parse(row.data.decision!.at) - Date.parse(row.data.reviewFrom ?? row.createdAt)) / HOUR)
    .filter((h) => Number.isFinite(h) && h >= 0)
    .sort((a, b) => a - b);
  const enough = hours.length >= MIN_DECISIONS;
  const typicalHours = enough ? roundHours(percentile(hours, 0.5)) : null;
  const mostHours = enough ? roundHours(percentile(hours, 0.8)) : null;
  const approved = decided.filter((row) => row.status === "approved").length;
  const waitingRows = mine.filter((row) => row.status === "waiting");
  const oldest = waitingRows.length ? Math.max(...waitingRows.map((row) => (now.getTime() - Date.parse(row.data.reviewFrom ?? row.createdAt)) / HOUR)) : null;
  const usual = mostHours ?? FALLBACK_HOURS;
  const slowerThanUsual = oldest !== null && oldest > usual * 1.25 && oldest > 2;
  // Leave room for the usual wait, and a little more when the queue is slow; at least two hours.
  const leadHours = Math.max(2, (slowerThanUsual ? Math.max(usual, oldest ?? 0) : usual) + 1);
  const start = new Date(now.getTime() + leadHours * HOUR);
  start.setUTCMinutes(0, 0, 0);
  start.setTime(start.getTime() + HOUR);
  const name = COUNTRIES[country].name;
  const summary = !enough
    ? `Too few recent decisions in ${name} to measure. Reviewers aim to decide within a working day.`
    : `In ${name}, half of ads are decided ${within(typicalHours!)} and most ${within(mostHours!)}${slowerThanUsual ? ". The queue is slower than usual today" : ""}.`;
  return {
    country, countryName: name, decided: hours.length, days, typicalHours, mostHours,
    approvedPercent: decided.length ? Math.round((approved / decided.length) * 100) : null,
    waiting: waitingRows.length, oldestWaitingHours: oldest === null ? null : roundHours(oldest),
    slowerThanUsual, suggestedStart: start.toISOString(), summary,
  };
}

/** For any signed-in user: brands plan with it, owners and reviewers can see it too. */
export async function approvalTimes(_session: SessionClaims, raw: unknown) {
  const wanted = clean(raw, 2).toUpperCase();
  const countries = (isCountry(wanted) ? [wanted] : (Object.keys(COUNTRIES) as Country[]).filter((c) => c !== "QA")) as Country[];
  const rows = await recordStore().list<Submission>("submission", { statuses: ["approved", "refused", "waiting"], limit: "all" });
  const now = new Date();
  return { countries: countries.map((country) => approvalTimesFrom(rows, country, now)), measuredAt: now.toISOString() };
}
