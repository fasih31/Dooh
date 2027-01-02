import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { approvalPlaysHere } from "./support/plays";
import { pullApproval } from "../../governance/service";
import { EARLIER_BILLS, runAdEndSweep, settleReviewerPull } from "../ad-ends";
import { adminOverview, decidePayout, listInvoices, markInvoicePaid, ownerEarnings, payInvoice, requestPayout, type Invoice, type Payout } from "../commerce";
import { settleInvoicePayment, settlePayout } from "../payment-outcome";
import { recordStore } from "../records";
import { openLatePaymentRefund, type RefundRequest } from "../refunds";
import { cancelSubmission } from "../submissions";
import { ad, approvedAd, bill, brand, code, DAY, finance, freshStores, inDays, listed, owner, regulator, team } from "./support/people";

/** A payment provider made for the test: `answer` decides what it says, and every request it gets is counted. */
let provider: Server;
let asked: string[] = [];
let answer: () => { status: number; body: string } | "hang up";
const yes = (status: string) => () => ({ status: 200, body: JSON.stringify({ id: "pay-77", status }) });

beforeEach(async () => {
  freshStores();
  asked = [];
  provider = createServer((req, res) => {
    asked.push(String(req.headers["idempotency-key"]));
    const said = answer();
    if (said === "hang up") { req.socket.destroy(); return; }
    res.writeHead(said.status, { "content-type": "application/json" }).end(said.body);
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => provider.once("listening", resolve));
  process.env["PAYMENT_PROVIDER_URL"] = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  process.env["PAYMENT_PROVIDER_API_KEY"] = "test-key";
});
afterEach(async () => {
  delete process.env["PAYMENT_PROVIDER_URL"];
  delete process.env["PAYMENT_PROVIDER_API_KEY"];
  provider.closeAllConnections();
  await new Promise((resolve) => provider.close(resolve));
});

test("a clear no leaves the bill to pay, and a clear yes pays it", async () => {
  const made = await approvedAd([await listed()]);
  answer = () => ({ status: 402, body: "{}" });
  await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PROVIDER_REJECTED"));
  assert.equal((await bill(made.invoiceId)).status, "due");
  answer = () => ({ status: 200, body: JSON.stringify({ id: "x", status: "declined" }) });
  await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PROVIDER_REJECTED"));
  answer = yes("authorized");
  assert.equal((await payInvoice(brand, made.invoiceId)).status, "paid");
  assert.equal((await bill(made.invoiceId)).data.payment!.reference, "pay-77");
});

test("when nothing could be sent, nothing is charged and the bill stays to pay", async () => {
  const made = await approvedAd([await listed()]);
  // An address nobody answers at: a server that was just closed.
  const gone = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => gone.once("listening", resolve));
  process.env["PAYMENT_PROVIDER_URL"] = `http://127.0.0.1:${(gone.address() as AddressInfo).port}`;
  await new Promise((resolve) => gone.close(resolve));
  await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PROVIDER_UNREACHABLE"));
  assert.equal((await bill(made.invoiceId)).status, "due");
});

for (const [name, said] of [
  ["a server error", () => ({ status: 502, body: "<html>bad gateway</html>" })],
  ["a lost connection", () => "hang up"],
  ["an answer nobody can read", () => ({ status: 200, body: "ok" })],
  ["an answer it doesn't know", () => ({ status: 200, body: JSON.stringify({ id: "x", status: "processing" }) })],
] as Array<[string, typeof answer]>)
  test(`after ${name}, the bill waits for the finance team`, async () => {
    const made = await approvedAd([await listed()], inDays(1), inDays(6));
    answer = said;
    await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PENDING"));
    assert.equal((await bill(made.invoiceId)).status, "pending");
    // Nobody pays twice, cancels it, records a transfer on it, or lets it run out.
    answer = yes("authorized");
    await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PENDING"));
    assert.equal(asked.length, 1, "the payment company is not asked again");
    await assert.rejects(markInvoicePaid(finance, made.invoiceId, { reference: "TT-1234" }), code("PAYMENT_PENDING"));
    await assert.rejects(cancelSubmission(brand, made.id), code("PAYMENT_PENDING"));
    await runAdEndSweep(new Date(Date.now() + 5 * DAY));
    assert.equal((await bill(made.invoiceId)).status, "pending");
    assert.equal((await ad(made.id)).status, "approved");
    assert.equal((await listInvoices(brand))[0]!.status, "pending");
    assert.equal((await adminOverview(team)).totals.paymentsPending, 1);
  });

test("the finance team settles it with a reason: paid, or back to pay", async () => {
  const screen = await listed();
  const made = await approvedAd([screen], inDays(0), inDays(6));
  answer = () => "hang up";
  await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PENDING"));
  await assert.rejects(settleInvoicePayment(brand, made.invoiceId, { moved: false, reason: "Never arrived" }), code("ROLE_FORBIDDEN"));
  await assert.rejects(settleInvoicePayment(finance, made.invoiceId, { reason: "Never arrived" }), code("OUTCOME_INVALID"));
  await assert.rejects(settleInvoicePayment(finance, made.invoiceId, { moved: false }), code("REASON_REQUIRED"));
  await assert.rejects(settleInvoicePayment(finance, made.invoiceId, { moved: true, reason: "Seen in their list" }), code("REFERENCE_REQUIRED"));
  const back = await settleInvoicePayment(finance, made.invoiceId, { moved: false, reason: "Not in their list" });
  assert.equal(back.status, "due");
  assert.equal(await approvalPlaysHere(screen), false);
  await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PENDING"));
  const paid = await settleInvoicePayment(finance, made.invoiceId, { moved: true, reason: "Seen in their list", reference: "pay-91" });
  assert.equal(paid.status, "paid");
  assert.equal(paid.data.payment!.reference, "pay-91");
  assert.equal(paid.data.paymentTry!.outcome!.by, finance.name);
  assert.equal(await approvalPlaysHere(screen), true, "the ad plays once the money is found");
  await assert.rejects(settleInvoicePayment(finance, made.invoiceId, { moved: false, reason: "Changed my mind" }), code("NOT_PENDING"));
});

test("money found only after the ad should have started asks the lost days back for the brand, once", async () => {
  const made = await approvedAd([await listed()], inDays(0), inDays(6));
  answer = () => "hang up";
  await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PENDING"));
  const found = (await recordStore().get<Invoice>("invoice", made.invoiceId))!;
  await recordStore().put({ ...found, data: { ...found.data, from: inDays(-2.5), to: inDays(3.5) } });
  await settleInvoicePayment(finance, made.invoiceId, { moved: true, reason: "Seen in their list", reference: "pay-91" });
  const requests = await recordStore().list<RefundRequest>("refund_request");
  assert.equal(requests.length, 1);
  assert.deepEqual([requests[0]!.status, requests[0]!.data.reason], ["open", "not_shown"]);
  const line = found.data.lines[0]!;
  assert.ok(Math.abs(requests[0]!.data.suggestedAed! - (found.data.totalAed * 2) / line.days) < 0.02);
  assert.equal(await openLatePaymentRefund(made.invoiceId), null);
  const [seen] = await listInvoices(brand);
  assert.equal(seen!.data.paymentTry!.outcome, undefined, "how finance checked stays with finance");
});

for (const moved of [true, false])
  test(`an ad taken off the screens meanwhile: ${moved ? "money that did arrive gets a refund request" : "the bill is cancelled"}`, async () => {
    const made = await approvedAd([await listed()], inDays(1), inDays(6));
    answer = () => "hang up";
    await assert.rejects(payInvoice(brand, made.invoiceId), code("PAYMENT_PENDING"));
    await pullApproval(regulator, made.tid, "Breaks the content rules");
    await settleReviewerPull(regulator, made.id, { by: regulator.sub, name: regulator.name, at: new Date().toISOString(), reason: "Breaks the content rules", team: false });
    assert.equal((await ad(made.id)).data.pulled!.bill, "payment_pending");
    const done = await settleInvoicePayment(finance, made.invoiceId, { moved, reason: "Looked it up with them", ...(moved ? { reference: "pay-55" } : {}) });
    assert.equal(done.status, moved ? "paid" : "void");
    assert.equal((await ad(made.id)).data.pulled!.bill, moved ? "refund_requested" : "cancelled");
    const requests = await recordStore().list<{ suggestedAed: number }>("refund_request", { limit: "all" });
    assert.equal(requests.length, moved ? 1 : 0);
    if (moved) assert.equal(requests[0]!.data.suggestedAed, done.data.totalAed, "nothing played, so all of it");
  });

test("a payout with no clear answer isn't sent twice or given back to the owner's balance", async () => {
  const at = new Date().toISOString();
  await recordStore().put<Payout>({ kind: "payout", id: "po-1", organizationId: owner.organizationId, status: "requested", createdAt: at, updatedAt: at,
    data: { ownerOrganizationId: owner.organizationId, ownerName: owner.organizationName, amountAed: 900, currency: "AED", requestedBy: owner.name, requestedAt: at } });
  answer = () => ({ status: 504, body: "" });
  await assert.rejects(decidePayout(finance, "po-1", { decision: "send" }), code("PAYOUT_PENDING"));
  for (const decision of ["send", "reject", "paid-by-transfer"])
    await assert.rejects(decidePayout(finance, "po-1", { decision, note: "Trying again", reference: "TT-1234" }), code("PAYOUT_PENDING"));
  assert.equal(asked.length, 1);
  assert.equal((await ownerEarnings(owner)).totals.paidAheadAed, 900, "still counted against what the owner can ask for");
  await assert.rejects(requestPayout(owner, {}), code("AMOUNT_INVALID"));
  assert.equal((await settlePayout(finance, "po-1", { moved: false, reason: "Not in their list" })).status, "requested");
  answer = yes("transferred");
  assert.equal((await decidePayout(finance, "po-1", { decision: "send" })).status, "paid");
});
