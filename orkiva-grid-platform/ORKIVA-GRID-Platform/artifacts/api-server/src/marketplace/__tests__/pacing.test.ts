import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { manifestFor, registerScreen, reviewPermit } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { listInvoices, ownerEarnings, payInvoice, setListing } from "../commerce";
import { listTickets } from "../assistant";
import { pacingFor, pauseScreen, runPacingSweep, setAutoPause } from "../pacing";

process.env["ORKIVA_AI_DISABLED"] = "true";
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
const startedAt = Date.now();
const DAY = 86_400_000;
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listedScreen(by: SessionClaims, area: string, dailyAed: number) {
  const { screen } = await registerScreen(by, { name: `Screen ${area}`, area, venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(by, screen.id, { dailyAed });
  return screen;
}

/** A paid ad on these screens that started an hour ago and runs ten days. */
async function runningAd(screens: string[]) {
  const sent = await submitAd(brand, { title: "Winter launch", dataUrl: png, screens, validFrom: new Date(startedAt - 3_600_000).toISOString(), validTo: inDays(10) });
  const approved = await decideSubmission(regulator, sent.id, { decision: "approve" });
  const [invoice] = await listInvoices(brand);
  await payInvoice(brand, invoice!.id);
  return { id: sent.id, tid: approved.data.decision!.tid!, sha: approved.data.sha256 };
}

/** Plays the screen reported: a long run counts as a screen that played all it was booked for. */
async function played(screenId: string, ad: { tid: string; sha: string }, durationMs: number) {
  const at = new Date(startedAt + 3_600_000).toISOString();
  await governanceStore().appendLedger([{ screenId, tid: ad.tid, creativeSha256: ad.sha, playedAt: at, durationMs, outcome: "played", reason: null, recordedAt: at }]);
}

test("pacing compares each screen's delivered views with what it should have by now, and suggests pausing weak ones", async () => {
  const a = await listedScreen(owner, "Dubai Marina", 1000);
  const b = await listedScreen(otherOwner, "Deira", 500);
  const ad = await runningAd([a.id, b.id]);

  const early = await pacingFor(brand, ad.id, new Date(startedAt + DAY));
  assert.equal(early.state, "running");
  assert.ok(early.screens.every((row) => row.status === "waiting"), "nothing is judged on the first day");

  await played(a.id, ad, 3 * DAY);
  await played(b.id, ad, 60_000);
  const at = new Date(startedAt + 3 * DAY);
  const pace = await pacingFor(brand, ad.id, at);
  const [rowA, rowB] = [pace.screens.find((row) => row.screenId === a.id)!, pace.screens.find((row) => row.screenId === b.id)!];
  assert.ok(["strong", "on_pace"].includes(rowA.status), `the screen that played all day is on pace, got ${rowA.status}`);
  assert.equal(rowB.status, "weak");
  assert.ok(rowB.index! < 0.5);
  assert.ok(pace.tips.some((tip) => tip.includes("Screen Deira") && tip.includes("Pausing it")));
  assert.ok(Math.abs(pace.dailySpendAed - pace.budgetAed / pace.totalDays) < pace.dailySpendAed * 0.01, "the budget is spread evenly over the days");
  assert.ok(pace.plannedSpendAed > 0 && pace.plannedSpendAed < pace.budgetAed);

  await assert.rejects(pacingFor(otherBrand, ad.id), /not found/);
  await assert.rejects(pacingFor(owner, ad.id), /brands and the ORKIVA team/);
  assert.equal((await pacingFor(team, ad.id, at)).screens.length, 2);
});

test("pausing a screen stops the ad there, takes the unused days off the owner's earnings, and asks the team for the refund", async () => {
  const a = await listedScreen(owner, "Dubai Marina", 1000);
  const b = await listedScreen(otherOwner, "Deira", 500);
  const ad = await runningAd([a.id, b.id]);
  const grossBefore = (await ownerEarnings(otherOwner)).totals.grossAed;
  const at = new Date(startedAt + 3 * DAY);

  await assert.rejects(pauseScreen(otherBrand, ad.id, b.id, {}, { at }), /not found/);
  await assert.rejects(pauseScreen(owner, ad.id, b.id, {}, { at }), /Only the brand/);
  const paused = await pauseScreen(brand, ad.id, b.id, { reason: "Screen was off" }, { at });
  assert.equal(paused.unusedDays, 7);
  assert.equal(paused.unusedAed, 3500);
  const [invoice] = await listInvoices(brand);
  const expectedRefund = Math.round(3500 * (1 + (invoice!.data.brandFeeRate ?? 0)) * (1 + (invoice!.data.vatRate ?? 0)) * 100) / 100;
  assert.equal(paused.refundAed, expectedRefund);
  assert.ok(paused.ticketId);
  const tickets = await listTickets(team, []);
  assert.ok(tickets.some((ticket) => ticket.id === paused.ticketId && ticket.organizationId === brand.organizationId && /Refund/.test(ticket.data.subject)));

  // The paused screen drops the ad; the other keeps it.
  const screens = await governanceStore().listScreens();
  assert.equal((await manifestFor(screens.find((s) => s.id === b.id)!)).items.length, 0);
  assert.equal((await manifestFor(screens.find((s) => s.id === a.id)!)).items.length, 1);

  assert.equal((await ownerEarnings(otherOwner)).totals.grossAed, grossBefore - 3500);
  await assert.rejects(pauseScreen(brand, ad.id, b.id, {}, { at }), /already paused/);
  await assert.rejects(pauseScreen(brand, ad.id, a.id, {}, { at }), /last screen/);
  assert.equal((await pacingFor(brand, ad.id, at)).screens.find((row) => row.screenId === b.id)!.status, "paused");
  await assert.rejects(pauseScreen(brand, ad.id, b.id, {}, { at: new Date(startedAt + 11 * DAY) }), /finished/);
});

test("automatic pausing, when the brand turns it on, pauses weak screens and always keeps one playing", async () => {
  const a = await listedScreen(owner, "Dubai Marina", 1000);
  const b = await listedScreen(owner, "Deira", 500);
  const c = await listedScreen(otherOwner, "Al Barsha", 400);
  const ad = await runningAd([a.id, b.id, c.id]);
  await played(a.id, ad, 3 * DAY);
  const at = new Date(startedAt + 3 * DAY);

  assert.deepEqual(await runPacingSweep(at), [], "off unless the brand turns it on");
  await assert.rejects(setAutoPause(owner, ad.id, { autoPause: true }), /Only the brand/);
  assert.deepEqual(await setAutoPause(brand, ad.id, { autoPause: true }), { autoPause: true });
  const done = await runPacingSweep(at);
  assert.deepEqual(done.map((row) => row.screenId).sort(), [b.id, c.id].sort());
  const pace = await pacingFor(brand, ad.id, at);
  assert.deepEqual(pace.screens.map((row) => row.status === "paused"), [false, true, true]);
  assert.ok(pace.screens.filter((row) => row.paused).every((row) => row.paused!.auto && row.paused!.by === "Automatic pacing"));
  assert.ok(pace.refundedAed > 0);
  assert.deepEqual(await runPacingSweep(at), [], "nothing left to pause, and the last screen stays");
  const invoice = (await recordStore().list<{ autoPause?: boolean }>("invoice", {}))[0]!;
  assert.equal(invoice.data.autoPause, true);
});

test("pacing waits until the ad is paid", async () => {
  const a = await listedScreen(owner, "Dubai Marina", 1000);
  const sent = await submitAd(brand, { title: "Not yet", dataUrl: png, screens: [a.id], validFrom: inDays(2), validTo: inDays(9) });
  assert.equal((await pacingFor(brand, sent.id)).state, "not_running");
  await assert.rejects(pauseScreen(brand, sent.id, a.id), /isn't booked yet|paid ad/);
});

test("a part-day booking refunds what was charged per day, and a printed board is left out of pacing and pausing", async () => {
  const a = await listedScreen(owner, "Dubai Marina", 1000);
  const b = await listedScreen(otherOwner, "Deira", 1000);
  const ad = await runningAd([a.id, b.id]);
  // Treat Marina as a printed board with a print charge, and Deira as booked for a quarter of each day.
  const [first] = await listInvoices(brand);
  const stored = (await recordStore().get<any>("invoice", first!.id))!;
  const lines = stored.data.lines.map((line: any) => line.screenId === a.id
    ? { ...line, format: "printed", printAed: 1200, amountAed: line.amountAed + 1200 }
    : { ...line, amountAed: Math.round(line.dailyAed * line.days * 0.25 * 100) / 100 });
  await recordStore().put({ ...stored, data: { ...stored.data, lines } });
  const deira = lines.find((line: any) => line.screenId === b.id);
  const grossBefore = (await ownerEarnings(otherOwner)).totals.grossAed;
  const at = new Date(startedAt + 3 * DAY);

  const pace = await pacingFor(brand, ad.id, at);
  const board = pace.screens.find((row) => row.screenId === a.id)!;
  assert.equal(board.status, "printed");
  assert.equal(board.expectedViews, 0);
  await assert.rejects(pauseScreen(brand, ad.id, a.id, {}, { at }), /printed billboard/);

  const paused = await pauseScreen(brand, ad.id, b.id, {}, { at });
  assert.equal(paused.unusedDays, 7);
  assert.equal(paused.unusedAed, Math.round((deira.amountAed / deira.days) * 7 * 100) / 100);
  assert.ok(paused.unusedAed < deira.amountAed);
  const gross = (await ownerEarnings(otherOwner)).totals.grossAed;
  assert.ok(gross >= 0);
  assert.equal(Math.round((grossBefore - gross) * 100) / 100, paused.unusedAed);

  // The sweep never pauses a printed board.
  await setAutoPause(brand, ad.id, { autoPause: true });
  await runPacingSweep(new Date(startedAt + 4 * DAY));
  const after = await pacingFor(brand, ad.id, new Date(startedAt + 4 * DAY));
  assert.equal(after.screens.find((row) => row.screenId === a.id)!.status, "printed");
});
