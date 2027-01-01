/**
 * Budget pacing for campaigns that run for days or weeks.
 *
 * A booked campaign spends its budget evenly: each screen costs the same each day it plays.
 * Pacing compares, for each screen, the air time it has played so far (from the screen's own play
 * reports) with the air time booked up to now, and says whether the campaign is on pace. Inside,
 * both are weighed by the same estimated audience, so the ratio is the air time played against the
 * air time booked; nobody counts viewers. A screen far behind (offline, switched off, or playing much less than booked) can be
 * paused by the brand, or automatically if the brand turns that on. Pausing stops the ad on that
 * screen at once, takes the unused days out of the owner's earnings, and asks the ORKIVA team to
 * refund or credit them to the brand.
 */
import type { SessionClaims } from "../auth/session";
import { notifyScreens } from "../governance/events";
import { clean, GovernanceError, logAction } from "../governance/service";
import { invoiceNumberOf } from "./invoice-number";
import { governanceStore } from "../governance/store";
import { openTicket } from "./assistant";
import { loadCounts, reachFor, viewsFromPlays } from "./audience";
import { detailsOf, type Invoice, type Listing } from "./commerce";
import { recordStore, withLock } from "./records";
import { spaceOf } from "./spaces";

const DAY = 86_400_000;
const round2 = (value: number) => Math.round(value * 100) / 100;

/** A screen is judged only after this many days, so one slow morning doesn't count. */
export const JUDGE_AFTER_DAYS = 2;
/** Below this share of the air time booked so far, a screen is weak and can be paused. */
export const WEAK_BELOW = 0.5;
/** Below this share it is behind; above STRONG_ABOVE it is doing better than booked. */
export const BEHIND_BELOW = 0.8;
export const STRONG_ABOVE = 1.1;

export type PausedScreen = { at: string; by: string; auto: boolean; unusedDays: number; unusedAed: number; refundAed: number; reason: string; ticketId?: string;
  /** Already given back by an approved refund, so no second credit note for these days. */
  refunded?: boolean;
  /** The reviewer took the ad off: the refund request that decides what goes back for these days. */
  refundRequestId?: string;
  /** The ORKIVA team refused that request, so the money for these days stays with ORKIVA. */
  kept?: boolean };
export type PacingInvoice = Invoice;

export type ScreenPace = {
  screenId: string; name: string; area: string;
  plays: number; expectedViews: number; deliveredViews: number;
  /** Delivered views as a share of what it should have delivered by now. Null before it can be judged. */
  index: number | null;
  status: "waiting" | "strong" | "on_pace" | "behind" | "weak" | "paused" | "printed";
  paused?: PausedScreen;
};

/** A printed billboard has no player: its delivery is the poster going up, so pacing leaves it out. */
const printedLine = (line: Invoice["lines"][number]) => line.format === "printed";

/** What one day on this line actually cost before fees: the booked hours' share, without any print charge. */
export const perDayAed = (line: Invoice["lines"][number]) => line.days > 0 ? (line.amountAed - (line.printAed ?? 0)) / line.days : 0;

function stateOf(index: number | null): ScreenPace["status"] {
  if (index === null) return "waiting";
  if (index < WEAK_BELOW) return "weak";
  if (index < BEHIND_BELOW) return "behind";
  if (index > STRONG_ABOVE) return "strong";
  return "on_pace";
}

async function invoiceFor(session: SessionClaims | null, submissionId: string) {
  const records = recordStore();
  const submission = await records.get<{ invoiceId?: string; title?: string }>("submission", clean(submissionId, 40));
  if (!submission) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That ad was not found");
  if (session) {
    const space = spaceOf(session);
    if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Pacing is for brands and the ORKIVA team");
    if (space === "brands" && submission.organizationId !== session.organizationId) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That ad was not found");
  }
  const invoiceId = submission.data.invoiceId;
  const invoice = invoiceId ? await records.get<PacingInvoice>("invoice", invoiceId) : null;
  return { submission, invoice };
}

/** How the campaign is pacing: spend so far, and each screen's delivered views against what it should have by now. */
export async function pacingFor(session: SessionClaims | null, submissionId: string, at = new Date()) {
  const { submission, invoice } = await invoiceFor(session, submissionId);
  if (!invoice || invoice.status !== "paid") {
    return { submissionId: submission.id, state: "not_running" as const, note: "Pacing starts once the ad is approved, paid and playing.", screens: [] as ScreenPace[] };
  }
  const data = invoice.data;
  const start = Date.parse(data.from);
  const end = Date.parse(data.to);
  const span = Math.max(DAY, end - start);
  const elapsedMs = Math.min(Math.max(0, at.getTime() - start), span);
  const share = elapsedMs / span;
  const elapsedDays = elapsedMs / DAY;
  const totalDays = span / DAY;
  const state = at.getTime() < start ? "scheduled" as const : at.getTime() >= end ? "finished" as const : "running" as const;

  const store = governanceStore();
  const approvals = (await store.listApprovals()).filter((approval) => approval.claims.permitRef === submission.id);
  const totals = approvals.length ? await store.playTotals({ from: new Date(start).toISOString(), to: at.toISOString(), tids: approvals.map((a) => a.tid) }) : [];
  const screens = new Map((await store.listScreens()).map((screen) => [screen.id, screen]));
  const listings = new Map((await recordStore().list<Listing>("listing", { limit: "all" })).map((row) => [row.id, row.data]));
  const counts = await loadCounts();

  const rows: ScreenPace[] = await Promise.all(data.lines.map(async (line) => {
    const played = totals.filter((total) => total.screenId === line.screenId && total.outcome === "played");
    const plays = played.reduce((sum, total) => sum + total.plays, 0);
    const durationMs = played.reduce((sum, total) => sum + total.durationMs, 0);
    const screen = screens.get(line.screenId);
    const listing = listings.get(line.screenId);
    const details = detailsOf(listing);
    const deliveredViews = screen && plays ? viewsFromPlays(await reachFor(screen, listing?.audience, details.openHours, at, counts), plays, durationMs, details.spotSeconds, details.openHours) : 0;
    const expectedViews = Math.round((line.views ?? 0) * share);
    const paused = data.paused?.[line.screenId];
    if (printedLine(line)) return { screenId: line.screenId, name: line.screenName, area: line.area, plays: 0, expectedViews: 0, deliveredViews: 0, index: null, status: "printed" as const };
    const judged = elapsedDays >= JUDGE_AFTER_DAYS && expectedViews > 0;
    const index = judged ? Math.round((deliveredViews / expectedViews) * 100) / 100 : null;
    return { screenId: line.screenId, name: line.screenName, area: line.area, plays, expectedViews, deliveredViews, index, status: paused ? "paused" : stateOf(index), ...(paused ? { paused } : {}) };
  }));

  const active = rows.filter((row) => row.status !== "paused" && row.status !== "printed");
  const expected = active.reduce((sum, row) => sum + row.expectedViews, 0);
  const delivered = active.reduce((sum, row) => sum + row.deliveredViews, 0);
  const overall = elapsedDays >= JUDGE_AFTER_DAYS && expected > 0 ? Math.round((delivered / expected) * 100) / 100 : null;
  const budget = data.subtotalAed;
  const refunded = Object.values(data.paused ?? {}).reduce((sum, row) => sum + row.unusedAed, 0);
  const weak = rows.filter((row) => row.status === "weak");
  const remainingDays = Math.max(0, Math.floor((end - at.getTime()) / DAY));
  const tips: string[] = [];
  if (state === "running" && weak.length && remainingDays >= 1) {
    const lines = data.lines.filter((line) => weak.some((row) => row.screenId === line.screenId));
    const back = round2(lines.reduce((sum, line) => sum + perDayAed(line) * remainingDays, 0));
    tips.push(`${weak.length === 1 ? `${weak[0]!.name} has` : `${weak.length} screens have`} played under half the air time booked so far. Pausing ${weak.length === 1 ? "it" : "them"} now would return about ${back.toLocaleString("en-US")} ${data.currency ?? "AED"} before fees and VAT for ${remainingDays === 1 ? "the last day" : `the ${remainingDays} days left`}.`);
  }
  const strong = rows.filter((row) => row.status === "strong").sort((a, b) => (b.index ?? 0) - (a.index ?? 0));
  if (strong[0]) tips.push(`${strong[0].name} is doing better than booked. Screens like it are a good place for your next campaign.`);
  if (state === "running" && overall !== null && overall >= BEHIND_BELOW && !weak.length) tips.push("Your campaign is on pace.");

  return {
    submissionId: submission.id, invoiceId: invoice.id, title: data.title, state, currency: data.currency ?? "AED",
    from: data.from, to: data.to, totalDays: Math.round(totalDays * 10) / 10, elapsedDays: Math.round(elapsedDays * 10) / 10, remainingDays,
    budgetAed: budget,
    /** Even pacing: what should have been spent by now, and what has been spent, less paused days. */
    plannedSpendAed: round2((budget - refunded) * share),
    dailySpendAed: round2((budget - refunded) / Math.max(1, totalDays)),
    refundedAed: round2(refunded),
    expectedViews: expected, deliveredViews: delivered, index: overall, status: state === "running" ? stateOf(overall) : state,
    autoPause: Boolean(data.autoPause),
    screens: rows, tips,
  };
}

/**
 * Stops the ad on one screen for the rest of the campaign. The screen drops it at once; the unused
 * days come out of the owner's earnings and the ORKIVA team is asked to refund them to the brand.
 */
export async function pauseScreen(session: SessionClaims, submissionId: string, screenIdInput: string, input: Record<string, unknown> = {}, options: { auto?: boolean; at?: Date } = {}) {
  if (!options.auto && spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the brand that booked can pause a screen");
  const screenId = clean(screenIdInput, 40);
  const reason = clean(input.reason, 300) || (options.auto ? "Played under half the air time booked" : "Paused by the brand");
  const { submission, invoice: first } = await invoiceFor(options.auto ? null : session, submissionId);
  if (!first) throw new GovernanceError(409, "NOT_RUNNING", "This ad isn't booked yet");
  const result = await withLock(`invoice:${first.id}`, async () => {
    const records = recordStore();
    const invoice = await records.get<PacingInvoice>("invoice", first.id);
    if (!invoice || invoice.status !== "paid") throw new GovernanceError(409, "NOT_RUNNING", "Screens can be paused only on a paid ad that is playing");
    const at = options.at ?? new Date();
    const end = Date.parse(invoice.data.to);
    if (at.getTime() < Date.parse(invoice.data.from)) throw new GovernanceError(409, "NOT_STARTED", "This ad hasn't started. Cancel it instead, before it starts.");
    if (at.getTime() >= end) throw new GovernanceError(409, "FINISHED", "This ad has finished");
    const line = invoice.data.lines.find((row) => row.screenId === screenId);
    if (!line) throw new GovernanceError(404, "SCREEN_NOT_BOOKED", "That screen isn't part of this ad");
    if (printedLine(line)) throw new GovernanceError(409, "PRINTED_NOT_PAUSABLE", "A printed billboard stays up until the end of the booking, so it can't be paused here. Ask the ORKIVA team if the poster needs to come down.");
    if (invoice.data.paused?.[screenId]) throw new GovernanceError(409, "ALREADY_PAUSED", "That screen is already paused");
    const stillPlaying = invoice.data.lines.filter((row) => !invoice.data.paused?.[row.screenId]);
    if (stillPlaying.length <= 1) throw new GovernanceError(409, "LAST_SCREEN", "This is the last screen playing the ad. Ask the ORKIVA team to stop the whole ad instead.");
    // Whole days left, not counting today, which has already started playing.
    const unusedDays = Math.min(line.days, Math.max(0, Math.floor((end - at.getTime()) / DAY)));
    const unusedAed = round2(Math.min(line.amountAed - (line.printAed ?? 0), perDayAed(line) * unusedDays));
    const refundAed = round2(unusedAed * (1 + (invoice.data.brandFeeRate ?? 0)) * (1 + (invoice.data.vatRate ?? 0)));
    const paused: PausedScreen = { at: at.toISOString(), by: options.auto ? "Automatic pacing" : session.name, auto: Boolean(options.auto), unusedDays, unusedAed, refundAed, reason };
    await records.put({ ...invoice, updatedAt: at.toISOString(), data: { ...invoice.data, paused: { ...(invoice.data.paused ?? {}), [screenId]: paused } } });
    return { invoice, line, paused };
  });
  notifyScreens([screenId], { type: "manifest", at: result.paused.at });
  const currency = result.invoice.data.currency ?? "AED";
  // The brand's refund is handled by the team, who also issue the credit note.
  const ticket = result.paused.refundAed > 0
    ? await openTicket({ ...session, organizationId: submission.organizationId, organizationName: result.invoice.data.brandName }, {
        subject: `Refund for a paused screen on "${result.invoice.data.title}"`.slice(0, 120),
        message: `${result.line.screenName} was paused ${result.paused.auto ? "automatically" : `by ${result.paused.by}`} on ${result.paused.at.slice(0, 10)}: ${reason}. ${result.paused.unusedDays} unused ${result.paused.unusedDays === 1 ? "day" : "days"}, ${result.paused.refundAed.toLocaleString("en-US")} ${currency} including the service fee and VAT, on invoice ${invoiceNumberOf(result.invoice)}.`,
      }).catch(() => null)
    : null;
  if (ticket) {
    await withLock(`invoice:${result.invoice.id}`, async () => {
      const latest = await recordStore().get<PacingInvoice>("invoice", result.invoice.id);
      if (latest?.data.paused?.[screenId]) await recordStore().put({ ...latest, data: { ...latest.data, paused: { ...latest.data.paused, [screenId]: { ...latest.data.paused[screenId]!, ticketId: ticket.id } } } });
    });
  }
  await logAction(session, result.paused.auto ? "pacing.auto_paused" : "pacing.paused", result.invoice.id, { screenId, unusedDays: result.paused.unusedDays, refundAed: result.paused.refundAed });
  return { screenId, ...result.paused, ticketId: ticket?.id, currency };
}

/** Turns automatic pausing of weak screens on or off for one ad. */
export async function setAutoPause(session: SessionClaims, submissionId: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the brand that booked can change this");
  const { invoice } = await invoiceFor(session, submissionId);
  if (!invoice) throw new GovernanceError(409, "NOT_BOOKED", "This ad isn't booked yet");
  const on = input.autoPause === true;
  await withLock(`invoice:${invoice.id}`, async () => {
    const latest = await recordStore().get<PacingInvoice>("invoice", invoice.id);
    if (latest) await recordStore().put({ ...latest, data: { ...latest.data, autoPause: on } });
  });
  await logAction(session, "pacing.auto_pause", invoice.id, { on });
  return { autoPause: on };
}

const SYSTEM: SessionClaims = {
  sub: "system-pacing", email: "pacing@orkiva.invalid", name: "Automatic pacing", initials: "AP", role: "Campaign Manager", portal: "advertiser",
  organizationId: "", organizationName: "", homePath: "/", activePerspectiveId: "system", profile: "Operator", perspectives: [], sessionId: "system", authTime: 0, issuedAt: 0, exp: 0,
};

/**
 * Runs on a timer: for each running ad whose brand turned on automatic pausing, pauses screens
 * that are weak, keeping at least one screen playing and leaving a screen alone with under a day left.
 */
export async function runPacingSweep(at = new Date()) {
  const invoices = await recordStore().list<PacingInvoice>("invoice", { statuses: ["paid"], limit: "all" });
  const done: Array<{ invoiceId: string; screenId: string }> = [];
  for (const invoice of invoices) {
    if (!invoice.data.autoPause || !invoice.data.submissionId) continue;
    if (at.getTime() < Date.parse(invoice.data.from) || at.getTime() >= Date.parse(invoice.data.to)) continue;
    const pace = await pacingFor(null, invoice.data.submissionId, at);
    if (pace.state !== "running" || pace.remainingDays < 1) continue;
    const weak = pace.screens.filter((row) => row.status === "weak").sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    let playing = pace.screens.filter((row) => row.status !== "paused").length;
    for (const row of weak) {
      if (playing <= 1) break;
      try {
        await pauseScreen({ ...SYSTEM, organizationId: invoice.organizationId }, invoice.data.submissionId, row.screenId, {}, { auto: true, at });
        playing -= 1;
        done.push({ invoiceId: invoice.id, screenId: row.screenId });
      } catch {
        // Already paused or finished in the meantime: nothing to do.
      }
    }
  }
  return done;
}
