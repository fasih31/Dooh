import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { setListing } from "../commerce";
import { forecastFor } from "../forecast";
import { brandResults } from "../insights";
import { gridFactor, powerOf } from "../carbon";
import { noDetails } from "../commerce";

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

test("a screen's power comes from the owner's figure, else its size, else a typical screen", () => {
  const mall = { name: "Atrium Screen", venue: "Mall" };
  const road = { name: "Bridge Screen", venue: "Highway" };
  assert.deepEqual(powerOf(mall, { ...noDetails, powerW: 320 }), { watts: 320, basis: "owner" });
  assert.deepEqual(powerOf(mall, { ...noDetails, widthM: 2, heightM: 1 }), { watts: 500, basis: "size" });
  assert.deepEqual(powerOf(road, noDetails), { watts: 8100, basis: "typical" }, "a 6 x 3 m roadside screen");
  assert.deepEqual(powerOf(road, { ...noDetails, format: "printed", lit: false }), { watts: 0, basis: "unlit" });
  assert.deepEqual(powerOf(road, { ...noDetails, format: "printed", lit: true, widthM: 6, heightM: 3 }), { watts: 1080, basis: "size" });
  assert.equal(gridFactor("AE").kgPerKwh, 0.41);
  process.env["ORKIVA_GRID_KG_PER_KWH_SA"] = "0.5";
  assert.deepEqual(gridFactor("SA"), { kgPerKwh: 0.5, source: "set" });
  delete process.env["ORKIVA_GRID_KG_PER_KWH_SA"];
  assert.equal(gridFactor("SA").kgPerKwh, 0.57);
});

test("a brand sees the energy and CO2 of its share of the screens before booking", async () => {
  const mall = await listed("Atrium Screen", "Mall", { slots: 4, spotSeconds: 10, dailyViews: 40_000, openFrom: "10:00", openTo: "22:00", widthM: 2, heightM: 1 });
  const road = await listed("Bridge Screen", "Highway", { slots: 6, spotSeconds: 15, powerW: 6000 });
  const forecast = await forecastFor(brand, { screens: [mall.id, road.id], validFrom: inDays(1), validTo: inDays(8), dailyHours: { start: "18:00", end: "22:00" } });
  const atrium = forecast.screens.find((row) => row.id === mall.id)!;
  // 500 W for 4 hours a day over 7 days, and the brand has a quarter of the screen's time.
  assert.deepEqual([atrium.watts, atrium.powerBasis, atrium.kWh], [500, "size", 3.5]);
  assert.ok(Math.abs(atrium.kgCo2e - 3.5 * 0.41) < 0.01);
  const bridge = forecast.screens.find((row) => row.id === road.id)!;
  assert.deepEqual([bridge.watts, bridge.powerBasis, bridge.kWh], [6000, "owner", 28], "6 kW, 4 h x 7 days, one sixth");
  assert.ok(Math.abs(forecast.carbon.kWh - 31.5) < 0.01);
  assert.equal(forecast.carbon.gridKgPerKwh, 0.41);
  assert.ok(forecast.carbon.gramsPerThousandViews! > 0);
  await assert.rejects(setListing(owner, mall.id, { powerW: 2 }), /average power/);
  await setListing(owner, mall.id, { powerW: "" });
  const again = await forecastFor(brand, { screens: [mall.id], validFrom: inDays(1), validTo: inDays(8), dailyHours: { start: "18:00", end: "22:00" } });
  assert.equal(again.screens[0]!.powerBasis, "size", "clearing the power falls back to the size");
});

test("an unlit printed board uses no power, and results count only the seconds an ad played", async () => {
  const board = await listed("Coast Road Board", "Highway billboard", { format: "printed", dailyViews: 20_000, minDays: 7, leadDays: 0 });
  const printed = await forecastFor(brand, { screens: [board.id], validFrom: inDays(1), validTo: inDays(8) });
  assert.deepEqual([printed.screens[0]!.watts, printed.carbon.kgCo2e], [0, 0]);

  const s = await listed("Atrium Screen", "Mall", { slots: 4, widthM: 2, heightM: 1 });
  const mine = await submitAd(brand, { title: "Mine", copy: "عرض", dataUrl: png, screens: [s.id], validFrom: new Date(startedAt - 3_600_000).toISOString(), validTo: inDays(5) });
  const a = await decideSubmission(regulator, mine.id, { decision: "approve" });
  const at = new Date(startedAt - 60_000).toISOString();
  await governanceStore().appendLedger([{ screenId: s.id, tid: a.data.decision!.tid!, creativeSha256: a.data.sha256, playedAt: at, durationMs: 3_600_000, outcome: "played", reason: null, recordedAt: at }]);
  const results = await brandResults(brand, { days: 7 });
  const carbon = results.ads[0]!.carbon!;
  assert.equal(carbon.kWh, 0.5, "one hour of play on a 500 W screen");
  assert.ok(Math.abs(carbon.kgCo2e - 0.205) < 0.01);
});
