import { suspendedOrganizations } from "../auth/organizations";
import type { SessionClaims } from "../auth/session";
import { clean, logAction, permitCover } from "../governance/service";
import { notifyScreens } from "../governance/events";
import { governanceStore, type ApprovalRecord } from "../governance/store";
import { logger } from "../lib/logger";
import { isRegulatorSession, reviewerRoleName } from "./approval-authority";
import { afterSave } from "./after-save";
import { dayStart } from "./availability";
import { cancelBooking, endBookingEarly, paymentReady, type Booking, type Invoice } from "./commerce";
import { countryOr } from "./countries";
import { cancelInstalls } from "./installs";
import { notifyNotPaidInTime, notifyPulled, notifyScreensStopped } from "./notify";
import { openPulledRefund } from "./refunds";
import { recordStore, type StoredRecord, withLock } from "./records";
import type { Submission } from "./submissions";

/**
 * What happens to the money and the slots when an ad ends before its time, other than by the brand's
 * own cancel (submissions.ts) or refund (refunds.ts):
 *
 * - the reviewer takes an approved ad off the screens: an unpaid bill is cancelled, a paid one gets a
 *   refund request for the part that didn't play (the ORKIVA team decides it), the slots go back on sale
 *   from that moment, and the brand and the screen owners are told why;
 * - an approved ad isn't paid in time (see unpaidUntil): the bill is cancelled and the slots released;
 *   A bill whose online payment has no known outcome waits for the finance team first (payment-outcome.ts);
 * - a screen's permit ends, or the reviewer takes it back, while a paid ad still has days booked there: the ad stops
 *   on that screen, those days leave the owner's earnings and a refund request opens for them.
 */

type Reviewer = { by: string; name: string; at: string; reason: string; team: boolean };

/**
 * Settles the booked ad behind an approval the reviewer just pulled. Safe to run again: each part is
 * done once, and the hourly sweep finishes one that was cut short. Null when there's nothing to settle.
 */
export async function settleReviewerPull(session: SessionClaims, submissionId: string, reviewer: Reviewer): Promise<StoredRecord<Submission> | null> {
  return withLock(`submission:${clean(submissionId, 40)}`, async () => {
    const records = recordStore();
    const found = await records.get<Submission>("submission", clean(submissionId, 40));
    if (!found || found.status !== "approved") return null;
    const invoiceId = found.data.invoiceId ?? (found.data.bookingId ? (await records.get<{ invoiceId?: string }>("booking", found.data.bookingId))?.data.invoiceId : undefined);
    const bill = invoiceId ? await withLock(`invoice:${invoiceId}`, async () => {
      const invoice = await records.get<Invoice>("invoice", invoiceId);
      if (invoice?.status !== "due") return invoice;
      const voided: StoredRecord<Invoice> = { ...invoice, status: "void", updatedAt: new Date().toISOString() };
      await records.put(voided);
      await logAction(session, "invoice.voided", invoice.id, { totalAed: invoice.data.totalAed, reason: "taken off by the reviewer" });
      return voided;
    }) : null;
    const paid = bill?.status === "paid";
    const refund = paid ? await openPulledRefund(session, bill.id, reviewer) : null;
    const lines = await endBookingEarly(found.data.bookingId, { at: reviewer.at, reason: reviewer.reason }, paid);
    const updated: StoredRecord<Submission> = {
      ...found, status: "cancelled", updatedAt: new Date().toISOString(),
      data: {
        ...found.data,
        cancelled: { by: reviewer.by, name: reviewer.name, at: reviewer.at, who: "reviewer" },
        pulled: {
          at: reviewer.at, name: reviewer.name, reason: reviewer.reason, ...(reviewer.team ? { reviewer: "orkiva" as const } : {}),
          bill: !bill ? "none" : paid ? (refund ? "refund_requested" : "nothing_left") : bill.status === "pending" ? "payment_pending" : "cancelled",
          ...(refund ? { refundRequestId: refund.id } : {}),
        },
      },
    };
    await records.put(updated);
    await logAction(session, "submission.pulled", found.id, { reason: reviewer.reason, bill: updated.data.pulled!.bill, refundRequestId: refund?.id ?? null });
    await notifyPulled(updated, lines, refund ? { amount: refund.data.suggestedAed ?? 0, currency: refund.data.currency } : null);
    return updated;
  });
}

/** The reviewer's own act on an approval: who, when and why, from the pulled approval. */
export function reviewerOf(session: SessionClaims, approval: ApprovalRecord): Reviewer {
  return { by: session.sub, name: session.name, at: approval.pulledAt ?? new Date().toISOString(), reason: approval.pullReason ?? "", team: !isRegulatorSession(session) };
}

/**
 * Whether the reviewer ended this approval. The brand cancelling, a refund, or the system cancelling an
 * unpaid ad also pulls an approval, and none of those is the reviewer's act.
 */
export async function pulledByReviewer(approval: ApprovalRecord): Promise<boolean> {
  if (approval.status !== "pulled") return false;
  const ref = approval.claims.permitRef;
  // A notice the reviewer approved directly has no booked ad behind it: only the reviewer can pull it.
  if (!ref?.startsWith("sub-")) return true;
  const ad = await recordStore().get<Submission>("submission", ref);
  return !ad || Boolean(ad.data.pulled) || ad.status === "approved";
}

const DAY = 86_400_000;
const SWEEP: SessionClaims = {
  sub: "system-ad-ends", email: "ad-ends@orkiva.invalid", name: "ORKIVA", initials: "OR", role: "System", portal: "admin",
  organizationId: "", organizationName: "ORKIVA", homePath: "/", activePerspectiveId: "system", profile: "Operator", perspectives: [], sessionId: "system", authTime: 0, issuedAt: 0, exp: 0,
};

/** Days after the due date that an unpaid ad keeps its screens. */
export const UNPAID_GRACE_DAYS = 3;
/** However late it was approved, the brand gets this long to pay: a day by card, three where only a bank transfer can pay it. */
const timeToPay = () => (paymentReady() ? DAY : 3 * DAY);
/** Bills from before this rule was written keep their screens until then, so no one loses an ad to a rule they weren't told of. */
export const EARLIER_BILLS = { issuedBefore: Date.parse("2027-01-04T00:00:00Z"), keptUntil: Date.parse("2027-01-14T00:00:00Z") };

/**
 * Until when an unpaid bill keeps its screens: three days after the day it was due, or the ad's start if that comes
 * first, since an unpaid ad can't play and others could book the slots. A bill issued just before the start, or after
 * it, still gets its full time to pay, but never past the ad's own end.
 */
export function unpaidUntil(bill: Pick<Invoice, "dueOn" | "from" | "to" | "issuedAt" | "country">): number {
  const afterDue = dayStart(bill.dueOn, countryOr(bill.country)) + (1 + UNPAID_GRACE_DAYS) * DAY;
  const issued = Date.parse(bill.issuedAt);
  return Math.min(Date.parse(bill.to), Math.max(issued + timeToPay(), issued < EARLIER_BILLS.issuedBefore ? EARLIER_BILLS.keptUntil : 0, Math.min(afterDue, Date.parse(bill.from))));
}

/** Runs every hour: bills not paid in time are cancelled and their slots released, and a pull that was cut short is finished. */
export async function runAdEndSweep(at = new Date()): Promise<{ unpaid: number; pulled: number }> {
  const records = recordStore();
  const done = { unpaid: 0, pulled: 0 };
  for (const bill of await records.list<Invoice>("invoice", { statuses: ["due"], limit: "all" })) {
    if (unpaidUntil(bill.data) > at.getTime()) continue;
    try { if (await endUnpaid(bill.id, bill.data.submissionId, at)) done.unpaid += 1; }
    catch (error) { logger.warn({ event: "ads.unpaid_end_failed", err: error }, "A bill not paid in time could not be cancelled"); }
  }
  const ads = new Set((await records.list<Submission>("submission", { statuses: ["approved"], limit: "all" })).map((row) => row.id));
  for (const approval of ads.size ? await governanceStore().listApprovals() : []) {
    const ref = approval.claims.permitRef;
    if (approval.status !== "pulled" || !ref || !ads.has(ref)) continue;
    try {
      // The reviewer's name isn't on the approval, so their office's role stands in for it.
      if (await settleReviewerPull(SWEEP, ref, { by: approval.pulledBy ?? "", name: reviewerRoleName(), at: approval.pulledAt ?? at.toISOString(), reason: approval.pullReason ?? "", team: false })) done.pulled += 1;
    } catch (error) { logger.warn({ event: "ads.pull_settle_failed", err: error }, "An ad the reviewer took off could not be settled"); }
  }
  return done;
}

async function endUnpaid(invoiceId: string, submissionId: string | null, at: Date): Promise<boolean> {
  const records = recordStore();
  return withLock(`submission:${submissionId ?? invoiceId}`, async () => {
    const voided = await withLock(`invoice:${invoiceId}`, async () => {
      const invoice = await records.get<Invoice>("invoice", invoiceId);
      // Paid at the last moment: nothing to end.
      if (!invoice || invoice.status !== "due") return null;
      const next: StoredRecord<Invoice> = { ...invoice, status: "void", updatedAt: at.toISOString() };
      await records.put(next);
      await logAction(SWEEP, "invoice.voided", invoice.id, { totalAed: invoice.data.totalAed, reason: "not paid in time" });
      return next;
    });
    if (!voided) return false;
    // Another bill took its place: the ad and its screens now wait for that one.
    const booking = await records.get<Booking>("booking", voided.data.bookingId);
    if (booking?.data.invoiceId && booking.data.invoiceId !== voided.id) return true;
    const lines = await cancelBooking(voided.data.bookingId);
    const ad = submissionId ? await records.get<Submission>("submission", submissionId) : null;
    if (ad?.status === "approved") {
      await cancelInstalls(SWEEP, ad.id);
      const updated: StoredRecord<Submission> = {
        ...ad, status: "cancelled", updatedAt: at.toISOString(),
        data: { ...ad.data, cancelled: { by: SWEEP.sub, name: "ORKIVA", at: at.toISOString(), who: "system", unpaid: true } },
      };
      await records.put(updated);
      await logAction(SWEEP, "submission.cancelled", ad.id, { automatic: true, reason: "not_paid_in_time" });
      // A bill from long ago is tidied up quietly.
      if (at.getTime() - Date.parse(voided.data.to) < 7 * DAY) await notifyNotPaidInTime(updated, lines);
    }
    return true;
  });
}

type StopCause = "ended" | "taken_back" | "owner";
/** A permit taken back, or an owner suspended, by mistake and put right within the hour changes nothing for the ads on the screen. */
const TAKEN_BACK_WAIT_MS = 3_600_000;
/** A new permit sent in and still being checked gives the screen this long after the old one ended, before its days are given back. */
const RENEWAL_WAIT_MS = 3 * DAY;

/**
 * Runs every hour: for each paid ad still booked on a screen whose permit has ended or was taken back, or whose owner
 * is suspended, the days after that moment stop earning and a refund request opens for them, the way it does for an ad the reviewer takes off.
 * A renewal counts once it is accepted; until then the last accepted permit decides. Running it again changes nothing.
 */
export async function runPermitEndSweep(at = new Date()): Promise<{ stopped: number }> {
  const records = recordStore();
  let stopped = 0;
  const bills = await records.list<Invoice>("invoice", { statuses: ["paid"], endsAfter: new Date(at.getTime() - 7 * DAY).toISOString(), limit: "all" });
  if (!bills.length) return { stopped };
  const suspended = await suspendedOrganizations();
  const screens = await governanceStore().getScreens(bills.flatMap((bill) => bill.data.lines.map((line) => line.screenId)));
  for (const bill of bills) {
    const ends = new Map<string, { until: number; cause: StopCause; lines: Invoice["lines"] }>();
    for (const line of bill.data.lines) {
      const screen = screens.get(line.screenId);
      if (!screen || bill.data.paused?.[line.screenId]) continue;
      const cover = permitCover(screen);
      const owner = suspended.get(screen.ownerOrganizationId);
      const causes: Array<{ until: number; cause: StopCause }> = [
        ...(cover ? [{ until: cover.until, cause: cover.withdrawn ? "taken_back" as const : "ended" as const }] : []),
        ...(owner ? [{ until: Date.parse(owner.at), cause: "owner" as const }] : []),
      ];
      // The first thing that stopped the screen, once it is sure.
      const stop = causes.filter((c) => c.until < Date.parse(bill.data.to) && c.until <= at.getTime() - (c.cause !== "ended" ? TAKEN_BACK_WAIT_MS : screen.permitReview === "pending" ? RENEWAL_WAIT_MS : 0)).sort((a, b) => a.until - b.until)[0];
      if (!stop) continue;
      const key = `${stop.until}:${stop.cause}`;
      const group = ends.get(key) ?? { ...stop, lines: [] };
      group.lines.push(line);
      ends.set(key, group);
    }
    for (const { until, cause, lines } of ends.values()) {
      const names = lines.map((line) => line.screenName).join(", ");
      const reason = cause === "taken_back" ? `The permit was taken back for ${names}` : cause === "ended" ? `The permit ended for ${names}` : `No longer available: ${names}`;
      try {
        const request = await openPulledRefund(SWEEP, bill.id, { at: new Date(until).toISOString(), reason: reason.slice(0, 300), screenIds: lines.map((line) => line.screenId), why: cause === "owner" ? "unavailable" : "permit" });
        if (!request) continue;
        stopped += lines.length;
        notifyScreens(lines.map((line) => line.screenId), { type: "manifest", at: at.toISOString() });
        await afterSave("screen stopped email", () => notifyScreensStopped(bill, lines, bill.data.lines.some((line) => !bill.data.paused?.[line.screenId] && !lines.includes(line))));
      } catch (error) { logger.warn({ event: "ads.permit_end_failed", err: error }, "An ad on a screen whose permit ended could not be settled"); }
    }
  }
  return { stopped };
}
