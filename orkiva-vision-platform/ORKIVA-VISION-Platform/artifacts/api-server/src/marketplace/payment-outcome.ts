import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { afterSave } from "./after-save";
import { afterPayment, withState, type Invoice, type PaymentTry, type Payout } from "./commerce";
import { notifyPayout } from "./notify";
import { openLatePaymentRefund, openPulledRefund } from "./refunds";
import { recordStore, type StoredRecord, withLock } from "./records";
import { canConfirmFinancial } from "./spaces";
import type { Submission } from "./submissions";

/**
 * Settles a payment or payout whose outcome the provider never made clear (status "pending"). Someone in the finance
 * team looks it up with the payment company and records what happened, with a reason. Until then the bill can't be
 * paid again, cancelled or run out, and the payout can't be sent again or rejected.
 */
function readOutcome(session: SessionClaims, input: Record<string, unknown>) {
  if (!canConfirmFinancial(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team's authorized finance or platform administrators may confirm money movement");
  if (typeof input.moved !== "boolean") throw new GovernanceError(422, "OUTCOME_INVALID", "Say whether the money moved or not");
  const reason = clean(input.reason, 300);
  if (reason.length < 5) throw new GovernanceError(422, "REASON_REQUIRED", "Say how you checked what happened to the money");
  const reference = clean(input.reference, 80);
  if (input.moved && reference.length < 4) throw new GovernanceError(422, "REFERENCE_REQUIRED", "Give the payment company's reference");
  return { moved: input.moved, reason, reference };
}
const NOT_PENDING = () => new GovernanceError(409, "NOT_PENDING", "This payment is already settled");
const settled = (row: { data: { paymentTry?: PaymentTry } }, session: SessionClaims, answer: { moved: boolean; reason: string }, at: string): PaymentTry =>
  ({ ...(row.data.paymentTry ?? { at, by: "" }), outcome: { moved: answer.moved, reason: answer.reason, by: session.name, at } });

export async function settleInvoicePayment(session: SessionClaims, id: string, input: Record<string, unknown>) {
  const answer = readOutcome(session, input);
  const records = recordStore();
  const first = await records.get<Invoice>("invoice", clean(id, 40));
  if (!first) throw new GovernanceError(404, "INVOICE_NOT_FOUND", "That invoice was not found");
  const settle = async () => {
    const ad = first.data.submissionId ? await records.get<Submission>("submission", first.data.submissionId) : null;
    // The reviewer may have taken the ad off the screens while the money was being looked for.
    const ended = ad?.status === "cancelled";
    const at = new Date().toISOString();
    const bill = await withLock(`invoice:${first.id}`, async () => {
      const found = (await records.get<Invoice>("invoice", first.id))!;
      if (found.status !== "pending") throw NOT_PENDING();
      const data: Invoice = { ...found.data, paymentTry: settled(found, session, answer, at) };
      const next: StoredRecord<Invoice> = answer.moved
        ? { ...found, status: "paid", updatedAt: at, data: { ...data, payment: { provider: "Online payment", reference: answer.reference, live: true, at, by: found.data.paymentTry?.by || session.name } } }
        : { ...found, status: ended ? "void" : "due", updatedAt: at, data };
      await records.put(next);
      return next;
    });
    await afterSave("payment outcome log", () => logAction(session, "invoice.payment_settled", bill.id, { moved: answer.moved, reason: answer.reason, ...(answer.moved ? { reference: answer.reference } : {}) }));
    if (ad?.data.pulled) {
      const refund = answer.moved ? await openPulledRefund(session, bill.id, ad.data.pulled) : null;
      const pulled = { ...ad.data.pulled, bill: !answer.moved ? ("cancelled" as const) : refund ? ("refund_requested" as const) : ("nothing_left" as const), ...(refund ? { refundRequestId: refund.id } : {}) };
      await records.put({ ...ad, updatedAt: at, data: { ...ad.data, pulled } });
    }
    return { bill, ended };
  };
  const { bill, ended } = first.data.submissionId ? await withLock(`submission:${first.data.submissionId}`, settle) : await settle();
  if (bill.status === "paid" && !ended) {
    await afterPayment(bill);
    await afterSave("refund for the days a payment was unclear", () => openLatePaymentRefund(bill.id));
  }
  return withState((await records.get<Invoice>("invoice", bill.id)) ?? bill);
}

export async function settlePayout(session: SessionClaims, id: string, input: Record<string, unknown>) {
  const answer = readOutcome(session, input);
  const records = recordStore();
  return withLock(`payout:${clean(id, 40)}`, async () => {
    const found = await records.get<Payout>("payout", clean(id, 40));
    if (!found) throw new GovernanceError(404, "PAYOUT_NOT_FOUND", "That payout was not found");
    if (found.status !== "pending") throw NOT_PENDING();
    const at = new Date().toISOString();
    const data: Payout = { ...found.data, paymentTry: settled(found, session, answer, at) };
    // Not sent: it goes back to waiting, to be sent again or rejected.
    const next: StoredRecord<Payout> = answer.moved
      ? { ...found, status: "paid", updatedAt: at, data: { ...data, decision: { by: found.data.paymentTry?.by || session.name, at, note: "", provider: "Online payment", reference: answer.reference, live: true } } }
      : { ...found, status: "requested", updatedAt: at, data };
    await records.put(next);
    await afterSave("payout outcome log", () => logAction(session, "payout.payment_settled", found.id, { moved: answer.moved, reason: answer.reason, amountAed: found.data.amountAed }));
    if (answer.moved) await afterSave("payout email", () => notifyPayout(next));
    return next;
  });
}
