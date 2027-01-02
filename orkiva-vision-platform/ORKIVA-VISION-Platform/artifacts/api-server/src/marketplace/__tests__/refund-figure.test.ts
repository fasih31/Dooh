// A refund decided days after it was asked for gives back what is unused at the decision, and one request
// never gives two credit notes, whatever fails on the way.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { payInvoice, ownerEarnings } from "../commerce";
import { listCreditNotes } from "../credit-notes";
import { recordStore, setRecordStoreForTests, type RecordStore } from "../records";
import { decideRefund, listRefunds, requestRefund } from "../refunds";
import { refundCheck } from "../refund-check";
import { governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { daysPass } from "./support/money";
import { approvedAd, bill, brand, code, freshStores, inDays, listed, owner, team } from "./support/people";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
beforeEach(freshStores);

async function runningAd() {
  const ad = await approvedAd([await listed()], inDays(0.001), inDays(10));
  await payInvoice(brand, ad.invoiceId);
  await daysPass(0.01);
  return ad;
}

test("a cancel decided four days later gives back the days left then, not the days left when it was asked", async () => {
  const ad = await runningAd();
  const asked = await requestRefund(brand, ad.invoiceId, { reason: "cancel" });
  assert.equal(asked.data.suggestedAed, 9922.5, "nine whole days at 1,000 with fee and VAT");
  await daysPass(4);

  const [row] = await listRefunds(team);
  assert.equal((row!.data as { amountNowAed?: number }).amountNowAed, 5512.5, "the team sees today's figure: five days");
  assert.equal((await refundCheck(team, asked.id) as { amountNowAed?: number }).amountNowAed, 5512.5);
  // The old figure is refused, and so is more without a reason.
  await assert.rejects(decideRefund(team, asked.id, { decision: "approve", amountAed: 9922.5 }), code("AMOUNT_OVER_UNUSED"));
  await assert.rejects(decideRefund(team, asked.id, { decision: "approve", amountAed: 9922.5, override: true }), code("NOTE_REQUIRED"));
  const done = await decideRefund(team, asked.id, { decision: "approve" });
  assert.equal(done.data.decision?.amountAed, 5512.5);
});

test("the team can give back more on purpose, with a reason, and less without one", async () => {
  const first = await runningAd();
  const asked = await requestRefund(brand, first.invoiceId, { reason: "cancel" });
  const more = await decideRefund(team, asked.id, { decision: "approve", amountAed: 10_500, override: true, note: "The screen was also dark on Monday" });
  assert.deepEqual([more.data.decision?.amountAed, more.data.decision?.overUnused], [10_500, true]);
  const second = await runningAd();
  const again = await requestRefund(brand, second.invoiceId, { reason: "cancel" });
  assert.equal((await decideRefund(team, again.id, { decision: "approve", amountAed: 100 })).data.decision?.amountAed, 100);
});

test("a cancel left until the ad has finished gives nothing back by itself", async () => {
  const ad = await runningAd();
  const asked = await requestRefund(brand, ad.invoiceId, { reason: "cancel" });
  await daysPass(11);
  await assert.rejects(decideRefund(team, asked.id, { decision: "approve" }), code("NOTHING_LEFT"));
});

/** A record store that fails on chosen writes, as a database that drops out half way would. */
function failing(fails: (method: "put" | "create", record: { kind: string; status: string; data: unknown }) => boolean): RecordStore {
  const real = recordStore();
  return {
    ...real,
    put: async (record) => { if (fails("put", record)) throw new Error("the database went away"); return real.put(record); },
    create: async (record) => { if (fails("create", record)) throw new Error("the database went away"); return real.create(record); },
  };
}

for (const [where, kind] of [["writing the bill", "invoice"], ["closing the request", "refund_request"]] as const) {
  test(`a decision that fails while ${where} is finished by sending it again, with one credit note`, async () => {
    const ad = await runningAd();
    const asked = await requestRefund(brand, ad.invoiceId, { reason: "cancel" });
    const real = recordStore();
    let noteOut = false;
    setRecordStoreForTests(failing((method, record) => {
      if (method === "create" && record.kind === "credit_note") noteOut = true;
      return method === "put" && record.kind === kind && noteOut;
    }));
    await assert.rejects(decideRefund(team, asked.id, { decision: "approve" }), /database went away/);
    setRecordStoreForTests(real);
    await assert.rejects(decideRefund(team, asked.id, { decision: "refuse", note: "Changed our mind" }), code("REFUND_CREDITED"));
    const done = await decideRefund(team, asked.id, { decision: "approve" });
    const notes = await listCreditNotes(team);
    assert.equal(notes.length, 1, "one request, one credit note");
    assert.equal(done.data.decision?.creditNoteId, notes[0]!.id);
    const after = await bill(ad.invoiceId);
    assert.equal(after.data.credits?.length, 1);
    assert.equal(after.data.credits![0]!.totalAed, 9922.5);
    assert.equal((await ownerEarnings(owner)).totals.earnedAed, 850, "the owner keeps the one day that had started");
  });
}

test("a log line that can't be written doesn't undo or repeat a refund", async () => {
  const ad = await runningAd();
  const asked = await requestRefund(brand, ad.invoiceId, { reason: "cancel" });
  const real = governanceStore();
  setGovernanceStoreForTests({ ...real, recordAction: async () => { throw new Error("the log is down"); } });
  const done = await decideRefund(team, asked.id, { decision: "approve" });
  setGovernanceStoreForTests(real);
  assert.equal(done.status, "approved");
  assert.equal((await listCreditNotes(team)).length, 1);
});
