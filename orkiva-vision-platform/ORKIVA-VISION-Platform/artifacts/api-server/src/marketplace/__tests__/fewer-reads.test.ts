// Prices, suggestions, results and the public list read what they need once, however many screens are involved.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { recordPlays, reviewPermit } from "../../governance/service";
import { governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { closeDays } from "../availability";
import { payInvoice, publicMarketScreens, quoteFor, setListing } from "../commerce";
import { brandResults } from "../insights";
import { bookingScreens } from "../packages";
import { recordStore, setRecordStoreForTests } from "../records";
import { submitAd } from "../submissions";
import { swapsFor } from "../swaps";
import { approvedAd, brand, freshStores, inDays, listed, otherBrand, otherOwner, owner, picture, regulator } from "./support/people";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
beforeEach(freshStores);

/** Counts the reads of both stores while some work runs. */
async function reads(work: () => Promise<unknown>): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const count = (name: string) => { counts[name] = (counts[name] ?? 0) + 1; };
  const [governance, records] = [governanceStore(), recordStore()];
  const counted = <T extends object>(store: T, label: string): T => new Proxy(store, {
    get(target, name) {
      const value = Reflect.get(target, name) as unknown;
      return typeof value !== "function" ? value : (...args: unknown[]) => { count(label === "records" ? `${String(name)} ${String(args[0])}` : String(name)); return (value as (...a: unknown[]) => unknown)(...args); };
    },
  });
  setGovernanceStoreForTests(counted(governance, "governance"));
  setRecordStoreForTests(counted(records, "records"));
  try { await work(); } finally { setGovernanceStoreForTests(governance); setRecordStoreForTests(records); }
  return counts;
}

async function many(count: number) {
  const screens: string[] = [];
  for (let i = 0; i < count; i += 1) screens.push(await listed({ name: `Screen ${i}`, slots: 1 }));
  return screens;
}

test("a price for thirty screens reads the screens, the listings and the bookings once each", async () => {
  const screens = await many(30);
  const seen = await reads(() => quoteFor(brand, { screens, validFrom: inDays(2), validTo: inDays(4) }));
  assert.deepEqual([seen["getScreens"], seen["getScreen"], seen["getMany listing"], seen["get listing"], seen["list booking"]], [1, undefined, 1, undefined, 1]);
});

test("suggestions for busy screens read the bookings a few times, not once for every try", async () => {
  const screens = await many(30);
  const picked = screens.slice(0, 12);
  await submitAd(otherBrand, { title: "Busy", dataUrl: picture(), screens: picked, validFrom: inDays(5), validTo: inDays(7) });
  let answer: Awaited<ReturnType<typeof swapsFor>> | undefined;
  const seen = await reads(async () => { answer = await swapsFor(brand, { screens: picked, validFrom: inDays(5), validTo: inDays(7) }); });
  assert.equal(answer!.dates.length, 3, "other dates are still found");
  assert.equal(answer!.swaps.length, 10, "at most ten screens get suggestions");
  assert.ok(answer!.swaps.every((swap) => swap.options.length === 3));
  assert.ok((seen["list booking"] ?? 0) <= 3, `${seen["list booking"]} reads of the bookings`);
  assert.ok((seen["getScreen"] ?? 0) + (seen["get listing"] ?? 0) === 0);
});

test("a screen closed past its permit gets suggestions too", async () => {
  const short = await listed({ name: "Short permit", permitDays: 5 });
  const other = await listed({ name: "Long permit" });
  const answer = await swapsFor(brand, { screens: [short], validFrom: inDays(8), validTo: inDays(9) });
  assert.deepEqual(answer.swaps[0]?.options.map((option) => option.id), [other]);
});

test("the public list is built once for many visitors and again as soon as a screen changes", async () => {
  const lobby = await listed();
  const builds = async (work: () => Promise<unknown>) => (await reads(work))["listScreens"] ?? 0;
  // The counting store is a new one, so the first visitor inside it always builds.
  assert.equal(await builds(async () => { await Promise.all([publicMarketScreens(), publicMarketScreens()]); await publicMarketScreens(); }), 1);
  await publicMarketScreens();
  await setListing(owner, lobby, { paused: true });
  assert.equal((await publicMarketScreens()).length, 0, "paused: gone at once");
  await setListing(owner, lobby, { paused: false });
  assert.equal((await publicMarketScreens()).length, 1);
  await reviewPermit(regulator, lobby, { decision: "refuse", note: "The permit was withdrawn" });
  assert.equal((await publicMarketScreens()).length, 0, "no permit: gone at once");
});

test("a brand's results read only the screens it booked", async () => {
  const mine = await listed({ name: "Mine" });
  const theirs = await listed({ name: "Theirs", by: otherOwner });
  const ad = await approvedAd([mine], inDays(0.0005), inDays(5));
  const other = await approvedAd([theirs, mine], inDays(0.0005), inDays(5), otherBrand);
  await payInvoice(brand, ad.invoiceId);
  await payInvoice(otherBrand, other.invoiceId);
  const store = governanceStore();
  const play = async (screen: string, tid: string, second: number) => recordPlays((await store.getScreen(screen))!, [{ tid, creativeSha256: (await store.getApproval(tid))!.claims.creativeSha256, startedAt: new Date(Date.now() + second * 1_000).toISOString(), durationMs: 10_000 }]);
  await play(mine, ad.tid, 60);
  await play(mine, other.tid, 80);
  await play(theirs, other.tid, 60);
  let results: Awaited<ReturnType<typeof brandResults>> | undefined;
  const seen = await reads(async () => { results = await brandResults(brand, { days: 7 }); });
  assert.equal(results!.ads.length, 1);
  assert.deepEqual([seen["listScreens"], seen["listApprovals"], seen["list listing"]], [undefined, undefined, undefined]);
});

test("the booking page gets free slots and packages with its screens", async () => {
  const lobby = await listed({ name: "Terminal 3", slots: 2 });
  await submitAd(brand, { title: "Now", dataUrl: picture(), screens: [lobby], validFrom: inDays(0), validTo: inDays(2) });
  await closeDays(owner, lobby, { from: inDays(30).slice(0, 10), to: inDays(31).slice(0, 10) });
  const all = await bookingScreens();
  assert.equal(all.screens[0]!.freeSlots, 1);
  assert.equal(typeof all.screens[0]!.place.latitude, "number");
  for (const pack of all.packages) assert.deepEqual(pack.screens, all.screens.filter((screen) => screen.packages.includes(pack.id)).map((screen) => screen.id));
  assert.ok(all.packages.length > 0);
  const none = await bookingScreens("no such place");
  assert.deepEqual([none.screens.length, none.packages.length], [0, all.packages.length]);
});
