import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { approvedAd, bill, DAY, freshStores, inDays, listed, session, finance } from "../../marketplace/__tests__/support/people";
import { markInvoicePaid } from "../../marketplace/commerce";
import { pullApproval, recordPlays, verifyWholeLedger } from "../service";
import { governanceStore } from "../store";

beforeEach(freshStores);

/** What a screen's record takes: real plays and the first of each violation, not repeats and not without end. */
const sha = (n: number) => n.toString(16).padStart(64, "0");
const at = (ms: number) => new Date(ms).toISOString();
// The middle of an hour some hours back, so a batch of minutes stays inside one hour and one day.
const halfPast = (hoursBack: number) => Math.floor((Date.now() - hoursBack * 3_600_000) / 3_600_000) * 3_600_000 + 30 * 60_000;

async function runningAd() {
  const id = await listed();
  const made = await approvedAd([id], inDays(0), inDays(6));
  await markInvoicePaid(finance, made.invoiceId, { reference: "TT-1234" });
  const approval = (await governanceStore().getApproval(made.tid))!;
  // The ad has been allowed for three days, so plays from the last hours count.
  const screen = (await governanceStore().getScreen(id))!;
  return { screen, tid: made.tid, file: approval.claims.creativeSha256, invoiceId: made.invoiceId };
}

test("a play of no length is left out and the rest of the batch still counts", async () => {
  const { screen, tid, file } = await runningAd();
  const now = Date.now();
  const result = await recordPlays(screen, [
    { tid, creativeSha256: file, startedAt: at(now + 1_000), durationMs: 0 },
    { tid, creativeSha256: file, startedAt: at(now + 2_000), durationMs: 10_000 },
  ]);
  assert.equal(result.recorded.length, 1);
  assert.equal(result.recorded[0]!.durationMs, 10_000);
  assert.equal(result.skipped, 1);
});

test("the same violation is kept once an hour, and a different one is always kept", async () => {
  const screen = (await governanceStore().getScreen(await listed()))!;
  const start = halfPast(3);
  const wrong = (file: number, ms: number) => ({ creativeSha256: sha(file), startedAt: at(ms), durationMs: 5_000 });
  const first = await recordPlays(screen, Array.from({ length: 200 }, (_, i) => wrong(1, start + i * 5_000)));
  assert.equal(first.recorded.length, 1, "200 repeats within the hour are one violation");
  assert.equal(first.violations, 1);
  assert.equal(first.skipped, 199);
  // Another batch in the same hour adds nothing; another file and the next hour each add one.
  const more = await recordPlays(screen, [wrong(1, start + 20 * 60_000), wrong(2, start + 21 * 60_000), wrong(1, start + 60 * 60_000)]);
  assert.equal(more.recorded.length, 2);
  assert.equal(more.skipped, 1);
  assert.equal((await verifyWholeLedger()).ok, true);
});

async function fill(screenId: string, outcome: "played" | "violation", count: number, dayStart: number, reason: string | null) {
  const step = Math.floor((DAY - 60_000) / count);
  await governanceStore().appendLedger(Array.from({ length: count }, (_, i) => ({ screenId, tid: null, creativeSha256: sha(i + 1), playedAt: at(dayStart + i * step), durationMs: 1, outcome, reason, recordedAt: at(Date.now()) })));
}
const yesterday = () => Math.floor(Date.now() / DAY) * DAY - DAY;

test("a screen's record takes a generous number of violations a day, and a new kind of violation past that", async () => {
  const { screen, tid, file, invoiceId } = await runningAd();
  assert.equal((await bill(invoiceId)).status, "paid");
  const day = yesterday();
  const plain = await recordPlays(screen, [{ creativeSha256: sha(9_999_999), startedAt: at(day + 1_000), durationMs: 5_000 }]);
  await fill(screen.id, "violation", 5_000, day, plain.recorded[0]!.reason);
  const over = await recordPlays(screen, [{ creativeSha256: sha(8_888_888), startedAt: at(day + 2_000), durationMs: 5_000 }]);
  assert.equal(over.recorded.length, 0);
  assert.equal(over.skipped, 1);
  await pullApproval(session({}), tid, "Wrong price shown");
  const other = await recordPlays(screen, [{ tid, creativeSha256: sha(7_777_777), startedAt: at(day + 3_000), durationMs: 5_000 }]);
  assert.equal(other.recorded.length, 1, "a reason not seen that day is kept");
  assert.notEqual(other.recorded[0]!.reason, plain.recorded[0]!.reason);
  // Other days are counted on their own.
  const nextDay = await recordPlays(screen, [{ creativeSha256: file, startedAt: at(Date.now() - 1_000), durationMs: 500 }]);
  assert.equal(nextDay.recorded.length, 1);
});

test("good plays stop at 20,000 a day, above a 5 second spot shown all day", async () => {
  const { screen, tid, file } = await runningAd();
  const today = Math.floor(Date.now() / DAY) * DAY;
  const count = (n: number) => fill(screen.id, "played", n, today - 30 * DAY, null);
  await count(17_280);
  const counted = await governanceStore().countLedger({ screenId: screen.id, playedFrom: at(today - 30 * DAY), playedTo: at(today - 29 * DAY - 1) });
  assert.equal(counted.played, 17_280);
  // Today's record is full: a further good play is answered as skipped, not lost silently and not an error.
  await governanceStore().appendLedger(Array.from({ length: 20_000 }, () => ({ screenId: screen.id, tid, creativeSha256: file, playedAt: at(today), durationMs: 0, outcome: "played" as const, reason: null, recordedAt: at(today) })));
  const result = await recordPlays(screen, [{ tid, creativeSha256: file, startedAt: at(Date.now()), durationMs: 5_000 }]);
  assert.equal(result.recorded.length, 0);
  assert.equal(result.skipped, 1);
});
