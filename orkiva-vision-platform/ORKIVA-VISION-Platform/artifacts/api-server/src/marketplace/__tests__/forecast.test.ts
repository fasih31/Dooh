import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { quoteFor, setListing } from "../commerce";
import { forecastFor } from "../forecast";
import { brandResults } from "../insights";
import { bookedShare, hourCover, PROFILES, weekendDays, weekShare } from "../footfall";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-other", name: "Omar", role: "Campaign Manager", portal: "advertiser", organizationId: "org-other", organizationName: "Other Brand" });
const DAY = 86_400_000;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listed(name: string, venue: string, details: Record<string, unknown>) {
  const { screen } = await registerScreen(owner, { name, area: "Dubai Marina", venue, permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 500, ...details });
  return screen;
}

test("busy hours count for more than quiet ones, and weekends follow each country", () => {
  assert.equal(hourCover({ start: "18:30", end: "20:00" })[18], 0.5);
  assert.equal(hourCover({ start: "18:30", end: "20:00" })[19], 1);
  assert.equal(hourCover(null).every((value) => value === 1), true);
  // Six evening hours in a mall hold far more than a quarter of its people.
  const evening = bookedShare(PROFILES["retail"]!.weekday, null, { start: "17:00", end: "23:00" });
  const morning = bookedShare(PROFILES["retail"]!.weekday, null, { start: "05:00", end: "11:00" });
  assert.ok(evening > 0.4 && morning < 0.15, `${evening} ${morning}`);
  assert.equal(weekShare(PROFILES["retail"]!, null, undefined), 1);
  assert.deepEqual(weekendDays("AE"), [0, 6]);
  assert.deepEqual(weekendDays("SA"), [5, 6]);
});

test("a brand sees views a day, a range, its share of each screen's time and plays a day before booking", async () => {
  const mall = await listed("Atrium Screen", "Mall", { slots: 4, spotSeconds: 10, dailyViews: 40_000, openFrom: "10:00", openTo: "22:00" });
  const road = await listed("Bridge Screen", "Highway", { slots: 6, spotSeconds: 15 });
  // Another brand already holds one slot on the mall screen.
  await submitAd(otherBrand, { title: "Other", copy: "عرض", dataUrl: png, screens: [mall.id], validFrom: inDays(1), validTo: inDays(8) });

  const input = { screens: [mall.id, road.id], validFrom: inDays(1), validTo: inDays(8), dailyHours: { start: "18:00", end: "22:00" } };
  const forecast = await forecastFor(brand, input);
  const quote = await quoteFor(brand, input);
  assert.equal(forecast.views.expected, quote.views, "the forecast and the price quote agree");
  assert.equal(forecast.days, 7);
  assert.equal(forecast.daily.length, 7);
  assert.equal(forecast.daily.filter((day) => day.weekend).length, 2);
  assert.ok(Math.abs(forecast.daily.reduce((sum, day) => sum + day.views, 0) - forecast.views.expected) <= 7);
  assert.ok(forecast.views.low < forecast.views.expected && forecast.views.high > forecast.views.expected);

  const atrium = forecast.screens.find((row) => row.id === mall.id)!;
  assert.equal(atrium.source, "owner");
  assert.equal(atrium.share, 0.25);
  assert.equal(atrium.otherAds, 1);
  assert.equal(atrium.shareIfNoMoreBook, 0.5, "only two ads are booked so far");
  assert.equal(atrium.playsPerDay, 360, "four hours in a 4-ad, 10-second rotation");
  assert.ok(atrium.peopleInHours > 40_000 * 4 / 12, "evening hours in a mall are busier than average");
  const bridge = forecast.screens.find((row) => row.id === road.id)!;
  assert.equal(bridge.source, "estimate");
  assert.equal(bridge.shareIfNoMoreBook, 1);
  assert.ok(forecast.notes.some((note) => note.includes("ORKIVA estimates")));
  assert.ok(forecast.busiestHours && forecast.busiestHours.start >= "18:00" && forecast.busiestHours.start <= "19:00");
  await assert.rejects(forecastFor(owner, input), /Prices are for brands/);
});

test("printed boards are the brand's alone all day", async () => {
  const board = await listed("Coast Road Board", "Highway billboard", { format: "printed", dailyViews: 20_000, minDays: 7, leadDays: 0, printAed: 900 });
  const forecast = await forecastFor(brand, { screens: [board.id], validFrom: inDays(1), validTo: inDays(8) });
  const row = forecast.screens[0]!;
  assert.deepEqual([row.format, row.share, row.playsPerDay, row.views], ["printed", 1, null, 140_000]);
  assert.equal(forecast.busiestHours, null);
});

test("results show each ad's share of everything played on its screens", async () => {
  const s = await listed("Atrium Screen", "Mall", { slots: 4 });
  const mine = await submitAd(brand, { title: "Mine", copy: "عرض", dataUrl: png, screens: [s.id], validFrom: new Date(startedAt - 3_600_000).toISOString(), validTo: inDays(5) });
  const theirs = await submitAd(otherBrand, { title: "Theirs", copy: "عرض", dataUrl: png, screens: [s.id], validFrom: new Date(startedAt - 3_600_000).toISOString(), validTo: inDays(5) });
  const a = await decideSubmission(regulator, mine.id, { decision: "approve" });
  const b = await decideSubmission(regulator, theirs.id, { decision: "approve" });
  const at = new Date(startedAt - 60_000).toISOString();
  await governanceStore().appendLedger([
    { screenId: s.id, tid: a.data.decision!.tid!, creativeSha256: a.data.sha256, playedAt: at, durationMs: 30_000, outcome: "played", reason: null, recordedAt: at },
    { screenId: s.id, tid: b.data.decision!.tid!, creativeSha256: b.data.sha256, playedAt: at, durationMs: 90_000, outcome: "played", reason: null, recordedAt: at },
  ]);
  const results = await brandResults(brand, { days: 7 });
  assert.equal(results.ads[0]!.shareOfScreenTime, 0.25);
});
