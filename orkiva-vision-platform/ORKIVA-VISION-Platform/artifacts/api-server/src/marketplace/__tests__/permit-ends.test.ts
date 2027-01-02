// A screen is never sold past its permit, and a permit that ends during a paid ad stops the ad there, the
// owner's earnings for those days, and the play record's "played".
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { issueDirectApproval, manifestFor, recordPlays, reviewPermit, updatePermit, uploadCreative } from "../../governance/service";
import { governanceStore } from "../../governance/store";
import * as ends from "../ad-ends";
import { freeScreensByDay } from "../availability";
import { ownerEarnings, payInvoice, quoteFor } from "../commerce";
import { recordStore } from "../records";
import { decideRefund, listRefunds } from "../refunds";
import { decideSubmission, submitAd } from "../submissions";
import { ad, approvedAd, bill, brand, code, DAY, freshStores, inDays, listed, owner, picture, regulator, team } from "./support/people";
import { daysPass } from "./support/money";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
beforeEach(freshStores);

const sweep = (at?: Date) => (ends as unknown as { runPermitEndSweep(at?: Date): Promise<{ stopped: number }> }).runPermitEndSweep(at);
const screenOf = async (id: string) => (await governanceStore().getScreen(id))!;
/** Moves the accepted permit's last day without a new check, as time passing would. */
async function permitEndedOn(id: string, day: string) {
  const store = governanceStore();
  const screen = await screenOf(id);
  await store.setPermit(id, screen.permitRef, day);
  await store.reviewPermit(id, { permitReview: "accepted", permitReviewedAt: inDays(-30), permitReviewedBy: regulator.sub, permitReviewNote: null });
}

test("dates past the permit's last day are refused, in the price and in the booking, and the message names the day", async () => {
  const lobby = await listed({ permitDays: 10 });
  const day = (await screenOf(lobby)).permitExpiresOn!;
  const says = (error: unknown) => { code("SCREEN_PERMIT_ENDS")(error); assert.match((error as Error).message, new RegExp(day)); return true; };
  await assert.rejects(quoteFor(brand, { screens: [lobby], validFrom: inDays(2), validTo: inDays(20) }), says);
  await assert.rejects(submitAd(brand, { title: "Long", dataUrl: picture(), screens: [lobby], validFrom: inDays(2), validTo: inDays(20) }), says);
  // Up to the end of that day is fine: midnight in Dubai.
  const lastMoment = new Date(Date.parse(`${day}T20:00:00Z`)).toISOString();
  assert.ok((await quoteFor(brand, { screens: [lobby], validFrom: inDays(2), validTo: lastMoment })).totalAed > 0);
  // And the calendar shows no free day after it.
  const after = new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  const days = (await freeScreensByDay({ from: day, to: after })).days;
  assert.deepEqual(days.map((row) => row.free), [1, 0]);
});

test("a renewal extends the dates only once it is accepted", async () => {
  const lobby = await listed({ permitDays: 10 });
  const ask = () => quoteFor(brand, { screens: [lobby], validFrom: inDays(2), validTo: inDays(20) });
  await updatePermit(owner, lobby, { permitRef: "P-2", permitExpiresOn: inDays(400).slice(0, 10) });
  await assert.rejects(ask(), code("SCREEN_PERMIT_RENEWING"));
  await reviewPermit(regulator, lobby, { decision: "accept" });
  assert.ok((await ask()).totalAed > 0);
});

test("an ad sent before the permit was shortened can't be approved past it, and a direct approval ends with the permit", async () => {
  const lobby = await listed();
  const sent = await submitAd(brand, { title: "Long", dataUrl: picture(), screens: [lobby], validFrom: inDays(2), validTo: inDays(20) });
  await permitEndedOn(lobby, inDays(10).slice(0, 10));
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "approve" }), code("SCREEN_PERMIT_ENDS"));
  assert.equal((await ad(sent.id)).status, "waiting", "nothing was signed or billed");
  const notice = await uploadCreative(regulator, { title: "Public notice", dataUrl: picture("notice") });
  const approval = await issueDirectApproval(regulator, { creativeId: notice.id, screens: [lobby], validTo: inDays(20) });
  assert.equal(approval.claims.validTo, new Date(Date.parse(`${inDays(10).slice(0, 10)}T20:00:00Z`)).toISOString());
});

test("a permit that ends during a paid ad stops that screen's earnings and opens one refund request", async () => {
  const lobby = await listed({ name: "Lift Lobby" });
  const road = await listed({ name: "Bridge Screen" });
  const sent = await approvedAd([lobby, road], inDays(0.001), inDays(10));
  await payInvoice(brand, sent.invoiceId);
  await daysPass(4.5);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await sweep()).stopped, 0, "the permit still runs");
  // Yesterday was the lobby permit's last day.
  await permitEndedOn(lobby, new Date(Date.parse(today) - DAY).toISOString().slice(0, 10));
  assert.equal((await sweep()).stopped, 1);
  const [request] = await listRefunds(team);
  const stop = (await bill(sent.invoiceId)).data.paused![lobby]!;
  assert.ok(stop.unusedDays >= 5 && stop.unusedDays <= 6, `${stop.unusedDays} days left`);
  assert.equal(request!.data.suggestedAed, stop.refundAed, "only the screen that stopped");
  assert.equal((await bill(sent.invoiceId)).data.paused![road], undefined, "the other screen plays on");
  assert.equal((await ownerEarnings(owner)).totals.grossAed, 20_000 - stop.unusedAed);
  assert.equal((await sweep()).stopped, 0, "once is enough");
  assert.equal((await listRefunds(team)).length, 1);
  await decideRefund(team, request!.id, { decision: "approve" });
  assert.equal((await bill(sent.invoiceId)).data.credits?.[0]?.totalAed, stop.refundAed);
});

test("a permit taken back stops the ads after an hour, so a mistake put right at once changes nothing", async () => {
  const lobby = await listed();
  const sent = await approvedAd([lobby], inDays(2), inDays(6));
  await payInvoice(brand, sent.invoiceId);
  await reviewPermit(regulator, lobby, { decision: "refuse", note: "Sent to the wrong screen" });
  assert.equal((await sweep()).stopped, 0);
  await reviewPermit(regulator, lobby, { decision: "accept" });
  assert.equal((await sweep(new Date(Date.now() + 2 * 3_600_000))).stopped, 0);
  await reviewPermit(regulator, lobby, { decision: "refuse", note: "The permit was withdrawn" });
  assert.equal((await sweep(new Date(Date.now() + 2 * 3_600_000))).stopped, 1);
  const [request] = await listRefunds(team);
  assert.equal(request!.data.suggestedAed, (await bill(sent.invoiceId)).data.totalAed, "it never played, so all of it");
  assert.equal((await ownerEarnings(owner)).totals.earnedAed, 0);
  assert.equal((await recordStore().list("refund_request")).length, 1);
});

test("a play after the permit ended is recorded as a violation, one before it is not", async () => {
  const lobby = await listed();
  const sent = await approvedAd([lobby], inDays(0.001), inDays(10));
  await payInvoice(brand, sent.invoiceId);
  const { creativeSha256: sha256 } = (await governanceStore().getApproval(sent.tid))!.claims;
  const play = (minutes: number) => ({ tid: sent.tid, creativeSha256: sha256, startedAt: new Date(Date.now() + minutes * 60_000).toISOString(), durationMs: 10_000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const good = await recordPlays(await screenOf(lobby), [play(1.8)]);
  assert.equal(good.violations, 0);
  await reviewPermit(regulator, lobby, { decision: "refuse", note: "The permit was withdrawn" });
  const late = await recordPlays(await screenOf(lobby), [play(1.9)]);
  assert.equal(late.violations, 1);
  assert.match(late.recorded[0]!.reason!, /no valid permit/);
  assert.equal((await manifestFor(await screenOf(lobby))).items.length, 0);
});
