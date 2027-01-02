import { randomBytes } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { notifyScreens } from "../governance/events";
import { clean, GovernanceError, logAction } from "../governance/service";
import { afterSave } from "./after-save";
import type { Invoice } from "./commerce";
import { COUNTRIES, countryOr } from "./countries";
import { creditedOf, creditNoteFor, creditNoteSaved, writeCreditNote } from "./credit-notes";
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
 *   The same request opens when a screen's permit ends during a paid booking,
 *   for that screen's days (`why` is then "permit").
 *
 * One open request per invoice at a time. The figure a request opens with goes
 * down as days play, so the decision always uses the figure at that moment
 * (refundAmountNow), and a request gives at most one credit note.
 */

export type StopReason = "permit" | "unavailable";
const STOP_WORDS: Record<StopReason, string> = { permit: "A screen's permit ended", unavailable: "A screen is no longer available" };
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
  /** Only when read: what the unused days are worth right now, the default when the team approves. Null when the team must set the amount. */
  amountNowAed?: number | null;
  beforeStart: boolean;
  requestedBy: string;
  requestedAt: string;
  /** When the reviewer took the ad off the screens, on a request opened or overtaken by that. */
  pulledAt?: string;
  /** Why the ad stopped, when it wasn't the reviewer's decision about the ad: a screen's permit ended, or its owner can't run it any more. */
  why?: StopReason;
  decision?: { by: string; at: string; approved: boolean; amountAed?: number; note: string; /** More than the unused days were worth, on purpose. */ overUnused?: boolean; creditNoteId?: string; creditNoteNumber?: string };
};

const DAY = 86_400_000;
const round2 = (value: number) => Math.round(value * 100) / 100;
export const REASON_WORDS: Record<RefundReason, string> = { cancel: "Cancel the ad", not_shown: "The ad didn't play as booked", other: "Something else", pulled: "Taken off by the reviewer" };

const wordsFor = (request: Pick<RefundRequest, "reason" | "why">) => request.why && request.reason === "pulled" ? STOP_WORDS[request.why] : REASON_WORDS[request.reason];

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

/**
 * What a request is worth at this moment, by ORKIVA's rules: for a cancel, the whole days still to play; for an ad
 * that was stopped, the days it lost when it stopped. Null when the brand says something went wrong, since only
 * the team can judge that.
 */
export function refundAmountNow(request: Pick<StoredRecord<RefundRequest>, "id" | "data">, invoice: Invoice, at = new Date()): number | null {
  const estimate = cancelEstimate(invoice, at);
  const mine = Object.values(invoice.paused ?? {}).filter((row) => row.refundRequestId === request.id && !row.refunded && !row.kept);
  const stopped = mine.reduce((sum, row) => sum + row.refundAed, 0);
  const cancel = request.data.reason === "cancel";
  if (!cancel && !request.data.pulledAt) return null;
  if (cancel && estimate.beforeStart) return estimate.remaining;
  // Stopped on every screen before it started: all of it, to the last fils.
  if (mine.length && mine.length === invoice.lines.length && mine.every((row) => Date.parse(row.at) < Date.parse(invoice.from))) return estimate.remaining;
  return round2(Math.min(estimate.remaining, stopped + (cancel ? estimate.lines.reduce((sum, line) => sum + line.refundAed, 0) : 0)));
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
 * A paid ad stopped before its last day, on every screen or only on some: asks the ORKIVA team to give back the
 * part that won't play, and takes those days out of the owners' earnings. For an ad the reviewer took off, run it
 * inside the ad's own lock. Running it again changes nothing. Null when every day had played or nothing is left on the bill.
 */
export async function openPulledRefund(
  session: SessionClaims, invoiceId: string, pulled: { at: string; reason: string; screenIds?: string[]; why?: StopReason },
): Promise<StoredRecord<RefundRequest> | null> {
  const records = recordStore();
  const when = new Date(pulled.at);
  let fresh = false;
  const request = await withLock(`refund-invoice:${invoiceId}`, () => withLock(`invoice:${invoiceId}`, async () => {
    const invoice = (await records.get<Invoice>("invoice", invoiceId))!;
    const mine = (await records.list<RefundRequest>("refund_request", { organizationId: invoice.organizationId, limit: "all" })).filter((row) => row.data.invoiceId === invoiceId);
    const estimate = cancelEstimate(invoice.data, when);
    const lines = estimate.lines.filter((line) => !pulled.screenIds || pulled.screenIds.includes(line.screenId));
    // Done before, or by a try that stopped after the request was saved.
    const made = mine.find((row) => row.data.pulledAt === pulled.at && row.data.why === pulled.why) ?? (pulled.why ? undefined : mine.find((row) => row.data.pulledAt && !row.data.why));
    if (!lines.length) return made ?? null;
    if (estimate.finished || estimate.remaining <= 0) return null;
    const at = new Date().toISOString();
    let open = made ?? mine.find((row) => row.status === "open");
    // Its credit note is out and only the last step of the decision is missing: these days need a request of their own.
    if (open && !made && await creditNoteFor(invoice, open.id)) open = undefined;
    const id = open?.id ?? `rf-${randomBytes(6).toString("hex")}`;
    const paused: Record<string, PausedScreen> = { ...(invoice.data.paused ?? {}) };
    for (const line of lines)
      paused[line.screenId] = {
        at: pulled.at, by: pulled.why ? "ORKIVA" : REASON_WORDS.pulled, auto: Boolean(pulled.why), unusedDays: line.unusedDays, unusedAed: line.unusedAed, refundAed: line.refundAed, reason: pulled.reason, refundRequestId: id,
        ...(open?.status === "approved" ? { refunded: true } : open?.status === "refused" ? { kept: true } : {}),
      };
    const stopped: Invoice = { ...invoice.data, paused };
    // The brand had already asked about this bill: that request now covers the days that won't play.
    const row: StoredRecord<RefundRequest> = open
      ? (made ? open : { ...open, updatedAt: at, data: { ...open.data, pulledAt: pulled.at, ...(pulled.why && !open.data.pulledAt ? { why: pulled.why } : {}) } })
      : {
        kind: "refund_request", id, organizationId: invoice.organizationId, status: "open", createdAt: at, updatedAt: at,
        data: {
          invoiceId: invoice.id, invoiceNumber: invoice.data.einvoice?.number ?? null, submissionId: invoice.data.submissionId, title: invoice.data.title, brandName: invoice.data.brandName,
          currency: invoice.data.currency ?? COUNTRIES[countryOr(invoice.data.country)].currency, from: invoice.data.from, to: invoice.data.to,
          reason: "pulled", note: pulled.reason, suggestedAed: null, beforeStart: estimate.beforeStart, requestedBy: "ORKIVA", requestedAt: at, pulledAt: pulled.at, ...(pulled.why ? { why: pulled.why } : {}),
        },
      };
    if (row.status === "open") row.data.suggestedAed = refundAmountNow(row, stopped);
    if (!made) { fresh = true; await records.put(row); }
    await records.put({ ...invoice, updatedAt: at, data: stopped });
    return row;
  }));
  if (request && fresh) {
    await afterSave("refund request log", () => logAction(session, "refund.requested", request.id, { invoiceId, reason: pulled.why ?? "pulled", suggestedAed: request.data.suggestedAed }));
    await afterSave("refund request email", () => notifyRefundRequested(request.data.brandName, request.data.title, pulled.why ? STOP_WORDS[pulled.why] : REASON_WORDS.pulled, `${request.data.currency} ${(request.data.suggestedAed ?? 0).toLocaleString("en-US")}`));
  }
  return request;
}

/**
 * A payment confirmed only after the ad should have started: the days it waited are asked back for the brand, and the
 * team decides. Null when no whole day was lost, or when a request for this bill is open already.
 */
export async function openLatePaymentRefund(invoiceId: string, at = new Date()): Promise<StoredRecord<RefundRequest> | null> {
  const records = recordStore();
  const made = await withLock(`refund-invoice:${invoiceId}`, async () => {
    const invoice = await records.get<Invoice>("invoice", invoiceId);
    if (!invoice || invoice.status !== "paid") return null;
    const data = invoice.data;
    const lost = Math.floor((Math.min(at.getTime(), Date.parse(data.to)) - Date.parse(data.from)) / DAY);
    if (lost < 1) return null;
    if ((await records.list<RefundRequest>("refund_request", { organizationId: invoice.organizationId, limit: "all" })).some((row) => row.data.invoiceId === invoice.id)) return null;
    const net = data.lines.reduce((sum, line) => sum + ((line.amountAed - (line.printAed ?? 0)) / Math.max(1, line.days)) * Math.min(line.days, lost), 0);
    const suggestedAed = round2(Math.min(data.totalAed - creditedOf(data), net * (1 + (data.brandFeeRate ?? 0)) * (1 + (data.vatRate ?? 0))));
    const now = at.toISOString();
    const row: StoredRecord<RefundRequest> = {
      kind: "refund_request", id: `rf-${randomBytes(6).toString("hex")}`, organizationId: invoice.organizationId, status: "open", createdAt: now, updatedAt: now,
      data: {
        invoiceId: invoice.id, invoiceNumber: data.einvoice?.number ?? null, submissionId: data.submissionId, title: data.title, brandName: data.brandName,
        currency: data.currency ?? COUNTRIES[countryOr(data.country)].currency, from: data.from, to: data.to,
        reason: "not_shown", note: `The payment was confirmed only after the ad should have started. Days it couldn't play: ${lost}. Worth ${suggestedAed.toFixed(2)} with fee and VAT.`,
        suggestedAed, beforeStart: false, requestedBy: "ORKIVA", requestedAt: now,
      },
    };
    await records.put(row);
    return row;
  });
  if (made) await afterSave("late payment refund email", () => notifyRefundRequested(made.data.brandName, made.data.title, REASON_WORDS.not_shown, `${made.data.currency} ${(made.data.suggestedAed ?? 0).toLocaleString("en-US")}`));
  return made;
}

/** Brands see their own requests; the team sees every one. An open one carries what it is worth now. */
export async function listRefunds(session: SessionClaims): Promise<Array<StoredRecord<RefundRequest>>> {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Refunds are for brands and the ORKIVA team");
  const rows = await recordStore().list<RefundRequest>("refund_request", { organizationId: space === "brands" ? session.organizationId : undefined, limit: 500 });
  const at = new Date();
  return Promise.all(rows.map(async (row) => {
    if (row.status !== "open") return row;
    const invoice = await recordStore().get<Invoice>("invoice", row.data.invoiceId);
    return { ...row, data: { ...row.data, amountNowAed: invoice ? refundAmountNow(row, invoice.data, at) : null } };
  }));
}

/** How much to give back: the figure now unless the team says another, and never more than the unused days unless they say so on purpose. */
function amountToGive(input: Record<string, unknown>, figure: number | null, remaining: number, currency: string, note: string): { amount: number; overUnused: boolean } {
  const typed = !(input.amountAed === undefined || input.amountAed === null || input.amountAed === "");
  if (!typed && figure !== null && figure <= 0) throw new GovernanceError(409, "NOTHING_LEFT", "No whole days are left on this ad, so nothing is due back by itself. Refuse the request, or give an amount and say why.");
  const amount = typed ? round2(Number(input.amountAed)) : figure ?? NaN;
  if (!Number.isFinite(amount) || amount <= 0) throw new GovernanceError(422, "AMOUNT_INVALID", "Give the amount to give back, above zero");
  if (amount > remaining + 0.005) throw new GovernanceError(422, "AMOUNT_TOO_HIGH", `At most ${remaining.toFixed(2)} ${currency} is left to give back on this bill`);
  const overUnused = figure !== null && amount > figure + 0.005;
  if (overUnused && input.override !== true) throw new GovernanceError(422, "AMOUNT_OVER_UNUSED", `The unused days are worth ${figure!.toFixed(2)} ${currency} now. To give back more, confirm it and say why.`);
  if (overUnused && note.length < 5) throw new GovernanceError(422, "NOTE_REQUIRED", "Say why more than the unused days is given back");
  return { amount, overUnused };
}

export async function decideRefund(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (!canConfirmFinancial(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team's authorized finance or platform administrators may confirm money movement");
  const decision = input.decision === "approve" ? "approve" : input.decision === "refuse" ? "refuse" : null;
  if (!decision) throw new GovernanceError(422, "DECISION_INVALID", "Choose approve or refuse");
  const note = clean(input.note, 400).replace(/\s+/gu, " ");
  return withLock(`refund:${clean(id, 40)}`, async () => {
    const records = recordStore();
    const first = await records.get<RefundRequest>("refund_request", clean(id, 40));
    if (!first) throw new GovernanceError(404, "REFUND_NOT_FOUND", "That refund request was not found");
    if (first.status !== "open") throw new GovernanceError(409, "REFUND_DECIDED", `This request is already ${first.status}`);
    if (decision === "refuse") {
      if (note.length < 5) throw new GovernanceError(422, "NOTE_REQUIRED", "Say why, so the brand knows");
      const refused = await withLock(`invoice:${first.data.invoiceId}`, async () => {
        const found = (await records.get<RefundRequest>("refund_request", first.id))!;
        const invoice = await records.get<Invoice>("invoice", found.data.invoiceId);
        if (invoice && await creditNoteFor(invoice, found.id)) throw new GovernanceError(409, "REFUND_CREDITED", "A credit note is already out for this request, so it can't be refused. Approve it to finish.");
        const at = new Date().toISOString();
        const row = { ...found, status: "refused", updatedAt: at, data: { ...found.data, decision: { by: session.name, at, approved: false, note } } };
        await records.put(row);
        // The days that were stopped for this request stay with ORKIVA.
        if (invoice && Object.values(invoice.data.paused ?? {}).some((stop) => stop.refundRequestId === found.id))
          await records.put({ ...invoice, updatedAt: at, data: { ...invoice.data, paused: Object.fromEntries(Object.entries(invoice.data.paused ?? {}).map(([screenId, stop]) => [screenId, stop.refundRequestId === found.id ? { ...stop, kept: true } : stop])) } });
        return row;
      });
      await afterSave("refund refusal log", () => logAction(session, "refund.refused", refused.id, { note }));
      await afterSave("refund refusal email", () => notifyRefundRefused(refused.organizationId, refused.data.title, note));
      return refused;
    }
    // The figure, the credit note and the stopped screens are worked out and saved under the bill's own lock, in one
    // write to the bill. A decision sent again after a failure finds its credit note and only finishes the rest.
    const given = await withLock(`invoice:${first.data.invoiceId}`, async () => {
      const found = (await records.get<RefundRequest>("refund_request", first.id))!;
      const invoice = await records.get<Invoice>("invoice", found.data.invoiceId);
      if (!invoice || invoice.status !== "paid") throw new GovernanceError(409, "INVOICE_NOT_PAID", "The bill is no longer paid, so nothing can be credited");
      if (!invoice.data.einvoice) throw new GovernanceError(409, "EINVOICE_NOT_FOUND", "This bill was issued before e-invoices were switched on, so it can't take a credit note here");
      const before = await creditNoteFor(invoice, found.id);
      const at = before ? new Date(before.createdAt) : new Date();
      const estimate = cancelEstimate(invoice.data, at);
      const ask = before ? { amount: before.data.totalAed, overUnused: false } : amountToGive(input, refundAmountNow(found, invoice.data, at), estimate.remaining, found.data.currency, note);
      // The days the reviewer, or an ended permit, had stopped now count as given back.
      const paused: Record<string, PausedScreen> = Object.fromEntries(Object.entries(invoice.data.paused ?? {}).map(([screenId, row]) => [screenId, row.refundRequestId === found.id ? { ...row, refunded: true } : row]));
      if (found.data.reason === "cancel" && !estimate.finished) {
        // Stop the ad on every screen still playing; the unused days come out of the owners' earnings.
        const reasonText = note || "Cancelled by the brand with a refund";
        for (const line of estimate.lines) paused[line.screenId] = { at: at.toISOString(), by: session.name, auto: false, unusedDays: line.unusedDays, unusedAed: line.unusedAed, refundAed: line.refundAed, reason: reasonText, refunded: true, refundRequestId: found.id };
      }
      const { note: credit, fresh } = await writeCreditNote(session, invoice, {
        gross: ask.amount, refundRequestId: found.id, itemName: `Credit on "${invoice.data.title}"`.slice(0, 200),
        reason: `Refund: ${wordsFor(found.data).toLowerCase()}${note ? `. ${note}` : ""}`.slice(0, 300),
      }, { paused });
      const mine = Object.entries(paused).filter(([, row]) => row.refundRequestId === found.id);
      return { ...ask, credit, fresh, stopped: mine.map(([screenId]) => screenId), beforeStart: estimate.beforeStart || mine.some(([, row]) => Date.parse(row.at) < Date.parse(invoice.data.from)), submissionId: invoice.data.submissionId };
    });
    if (given.fresh) await creditNoteSaved(session, given.credit);
    if (first.data.reason === "cancel" && given.beforeStart) await cancelPaidBeforeStart(session, given.submissionId);
    else if (given.stopped.length) notifyScreens(given.stopped, { type: "manifest", at: new Date().toISOString() });
    const found = (await records.get<RefundRequest>("refund_request", first.id))!;
    const at = new Date().toISOString();
    const approved = {
      ...found, status: "approved", updatedAt: at,
      data: { ...found.data, decision: { by: session.name, at, approved: true, amountAed: given.amount, note, ...(given.overUnused ? { overUnused: true } : {}), creditNoteId: given.credit.id, creditNoteNumber: given.credit.data.einvoice?.number } },
    };
    await records.put(approved);
    await afterSave("refund approval log", () => logAction(session, "refund.approved", found.id, { amountAed: given.amount, overUnused: given.overUnused, creditNoteId: given.credit.id, stopped: given.stopped.length }));
    return approved;
  });
}
