import { randomBytes } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { notifyScreens } from "../governance/events";
import { clean, GovernanceError, logAction } from "../governance/service";
import type { Invoice } from "./commerce";
import { COUNTRIES, countryOr } from "./countries";
import { creditedOf, issueCreditNote } from "./credit-notes";
import { notifyRefundRefused, notifyRefundRequested } from "./notify";
import type { PausedScreen } from "./pacing";
import { recordStore, type StoredRecord, withLock } from "./records";
import { canConfirmFinancial, spaceOf } from "./spaces";
import { cancelPaidBeforeStart } from "./submissions";

/**
 * Refund requests: a brand asks for money back on a paid ad, from Bills.
 *
 * - "cancel": stop the ad. Before it starts, the whole amount still to credit
 *   is suggested. Once it is running, the whole days left on each screen that
 *   is still playing, with the service fee and VAT on them.
 * - "not_shown" and "other": the brand says what went wrong and the team
 *   decides the amount after checking play records.
 *
 * The ORKIVA team approves with an amount, which issues a credit note on the
 * invoice (see credit-notes.ts), or refuses with a reason. Approving a cancel
 * also stops the ad: before the start the booking is released and the ad is
 * cancelled; once running, each screen still playing drops the ad and its
 * unused days come out of the owner's earnings, like a paused screen.
 *
 * - "pulled": the reviewer took a paid ad off the screens. ORKIVA opens the
 *   request by itself for the part that didn't play. The ad has already stopped
 *   and those days are already out of the owners' earnings; the team decides
 *   what goes back to the brand. Nothing is refunded without that decision.
 *
 * One open request per invoice at a time.
 */

export type RefundReason = "cancel" | "not_shown" | "other" | "pulled";
export type RefundRequest = {
  invoiceId: string;
  invoiceNumber: string | null;
  submissionId: string | null;
  title: string;
  brandName: string;
  currency: string;
  from: string;
  to: string;
  reason: RefundReason;
  note: string;
  /** What ORKIVA's rules suggest giving back, with service fee and VAT. Null when the team must check first. */
  suggestedAed: number | null;
  beforeStart: boolean;
  requestedBy: string;
  requestedAt: string;
  /** When the reviewer took the ad off the screens, on a request opened or overtaken by that. */
  pulledAt?: string;
  decision?: { by: string; at: string; approved: boolean; amountAed?: number; note: string; creditNoteId?: string; creditNoteNumber?: string };
};

const DAY = 86_400_000;
const round2 = (value: number) => Math.round(value * 100) / 100;
export const REASON_WORDS: Record<RefundReason, string> = { cancel: "Cancel the ad", not_shown: "The ad didn't play as booked", other: "Something else", pulled: "Taken off by the reviewer" };

type Unused = { screenId: string; unusedDays: number; unusedAed: number; refundAed: number };

/** What a cancel gives back now: every line still playing, whole days left (not counting today). */
export function cancelEstimate(invoice: Invoice, at = new Date()) {
  const remaining = round2(invoice.totalAed - creditedOf(invoice));
  const start = Date.parse(invoice.from);
  const end = Date.parse(invoice.to);
  const beforeStart = at.getTime() < start;
  const finished = at.getTime() >= end;
  const grossUp = (net: number) => round2(net * (1 + (invoice.brandFeeRate ?? 0)) * (1 + (invoice.vatRate ?? 0)));
  const lines: Unused[] = invoice.lines
    .filter((line) => !invoice.paused?.[line.screenId])
    .map((line) => {
      if (beforeStart) return { screenId: line.screenId, unusedDays: line.days, unusedAed: line.amountAed, refundAed: grossUp(line.amountAed) };
      // A printed poster that is already up stays up: its print charge isn't refunded and the days are only refunded in full days left.
      const perDay = (line.amountAed - (line.printAed ?? 0)) / Math.max(1, line.days);
      const unusedDays = Math.min(line.days, Math.max(0, Math.floor((end - at.getTime()) / DAY)));
      const unusedAed = round2(Math.min(line.amountAed - (line.printAed ?? 0), perDay * unusedDays));
      return { screenId: line.screenId, unusedDays, unusedAed, refundAed: grossUp(unusedAed) };
    })
    .filter((line) => line.unusedAed > 0);
  const suggested = beforeStart ? remaining : Math.min(remaining, round2(lines.reduce((sum, line) => sum + line.refundAed, 0)));
  return { remaining, beforeStart, finished, lines, suggestedAed: round2(suggested) };
}

async function paidInvoice(session: SessionClaims, id: string) {
  const invoice = await recordStore().get<Invoice>("invoice", clean(id, 40));
  if (!invoice || (spaceOf(session) === "brands" && invoice.organizationId !== session.organizationId)) throw new GovernanceError(404, "INVOICE_NOT_FOUND", "That invoice was not found");
  return invoice;
}

/** Brands: what a cancel would give back now, shown before they ask. */
export async function refundEstimate(session: SessionClaims, invoiceId: string) {
  if (spaceOf(session) !== "brands" && spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Refunds are for brands and the ORKIVA team");
  const invoice = await paidInvoice(session, invoiceId);
  const estimate = cancelEstimate(invoice.data);
  return { invoiceId: invoice.id, currency: invoice.data.currency ?? "AED", ...estimate, lines: estimate.lines.map((line) => ({ ...line, screenName: invoice.data.lines.find((row) => row.screenId === line.screenId)?.screenName ?? line.screenId, screenNameAr: invoice.data.lines.find((row) => row.screenId === line.screenId)?.screenNameAr ?? null })) };
}

export async function requestRefund(session: SessionClaims, invoiceId: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the brand that paid asks for a refund");
  const reason: RefundReason | null = input.reason === "cancel" || input.reason === "not_shown" || input.reason === "other" ? input.reason : null;
  if (!reason) throw new GovernanceError(422, "REASON_INVALID", "Choose why you want a refund");
  const note = clean(input.note, 600).replace(/\s+/gu, " ");
  if (reason !== "cancel" && note.length < 10) throw new GovernanceError(422, "NOTE_REQUIRED", "Say what went wrong, with the screens and dates if you can");
  const record = await withLock(`refund-invoice:${clean(invoiceId, 40)}`, async () => {
    const invoice = await paidInvoice(session, invoiceId);
    if (invoice.status !== "paid") throw new GovernanceError(409, "INVOICE_NOT_PAID", invoice.status === "due" ? "This bill isn't paid yet. Cancel the ad from Your ads instead; nothing is charged." : "Refunds are only for paid bills");
    const estimate = cancelEstimate(invoice.data);
    if (estimate.remaining <= 0) throw new GovernanceError(409, "ALREADY_CREDITED", "Everything on this bill has already been given back");
    if (reason === "cancel" && estimate.finished) throw new GovernanceError(409, "FINISHED", "This ad has finished, so there's nothing left to cancel. Choose another reason if something went wrong.");
    if (reason === "cancel" && !estimate.beforeStart && !estimate.lines.length) throw new GovernanceError(409, "NOTHING_LEFT", "There are no whole days left to give back on the screens still playing");
    const open = (await recordStore().list<RefundRequest>("refund_request", { organizationId: invoice.organizationId, statuses: ["open"], limit: "all" })).find((row) => row.data.invoiceId === invoice.id);
    if (open) throw new GovernanceError(409, "REQUEST_OPEN", open.data.reason === "pulled" ? "A refund for the days that didn't play is already with the ORKIVA team." : "You already asked for a refund on this bill. The ORKIVA team is checking it.");
    const at = new Date().toISOString();
    const row: StoredRecord<RefundRequest> = {
      kind: "refund_request", id: `rf-${randomBytes(6).toString("hex")}`, organizationId: invoice.organizationId, status: "open", createdAt: at, updatedAt: at,
      data: {
        invoiceId: invoice.id, invoiceNumber: invoice.data.einvoice?.number ?? null, submissionId: invoice.data.submissionId, title: invoice.data.title, brandName: invoice.data.brandName,
        currency: invoice.data.currency ?? COUNTRIES[countryOr(invoice.data.country)].currency, from: invoice.data.from, to: invoice.data.to,
        reason, note, suggestedAed: reason === "cancel" ? estimate.suggestedAed : null, beforeStart: estimate.beforeStart, requestedBy: session.name, requestedAt: at,
      },
    };
    await recordStore().put(row);
    return row;
  });
  await logAction(session, "refund.requested", record.id, { invoiceId: record.data.invoiceId, reason, suggestedAed: record.data.suggestedAed });
  await notifyRefundRequested(record.data.brandName, record.data.title, REASON_WORDS[reason], record.data.suggestedAed === null ? "The team decides after checking" : `${record.data.currency} ${record.data.suggestedAed.toLocaleString("en-US")}`);
  return record;
}

/**
 * The reviewer took a paid ad off: asks the ORKIVA team to give back the part that didn't play, and takes
 * those days out of the owners' earnings. Run inside the ad's own lock. Running it again changes nothing.
 * Null when every day had played or nothing is left on the bill.
 */
export async function openPulledRefund(session: SessionClaims, invoiceId: string, pulled: { at: string; reason: string }): Promise<StoredRecord<RefundRequest> | null> {
  const records = recordStore();
  const when = new Date(pulled.at);
  let fresh = false;
  const request = await withLock(`refund-invoice:${invoiceId}`, async () => {
    const mine = (await records.list<RefundRequest>("refund_request", { limit: "all" })).filter((row) => row.data.invoiceId === invoiceId);
    const made = mine.find((row) => row.data.pulledAt);
    if (made) return made;
    const invoice = (await records.get<Invoice>("invoice", invoiceId))!;
    const estimate = cancelEstimate(invoice.data, when);
    if (estimate.finished || estimate.suggestedAed <= 0 || !estimate.lines.length) return null;
    fresh = true;
    const at = new Date().toISOString();
    const open = mine.find((row) => row.status === "open");
    // The brand had already asked about this bill: that request now covers the days that won't play.
    const row: StoredRecord<RefundRequest> = open
      ? { ...open, updatedAt: at, data: { ...open.data, pulledAt: pulled.at, suggestedAed: Math.max(open.data.suggestedAed ?? 0, estimate.suggestedAed) } }
      : {
        kind: "refund_request", id: `rf-${randomBytes(6).toString("hex")}`, organizationId: invoice.organizationId, status: "open", createdAt: at, updatedAt: at,
        data: {
          invoiceId: invoice.id, invoiceNumber: invoice.data.einvoice?.number ?? null, submissionId: invoice.data.submissionId, title: invoice.data.title, brandName: invoice.data.brandName,
          currency: invoice.data.currency ?? COUNTRIES[countryOr(invoice.data.country)].currency, from: invoice.data.from, to: invoice.data.to,
          reason: "pulled", note: pulled.reason, suggestedAed: estimate.suggestedAed, beforeStart: estimate.beforeStart, requestedBy: "ORKIVA", requestedAt: at, pulledAt: pulled.at,
        },
      };
    await records.put(row);
    return row;
  });
  if (!request) return null;
  await withLock(`invoice:${invoiceId}`, async () => {
    const latest = (await records.get<Invoice>("invoice", invoiceId))!;
    const paused: Record<string, PausedScreen> = { ...(latest.data.paused ?? {}) };
    for (const line of cancelEstimate(latest.data, when).lines)
      paused[line.screenId] = { at: pulled.at, by: REASON_WORDS.pulled, auto: false, unusedDays: line.unusedDays, unusedAed: line.unusedAed, refundAed: line.refundAed, reason: pulled.reason, refundRequestId: request.id };
    await records.put({ ...latest, updatedAt: new Date().toISOString(), data: { ...latest.data, paused } });
  });
  if (fresh) {
    await logAction(session, "refund.requested", request.id, { invoiceId, reason: "pulled", suggestedAed: request.data.suggestedAed });
    await notifyRefundRequested(request.data.brandName, request.data.title, REASON_WORDS.pulled, `${request.data.currency} ${(request.data.suggestedAed ?? 0).toLocaleString("en-US")}`);
  }
  return request;
}

/** Once the team decides, the days the reviewer stopped count as given back, or as kept by ORKIVA. */
async function settlePulledDays(request: StoredRecord<RefundRequest>, givenBack: boolean) {
  if (!request.data.pulledAt) return;
  const records = recordStore();
  await withLock(`invoice:${request.data.invoiceId}`, async () => {
    const latest = await records.get<Invoice>("invoice", request.data.invoiceId);
    if (!latest) return;
    const paused = Object.fromEntries(Object.entries(latest.data.paused ?? {})
      .map(([screenId, row]) => [screenId, row.refundRequestId === request.id ? { ...row, ...(givenBack ? { refunded: true } : { kept: true }) } : row]));
    await records.put({ ...latest, updatedAt: new Date().toISOString(), data: { ...latest.data, paused } });
  });
}

/** Brands see their own requests; the team sees every one. */
export async function listRefunds(session: SessionClaims) {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Refunds are for brands and the ORKIVA team");
  return recordStore().list<RefundRequest>("refund_request", { organizationId: space === "brands" ? session.organizationId : undefined, limit: 500 });
}

export async function decideRefund(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (!canConfirmFinancial(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team's authorized finance or platform administrators may confirm money movement");
  const decision = input.decision === "approve" ? "approve" : input.decision === "refuse" ? "refuse" : null;
  if (!decision) throw new GovernanceError(422, "DECISION_INVALID", "Choose approve or refuse");
  const note = clean(input.note, 400).replace(/\s+/gu, " ");
  return withLock(`refund:${clean(id, 40)}`, async () => {
    const records = recordStore();
    const found = await records.get<RefundRequest>("refund_request", clean(id, 40));
    if (!found) throw new GovernanceError(404, "REFUND_NOT_FOUND", "That refund request was not found");
    if (found.status !== "open") throw new GovernanceError(409, "REFUND_DECIDED", `This request is already ${found.status}`);
    const at = new Date();
    if (decision === "refuse") {
      if (note.length < 5) throw new GovernanceError(422, "NOTE_REQUIRED", "Say why, so the brand knows");
      const refused = { ...found, status: "refused", updatedAt: at.toISOString(), data: { ...found.data, decision: { by: session.name, at: at.toISOString(), approved: false, note } } };
      await records.put(refused);
      await settlePulledDays(found, false);
      await logAction(session, "refund.refused", found.id, { note });
      await notifyRefundRefused(found.organizationId, found.data.title, note);
      return refused;
    }
    const invoice = await records.get<Invoice>("invoice", found.data.invoiceId);
    if (!invoice || invoice.status !== "paid") throw new GovernanceError(409, "INVOICE_NOT_PAID", "The bill is no longer paid, so nothing can be credited");
    if (!invoice.data.einvoice) throw new GovernanceError(409, "EINVOICE_NOT_FOUND", "This bill was issued before e-invoices were switched on, so it can't take a credit note here");
    const estimate = cancelEstimate(invoice.data, at);
    const amount = input.amountAed === undefined || input.amountAed === "" ? found.data.suggestedAed ?? NaN : round2(Number(input.amountAed));
    if (!Number.isFinite(amount) || amount <= 0) throw new GovernanceError(422, "AMOUNT_INVALID", "Give the amount to give back, above zero");
    if (amount > estimate.remaining + 0.005) throw new GovernanceError(422, "AMOUNT_TOO_HIGH", `At most ${estimate.remaining.toFixed(2)} ${found.data.currency} is left to give back on this bill`);
    let stopped: string[] = [];
    if (found.data.reason === "cancel" && !estimate.finished) {
      // Stop the ad on every screen still playing; the unused days come out of the owners' earnings.
      stopped = await withLock(`invoice:${invoice.id}`, async () => {
        const latest = (await records.get<Invoice>("invoice", invoice.id))!;
        const now = cancelEstimate(latest.data, at);
        const reasonText = note || "Cancelled by the brand with a refund";
        const paused: Record<string, PausedScreen> = { ...(latest.data.paused ?? {}) };
        for (const line of now.lines) paused[line.screenId] = { at: at.toISOString(), by: session.name, auto: false, unusedDays: line.unusedDays, unusedAed: line.unusedAed, refundAed: line.refundAed, reason: reasonText, refunded: true };
        await records.put({ ...latest, updatedAt: at.toISOString(), data: { ...latest.data, paused } });
        return now.lines.map((line) => line.screenId);
      });
    }
    const credit = await issueCreditNote(session, invoice.id, { totalAed: amount, reason: `Refund: ${REASON_WORDS[found.data.reason].toLowerCase()}${note ? `. ${note}` : ""}`.slice(0, 300) });
    await settlePulledDays(found, true);
    if (found.data.reason === "cancel" && estimate.beforeStart) await cancelPaidBeforeStart(session, invoice.data.submissionId);
    else if (stopped.length) notifyScreens(stopped, { type: "manifest", at: at.toISOString() });
    const approved = {
      ...found, status: "approved", updatedAt: at.toISOString(),
      data: { ...found.data, decision: { by: session.name, at: at.toISOString(), approved: true, amountAed: amount, note, creditNoteId: credit.id, creditNoteNumber: credit.data.einvoice?.number } },
    };
    await records.put(approved);
    await logAction(session, "refund.approved", found.id, { amountAed: amount, creditNoteId: credit.id, stopped: stopped.length });
    return approved;
  });
}
