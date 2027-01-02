// The money findings of the 2027 audit, each as it was reproduced: ads the reviewer takes off, unpaid bills
// nobody could cancel, owners paid ahead of the run, refunds in the totals, past starts, due dates, bills
// without ORKIVA's tax details, and the bank details on both sides. All data here is synthetic.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { GovernanceError, manifestFor, pullApprovalAsReviewer, registerScreen, reviewPermit } from "../../governance/service";
import { emails } from "../../email/templates";
import { crmDashboard } from "../../crm/customers";
import { EARLIER_BILLS, runAdEndSweep } from "../ad-ends";
import { dayStart, localDate } from "../availability";
import {
  adminOverview, bankDetailsFor, decidePayout, invoiceOverdue, listBookings, listInvoices, markInvoicePaid, ownerEarnings, payInvoice, quoteFor, requestPayout, setListing, splitOf, type Booking, type Invoice,
} from "../commerce";
import { issueCreditNote, listCreditNotes } from "../credit-notes";
import { einvoiceQrSvg, einvoiceXml, verifyChain } from "../einvoice";
import { brandResults, governmentReport } from "../insights";
import { myPayoutAccount, payoutAccountFor, setMyPayoutAccount, validIban } from "../payout-account";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideRefund, listRefunds, requestRefund } from "../refunds";
import { bookableScreens, cancelSubmission, decideSubmission, repeatAd, submitAd, type Submission } from "../submissions";
import { daysPass, givePayoutAccount, justSignedIn, TEST_IBAN, TEST_IBAN_SA } from "./support/money";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
EARLIER_BILLS.issuedBefore = 0;

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({ name: "Reviewer One" });
const owner = session({ sub: "usr-publisher", name: "Owner", profile: "Administrator", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-smb", role: "Campaign Manager", portal: "advertiser", organizationId: "org-harbor", organizationName: "Harbor Coffee" });
const team = session({ sub: "usr-admin", name: "Admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const finance = session({ sub: "usr-finance", name: "Fin", role: "ORKIVA Finance Admin", portal: "finance", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const support = session({ sub: "usr-support", name: "Sue", role: "Support Agent", portal: "operations", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;
const startedAt = Date.now();
const DAY = 86_400_000;
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();
const code = (wanted: string) => (error: unknown) => error instanceof GovernanceError && error.code === wanted;

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listed(dailyAed = 1000, slots = 1, country = "AE") {
  const place = country === "SA" ? { latitude: 24.7136, longitude: 46.6753 } : {};
  const { screen } = await registerScreen(owner, { name: "Lift Lobby", area: country === "SA" ? "Riyadh Olaya" : "Dubai Marina", venue: "Mall", country, permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(country === "AE" ? regulator : { ...regulator, organizationId: "org-gov-gcam" }, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed, slots, country, ...place });
  return screen.id;
}
async function approvedAd(screens: string[], from = inDays(2), to = inDays(6), by = brand) {
  const sent = await submitAd(by, { title: "Launch", dataUrl: png, screens, validFrom: from, validTo: to });
  const done = await decideSubmission(regulator, sent.id, { decision: "approve" });
  return { id: done.id, tid: done.data.decision!.tid!, invoiceId: done.data.invoiceId! };
}
const ad = async (id: string) => (await recordStore().get<Submission>("submission", id))!;
const bill = async (id: string) => (await recordStore().get<Invoice>("invoice", id))!;

/** Runs as the live site would: no reference build, production. */
async function live<T>(work: () => Promise<T>, over: Record<string, string | undefined> = {}): Promise<T> {
  const set: Record<string, string | undefined> = { ORKIVA_REFERENCE_BUILD: "false", NODE_ENV: "production", ...over };
  const before = Object.fromEntries(Object.keys(set).map((key) => [key, process.env[key]]));
  const put = (values: Record<string, string | undefined>) => { for (const [key, value] of Object.entries(values)) if (value === undefined) delete process.env[key]; else process.env[key] = value; };
  put(set);
  try { return await work(); } finally { put(before); }
}

// ------------------------------------------------------------------ 1. the reviewer takes an ad off

test("an unpaid ad the reviewer takes off has its bill cancelled and its slot freed, and can't be paid", async () => {
  const lobby = await listed();
  const sent = await approvedAd([lobby]);
  await pullApprovalAsReviewer(regulator, sent.tid, "Shows an unlicensed offer");

  const after = await ad(sent.id);
  assert.equal(after.status, "cancelled");
  assert.equal(after.data.cancelled?.who, "reviewer");
  assert.deepEqual([after.data.pulled?.reason, after.data.pulled?.bill, after.data.pulled?.name], ["Shows an unlicensed offer", "cancelled", "Reviewer One"]);
  assert.equal((await bill(sent.invoiceId)).status, "void");
  await assert.rejects(payInvoice(brand, sent.invoiceId), code("AD_PULLED"));
  await assert.rejects(markInvoicePaid(finance, sent.invoiceId, { reference: "TT-1234" }), code("AD_PULLED"));
  assert.equal((await listRefunds(team)).length, 0, "nothing was paid, so there is nothing to refund");

  const [seen] = await listBookings(owner);
  assert.equal(seen!.status, "released");
  assert.equal(seen!.data.pulled?.reason, "Shows an unlicensed offer", "the owner sees why");
  const next = await submitAd(otherBrand, { title: "Next", dataUrl: png, screens: [lobby], validFrom: inDays(2), validTo: inDays(6) });
  assert.equal(next.status, "waiting", "the only slot is free again");
  await assert.rejects(repeatAd(brand, sent.id, { validFrom: inDays(20), validTo: inDays(21) }), code("REPEAT_PULLED"));
});

test("a bill can't be paid between the pull and its clean-up, and the hourly sweep finishes a pull that was cut short", async () => {
  const sent = await approvedAd([await listed()]);
  // Only the approval was pulled: the server stopped before the rest.
  await governanceStore().pullApproval(sent.tid, regulator.sub, new Date().toISOString(), "Shows an unlicensed offer");
  await assert.rejects(payInvoice(brand, sent.invoiceId), code("AD_PULLED"));
  await assert.rejects(markInvoicePaid(finance, sent.invoiceId, { reference: "TT-1234" }), code("AD_PULLED"));
  assert.equal((await runAdEndSweep()).pulled, 1);
  assert.equal((await ad(sent.id)).data.pulled?.reason, "Shows an unlicensed offer");
  assert.equal((await bill(sent.invoiceId)).status, "void");
  assert.equal((await runAdEndSweep()).pulled, 0, "once is enough");
});

test("a running paid ad the reviewer takes off opens a refund request for the days left, and refunds nothing by itself", async () => {
  const lobby = await listed(1000);
  const sent = await approvedAd([lobby], inDays(0.001), inDays(4));
  await payInvoice(brand, sent.invoiceId);
  // A day and a half in, with two whole days still to run.
  await daysPass(1.5);
  await pullApprovalAsReviewer(regulator, sent.tid, "Shows an unlicensed offer");

  const [request] = await listRefunds(brand);
  assert.deepEqual([request!.status, request!.data.reason, request!.data.note], ["open", "pulled", "Shows an unlicensed offer"]);
  assert.equal(request!.data.suggestedAed, 2205, "two days at 1,000 with the 5% fee and 5% VAT");
  assert.equal((await listCreditNotes(brand)).length, 0, "no money goes back without the team's decision");
  assert.equal((await bill(sent.invoiceId)).status, "paid");
  await assert.rejects(requestRefund(brand, sent.invoiceId, { reason: "cancel" }), /already with the ORKIVA team|no whole days left/);

  const [booking] = await recordStore().list<Booking>("booking");
  assert.equal(booking!.status, "confirmed", "the days it ran stay on record");
  assert.ok(Date.parse(booking!.data.to) <= Date.now(), "and the slot is free from now");
  assert.equal((await submitAd(otherBrand, { title: "Next", dataUrl: png, screens: [lobby], validFrom: inDays(0.01), validTo: inDays(2) })).status, "waiting");
  assert.equal((await ownerEarnings(owner)).totals.earnedAed, 1700, "the owner earns the two days it had, not the two it lost");

  // Those days can't be credited a second time from the paused-screens list.
  await assert.rejects(issueCreditNote(team, sent.invoiceId, { screenId: lobby }), code("REFUND_OPEN"));
  await decideRefund(team, request!.id, { decision: "approve" });
  await assert.rejects(issueCreditNote(team, sent.invoiceId, { screenId: lobby }), code("ALREADY_CREDITED"));
  const [note] = await listCreditNotes(brand);
  assert.equal(note!.data.totalAed, 2205);
  const screen = (await governanceStore().getScreen(lobby))!;
  assert.equal((await manifestFor(screen)).items.length, 0);
});

test("a paid ad taken off before it starts asks for all of it back, and a request the brand already made is used", async () => {
  const sent = await approvedAd([await listed()]);
  await payInvoice(brand, sent.invoiceId);
  await requestRefund(brand, sent.invoiceId, { reason: "other", note: "We booked the wrong week" });
  await pullApprovalAsReviewer(regulator, sent.tid, "Shows an unlicensed offer");
  const requests = await listRefunds(brand);
  assert.equal(requests.length, 1, "one open request per bill");
  assert.equal(requests[0]!.data.suggestedAed, (await bill(sent.invoiceId)).data.totalAed);
  assert.equal((await ownerEarnings(owner)).totals.earnedAed, 0);
  assert.equal((await recordStore().list<Booking>("booking"))[0]!.status, "released");
});

test("the emails about a pulled ad give the reason and say only what happened to the bill", () => {
  const unpaid = emails.adPulled("a@x.example", "Launch", "Unlicensed offer", "cancelled", "sub-1");
  assert.match(unpaid.text, /Unlicensed offer/);
  assert.match(unpaid.text, /nothing to pay/);
  const paid = emails.adPulled("a@x.example", "Launch", "Unlicensed offer", "refund_requested", "sub-1", { amount: 2205, currency: "AED" });
  assert.match(paid.text, /asked the ORKIVA team to refund.*AED 2,205/);
  assert.doesNotMatch(paid.text, /refunded/);
  assert.match(emails.bookingPulled("o@x.example", "Launch", ["Lift Lobby"], "Unlicensed offer").text, /Unlicensed offer/);
});

// ------------------------------------------------------------------ 2. approved, never paid

test("an approved, unpaid ad can be cancelled after its start by the brand or by ORKIVA's finance, and not by others", async () => {
  const lobby = await listed(1000, 3);
  const first = await approvedAd([lobby]);
  const second = await approvedAd([lobby]);
  await daysPass(3);
  await assert.rejects(cancelSubmission(otherBrand, first.id), code("SUBMISSION_NOT_FOUND"));
  await assert.rejects(cancelSubmission(support, first.id), code("ROLE_FORBIDDEN"));
  assert.equal((await cancelSubmission(brand, first.id)).data.cancelled?.who, "brand");
  assert.equal((await bill(first.invoiceId)).status, "void");
  assert.equal((await cancelSubmission(finance, second.id)).data.cancelled?.who, "team");
  assert.equal((await bill(second.invoiceId)).status, "void");
  const waiting = await submitAd(brand, { title: "Waiting", dataUrl: png, screens: [lobby], validFrom: inDays(2), validTo: inDays(3) });
  await assert.rejects(cancelSubmission(finance, waiting.id), code("STILL_IN_REVIEW"));
  const paid = await approvedAd([lobby]);
  await payInvoice(brand, paid.invoiceId);
  await assert.rejects(cancelSubmission(finance, paid.id), code("INVOICE_PAID"));
});

test("a bill still unpaid when the ad starts is cancelled by itself, once, and a paid one is left alone", async () => {
  const lobby = await listed(1000, 2);
  const unpaid = await approvedAd([lobby]);
  const paid = await approvedAd([lobby]);
  await payInvoice(brand, paid.invoiceId);
  assert.deepEqual(await runAdEndSweep(new Date(startedAt + 1.9 * DAY)), { unpaid: 0, pulled: 0 }, "before the start it can still be paid");
  assert.equal((await runAdEndSweep(new Date(startedAt + 2.1 * DAY))).unpaid, 1);
  assert.equal((await bill(unpaid.invoiceId)).status, "void");
  assert.deepEqual([(await ad(unpaid.id)).status, (await ad(unpaid.id)).data.cancelled?.who, (await ad(unpaid.id)).data.cancelled?.unpaid], ["cancelled", "system", true]);
  assert.deepEqual((await recordStore().list<Booking>("booking")).map((row) => row.status).sort(), ["confirmed", "released"]);
  assert.equal((await bill(paid.invoiceId)).status, "paid");
  assert.equal((await runAdEndSweep(new Date(startedAt + 8 * DAY))).unpaid, 0);
});

// ------------------------------------------------------------------ 3. owners are paid for days that ran

test("a refund never leaves the owner below zero: what was paid out ahead comes off what is on the way", async () => {
  const lobby = await listed(1000, 3);
  const sent = await approvedAd([lobby]);
  await payInvoice(brand, sent.invoiceId);
  // Before this rule the whole share could be paid out at once: 4 days at 850.
  await recordStore().put({ kind: "payout", id: "po-old", organizationId: owner.organizationId, status: "paid", createdAt: inDays(0), updatedAt: inDays(0),
    data: { ownerOrganizationId: owner.organizationId, ownerName: "Marina", amountAed: 3400, currency: "AED", requestedBy: "Owner", requestedAt: inDays(0) } });
  const ahead = (await ownerEarnings(owner)).totals;
  assert.deepEqual([ahead.availableAed, ahead.onTheWayAed, ahead.paidAheadAed], [0, 0, 0]);
  const asked = await requestRefund(brand, sent.invoiceId, { reason: "cancel" });
  await decideRefund(team, asked.id, { decision: "approve" });
  const after = (await ownerEarnings(owner)).totals;
  assert.deepEqual([after.earnedAed, after.availableAed, after.onTheWayAed, after.paidAheadAed], [0, 0, 0, 3400]);
  await assert.rejects(requestPayout(owner, {}), /nothing ready/);

  // The next booking pays it back first, from what is on the way.
  const next = await approvedAd([lobby], inDays(2), inDays(7));
  await payInvoice(brand, next.invoiceId);
  const later = (await ownerEarnings(owner)).totals;
  assert.deepEqual([later.earnedAed, later.availableAed, later.onTheWayAed, later.paidAheadAed], [4250, 0, 850, 0]);
});

// ------------------------------------------------------------------ 4. refunds in the totals

test("the government's share and the admin totals are after refunds", async () => {
  const lobby = await listed(1000, 3);
  const kept = await approvedAd([lobby]);
  const back = await approvedAd([lobby]);
  await payInvoice(brand, kept.invoiceId);
  await payInvoice(brand, back.invoiceId);
  const before = await adminOverview(team);
  const one = splitOf(await bill(kept.invoiceId));
  assert.equal(before.totals.governmentShareAed, Math.round(one.governmentAed * 200) / 100);
  const asked = await requestRefund(brand, back.invoiceId, { reason: "cancel" });
  await decideRefund(team, asked.id, { decision: "approve" });

  const admin = (await adminOverview(team)).totals;
  assert.equal(admin.paidAed, (await bill(kept.invoiceId)).data.totalAed);
  assert.equal(admin.refundedAed, (await bill(back.invoiceId)).data.totalAed);
  assert.deepEqual([admin.governmentShareAed, admin.feesAed, admin.orkivaNetAed], [one.governmentAed, one.platformFeesAed, one.orkivaNetAed]);
  const report = await governmentReport(team, { days: 7 });
  const uae = report.revenue.find((row) => row.country === "AE")!;
  assert.deepEqual([uae.bookingsPaid, uae.governmentAed, uae.screenTimeAed, uae.toOwnersAed, uae.vatAed], [1, one.governmentAed, one.screenTimeAed, one.ownersAed, one.vatAed]);
});

test("a part refund shrinks every total by its share, and ORKIVA covers what the owner keeps", async () => {
  const sent = await approvedAd([await listed(1000)]);
  await payInvoice(brand, sent.invoiceId);
  const full = splitOf(await bill(sent.invoiceId));
  await issueCreditNote(team, sent.invoiceId, { totalAed: (await bill(sent.invoiceId)).data.totalAed / 10, reason: "Goodwill" });
  const now = splitOf(await bill(sent.invoiceId));
  assert.equal(now.governmentAed, Math.round(full.governmentAed * 90) / 100);
  assert.equal(now.ownersAed, full.ownersAed, "a goodwill refund doesn't touch the owner");
  const net = (await bill(sent.invoiceId)).data.subtotalAed + (await bill(sent.invoiceId)).data.serviceFeeAed!;
  assert.ok(Math.abs(now.ownersAed + now.governmentAed + now.orkivaNetAed - net * 0.9) < 0.02, "the three parts add up to what the brand paid after the refund");
});

// ------------------------------------------------------------------ 5. who pulled it

test("only what the reviewer took off counts as pulled, not a brand's cancel or a refund", async () => {
  const lobby = await listed(1000, 4);
  const cancelled = await approvedAd([lobby]);
  await cancelSubmission(brand, cancelled.id);
  const refunded = await approvedAd([lobby]);
  await payInvoice(brand, refunded.invoiceId);
  await decideRefund(team, (await requestRefund(brand, refunded.invoiceId, { reason: "cancel" })).id, { decision: "approve" });
  const report = async () => (await governmentReport(regulator, { days: 7 })).totals.approvalsPulled;
  assert.equal(await report(), 0);
  assert.ok((await brandResults(brand, { days: 7 })).ads.every((row) => row.state === "cancelled" && row.pullReason === null));
  const pulled = await approvedAd([lobby]);
  await pullApprovalAsReviewer(regulator, pulled.tid, "Shows an unlicensed offer");
  assert.equal(await report(), 1);
  const results = await brandResults(brand, { days: 7 });
  assert.equal(results.ads.filter((row) => row.state === "pulled").length, 1);
  assert.ok(results.tips.some((tip) => /1 ad was taken off the screens by/.test(tip)));
});

// ------------------------------------------------------------------ 6. starts in the past

test("a start before today is refused, and one from earlier today starts and is priced from now", async () => {
  const lobby = await listed(1000, 5);
  const today = dayStart(localDate(Date.now(), "AE"), "AE");
  const send = (from: number | string, to: string) => submitAd(brand, { title: "Now", dataUrl: png, screens: [lobby], validFrom: typeof from === "string" ? from : new Date(from).toISOString(), validTo: to });
  await assert.rejects(send(today - 3 * 3_600_000, inDays(3)), code("START_PAST"));
  await assert.rejects(quoteFor(brand, { screens: [lobby], validFrom: inDays(-5), validTo: inDays(3) }), code("START_PAST"));
  assert.equal((await recordStore().list("booking")).length, 0, "nothing was booked");

  // Ten minutes on the form, even across midnight, is not an error.
  const late = await send(Date.now() - 10 * 60_000, inDays(3));
  assert.ok(Date.parse(late.data.validFrom) >= startedAt, "it starts now");
  assert.ok(Date.now() - Date.parse(late.data.validFrom) < 60_000);
  const quote = await quoteFor(brand, { screens: [lobby], validFrom: new Date(Math.max(today, Date.now() - 20 * 3_600_000)).toISOString(), validTo: new Date(Date.now() + 2 * DAY).toISOString() });
  assert.equal(quote.days, 2, "hours that have gone aren't billed as a day");
  assert.ok((await bookableScreens()).length);
});

// ------------------------------------------------------------------ 7. one rule for overdue

test("a bill is overdue by the date in its own country, the same on the bill and in the customer list", async () => {
  const sent = await approvedAd([await listed()]);
  const row = await bill(sent.invoiceId);
  const due = (country: string) => ({ status: "due", data: { ...row.data, country, dueOn: "2027-01-10" } });
  // 21:30 UTC on the 10th is already the 11th in Dubai (UTC+4) and Riyadh (UTC+3), not at 20:30 in Riyadh.
  assert.equal(invoiceOverdue(due("AE"), new Date("2027-01-10T19:30:00Z")), false);
  assert.equal(invoiceOverdue(due("AE"), new Date("2027-01-10T20:30:00Z")), true);
  assert.equal(invoiceOverdue(due("SA"), new Date("2027-01-10T20:30:00Z")), false);
  assert.equal(invoiceOverdue(due("SA"), new Date("2027-01-10T21:30:00Z")), true);
  await recordStore().put({ ...row, data: { ...row.data, dueOn: localDate(Date.now() - DAY, "AE") } });
  assert.equal((await listInvoices(brand))[0]!.overdue, true);
  const dashboard = await crmDashboard(team);
  assert.equal((dashboard as { totals: { overdue: number } }).totals.overdue, 1);
  assert.equal((await adminOverview(team)).totals.invoicesOverdue, 1);
});

// ------------------------------------------------------------------ 8. bills without ORKIVA's tax details

test("on the live site a bill without ORKIVA's VAT number is a plain bill: no made-up number, address or QR", async () => {
  const lobby = await listed(1000, 4);
  await live(async () => {
    const sent = await approvedAd([lobby]);
    const [row] = await listInvoices(brand);
    const stamp = row!.data.einvoice!;
    assert.equal(stamp.taxDocument, false);
    assert.match(stamp.number, /^AE-B-\d{4}-000001$/);
    assert.deepEqual([stamp.seller.vatNumber, stamp.seller.street, stamp.qr], ["", "", undefined]);
    assert.doesNotMatch(JSON.stringify(await recordStore().get("invoice", sent.invoiceId)), /100000000000003|Sheikh Zayed Road/, "not even in what is stored");
    assert.equal(row!.data.totalAed, 4410, "the amounts stay as they are");
    await assert.rejects(einvoiceXml(brand, sent.invoiceId), code("NOT_A_TAX_DOCUMENT"));
    const chain = await verifyChain(team, "AE");
    assert.deepEqual([chain.ok, chain.invoices, chain.bills], [true, 0, 1]);
  });
  // Once the number is set, tax invoices count from one in their own series.
  await live(async () => {
    const sent = await approvedAd([lobby]);
    const row = (await listInvoices(brand)).find((r) => r.id === sent.invoiceId)!;
    assert.match(row.data.einvoice!.number, /^AE-\d{4}-000001$/);
    assert.equal(row.data.einvoice!.taxDocument, undefined);
    assert.match((await einvoiceXml(brand, sent.invoiceId)).xml, /100234567890123/);
  }, { ORKIVA_VAT_NUMBER_AE: "100234567890123" });
  assert.equal((await verifyChain(team, "AE")).ok, true);
});

test("a bill made earlier with the sample seller also shows as a plain bill on the live site", async () => {
  const sent = await approvedAd([await listed()]);
  const row = await bill(sent.invoiceId);
  await recordStore().put({ ...row, data: { ...row.data, einvoice: { ...row.data.einvoice!, qr: "c2FtcGxl" } } });
  assert.equal((await listInvoices(brand))[0]!.data.einvoice!.sampleSeller, true, "the demo keeps its labelled sample");
  await live(async () => {
    const shown = (await listInvoices(brand))[0]!.data.einvoice!;
    assert.deepEqual([shown.taxDocument, shown.seller.vatNumber, shown.qr], [false, "", undefined]);
    await assert.rejects(einvoiceQrSvg(brand, sent.invoiceId), code("EINVOICE_NO_QR"));
  });
});

// ------------------------------------------------------------------ 9. bank details

test("an unpaid bill carries ORKIVA's bank details when they are set, and says so when they aren't", async () => {
  await approvedAd([await listed()]);
  const invoices = await listInvoices(brand);
  assert.deepEqual(bankDetailsFor(invoices), { AE: null });
  process.env["BANK_TRANSFER_DETAILS_AE"] = "Account name: Synthetic LLC\\nIBAN: AE00 TEST";
  try { assert.deepEqual(bankDetailsFor(invoices), { AE: ["Account name: Synthetic LLC", "IBAN: AE00 TEST"] }); } finally { delete process.env["BANK_TRANSFER_DETAILS_AE"]; }
  const set = emails.adApproved("a@x.example", "Launch", { number: "AE-2027-000001", totalAed: 100, bank: ["IBAN: AE00 TEST"] });
  assert.match(set.text, /AE-2027-000001 as the reference[\s\S]*IBAN: AE00 TEST/);
  assert.match(emails.adApproved("a@x.example", "Launch", { number: "AE-2027-000001", totalAed: 100, bank: null }).text, /We'll send you the bank details/);
  assert.doesNotMatch(emails.adApproved("a@x.example", "Launch", { number: "AE-2027-000001", totalAed: 100, bank: null, payOnline: true }).text, /bank/i);
});

test("an IBAN is checked by its length and check digits", () => {
  for (const good of [TEST_IBAN, TEST_IBAN_SA, "QA58DOHB00001234567890ABCDEFG"]) assert.equal(validIban(good), true, good);
  for (const bad of ["AE070331234567890123457", "AE0703312345678901234", "AE07", "", "SA070331234567890123456", "1234567890123456789012"]) assert.equal(validIban(bad), false, bad);
});

test("an owner's payout account is sealed, masked for the owner, full only for finance, and every look and change is logged", async () => {
  await assert.rejects(myPayoutAccount(brand), code("ROLE_FORBIDDEN"));
  assert.deepEqual(await myPayoutAccount(owner), { ready: true, account: null, canChange: true });
  await assert.rejects(setMyPayoutAccount(await justSignedIn(owner), { accountName: "Marina", bankName: "Synthetic Bank", iban: "AE070331234567890123457" }), code("IBAN_INVALID"));
  const saved = await setMyPayoutAccount(await justSignedIn(owner), { accountName: "Marina Media LLC", bankName: "Synthetic Bank", iban: "ae07 0331 2345 6789 0123 456" });
  assert.equal(saved.account?.iban, "AE •••• 3456");
  const stored = JSON.stringify(await recordStore().get("setting", `payout-account:${owner.organizationId}`));
  for (const secret of [TEST_IBAN, "Marina Media LLC", "Synthetic Bank"]) assert.ok(!stored.includes(secret), `${secret} is not readable in the store`);

  const sent = await approvedAd([await listed()]);
  await payInvoice(brand, sent.invoiceId);
  await daysPass(7);
  const payout = await requestPayout(owner, {});
  for (const who of [owner, brand, regulator, support]) await assert.rejects(payoutAccountFor(who, payout.id), code("ROLE_FORBIDDEN"));
  const full = await payoutAccountFor(finance, payout.id);
  assert.deepEqual([full.accountName, full.bankName, full.iban, full.changedSinceAsked], ["Marina Media LLC", "Synthetic Bank", TEST_IBAN, false]);
  // Changed after the payout was asked for: whoever sends the money is told.
  await new Promise((resolve) => setTimeout(resolve, 5));
  await givePayoutAccount(owner, TEST_IBAN_SA);
  assert.equal((await payoutAccountFor(finance, payout.id)).changedSinceAsked, true);
  assert.equal((await adminOverview(team)).payouts.some((row) => "accountChanged" in row && row.accountChanged), true);
  const log = (await governanceStore().listActions(100)).filter((row) => row.action.startsWith("payout-account."));
  assert.deepEqual(log.map((row) => row.action).sort(), ["payout-account.added", "payout-account.changed", "payout-account.viewed", "payout-account.viewed"]);
  assert.ok(!JSON.stringify(log).includes(TEST_IBAN));
  // And the money only goes out once they say that they checked the new account with the owner.
  await assert.rejects(decidePayout(finance, payout.id, { decision: "paid-by-transfer", reference: "FT-1234" }), code("PAYOUT_ACCOUNT_CHANGED"));
  await assert.rejects(decidePayout(finance, payout.id, { decision: "send" }), code("PAYOUT_ACCOUNT_CHANGED"));
  await decidePayout(finance, payout.id, { decision: "paid-by-transfer", reference: "FT-1234", accountChecked: true });
});

test("only the company's owner or administrators change the bank account, and only after confirming it's them", async () => {
  const colleague = { ...owner, role: "Publisher Administrator", profile: "Operator" as const };
  const account = { accountName: "Somebody Else", bankName: "Synthetic Bank", iban: TEST_IBAN_SA };
  await assert.rejects(setMyPayoutAccount(colleague, account), code("OWNER_ADMIN_ONLY"));
  assert.equal((await myPayoutAccount(colleague)).canChange, false);
  // An administrator whose sign-in is old, and who gives no password, is asked to sign in again.
  const old = { ...(await justSignedIn(owner)), authTime: Math.floor(Date.now() / 1000) - 3_600 };
  await assert.rejects(setMyPayoutAccount(old, account), code("SIGN_IN_AGAIN"));
});

test("with no sealing key on the live site nothing is stored, and payouts say they can't be set up yet", async () => {
  await live(async () => {
    assert.deepEqual(await myPayoutAccount(owner), { ready: false, account: null, canChange: true });
    await assert.rejects(givePayoutAccount(owner), code("PAYOUTS_NOT_READY"));
    assert.equal(await recordStore().get("setting", `payout-account:${owner.organizationId}`), null);
  }, { ORKIVA_TOTP_KEY: undefined });
});
