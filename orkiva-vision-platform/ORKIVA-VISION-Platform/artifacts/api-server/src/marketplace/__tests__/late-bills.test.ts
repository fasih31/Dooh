// Nobody pays for days that are gone, an unpaid ad doesn't keep screens from others for long, and an owner sees
// and earns only what is theirs.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { EARLIER_BILLS, unpaidUntil, runAdEndSweep } from "../ad-ends";
import { listBookings, listInvoices, markInvoicePaid, ownerEarnings, payInvoice, type Booking } from "../commerce";
import { setCheckSettings } from "../company-checks";

import { recordStore } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { ad, approvedAd, bill, brand, code, DAY, finance, freshStores, inDays, listed, otherBrand, otherOwner, owner, picture, regulator, team } from "./support/people";
import { daysPass } from "./support/money";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
EARLIER_BILLS.issuedBefore = 0;
beforeEach(freshStores);

const waiting = (screens: string[], from: string, to: string, by = brand) => submitAd(by, { title: "Launch", dataUrl: picture(), screens, validFrom: from, validTo: to });

test("an ad approved after its start is billed for the days left", async () => {
  const sent = await waiting([await listed()], inDays(1), inDays(7));
  assert.equal(sent.data.price?.subtotalAed, 6000);
  await daysPass(3.5);
  const done = await decideSubmission(regulator, sent.id, { decision: "approve" });
  const due = await bill(done.data.invoiceId!);
  assert.equal(due.data.subtotalAed, 4000, "three and a half days are four");
  assert.equal(due.data.totalAed, 4410);
  assert.equal(done.data.price?.totalAed, 4410, "the ad shows the same price");
  assert.ok(Date.now() - Date.parse(due.data.from) < 60_000, "it runs from now");
  const [booking] = await recordStore().list<Booking>("booking");
  assert.deepEqual([booking!.data.subtotalAed, booking!.data.lines[0]!.days], [4000, 4]);
});

test("an ad whose dates are all but over can't be approved", async () => {
  const sent = await waiting([await listed()], inDays(1), inDays(3));
  await daysPass(3 - 0.02);
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "approve" }), code("TOO_LATE"));
  assert.equal((await ad(sent.id)).status, "waiting");
  assert.equal((await recordStore().list("invoice")).length, 0);
});

test("a bill paid after days have gone is replaced by one for the days left, and the old one can't be paid", async () => {
  const sent = await approvedAd([await listed()], inDays(1), inDays(7));
  const old = await bill(sent.invoiceId);
  await daysPass(3.5);
  await assert.rejects(payInvoice(brand, sent.invoiceId), (error: unknown) => { code("BILL_UPDATED")(error); assert.match((error as Error).message, /4410\.00/); return true; });
  const now = await bill((await ad(sent.id)).data.invoiceId!);
  assert.notEqual(now.id, old.id);
  assert.notEqual(now.data.einvoice!.number, old.data.einvoice!.number, "a new bill takes the next number");
  assert.deepEqual([now.status, now.data.totalAed, (await bill(old.id)).status], ["due", 4410, "void"]);
  assert.equal((await bill(old.id)).data.totalAed, old.data.totalAed, "what was issued never changes");
  await assert.rejects(payInvoice(brand, old.id), code("INVOICE_NOT_DUE"));
  const paid = await payInvoice(brand, now.id);
  assert.equal(paid.status, "paid");
  assert.equal(now.data.einvoice!.previousHash, old.data.einvoice!.hash, "the new bill follows the old one in the chain");
  assert.equal((await listInvoices(brand)).filter((row) => row.status !== "void").length, 1);
});

test("the team recording a late transfer is told about the new bill too", async () => {
  const sent = await approvedAd([await listed()], inDays(1), inDays(7));
  await daysPass(3.5);
  await assert.rejects(markInvoicePaid(finance, sent.invoiceId, { reference: "TT-1234" }), code("BILL_UPDATED"));
  await markInvoicePaid(finance, (await ad(sent.id)).data.invoiceId!, { reference: "TT-1234" });
});

test("a bill that is still right isn't touched, and earnings count from the payment", async () => {
  const sent = await approvedAd([await listed()], inDays(1), inDays(7));
  await daysPass(1.5);
  await payInvoice(brand, sent.invoiceId);
  assert.equal((await bill(sent.invoiceId)).status, "paid");
  // Paid half a day after the start: nine tenths of a day later no whole day has played yet.
  await daysPass(0.9);
  assert.equal((await ownerEarnings(owner)).totals.availableAed, 0);
  await daysPass(0.2);
  assert.ok((await ownerEarnings(owner)).totals.availableAed > 0);
});

test("an approved ad that isn't paid gives its screens back at its start, or three days after the due date", async () => {
  const lobby = await listed({ slots: 1 });
  const far = await approvedAd([lobby], inDays(30), inDays(40));
  assert.equal((await runAdEndSweep(new Date(Date.now() + 9 * DAY))).unpaid, 0, "due in seven days, so ten are allowed");
  assert.equal((await runAdEndSweep(new Date(Date.now() + 12 * DAY))).unpaid, 1);
  assert.deepEqual([(await ad(far.id)).status, (await ad(far.id)).data.cancelled?.unpaid, (await bill(far.invoiceId)).status], ["cancelled", true, "void"]);
  assert.equal((await waiting([lobby], inDays(30), inDays(40), otherBrand)).status, "waiting", "another brand can have the slot");
});

test("a brand approved on the day its ad starts still has a day to pay", async () => {
  const sent = await approvedAd([await listed()], inDays(0.01), inDays(5));
  assert.equal((await runAdEndSweep(new Date(Date.now() + 0.9 * DAY))).unpaid, 0);
  assert.equal((await runAdEndSweep(new Date(Date.now() + 1.1 * DAY))).unpaid, 1);
  assert.equal((await ad(sent.id)).status, "cancelled");
});

test("with bank transfer only, a late bill gets three days, and a bill from before the rule keeps its screens until the day set for it", () => {
  const bill = { dueOn: inDays(0).slice(0, 10), from: inDays(0.01), to: inDays(30), issuedAt: inDays(0), country: "AE" as const };
  const days = () => (unpaidUntil(bill) - Date.parse(bill.issuedAt)) / DAY;
  assert.ok(Math.abs(days() - 1) < 0.01);
  process.env["ORKIVA_REFERENCE_BUILD"] = "false";
  const provider = process.env["PAYMENT_PROVIDER_URL"];
  delete process.env["PAYMENT_PROVIDER_URL"];
  try { assert.ok(Math.abs(days() - 3) < 0.01); } finally { process.env["ORKIVA_REFERENCE_BUILD"] = "true"; if (provider) process.env["PAYMENT_PROVIDER_URL"] = provider; }
  const kept = EARLIER_BILLS.keptUntil;
  EARLIER_BILLS.issuedBefore = Date.now() + DAY;
  EARLIER_BILLS.keptUntil = Date.now() + 10 * DAY;
  try { assert.ok(Math.abs(days() - 10) < 0.01); } finally { EARLIER_BILLS.issuedBefore = 0; EARLIER_BILLS.keptUntil = kept; }
});

test("a company nobody has checked can hold twenty screens before paying, and a checked one is never stopped by one big booking", async () => {
  const screens: string[] = [];
  for (let i = 0; i < 21; i += 1) screens.push(await listed({ name: `Screen ${i}` }));
  const off = process.env["ORKIVA_COMPANY_CHECKS"];
  process.env["ORKIVA_COMPANY_CHECKS"] = "on";
  try {
    await setCheckSettings(team, { brandsBeforeAd: false });
    await assert.rejects(waiting(screens, inDays(2), inDays(4)), code("UNPAID_LIMIT"));
    await waiting(screens.slice(0, 15), inDays(2), inDays(4));
    await assert.rejects(waiting(screens.slice(0, 6), inDays(2), inDays(4)), code("UNPAID_LIMIT"));
    assert.equal((await waiting(screens.slice(0, 5), inDays(2), inDays(4))).status, "waiting");
  } finally { process.env["ORKIVA_COMPANY_CHECKS"] = off; }
  assert.equal((await waiting(screens, inDays(2), inDays(4))).status, "waiting");
});

test("an owner sees only its own part of a booking that spans two owners", async () => {
  const mine = await listed({ dailyAed: 1000 });
  const theirs = await listed({ dailyAed: 7000, by: otherOwner });
  await waiting([mine, theirs], inDays(2), inDays(4));
  const [row] = await listBookings(owner);
  assert.deepEqual(row!.data.lines.map((line) => line.screenId), [mine]);
  assert.equal(row!.data.subtotalAed, 2000);
  assert.ok(!("serviceFeeAed" in row!.data) && !("brandFeeRate" in row!.data));
  assert.doesNotMatch(JSON.stringify(row), /7000|16000|14000|Palm/);
  assert.equal((await listBookings(brand))[0]!.data.subtotalAed, 16_000);
});

test("an owner's booking is listed however many newer bookings other owners have", async () => {
  const mine = await listed();
  await waiting([mine], inDays(2), inDays(4));
  const [first] = await recordStore().list<Booking>("booking");
  for (let i = 0; i < 510; i += 1)
    await recordStore().put({ ...first!, id: `bk-${i}`, createdAt: inDays(1), data: { ...first!.data, lines: [{ ...first!.data.lines[0]!, ownerOrganizationId: "org-palm" }] } });
  assert.equal((await listBookings(owner)).length, 1);
});
