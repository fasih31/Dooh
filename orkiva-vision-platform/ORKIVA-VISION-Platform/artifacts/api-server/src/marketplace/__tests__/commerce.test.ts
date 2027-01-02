import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { GovernanceError, manifestFor, registerScreen, reviewPermit } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { commissionFor, governmentRateFor, removeCommissionDeal, setCommission, setCommissionDeal } from "../commission";
import { estimateViews, recordAudienceCount, viewsFromPlays } from "../audience";
import { cancelSubmission, decideSubmission, listSubmissions, submitAd, bookableScreens } from "../submissions";
import { listRegulators, recordRegulator, setRegulatorCountries } from "../regulators";
import { partnerInventory } from "../partners";
import { governanceStore } from "../../governance/store";
import { localDate } from "../availability";
import { acceptPermit } from "./support/permits";
import { daysPass, givePayoutAccount } from "./support/money";
import { einvoiceXml, readZatcaQr } from "../einvoice";
import {
  adminOverview, decidePayout, listBookings, listInvoices, listListings, marketMap, markInvoicePaid, ownerEarnings, payInvoice, placeFor, quoteFor,
  requestPayout, setListing, getListing, splitOf,
} from "../commerce";

process.env["ORKIVA_AI_DISABLED"] = "true";
// The reference ledger stands in for the payment provider in tests.
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-publisher", name: "Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const otherOwner = session({ sub: "usr-other", role: "Publisher Operations User", portal: "publisher", organizationId: "org-desert", organizationName: "Desert Screens" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-smb", role: "Campaign Manager", portal: "advertiser", organizationId: "org-harbor", organizationName: "Harbor Coffee" });
const team = session({ sub: "usr-admin", name: "Admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;
// One starting time for the whole file, so two dates N days apart are exactly N days apart.
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function screen(by = owner, area = "Dubai Marina", country = "AE") {
  const { screen: s } = await registerScreen(by, { name: `Screen ${area}`, area, venue: "Mall", country, permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await acceptPermit(s.id);
  return s;
}

test("only the screen's owner (or the team) can list it, with a sane price", async () => {
  const s = await screen();
  assert.equal((await bookableScreens()).length, 0, "unlisted screens can't be booked");
  await assert.rejects(setListing(otherOwner, s.id, { dailyAed: 400 }), /not one of yours/);
  await assert.rejects(setListing(brand, s.id, { dailyAed: 400 }), GovernanceError);
  await assert.rejects(setListing(owner, s.id, { dailyAed: 2 }), /between/);
  await assert.rejects(setListing(owner, s.id, { dailyAed: 400, latitude: 40, longitude: 10 }), /outside the UAE/);
  const listed = await setListing(owner, s.id, { dailyAed: 400, slots: 2, latitude: 25.08, longitude: 55.14 });
  assert.equal(listed.status, "active");
  assert.equal((await bookableScreens())[0]!.dailyAed, 400);
  assert.equal((await listListings(owner)).length, 1);
  assert.equal((await listListings(otherOwner)).length, 0);
  await setListing(team, s.id, { paused: true, pausedNote: "Maintenance" });
  assert.equal((await bookableScreens()).length, 0, "paused screens can't be booked");
});

test("a booking is priced per day, holds a slot, and a full screen can't be double booked", async () => {
  const s = await screen();
  await setListing(owner, s.id, { dailyAed: 300, slots: 1 });
  const quote = await quoteFor(brand, { screens: [s.id], validFrom: inDays(1), validTo: inDays(11) });
  assert.equal(quote.days, 10);
  assert.equal(quote.subtotalAed, 3000);
  assert.equal(quote.serviceFeeAed, 150, "the standard 5% brand fee");
  assert.equal(quote.vatAed, 157.5, "VAT is on the screen time and the fee");
  assert.equal(quote.totalAed, 3307.5);
  const half = await quoteFor(brand, { screens: [s.id], validFrom: inDays(1), validTo: inDays(11), dailyHours: { start: "08:00", end: "20:00" } });
  assert.equal(half.subtotalAed, 1500, "12 hours a day costs half");
  const first = await submitAd(brand, { title: "Sale", dataUrl: png, screens: [s.id], validFrom: inDays(1), validTo: inDays(11) });
  assert.equal(first.data.price?.totalAed, 3307.5);
  await assert.rejects(submitAd(otherBrand, { title: "Clash", dataUrl: png, screens: [s.id], validFrom: inDays(5), validTo: inDays(8) }), /fully booked/);
  // Dates that don't overlap are fine.
  await submitAd(otherBrand, { title: "Later", dataUrl: png, screens: [s.id], validFrom: inDays(12), validTo: inDays(14) });
  // A refusal frees the slot.
  await decideSubmission(regulator, first.id, { decision: "refuse", note: "Needs a licence number" });
  await submitAd(otherBrand, { title: "Now free", dataUrl: png, screens: [s.id], validFrom: inDays(5), validTo: inDays(8) });
  const owned = await listBookings(owner);
  assert.ok(owned.every((row) => row.data.lines.every((line) => line.ownerOrganizationId === "org-marina")));
  assert.equal((await listBookings(brand)).length, 1);
});

test("an approved ad reaches the screen only after its invoice is paid", async () => {
  const a = await screen();
  await setListing(owner, a.id, { dailyAed: 1000 });
  const sent = await submitAd(brand, { title: "Pay first", dataUrl: png, screens: [a.id], validFrom: inDays(0.01), validTo: inDays(3) });
  const approved = await decideSubmission(regulator, sent.id, { decision: "approve" });
  const device = (await governanceStore().getScreen(a.id))!;
  assert.equal((await manifestFor(device)).items.length, 0, "approved but unpaid: the screen doesn't get it");
  assert.deepEqual((await manifestFor(device)).waiting, { unpaid: 1, paused: 0 }, "the player can say what it waits for");
  const [invoice] = await listInvoices(brand);
  assert.equal(invoice!.data.dueOn <= localDate(Date.parse(approved.data.validFrom), "AE"), true, "due by the start date, in the screen's country");
  await payInvoice(brand, invoice!.id);
  const after = await manifestFor(device);
  assert.equal(after.items.length, 1, "paid: the screen plays it");
  assert.deepEqual(after.waiting, { unpaid: 0, paused: 0 });
  assert.equal(after.items[0]!.title, "Pay first");
});

test("approval issues an invoice, the brand pays it, and the owner earns it less the fee", async () => {
  const a = await screen();
  const b = await screen(otherOwner, "Deira");
  await setListing(owner, a.id, { dailyAed: 1000 });
  await setListing(otherOwner, b.id, { dailyAed: 500 });
  const sent = await submitAd(brand, { title: "Launch", dataUrl: png, screens: [a.id, b.id], validFrom: inDays(2), validTo: inDays(4) });
  const approved = await decideSubmission(regulator, sent.id, { decision: "approve" });
  assert.ok(approved.data.invoiceId);
  const [invoice] = await listInvoices(brand);
  assert.equal(invoice!.status, "due");
  assert.equal(invoice!.data.serviceFeeAed, 150);
  assert.equal(invoice!.data.totalAed, 3307.5);
  assert.equal((await listInvoices(otherBrand)).length, 0);
  await assert.rejects(payInvoice(otherBrand, invoice!.id), /not found/);
  await assert.rejects(listInvoices(owner), GovernanceError);
  assert.equal((await ownerEarnings(owner)).totals.earnedAed, 0, "nothing is earned before payment");
  const paid = await payInvoice(brand, invoice!.id);
  assert.equal(paid.status, "paid");
  assert.equal(paid.data.payment?.live, false);
  await assert.rejects(payInvoice(brand, invoice!.id), /already paid/);

  const mine = await ownerEarnings(owner);
  assert.equal(mine.totals.grossAed, 2000);
  assert.equal(mine.totals.feeAed, 300);
  assert.equal(mine.totals.earnedAed, 1700);
  assert.deepEqual([mine.totals.availableAed, mine.totals.onTheWayAed], [0, 1700], "paid by the brand, but nothing has run yet");
  await assert.rejects(requestPayout(owner, {}), /nothing ready to pay out/);
  await daysPass(3);
  const halfway = (await ownerEarnings(owner)).totals;
  assert.deepEqual([halfway.availableAed, halfway.onTheWayAed], [850, 850], "one of the two booked days has run");
  await assert.rejects(requestPayout(owner, { amountAed: 1000 }), /up to/, "only the day that ran");
  await daysPass(2);
  assert.equal((await ownerEarnings(owner)).totals.availableAed, 1700);
  assert.equal((await ownerEarnings(otherOwner)).totals.availableAed, 850);

  await assert.rejects(requestPayout(owner, {}), (e: unknown) => e instanceof GovernanceError && e.code === "PAYOUT_ACCOUNT_REQUIRED");
  await givePayoutAccount(owner);
  await assert.rejects(requestPayout(owner, { amountAed: 5000 }), /up to/);
  const payout = await requestPayout(owner, {});
  assert.equal(payout.data.amountAed, 1700);
  assert.equal((await ownerEarnings(owner)).totals.availableAed, 0, "a requested payout can't be asked for twice");
  await assert.rejects(decidePayout(owner, payout.id, { decision: "send" }), GovernanceError);
  await assert.rejects(decidePayout(team, payout.id, { decision: "reject", note: "" }), /why/);
  const sent2 = await decidePayout(team, payout.id, { decision: "send" });
  assert.equal(sent2.status, "paid");
  assert.equal((await ownerEarnings(owner)).totals.paidOutAed, 1700);

  const admin = await adminOverview(team);
  assert.equal(admin.totals.paidAed, 3307.5);
  assert.equal(admin.totals.ownerFeesAed, 450);
  assert.equal(admin.totals.brandFeesAed, 150);
  assert.equal(admin.totals.feesAed, 600, "ORKIVA earns from both sides");
  assert.equal(admin.totals.bookingsConfirmed, 1);
  await assert.rejects(adminOverview(brand), GovernanceError);
});

test("the team can record a bank transfer, and a rejected payout returns to the balance", async () => {
  const a = await screen();
  await setListing(owner, a.id, { dailyAed: 100 });
  const sent = await submitAd(brand, { title: "Transfer", dataUrl: png, screens: [a.id], validFrom: inDays(1), validTo: inDays(2) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const [invoice] = await listInvoices(team);
  await assert.rejects(markInvoicePaid(brand, invoice!.id, { reference: "TT-1234" }), GovernanceError);
  await assert.rejects(markInvoicePaid(team, invoice!.id, { reference: "x" }), /reference/);
  assert.equal((await markInvoicePaid(team, invoice!.id, { reference: "TT-1234" })).status, "paid");
  await daysPass(3);
  await givePayoutAccount(owner);
  const payout = await requestPayout(owner, {});
  await decidePayout(team, payout.id, { decision: "reject", note: "Bank details missing" });
  assert.equal((await ownerEarnings(owner)).totals.availableAed, 85);
});

test("the map shows brands only what they can book, and places unpinned screens in their area", async () => {
  const listed = await screen();
  const unlisted = await screen(owner, "Deira");
  await setListing(owner, listed.id, { dailyAed: 250 });
  const forBrand = await marketMap(brand);
  assert.deepEqual(forBrand.screens.map((s) => s.id), [listed.id]);
  const forOwner = await marketMap(owner);
  assert.equal(forOwner.screens.length, 2);
  const place = forOwner.screens.find((s) => s.id === unlisted.id)!;
  assert.equal(place.pinned, false);
  assert.ok(Math.abs(place.latitude - 25.2711) < 0.01 && Math.abs(place.longitude - 55.3075) < 0.01);
  assert.equal(placeFor({ id: "x", area: "Nowhere" }, { latitude: 24.5, longitude: 54.4 }).pinned, true);
});

test("with no payment provider set up, paying and sending payouts say so and change nothing", async () => {
  const a = await screen();
  await setListing(owner, a.id, { dailyAed: 100 });
  const sent = await submitAd(brand, { title: "No provider", dataUrl: png, screens: [a.id], validFrom: inDays(1), validTo: inDays(2) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const [invoice] = await listInvoices(brand);
  const saved = { ref: process.env["ORKIVA_REFERENCE_BUILD"], url: process.env["PAYMENT_PROVIDER_URL"] };
  process.env["ORKIVA_REFERENCE_BUILD"] = "false";
  delete process.env["PAYMENT_PROVIDER_URL"];
  try {
    await assert.rejects(payInvoice(brand, invoice!.id), (error: unknown) => error instanceof GovernanceError && error.status === 503 && /switched on/.test(error.message));
    assert.equal((await listInvoices(brand))[0]!.status, "due");
    await markInvoicePaid(team, invoice!.id, { reference: "FT-55501" });
    await daysPass(3);
    await givePayoutAccount(owner);
    const payout = await requestPayout(owner, {});
    await assert.rejects(decidePayout(team, payout.id, { decision: "send" }), (error: unknown) => error instanceof GovernanceError && error.status === 503);
    assert.equal((await ownerEarnings(owner)).payouts[0]!.status, "requested");
  } finally {
    process.env["ORKIVA_REFERENCE_BUILD"] = saved.ref;
    if (saved.url) process.env["PAYMENT_PROVIDER_URL"] = saved.url;
  }
});

test("two brands asking for the last slot at once: one gets it", async () => {
  const s = await screen();
  await setListing(owner, s.id, { dailyAed: 200, slots: 1 });
  const results = await Promise.allSettled([
    submitAd(brand, { title: "First", dataUrl: png, screens: [s.id], validFrom: inDays(5), validTo: inDays(6) }),
    submitAd(otherBrand, { title: "Second", dataUrl: png, screens: [s.id], validFrom: inDays(5), validTo: inDays(6) }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.equal((rejected.reason as GovernanceError).code, "SCREEN_FULL");
});

test("a double press on Pay charges once", async () => {
  const s = await screen();
  await setListing(owner, s.id, { dailyAed: 100 });
  const sent = await submitAd(brand, { title: "Double press", dataUrl: png, screens: [s.id], validFrom: inDays(1), validTo: inDays(2) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const [invoice] = await listInvoices(brand);
  const results = await Promise.allSettled([payInvoice(brand, invoice!.id), payInvoice(brand, invoice!.id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
});

test("an owner lists where the screen is and what it is, and bookings must fall in its hours", async () => {
  const s = await screen();
  await assert.rejects(setListing(owner, s.id, { dailyAed: 300, resolution: "big" }), /1920x1080/);
  await assert.rejects(setListing(owner, s.id, { dailyAed: 300, widthM: 500 }), /metres/);
  await assert.rejects(setListing(owner, s.id, { dailyAed: 300, openFrom: "08:00" }), /hours the screen is on/);
  await assert.rejects(setListing(owner, s.id, { dailyAed: 300, spotSeconds: 7 }), /seconds/);
  await setListing(owner, s.id, { dailyAed: 300, building: "Marina Mall", street: "Sheikh Zayed Road", widthM: 6, heightM: 3, resolution: "1920 × 1080", openFrom: "08:00", openTo: "23:00", spotSeconds: 15 });
  const listed = (await bookableScreens())[0]!;
  assert.deepEqual(listed.details, { building: "Marina Mall", street: "Sheikh Zayed Road", widthM: 6, heightM: 3, resolution: "1920x1080", orientation: "landscape", openHours: { start: "08:00", end: "23:00" }, spotSeconds: 15, nearby: [], format: "digital" });
  // A price-only save keeps the details.
  await setListing(owner, s.id, { dailyAed: 350 });
  assert.equal((await bookableScreens())[0]!.details.building, "Marina Mall");
  await assert.rejects(quoteFor(brand, { screens: [s.id], validFrom: inDays(1), validTo: inDays(3), dailyHours: { start: "22:00", end: "02:00" } }), /on from 08:00 to 23:00/);
  const fits = await quoteFor(brand, { screens: [s.id], validFrom: inDays(1), validTo: inDays(3), dailyHours: { start: "18:00", end: "23:00" } });
  assert.equal(fits.lines.length, 1);
  assert.ok((await marketMap(brand)).screens[0]!.details.street === "Sheikh Zayed Road");
});

test("a brand can cancel its ad before it starts unless it's paid, and the slots come back", async () => {
  const s = await screen();
  await setListing(owner, s.id, { dailyAed: 200, slots: 1 });
  // Waiting: cancelling releases the hold.
  const waiting = await submitAd(brand, { title: "Early", dataUrl: png, screens: [s.id], validFrom: inDays(2), validTo: inDays(4) });
  await assert.rejects(cancelSubmission(otherBrand, waiting.id), /not found/);
  await assert.rejects(cancelSubmission(owner, waiting.id), GovernanceError);
  assert.equal((await cancelSubmission(brand, waiting.id)).status, "cancelled");
  await assert.rejects(cancelSubmission(brand, waiting.id), /already cancelled/);
  // Approved but unpaid: the approval is pulled, the invoice cancelled, the slot freed.
  const approved = await submitAd(brand, { title: "Approved", dataUrl: png, screens: [s.id], validFrom: inDays(2), validTo: inDays(4) });
  const decided = await decideSubmission(regulator, approved.id, { decision: "approve" });
  await cancelSubmission(brand, approved.id);
  const invoice = (await listInvoices(brand)).find((row) => row.id === decided.data.invoiceId)!;
  assert.equal(invoice.status, "void");
  await assert.rejects(payInvoice(brand, invoice.id), /already void/);
  const approval = (await governanceStore().listApprovals()).find((row) => row.tid === decided.data.decision?.tid);
  assert.ok(approval?.pulledAt, "screens are told not to play it");
  // The one slot is free again.
  const next = await submitAd(otherBrand, { title: "Next", dataUrl: png, screens: [s.id], validFrom: inDays(2), validTo: inDays(4) });
  // Paid: only the ORKIVA team can cancel and refund it.
  const paidAd = await decideSubmission(regulator, next.id, { decision: "approve" });
  await payInvoice(otherBrand, paidAd.data.invoiceId!);
  await assert.rejects(cancelSubmission(otherBrand, next.id), /ask for a refund from Bills/);
  // Refused ads have nothing to cancel.
  const refused = await submitAd(brand, { title: "Later", dataUrl: png, screens: [s.id], validFrom: inDays(10), validTo: inDays(12) });
  await decideSubmission(regulator, refused.id, { decision: "refuse", note: "Missing licence" });
  await assert.rejects(cancelSubmission(brand, refused.id), /refused/);
});

test("the team sets commission for owners and brands, deals override it, and old bills keep their rates", async () => {
  const a = await screen();
  await setListing(owner, a.id, { dailyAed: 1000 });
  await assert.rejects(setCommission(owner, { ownerPercent: 1 }), /Only the ORKIVA team/);
  await assert.rejects(setCommission(brand, { brandPercent: 0 }), /Only the ORKIVA team/);
  await assert.rejects(setCommission(team, { ownerPercent: 80 }), /0 to 50/);
  await assert.rejects(setCommission(team, { brandPercent: "abc" }), /0 to 50/);
  assert.deepEqual(await commissionFor(owner), { ownerPercent: 15, ownDeal: false });
  assert.deepEqual(await commissionFor(brand), { brandPercent: 5, ownDeal: false });

  // A booking made now keeps 15% and 5%, even after the rates change.
  const early = await submitAd(brand, { title: "Early", dataUrl: png, screens: [a.id], validFrom: inDays(1), validTo: inDays(2) });
  const changed = await setCommission(team, { ownerPercent: 20, brandPercent: "8%" });
  assert.equal(changed.ownerPercent, 20);
  assert.equal(changed.brandPercent, 8);
  assert.equal(changed.updatedBy?.name, "Admin");

  // A negotiated deal: Marina gives ORKIVA 10%, Northstar pays no brand fee.
  await assert.rejects(setCommissionDeal(team, "org-marina", { percent: 10 }), /owner or a brand/);
  await setCommissionDeal(team, "org-marina", { kind: "owner", percent: 10, name: "Marina Media Network", note: "Launch partner" });
  await setCommissionDeal(team, "org-northstar", { kind: "brand", percent: 0, name: "Northstar Retail" });
  assert.deepEqual(await commissionFor(owner), { ownerPercent: 10, ownDeal: true });
  assert.deepEqual(await commissionFor(brand), { brandPercent: 0, ownDeal: true });
  assert.deepEqual(await commissionFor(otherBrand), { brandPercent: 8, ownDeal: false });
  const deal = await quoteFor(brand, { screens: [a.id], validFrom: inDays(3), validTo: inDays(4) });
  assert.equal(deal.serviceFeeAed, 0);
  assert.equal(deal.totalAed, 1050);
  const standard = await quoteFor(otherBrand, { screens: [a.id], validFrom: inDays(3), validTo: inDays(4) });
  assert.equal(standard.serviceFeeAed, 80);
  assert.equal(standard.totalAed, 1134);

  const late = await submitAd(otherBrand, { title: "Late", dataUrl: png, screens: [a.id], validFrom: inDays(3), validTo: inDays(4) });
  await decideSubmission(regulator, early.id, { decision: "approve" });
  await decideSubmission(regulator, late.id, { decision: "approve" });
  const earlyBill = (await listInvoices(brand))[0]!;
  assert.equal(earlyBill.data.serviceFeeAed, 50, "the early booking keeps the 5% it was made with");
  assert.equal(earlyBill.data.totalAed, 1102.5);
  const lateBill = (await listInvoices(otherBrand))[0]!;
  assert.equal(lateBill.data.serviceFeeAed, 80);
  await payInvoice(brand, earlyBill.id);
  await payInvoice(otherBrand, lateBill.id);
  const earned = await ownerEarnings(owner);
  assert.equal(earned.totals.feeAed, 250, "15% on the early booking, 10% on the late one");
  assert.equal(earned.totals.earnedAed, 1750);
  assert.equal(earned.feePercent, 10);
  const admin = await adminOverview(team);
  assert.equal(admin.totals.ownerFeesAed, 250);
  assert.equal(admin.totals.brandFeesAed, 130);
  assert.equal(admin.totals.brandPercent, 8);

  await removeCommissionDeal(team, "org-marina", "owner");
  assert.deepEqual(await commissionFor(owner), { ownerPercent: 20, ownDeal: false });
  await assert.rejects(removeCommissionDeal(team, "org-marina", "owner"), /no rate of its own/);
});

test("screens show their audience, quotes show views and the price per 1000, and owners can price by views", async () => {
  const s = await screen(owner, "Dubai Marina");
  // Venue "Mall": estimated from the venue until the owner or a counter gives a number.
  await setListing(owner, s.id, { dailyAed: 500, slots: 5 });
  let [row] = await bookableScreens();
  assert.equal(row!.audienceSource, "estimate");
  assert.equal(row!.dailyViews, 25_000);
  assert.equal(row!.cpmAed, 100, "AED 500 a day for a fifth of 25,000 views");

  await assert.rejects(setListing(owner, s.id, { dailyViews: 10 }), /between 50/);
  await setListing(owner, s.id, { dailyViews: 40_000 });
  [row] = await bookableScreens();
  assert.equal(row!.audienceSource, "owner");
  assert.equal(row!.dailyViews, 40_000);

  // A whole week evens out busy weekends and quieter weekdays.
  const quote = await quoteFor(brand, { screens: [s.id], validFrom: inDays(1), validTo: inDays(8) });
  assert.equal(quote.lines[0]!.views, 56_000, "seven days of a fifth of 40,000");
  assert.equal(quote.views, 56_000);
  assert.equal(quote.cpmAed, 62.5);
  // All in: the same AED 3,500 of screen time plus the fee and VAT, over the same 56,000 views, so it matches the total shown.
  assert.equal(quote.cpmAllInAed, Math.round((quote.totalAed / 56) * 100) / 100);
  assert.ok(quote.cpmAllInAed! > quote.cpmAed!, "the all-in figure includes the fee and VAT");

  // Priced per 1000 views: the daily price follows the audience and the slots.
  await assert.rejects(setListing(owner, s.id, { cpmAed: 5000 }), /per 1000 views/);
  const byViews = await setListing(owner, s.id, { cpmAed: 50 });
  assert.equal(byViews.data.dailyAed, 400, "AED 50 per 1000 of 8,000 views a day per ad");
  assert.equal(byViews.data.audience?.cpmAed, 50);
  const moreSlots = await setListing(owner, s.id, { slots: 10 });
  assert.equal(moreSlots.data.dailyAed, 200, "more ads in the rotation means fewer views each, so a lower day price");
  const backToDaily = await setListing(owner, s.id, { dailyAed: 450 });
  assert.equal(backToDaily.data.dailyAed, 450);
  assert.equal(backToDaily.data.audience?.cpmAed, null, "a day price on its own switches back to pricing by day");

  // A people counter's daily counts win once three days are in.
  const counted = (await governanceStore().getScreen(s.id))!;
  await assert.rejects(recordAudienceCount(counted, { date: inDays(5).slice(0, 10), views: 100 }), /last 30 days/);
  await assert.rejects(recordAudienceCount(counted, { views: -1 }), /whole number/);
  for (const [day, views] of [[-1, 30_000], [-2, 32_000]] as const) await recordAudienceCount(counted, { date: inDays(day).slice(0, 10), views });
  assert.equal((await bookableScreens())[0]!.audienceSource, "owner", "two days aren't enough yet");
  await recordAudienceCount(counted, { date: inDays(-3).slice(0, 10), views: 34_000 });
  [row] = await bookableScreens();
  assert.equal(row!.audienceSource, "counter");
  assert.equal(row!.dailyViews, 32_000);
  const map = await marketMap(brand);
  assert.equal(map.screens[0]!.dailyViews, 32_000);
});

test("audience estimates follow the venue and the hours the screen is on", () => {
  assert.equal(estimateViews({ venue: "Airport T3", area: "Garhoud", name: "Gate wall" }, null), 40_000);
  assert.equal(estimateViews({ venue: "Cafe", area: "JLT", name: "Counter" }, null), 1_200);
  assert.ok(estimateViews({ venue: "Mall", area: "Deira", name: "Atrium" }, { start: "10:00", end: "22:00" }) < 25_000);
  assert.equal(viewsFromPlays({ dailyViews: 86_400, source: "owner" }, 10, 100_000, 60, null), 100, "views follow the seconds the player reported, not the listing's spot length");
  assert.equal(viewsFromPlays({ dailyViews: 86_400, source: "owner" }, 10, 0, 10, null), 100, "plays with no reported length use the spot length");
});

test("audience packages group screens by where they are and when they're on", async () => {
  const { PACKAGES, screensInPackage } = await import("../packages");
  const screen = (id: string, venue: string, area: string, openHours: { start: string; end: string } | null = null) => ({
    id, name: id, area, venue, owner: "O", dailyAed: 100, slots: 6, dailyViews: 1000, audienceSource: "estimate", cpmAed: null, pricedByViews: false,
    details: { building: "", street: "", widthM: null, heightM: null, resolution: "", orientation: null, openHours, spotSeconds: 10 },
  });
  const screens = [screen("a", "Metro station", "Deira"), screen("b", "Mall", "Dubai Hills"), screen("c", "Office tower", "DIFC", { start: "20:00", end: "23:00" }),
    screen("d", "Office tower", "DIFC", { start: "06:00", end: "22:00" }), screen("e", "Beach screen", "JBR", { start: "22:00", end: "03:00" })];
  const ids = (id: string) => screensInPackage(PACKAGES.find((p) => p.id === id)!, screens as never).map((s) => s.id);
  assert.deepEqual(ids("commuters"), ["a"]);
  assert.deepEqual(ids("shoppers"), ["b"]);
  // An office screen that's only on at night doesn't count for office workers.
  assert.deepEqual(ids("business"), ["d"]);
  // A beach screen on from 22:00 to 03:00 overlaps the evening window that runs past midnight.
  assert.deepEqual(ids("nightlife"), ["e"]);
  assert.ok(ids("tourists").includes("e"));
});

test("programmatic partners read the feed and send orders that still need the regulator", async () => {
  const { authenticatePartner, createPartner, listPartners, partnerInventory, partnerOrder, partnerOrderStatus, revokePartner } = await import("../partners");
  const s = await screen();
  await setListing(owner, s.id, { dailyAed: 400, slots: 4, latitude: 25.08, longitude: 55.14, resolution: "1920x1080", dailyViews: 20_000 });
  await assert.rejects(createPartner(brand, { name: "DSP", contactEmail: "ops@dsp.example" }), GovernanceError);
  await assert.rejects(createPartner(team, { name: "DSP", contactEmail: "nope" }), /contact email/);
  const { partner, key } = await createPartner(team, { name: "Example DSP", contactEmail: "ops@dsp.example" });
  assert.match(key, /^opk_ptn-[0-9a-f]{10}\.[A-Za-z0-9_-]{32}$/);
  assert.equal((await listPartners(team))[0]!.keyPrefix, partner.keyPrefix);
  assert.equal(JSON.stringify(await listPartners(team)).includes(key.split(".")[1]!), false, "the key is shown once and not kept");

  assert.equal(await authenticatePartner(`Partner ${key.slice(0, -1)}${key.endsWith("x") ? "y" : "x"}`), null);
  const found = (await authenticatePartner(`Partner ${key}`))!;
  assert.equal(found.id, partner.id);

  const feed = await partnerInventory();
  const item = feed.dooh.find((d) => d.id === s.id)!;
  assert.equal(item.venuetype[0], "retail.malls");
  assert.equal(item.format.w, 1920);
  assert.equal(item.geo.lat, 25.08);
  // An ad pays 400 a day for its slot and is one of 4, so 5,000 of the 20,000 views: 80 AED per 1000.
  assert.equal(item.deal.bidfloor, 80);

  const order = { externalId: "dsp-1", title: "Programmatic sale", dataUrl: png, screens: [s.id], validFrom: inDays(1), validTo: inDays(3) };
  await assert.rejects(partnerOrder(found, { ...order, bidCpm: 10 }), (e: unknown) => e instanceof GovernanceError && e.code === "BELOW_FLOOR");
  const sent = await partnerOrder(found, { ...order, bidCpm: 120 });
  assert.equal(sent.status, "waiting", "it waits for the regulator like any ad");
  assert.equal(sent.externalId, "dsp-1");
  assert.equal((await partnerOrder(found, order)).id, sent.id, "sending the same externalId again returns the same order");
  const [first, retry] = await Promise.all([partnerOrder(found, { ...order, externalId: "dsp-2" }), partnerOrder(found, { ...order, externalId: "dsp-2" })]);
  assert.equal(retry.id, first.id, "a retry sent while the first is still in flight returns the same order");
  const copies = (await recordStore().list<{ campaignId?: string }>("submission", { limit: 500 })).filter((row) => row.data.campaignId === "partner:dsp-2");
  assert.equal(copies.length, 1, "only one ad is made for a retried order");
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const status = await partnerOrderStatus(found, sent.id);
  assert.equal(status.status, "approved");
  assert.ok(status.invoiceId);

  await revokePartner(team, partner.id);
  assert.equal(await authenticatePartner(`Partner ${key}`), null);
});

test("exposure logs and footfall studies stay with the brand that ran the ad", async () => {
  const { exposureCsv, exposureLog, listStudies, requestStudy, updateStudy } = await import("../measurement");
  const { authenticateDevice, recordPlays } = await import("../../governance/service");
  const { screen: s, deviceKey } = await registerScreen(owner, { name: "Mall A", area: "Dubai Hills", venue: "Mall", permitRef: "P-9", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, s.id, { decision: "accept" });
  await setListing(owner, s.id, { dailyAed: 300, slots: 2, latitude: 25.1, longitude: 55.24 });
  const sent = await submitAd(brand, { title: "Exposure test", dataUrl: png, screens: [s.id], validFrom: new Date(Date.now() - 3_600_000).toISOString(), validTo: inDays(5) });
  await assert.rejects(exposureLog(brand, sent.id), (e: unknown) => e instanceof GovernanceError && e.code === "NOT_APPROVED");
  const approved = await decideSubmission(regulator, sent.id, { decision: "approve" });
  const tid = approved.data.decision!.tid!;
  const device = (await authenticateDevice(`Device ${deviceKey}`))!;
  // A late decision starts the approval now, so these plays are a few seconds after it (screens may run up to 2 minutes ahead).
  const at = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
  const sha = approved.data.sha256;
  const result = await recordPlays(device, [10, 30, 50].map((sec) => ({ tid, creativeSha256: sha, startedAt: at(sec), durationMs: 10_000 })));
  assert.equal(result.violations, 0);

  await assert.rejects(exposureLog(otherBrand, sent.id), /No ad with that id/);
  const log = await exposureLog(brand, sent.id);
  const plays = log.rows.reduce((sum, row) => sum + row.plays, 0);
  assert.equal(plays, 3);
  assert.equal(log.rows[0]!.latitude, 25.1);
  assert.ok(log.rows[0]!.estimatedViews > 0);
  const csv = exposureCsv(log);
  assert.match(csv.split("\n")[0]!, /^screen_id,screen_name,area,latitude,longitude,hour_start_uae,plays/);
  assert.equal(csv.includes("usr-"), false, "no people or devices in the export");

  await assert.rejects(requestStudy(brand, { submissionId: sent.id, places: "x" }), /stores or sites/);
  const study = await requestStudy(brand, { submissionId: sent.id, places: "Northstar Dubai Hills Mall store" });
  assert.equal(study.status, "requested");
  assert.equal((await listStudies(otherBrand)).length, 0);
  await assert.rejects(updateStudy(brand, study.id, { status: "done", summary: "Nope" }), GovernanceError);
  const done = await updateStudy(team, study.id, { status: "done", summary: "People who passed the screens visited more often.", visitsExposed: 1150, visitsControl: 1000, provider: "Example data partner" });
  assert.equal(done.data.result?.liftPercent, 15);
  assert.equal((await listStudies(brand))[0]!.status, "done");
});

test("screens in Saudi Arabia and Qatar are priced in their own currency and VAT, and go to their own regulator", async () => {
  const riyadh = await screen(owner, "Riyadh Olaya", "SA");
  const doha = await screen(otherOwner, "Doha West Bay", "QA");
  const dubai = await screen(owner, "Dubai Marina");
  await assert.rejects(setListing(owner, riyadh.id, { dailyAed: 1000, country: "EG" }), /UAE, Saudi Arabia and Qatar/);
  await assert.rejects(setListing(owner, riyadh.id, { dailyAed: 1000, country: "SA" }), /Put a pin/);
  await assert.rejects(setListing(owner, riyadh.id, { dailyAed: 1000, country: "SA", latitude: 25.08, longitude: 55.14 }), /outside Saudi Arabia/);
  await setListing(owner, riyadh.id, { dailyAed: 1000, country: "SA", latitude: 24.69, longitude: 46.68 });
  await setListing(otherOwner, doha.id, { dailyAed: 1000, country: "QA", latitude: 25.32, longitude: 51.53 });
  await setListing(owner, dubai.id, { dailyAed: 1000 });

  const sa = await quoteFor(brand, { screens: [riyadh.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.deepEqual([sa.country, sa.currency, sa.vatRate], ["SA", "SAR", 0.15]);
  assert.equal(sa.subtotalAed, 2000);
  assert.equal(sa.vatAed, 315, "15% VAT on the screen time and the 5% fee");
  assert.equal(sa.totalAed, 2415);
  const qa = await quoteFor(brand, { screens: [doha.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.deepEqual([qa.currency, qa.vatAed, qa.totalAed], ["QAR", 0, 2100]);
  await assert.rejects(quoteFor(brand, { screens: [riyadh.id, dubai.id], validFrom: inDays(2), validTo: inDays(4) }), /one country at a time/);

  const feed = await partnerInventory();
  const fed = feed.dooh.find((row) => row.id === riyadh.id)!;
  assert.deepEqual([fed.geo.country, fed.deal.bidfloorcur], ["SAU", "SAR"]);

  // A Saudi reviewer sees only Saudi ads; the UAE reviewer doesn't see them.
  const saudi = session({ sub: "usr-gcam", organizationId: "org-gov-gcam", organizationName: "GCAM" });
  await recordRegulator(saudi.organizationId, saudi.organizationName, ["SA"], "Admin");
  const ad = await submitAd(brand, { title: "Riyadh launch", dataUrl: png, screens: [riyadh.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.equal(ad.data.country, "SA");
  assert.equal(ad.data.price?.currency, "SAR");
  assert.equal((await listSubmissions(regulator)).some((row) => row.id === ad.id), false);
  await assert.rejects(decideSubmission(regulator, ad.id, { decision: "approve" }), /not found/);
  assert.equal((await listSubmissions(saudi)).some((row) => row.id === ad.id), true);
  await decideSubmission(saudi, ad.id, { decision: "approve" });
  const [invoice] = await listInvoices(brand);
  assert.deepEqual([invoice!.data.currency, invoice!.data.totalAed], ["SAR", 2415]);
  // Saudi invoices carry ZATCA's QR code: seller, VAT number, time, total and VAT.
  const stamp = invoice!.data.einvoice!;
  assert.match(stamp.number, /^SA-\d{4}-000001$/);
  assert.equal(stamp.profile, "zatca");
  const qr = readZatcaQr(stamp.qr!);
  assert.deepEqual([qr[2], qr[4], qr[5]], ["399999999900003", "2415.00", "315.00"]);
  const file = await einvoiceXml(brand, invoice!.id);
  assert.match(file.xml, /<cbc:InvoiceTypeCode name="0200000">388</);
  await assert.rejects(einvoiceXml(otherBrand, invoice!.id), /not found/);
  await payInvoice(brand, invoice!.id);

  // Earnings and payouts stay in riyals; the AED admin totals don't count them.
  await daysPass(5);
  await givePayoutAccount(owner);
  const earned = await ownerEarnings(owner);
  assert.equal(earned.currency, "SAR");
  assert.equal(earned.byCurrency["SAR"]!.availableAed, 1700);
  assert.equal(earned.byCurrency["AED"]!.availableAed, 0);
  const payout = await requestPayout(owner, { currency: "SAR" });
  assert.deepEqual([payout.data.amountAed, payout.data.currency], [1700, "SAR"]);
  const admin = await adminOverview(team);
  assert.equal(admin.totals.paidAed, 0);
  assert.equal(admin.otherCurrencies["SAR"]!.paid, 2415);

  // The team moves the UAE office to review Qatar as well.
  await listSubmissions(regulator);
  const offices = await listRegulators(team);
  assert.ok(offices.offices.some((row) => row.organizationId === regulator.organizationId));
  await setRegulatorCountries(team, regulator.organizationId, { countries: ["AE", "QA"] });
  await assert.rejects(setRegulatorCountries(team, regulator.organizationId, { countries: [] }), /Pick/);
  await assert.rejects(setRegulatorCountries(owner, regulator.organizationId, { countries: ["AE"] }), GovernanceError);
  const doha2 = await submitAd(brand, { title: "Doha", dataUrl: png, screens: [doha.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.equal((await listSubmissions(regulator)).some((row) => row.id === doha2.id), true);
});

test("the AI planner reads a brief and picks screens across the country where that audience goes, within budget", async () => {
  const { planCampaign, readBriefWithRules } = await import("../planner");
  const place = async (name: string, area: string, venue: string, country: string, lat: number, lng: number, daily: number, extra: Record<string, unknown> = {}) => {
    const { screen: s } = await registerScreen(owner, { name, area, venue, country, permitRef: "P-7", permitExpiresOn: inDays(300).slice(0, 10) }, false);
    await acceptPermit(s.id);
    await setListing(owner, s.id, { dailyAed: daily, country, latitude: lat, longitude: lng, ...extra });
    return s;
  };
  const schoolRoad = await place("King Fahd Road north", "Riyadh Al Malqa", "Roadside", "SA", 24.81, 46.62, 500, { nearby: ["school", "road", "nonsense"] });
  const mall = await place("Riyadh Park atrium", "Riyadh Al Aqiq", "Mall", "SA", 24.75, 46.62, 600);
  const kids = await place("Fun City entrance", "Jeddah Al Rawdah", "Family entertainment", "SA", 21.56, 39.16, 400);
  const office = await place("KAFD tower lobby", "Riyadh KAFD", "Office", "SA", 24.76, 46.64, 300);
  const dubaiKids = await place("Kids zone", "Dubai Hills", "Mall", "AE", 25.11, 55.25, 100);

  const saved = await getListing(schoolRoad.id);
  assert.deepEqual(saved?.data.details?.nearby, ["school", "road"], "only known places are kept");

  const read = readBriefWithRules("I have a new game for teens between 12-17 in Saudi Arabia, budget 20,000 SAR for 2 weeks", null);
  assert.deepEqual([read.country, read.ageMin, read.ageMax, read.budget, read.days], ["SA", 12, 17, 20_000, 14]);
  assert.equal(read.product, "A new game", "a short product name, not the whole brief");
  // A small budget is still a budget, and a number that isn't money is not.
  assert.equal(readBriefWithRules("Bakery opening in Dubai, AED 300", null).budget, 300);
  assert.equal(readBriefWithRules("Bakery opening in Dubai for 500 dirhams", null).budget, 500);
  assert.equal(readBriefWithRules("Bakery opening in Dubai, AED 5k for 1 week", null).budget, 5000);
  assert.equal(readBriefWithRules("Bakery opening near 3 malls in Dubai", null).budget, null);
  // A request for a plan isn't the product: no name is better than "Plan a".
  assert.equal(readBriefWithRules("Plan a 10,000 AED campaign in Dubai malls for families", null).product, "");
  assert.equal(readBriefWithRules("I need 5 screens in Riyadh for two weeks", null).product, "");
  assert.equal(readBriefWithRules("Plan a campaign for my new bakery in Sharjah, AED 5,000", null).product, "New bakery");
  assert.equal(readBriefWithRules("Winter sale in Dubai malls", null).product, "Winter sale");
  const comma = readBriefWithRules("I have a new mobile game for teens aged 12 to 17 in Saudi Arabia. Budget 2000,00 SAR for 2 weeks, starting next Sunday.", null);
  assert.deepEqual([comma.country, comma.budget, comma.days], ["SA", 2000, 14], "a comma for decimals and the country named in the brief");
  assert.deepEqual(read.places.slice(0, 4).sort(), ["cinema", "kids", "mall", "school"], "teens with a game: malls, school routes, kids and gaming spots");
  assert.deepEqual(read.hours, { start: "14:00", end: "22:00" }, "after school and evenings");

  const result = await planCampaign(brand, { brief: "I have a new game for teens between 12-17 in Saudi Arabia, budget 20,000 SAR for 2 weeks" });
  const best = result.plans.find((plan) => plan.id === "best")!;
  const picked = best.screens.map((s) => s.id);
  assert.ok(picked.includes(schoolRoad.id) && picked.includes(mall.id), "the school route and the mall are picked");
  assert.equal(picked.includes(office.id), false, "an office lobby doesn't suit teens");
  assert.equal(picked.includes(dubaiKids.id), false, "only screens in the country asked for");
  assert.equal(best.quote.currency, "SAR");
  assert.ok(best.quote.totalAed <= 20_000, "the plan's all-in total is inside the budget");
  assert.ok(best.screens.find((s) => s.id === schoolRoad.id)!.why.includes("school"), "each screen says why");
  assert.ok(result.plans.every((plan) => plan.quote.totalAed <= 20_000));
  // With a big budget all three teen places are in; the price is what a booking would charge.
  const big = await planCampaign(brand, { brief: "Game for teens 12-17 in Saudi Arabia", budget: 100_000, days: 7 });
  const bigBest = big.plans.find((plan) => plan.id === "best")!;
  assert.ok(bigBest.screens.some((s) => s.id === kids.id), "the kids entertainment centre in Jeddah is in: the whole country counts");
  const again = await quoteFor(brand, { screens: bigBest.screens.map((s) => s.id), validFrom: bigBest.quote.from, validTo: bigBest.quote.to, dailyHours: { start: "14:00", end: "22:00" } });
  assert.equal(again.totalAed, bigBest.quote.totalAed);

  const aed = readBriefWithRules("Toy launch for kids in Riyadh, 10,000 AED", null);
  assert.equal(aed.country, "SA");
  assert.equal(aed.budget, 10_211.03, "an AED budget is read in riyals at the peg");
  assert.ok(aed.notes[0]?.includes("SAR"));
  assert.deepEqual(aed.cities, ["Riyadh"]);

  const blocked = await planCampaign(brand, { brief: "New vape flavours for teens aged 15-17 in Dubai, budget 30k AED" });
  assert.equal(blocked.plans.length, 0);
  assert.match(blocked.message ?? "", /can't be aimed at under-18s/);

  const tight = await planCampaign(brand, { brief: "Game for teens 12-17 in Saudi Arabia, budget 600 SAR for 30 days" });
  assert.equal(tight.plans.length, 0);
  assert.match(tight.message ?? "", /costs more than/);
  await assert.rejects(planCampaign(owner, { brief: "Game for teens 12-17 in Saudi Arabia" }), (e: unknown) => e instanceof GovernanceError && e.code === "ROLE_FORBIDDEN");
  await assert.rejects(planCampaign(brand, { brief: "12 ?" }), (e: unknown) => e instanceof GovernanceError && e.code === "BRIEF_INVALID");
});

test("each country's government gets its own share of the platform fees, and invoices keep the share they were booked at", async () => {
  assert.equal(await governmentRateFor("AE"), 0.3);
  await setCommission(team, { governmentPercent: { AE: 25, SA: 40 } });
  assert.equal(await governmentRateFor("AE"), 0.25);
  assert.equal(await governmentRateFor("SA"), 0.4);
  await assert.rejects(setCommission(team, { governmentPercent: { SA: 120 } }));
  const split = splitOf({ id: "inv-x", kind: "invoice", status: "paid", data: {
    subtotalAed: 10_000, feeRate: 0.15, serviceFeeAed: 500, vatAed: 525, governmentShareRate: 0.3,
    lines: [{ amountAed: 10_000 }],
  } } as never);
  assert.deepEqual(
    { owners: split.ownersAed, platform: split.platformFeesAed, government: split.governmentAed, orkiva: split.orkivaNetAed, vat: split.vatAed },
    { owners: 8_500, platform: 2_000, government: 600, orkiva: 1_400, vat: 525 },
  );
});
