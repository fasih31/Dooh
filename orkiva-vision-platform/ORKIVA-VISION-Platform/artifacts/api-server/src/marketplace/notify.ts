import { emailOfIdentity, emailsForOrganization, membersWithRole } from "../auth/accounts";
import type { CompanyCheck } from "./company-checks";
import { countryOr } from "./countries";
import { regulatorCountries } from "./regulators";
import { approvalMode, approvalModeFor } from "./approval-authority";
import { queueEmails, type OutgoingEmail } from "../email/mailer";
import { emails } from "../email/templates";
import { logger } from "../lib/logger";
import { invoiceNumberOf } from "./invoice-number";
import type { BookingLine, Invoice, Payout } from "./commerce";
import { transferDetailsFor } from "./bank-details";
import type { StoredRecord } from "./records";
import type { Submission } from "./submissions";
import type { Ticket } from "./assistant";

/**
 * Emails sent when something in the marketplace changes. A failure here is
 * logged and never undoes or blocks the change itself.
 */
const BRAND_PORTALS = ["advertiser", "agency", "workspace-admin"] as const;
const OWNER_PORTALS = ["publisher", "workspace-admin"] as const;

/** Same rule as paymentReady in commerce.ts, which imports this file. */
const onlinePayment = () => process.env["ORKIVA_REFERENCE_BUILD"] === "true" || Boolean(process.env["PAYMENT_PROVIDER_URL"]?.trim() && process.env["PAYMENT_PROVIDER_API_KEY"]?.trim());

async function send(work: () => Promise<OutgoingEmail[]>) {
  try {
    // Read who reviews first, so every email below names the right reviewer.
    await approvalMode();
    await queueEmails(await work());
  } catch (error) {
    logger.error({ err: error, event: "email.notify_failed" }, "A notification email could not be prepared");
  }
}

async function brandRecipients(organizationId: string, submitterId?: string) {
  const submitter = submitterId ? await emailOfIdentity(submitterId) : null;
  return submitter ? [submitter] : emailsForOrganization(organizationId, [...BRAND_PORTALS]);
}

/**
 * Who hears that an ad or a permit waits for review in a country. With government review, only the
 * offices that review that country: a Saudi ad never reaches the UAE reviewer. With ORKIVA
 * Verification, the ORKIVA Super Admins, and never a government office.
 */
export async function reviewersFor(country: ReturnType<typeof countryOr>): Promise<string[]> {
  const to = new Set<string>();
  if ((await approvalModeFor(country)) === "orkiva") {
    for (const member of await membersWithRole(["Super Admin"]))
      if (member.organizationId.startsWith("org-orkiva")) to.add(member.email);
    return [...to];
  }
  for (const member of await membersWithRole(["Regulator"]))
    if ((await regulatorCountries(member.organizationId)).includes(country)) to.add(member.email);
  return [...to];
}

/** Only the people who review the ad's country hear about it. */
export function notifyAdWaiting(submission: StoredRecord<Submission>) {
  return send(async () => {
    const country = countryOr(submission.data.country);
    const to = await reviewersFor(country);
    return [...to].map((email) => emails.adWaiting(email, submission.data.title, submission.data.submittedBy.organization, submission.data.screens.length, country));
  });
}

export function notifyAdReceived(submission: StoredRecord<Submission>, lines: BookingLine[]) {
  return send(async () => (await brandRecipients(submission.organizationId, submission.data.submittedBy.id))
    .map((to) => emails.adReceived(to, submission.data.title, lines.map((line) => line.screenName), submission.data.validFrom, submission.data.validTo, submission.data.price?.totalAed ?? 0, submission.data.price?.currency)));
}

/** The owners whose screens the lines are on, with their own lines. */
function linesByOwner(lines: BookingLine[]) {
  const byOwner = new Map<string, BookingLine[]>();
  for (const line of lines) byOwner.set(line.ownerOrganizationId, [...(byOwner.get(line.ownerOrganizationId) ?? []), line]);
  return byOwner;
}

/** The reviewer took an approved ad off: the brand hears why and what happens to its bill, the owners that the slots are free again. */
export function notifyPulled(submission: StoredRecord<Submission>, lines: BookingLine[], refund: { amount: number; currency: string } | null) {
  return send(async () => {
    const pulled = submission.data.pulled!;
    const out: OutgoingEmail[] = (await brandRecipients(submission.organizationId, submission.data.submittedBy.id))
      .map((to) => emails.adPulled(to, submission.data.title, pulled.reason, pulled.bill, submission.id, refund ?? undefined));
    for (const [ownerId, ownerLines] of linesByOwner(lines))
      for (const to of await emailsForOrganization(ownerId, [...OWNER_PORTALS]))
        out.push(emails.bookingPulled(to, submission.data.title, ownerLines.map((line) => line.screenName), pulled.reason));
    return out;
  });
}

/** The bill wasn't paid in time: the ad never played, and the slots are free. */
export function notifyNotPaidInTime(submission: StoredRecord<Submission>, lines: BookingLine[]) {
  return send(async () => {
    const out: OutgoingEmail[] = (await brandRecipients(submission.organizationId, submission.data.submittedBy.id)).map((to) => emails.adNotPaid(to, submission.data.title));
    for (const [ownerId, ownerLines] of linesByOwner(lines))
      for (const to of await emailsForOrganization(ownerId, [...OWNER_PORTALS]))
        out.push(emails.bookingCancelled(to, submission.data.title, ownerLines.map((line) => line.screenName), submission.data.validFrom, submission.data.validTo, true));
    return out;
  });
}

/** Screens stopped during a paid ad, because of their permit or their owner: the brand hears which, and that the team checks the refund. */
export function notifyScreensStopped(invoice: StoredRecord<Invoice>, lines: BookingLine[], others: boolean) {
  return send(async () => (await emailsForOrganization(invoice.organizationId, [...BRAND_PORTALS]))
    .map((to) => emails.screensStopped(to, invoice.data.title, lines.map((line) => line.screenName), others)));
}

/** Everyone who runs the owner's account hears when its payout bank account changes, in case it wasn't them. */
export function notifyPayoutAccountChanged(organizationId: string, by: string, ending: string) {
  return send(async () => (await emailsForOrganization(organizationId, [...OWNER_PORTALS])).map((to) => emails.payoutAccountChanged(to, by, ending)));
}

/** The brand gets a confirmation; owners hear only if the booking had been confirmed on their screens. */
export function notifyCancelled(submission: StoredRecord<Submission>, lines: BookingLine[], wasApproved: boolean, voided: boolean) {
  return send(async () => {
    const out: OutgoingEmail[] = (await brandRecipients(submission.organizationId, submission.data.submittedBy.id))
      .map((to) => emails.adCancelled(to, submission.data.title, voided, submission.data.cancelled?.who === "team"));
    if (wasApproved) {
      for (const [ownerId, ownerLines] of linesByOwner(lines))
        for (const to of await emailsForOrganization(ownerId, [...OWNER_PORTALS]))
          out.push(emails.bookingCancelled(to, submission.data.title, ownerLines.map((line) => line.screenName), submission.data.validFrom, submission.data.validTo, voided));
    }
    return out;
  });
}

export function notifyDecision(submission: StoredRecord<Submission>, invoice: StoredRecord<Invoice> | null, lines: BookingLine[]) {
  return send(async () => {
    const out: OutgoingEmail[] = [];
    const brand = await brandRecipients(submission.organizationId, submission.data.submittedBy.id);
    if (submission.status === "approved") {
      out.push(...brand.map((to) => emails.adApproved(to, submission.data.title, invoice ? { number: invoiceNumberOf(invoice), totalAed: invoice.data.totalAed, currency: invoice.data.currency, bank: transferDetailsFor(countryOr(invoice.data.country)), payOnline: onlinePayment() } : undefined)));
      const feeRate = invoice?.data.feeRate ?? 0;
      for (const [ownerId, ownerLines] of linesByOwner(lines)) {
        const share = ownerLines.reduce((sum, line) => sum + line.amountAed * (1 - (line.ownerFeeRate ?? feeRate)), 0);
        for (const to of await emailsForOrganization(ownerId, [...OWNER_PORTALS]))
          out.push(emails.screenBooked(to, submission.data.title, ownerLines.map((line) => line.screenName), submission.data.validFrom, submission.data.validTo, share, invoice?.data.currency ?? submission.data.price?.currency));
      }
    } else if (submission.status === "refused") {
      out.push(...brand.map((to) => emails.adRefused(to, submission.data.title, submission.data.decision?.note ?? "")));
    } else if (submission.status === "changes") {
      out.push(...brand.map((to) => emails.adChangesAsked(to, submission.data.title, submission.data.changesAsked?.note ?? "", submission.id)));
    }
    return out;
  });
}

export function notifyPayment(invoice: StoredRecord<Invoice>) {
  return send(async () => {
    const payment = invoice.data.payment;
    if (!payment) return [];
    return (await emailsForOrganization(invoice.organizationId, [...BRAND_PORTALS]))
      .map((to) => emails.paymentReceipt(to, invoiceNumberOf(invoice), invoice.data.totalAed, payment.reference, payment.provider, invoice.data.currency));
  });
}

export function notifyCreditNote(organizationId: string, number: string, invoiceNumber: string, totalAed: number, reason: string, currency?: string) {
  return send(async () => (await emailsForOrganization(organizationId, [...BRAND_PORTALS]))
    .map((to) => emails.creditNoteIssued(to, number, invoiceNumber, totalAed, reason, currency)));
}

export function notifyPayout(payout: StoredRecord<Payout>) {
  return send(async () => (await emailsForOrganization(payout.data.ownerOrganizationId, [...OWNER_PORTALS]))
    .map((to) => emails.payoutDecided(to, payout.data.amountAed, payout.status === "paid", payout.data.decision?.note ?? "", payout.data.decision?.reference, payout.data.currency)));
}

/** Nobody reviewed the ad in time: the brand hears that the screens were released and nothing is charged. */
export function notifyReviewExpired(submission: StoredRecord<Submission>) {
  return send(async () => (await brandRecipients(submission.organizationId, submission.data.submittedBy.id))
    .map((to) => emails.adNotReviewed(to, submission.data.title)));
}

/** The person who asked: the email on their account now, or the one they had when they asked. Website guests are answered outside the app. */
async function requesterOf(ticket: StoredRecord<Ticket>): Promise<string | null> {
  if (ticket.data.guest) return null;
  return (await emailOfIdentity(ticket.data.createdBy.id).catch(() => null)) ?? ticket.data.createdBy.email ?? null;
}

/** The ORKIVA team's support address (ORKIVA_ADMIN_EMAIL), and whoever on the team has the ticket. */
async function supportTeamFor(ticket: StoredRecord<Ticket>): Promise<string[]> {
  const to = new Set<string>();
  const inbox = String(process.env["ORKIVA_ADMIN_EMAIL"] ?? "").trim().toLowerCase();
  if (inbox) to.add(inbox);
  if (ticket.data.assignee) {
    const assignee = await emailOfIdentity(ticket.data.assignee.id).catch(() => null);
    if (assignee) to.add(assignee.toLowerCase());
  }
  return [...to];
}

export function notifyTicketReply(ticket: StoredRecord<Ticket>, reply: string) {
  return send(async () => {
    const to = await requesterOf(ticket);
    return to ? [emails.ticketReply(to, ticket.data.subject, reply)] : [];
  });
}

/** The team hears about every new ticket. */
export function notifyTicketOpened(ticket: StoredRecord<Ticket>) {
  return send(async () => (await supportTeamFor(ticket)).map((to) => emails.ticketOpened(to, ticket.id, ticket.data.subject, ticket.data.organizationName, ticket.data.createdBy.name, ticket.data.messages[0]?.text ?? "", ticket.data.context, ticket.data.chat?.length ?? 0)));
}

/** The team hears when the person who asked writes again, or reopens a finished ticket. */
export function notifyTicketCustomerMessage(ticket: StoredRecord<Ticket>, text: string, reopened: boolean) {
  return send(async () => (await supportTeamFor(ticket)).map((to) => emails.ticketCustomerMessage(to, ticket.id, ticket.data.subject, ticket.data.organizationName, ticket.data.createdBy.name, text, reopened)));
}

/** The person who asked hears when the team moves their ticket along. A reply sends its own email. */
export function notifyTicketStatus(ticket: StoredRecord<Ticket>, status: string) {
  return send(async () => {
    if (status === "answered") return [];
    const to = await requesterOf(ticket);
    const email = to ? emails.ticketStatus(to, ticket.data.subject, status) : null;
    return email ? [email] : [];
  });
}

const TEAM_REVIEWERS = ["ORKIVA Platform Administrator", "Internal ORKIVA Admin", "ORKIVA Admin", "Super Admin", "ORKIVA Compliance Admin", "Compliance Reviewer"];

/** The ORKIVA team hears when a company sends its licence or registration. */
export function notifyCompanyCheckSent(check: StoredRecord<CompanyCheck>) {
  return send(async () => {
    const team = (await membersWithRole(TEAM_REVIEWERS)).filter((member) => member.organizationId.startsWith("org-orkiva")).map((member) => member.email);
    return [...new Set(team)].map((to) => emails.companyCheckSent(to, check.data.organizationName, check.data.kind, check.data.country));
  });
}

export function notifyCompanyCheckDecided(check: StoredRecord<CompanyCheck>) {
  return send(async () => (await emailsForOrganization(check.organizationId, check.data.kind === "brand" ? [...BRAND_PORTALS] : [...OWNER_PORTALS]))
    .map((to) => emails.companyCheckDecided(to, check.status === "verified", check.data.decision?.note ?? "", check.data.kind)));
}

/** The ORKIVA team hears when a brand asks for a refund. */
export function notifyRefundRequested(brand: string, title: string, reason: string, amount: string) {
  return send(async () => {
    const team = (await membersWithRole(TEAM_REVIEWERS)).filter((member) => member.organizationId.startsWith("org-orkiva")).map((member) => member.email);
    return [...new Set(team)].map((to) => emails.refundRequested(to, brand, title, reason, amount));
  });
}

/** The brand hears when its refund request is refused. An approval sends the credit note email instead. */
export function notifyRefundRefused(organizationId: string, title: string, note: string) {
  return send(async () => (await emailsForOrganization(organizationId, [...BRAND_PORTALS])).map((to) => emails.refundRefused(to, title, note)));
}
