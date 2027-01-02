import { randomBytes } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { afterSave } from "./after-save";
import type { Invoice } from "./commerce";
import { COUNTRIES, countryOr } from "./countries";
import { shownStamp, stampInvoice, type CreditFor, type EInvoiceStamp, type InvoiceForXml } from "./einvoice";
import { notifyCreditNote } from "./notify";
import { recordStore, type StoredRecord, withLock } from "./records";
import { canConfirmFinancial, spaceOf } from "./spaces";

/**
 * Credit notes: the tax document for money given back on a paid invoice.
 *
 * An issued invoice never changes. When the ORKIVA team gives money back, for
 * a screen the brand paused or for any other reason, it issues a credit note
 * that points to the invoice. Each credit note takes the next counter and hash
 * in the country's e-invoice chain, carries the same buyer details as the
 * invoice, and has its own XML (and, in Saudi Arabia, its own ZATCA QR).
 *
 * A credit for a paused screen matches the days already taken off the screen
 * owner's earnings (see pacing.ts). Any other credit comes out of ORKIVA's
 * side and doesn't change what owners earn.
 */

export type CreditNote = InvoiceForXml & {
  invoiceId: string;
  credit: CreditFor;
  /** Set when the credit is for a screen the brand paused. */
  screenId?: string;
  /** Set when the credit answers a refund request. One request gets one credit note, however often the decision is sent. */
  refundRequestId?: string;
  issuedBy: string;
  einvoice?: EInvoiceStamp;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

export const creditedOf = (invoice: Invoice) => round2((invoice.credits ?? []).reduce((sum, row) => sum + row.totalAed, 0));

/** The ORKIVA team issues a credit note on a paid invoice. */
export async function issueCreditNote(session: SessionClaims, invoiceIdInput: string, input: Record<string, unknown>) {
  if (!canConfirmFinancial(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team\x27s authorized finance or platform administrators may issue credit notes");
  const invoiceId = clean(invoiceIdInput, 40);
  const screenId = input.screenId ? clean(input.screenId, 40) : "";
  const note = await withLock(`invoice:${invoiceId}`, async () => {
    const records = recordStore();
    const invoice = await records.get<Invoice>("invoice", invoiceId);
    if (!invoice) throw new GovernanceError(404, "INVOICE_NOT_FOUND", "That invoice was not found");
    if (invoice.status !== "paid") throw new GovernanceError(409, "INVOICE_NOT_PAID", "A credit note is only for a paid invoice. Cancel an unpaid one instead.");
    if (!invoice.data.einvoice) throw new GovernanceError(409, "EINVOICE_NOT_FOUND", "This invoice was issued before e-invoices were switched on, so it can't take a credit note here");
    let gross: number;
    let reason = clean(input.reason, 300).replace(/\s+/gu, " ");
    let itemName: string;
    if (screenId) {
      const paused = invoice.data.paused?.[screenId];
      const line = invoice.data.lines.find((row) => row.screenId === screenId);
      if (!paused || !line) throw new GovernanceError(404, "SCREEN_NOT_PAUSED", "That screen wasn't paused on this invoice");
      if (paused.refundRequestId && !paused.kept && !paused.refunded) throw new GovernanceError(409, "REFUND_OPEN", "These days are already part of a refund request. Decide it under Refund requests.");
      if (paused.refunded || paused.kept || (invoice.data.credits ?? []).some((row) => row.screenId === screenId)) throw new GovernanceError(409, "ALREADY_CREDITED", "A credit note was already issued for that screen");
      gross = paused.refundAed;
      reason ||= `${line.screenName} paused on ${paused.at.slice(0, 10)}: ${paused.unusedDays} unused ${paused.unusedDays === 1 ? "day" : "days"}`;
      itemName = `Unused days on ${line.screenName}, ${line.area}`;
    } else {
      gross = round2(Number(input.totalAed));
      if (reason.length < 4) throw new GovernanceError(422, "REASON_REQUIRED", "Say why the money is given back. It goes on the credit note.");
      itemName = `Credit on "${invoice.data.title}"`.slice(0, 200);
    }
    return (await writeCreditNote(session, invoice, { gross, reason, itemName, ...(screenId ? { screenId } : {}) })).note;
  });
  await creditNoteSaved(session, note);
  return asShown(note);
}

type CreditAsk = { gross: number; reason: string; itemName: string; screenId?: string; refundRequestId?: string };

/** The credit note already issued for a refund request, also when the server stopped before it was written on the bill. */
export async function creditNoteFor(invoice: StoredRecord<Invoice>, refundRequestId: string): Promise<StoredRecord<CreditNote> | null> {
  return (await notesOn(invoice)).find((row) => row.data.refundRequestId === refundRequestId) ?? null;
}

const notesOn = async (invoice: StoredRecord<Invoice>) =>
  (await recordStore().list<CreditNote>("credit_note", { organizationId: invoice.organizationId, limit: "all" })).filter((row) => row.data.invoiceId === invoice.id);

/**
 * Saves one credit note and writes it on the bill, with any other change to the bill in the same write. Call it
 * inside the bill's own lock. A note saved by a try that stopped half way is put on the bill and, when it is the
 * one asked for now, handed back instead of a second one.
 */
export async function writeCreditNote(
  session: SessionClaims, invoice: StoredRecord<Invoice>, ask: CreditAsk, changes: Partial<Invoice> = {},
): Promise<{ note: StoredRecord<CreditNote>; fresh: boolean }> {
  const records = recordStore();
  const onBill = new Set((invoice.data.credits ?? []).map((row) => row.id));
  const all = await notesOn(invoice);
  const missing = all.filter((row) => !onBill.has(row.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const line = (row: StoredRecord<CreditNote>) => ({ id: row.id, number: row.data.einvoice?.number ?? row.id, totalAed: row.data.totalAed, at: row.createdAt, ...(row.data.screenId ? { screenId: row.data.screenId } : {}) });
  const save = async (added: Array<StoredRecord<CreditNote>>) => {
    const at = new Date().toISOString();
    await records.put({ ...invoice, updatedAt: at, data: { ...invoice.data, ...changes, credits: [...(invoice.data.credits ?? []), ...added.map(line)] } });
  };
  const same = ask.refundRequestId
    ? all.find((row) => row.data.refundRequestId === ask.refundRequestId)
    : missing.find((row) => !row.data.refundRequestId && row.data.totalAed === ask.gross && (row.data.screenId ?? "") === (ask.screenId ?? "") && row.data.credit.reason === ask.reason);
  if (same) {
    await save(missing);
    return { note: same, fresh: false };
  }
  const currency = invoice.data.currency ?? COUNTRIES[countryOr(invoice.data.country)].currency;
  const remaining = round2(invoice.data.totalAed - creditedOf(invoice.data) - missing.reduce((sum, row) => sum + row.data.totalAed, 0));
  if (!Number.isFinite(ask.gross) || ask.gross <= 0) throw new GovernanceError(422, "AMOUNT_INVALID", "Give an amount above zero");
  if (ask.gross > remaining + 0.005) throw new GovernanceError(422, "AMOUNT_TOO_HIGH", `At most ${remaining.toFixed(2)} ${currency} is left to credit on this invoice`);
  const vatRate = invoice.data.vatRate ?? COUNTRIES[countryOr(invoice.data.country)].vatRate;
  const net = round2(ask.gross / (1 + vatRate));
  const issued = new Date();
  const record: StoredRecord<CreditNote> = {
    kind: "credit_note", id: `cn-${issued.getUTCFullYear()}-${randomBytes(8).toString("hex")}`, organizationId: invoice.organizationId, status: "issued",
    createdAt: issued.toISOString(), updatedAt: issued.toISOString(),
    data: {
      invoiceId: invoice.id, title: invoice.data.title, brandName: invoice.data.brandName,
      // The same buyer details as the invoice it corrects.
      ...(invoice.data.buyerVatNumber ? { buyerVatNumber: invoice.data.buyerVatNumber } : {}),
      ...(invoice.data.buyerLegalName ? { buyerLegalName: invoice.data.buyerLegalName } : {}),
      ...(invoice.data.buyerAddress ? { buyerAddress: invoice.data.buyerAddress } : {}),
      credit: { invoiceNumber: invoice.data.einvoice!.number, invoiceIssuedAt: invoice.data.issuedAt, reason: ask.reason, itemName: ask.itemName },
      ...(ask.screenId ? { screenId: ask.screenId } : {}),
      ...(ask.refundRequestId ? { refundRequestId: ask.refundRequestId } : {}),
      from: invoice.data.from, to: invoice.data.to, lines: [],
      subtotalAed: net, vatAed: round2(ask.gross - net), totalAed: ask.gross,
      country: countryOr(invoice.data.country), currency, vatRate,
      issuedAt: issued.toISOString(), dueOn: issued.toISOString().slice(0, 10), issuedBy: session.name,
    },
  };
  record.data.einvoice = await stampInvoice(record);
  if (!(await records.create(record))) throw new GovernanceError(409, "CREDIT_NOTE_CLASH", "Something went wrong saving the credit note. Nothing was changed; try again.");
  await save([...missing, record]);
  return { note: record, fresh: true };
}

/** The log line and the email for a saved credit note. */
export async function creditNoteSaved(session: SessionClaims, note: StoredRecord<CreditNote>) {
  await afterSave("credit note log", () => logAction(session, "credit-note.issued", note.id, { invoiceId: note.data.invoiceId, number: note.data.einvoice?.number, totalAed: note.data.totalAed, screenId: note.data.screenId, refundRequestId: note.data.refundRequestId }));
  await afterSave("credit note email", () => notifyCreditNote(note.organizationId, note.data.einvoice!.number, note.data.credit.invoiceNumber, note.data.totalAed, note.data.credit.reason, note.data.currency));
}

/** As people may see it: see shownStamp in einvoice.ts. */
const asShown = (note: StoredRecord<CreditNote>): StoredRecord<CreditNote> => ({ ...note, data: { ...note.data, einvoice: shownStamp(note.data.einvoice) } });

/** Brands see their own credit notes; the ORKIVA team sees all of them. */
export async function listCreditNotes(session: SessionClaims) {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Credit notes are for brands and the ORKIVA team");
  return (await recordStore().list<CreditNote>("credit_note", { organizationId: space === "brands" ? session.organizationId : undefined, limit: 500 })).map(asShown);
}
