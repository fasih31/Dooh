import { emailOfIdentity, emailsForOrganization, emailsForRole } from "../auth/accounts";
import { queueEmails, type OutgoingEmail } from "../email/mailer";
import { emails } from "../email/templates";
import { logger } from "../lib/logger";
import type { BookingLine, Invoice, Payout } from "./commerce";
import type { StoredRecord } from "./records";
import type { Submission } from "./submissions";
import type { Ticket } from "./assistant";

/**
 * Emails sent when something in the marketplace changes. A failure here is
 * logged and never undoes or blocks the change itself.
 */
const BRAND_PORTALS = ["advertiser", "agency", "workspace-admin"] as const;
const OWNER_PORTALS = ["publisher", "workspace-admin"] as const;

async function send(work: () => Promise<OutgoingEmail[]>) {
  try {
    await queueEmails(await work());
  } catch (error) {
    logger.error({ err: error, event: "email.notify_failed" }, "A notification email could not be prepared");
  }
}

async function brandRecipients(organizationId: string, submitterId?: string) {
  const submitter = submitterId ? await emailOfIdentity(submitterId) : null;
  return submitter ? [submitter] : emailsForOrganization(organizationId, [...BRAND_PORTALS]);
}

export function notifyAdWaiting(submission: StoredRecord<Submission>) {
  return send(async () => (await emailsForRole(["Regulator"]))
    .map((to) => emails.adWaiting(to, submission.data.title, submission.data.submittedBy.organization, submission.data.screens.length)));
}

export function notifyDecision(submission: StoredRecord<Submission>, invoice: StoredRecord<Invoice> | null, lines: BookingLine[]) {
  return send(async () => {
    const out: OutgoingEmail[] = [];
    const brand = await brandRecipients(submission.organizationId, submission.data.submittedBy.id);
    if (submission.status === "approved") {
      out.push(...brand.map((to) => emails.adApproved(to, submission.data.title, invoice ? { id: invoice.id, totalAed: invoice.data.totalAed } : undefined)));
      const feeRate = invoice?.data.feeRate ?? 0;
      const byOwner = new Map<string, BookingLine[]>();
      for (const line of lines) byOwner.set(line.ownerOrganizationId, [...(byOwner.get(line.ownerOrganizationId) ?? []), line]);
      for (const [ownerId, ownerLines] of byOwner) {
        const share = ownerLines.reduce((sum, line) => sum + line.amountAed * (1 - feeRate), 0);
        for (const to of await emailsForOrganization(ownerId, [...OWNER_PORTALS]))
          out.push(emails.screenBooked(to, submission.data.title, ownerLines.map((line) => line.screenName), submission.data.validFrom, submission.data.validTo, share));
      }
    } else if (submission.status === "refused") {
      out.push(...brand.map((to) => emails.adRefused(to, submission.data.title, submission.data.decision?.note ?? "")));
    }
    return out;
  });
}

export function notifyPayment(invoice: StoredRecord<Invoice>) {
  return send(async () => {
    const payment = invoice.data.payment;
    if (!payment) return [];
    return (await emailsForOrganization(invoice.organizationId, [...BRAND_PORTALS]))
      .map((to) => emails.paymentReceipt(to, invoice.id, invoice.data.totalAed, payment.reference, payment.provider));
  });
}

export function notifyPayout(payout: StoredRecord<Payout>) {
  return send(async () => (await emailsForOrganization(payout.data.ownerOrganizationId, [...OWNER_PORTALS]))
    .map((to) => emails.payoutDecided(to, payout.data.amountAed, payout.status === "paid", payout.data.decision?.note ?? "", payout.data.decision?.reference)));
}

export function notifyTicketReply(ticket: StoredRecord<Ticket>, reply: string) {
  return send(async () => {
    const to = await emailOfIdentity(ticket.data.createdBy.id);
    return to ? [emails.ticketReply(to, ticket.data.subject, reply)] : [];
  });
}
