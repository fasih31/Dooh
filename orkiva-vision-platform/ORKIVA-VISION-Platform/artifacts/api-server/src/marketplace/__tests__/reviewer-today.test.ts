import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { GovernanceError, recordPlays, registerScreen, reviewPermit, setRegulatorCountryLookup } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { recordRegulator, regulatorCountries } from "../regulators";
import { forgetApprovalAuthority, regulatorDisabled } from "../approval-authority";
import { resetCountriesForTests, updateCountry } from "../country-settings";
import { screenHealth } from "../insights";
import { reviewerToday } from "../reviewer-today";

process.env["ORKIVA_AI_DISABLED"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const uae = session({});
const saudi = session({ sub: "usr-gcam", organizationId: "org-gcam", organizationName: "Saudi reviewer" });
const gulf = session({ sub: "usr-gulf", organizationId: "org-gulf-office", organizationName: "Two-country office" });
const owner = session({ sub: "usr-publisher", name: "Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const superAdmin = session({ sub: "usr-super", name: "Maya", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const code = (expected: string) => (error: unknown) => error instanceof GovernanceError && error.code === expected;

beforeEach(async () => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  forgetApprovalAuthority();
  await resetCountriesForTests();
  setRegulatorCountryLookup(regulatorCountries);
  await recordRegulator(saudi.organizationId, saudi.organizationName, ["SA"], "Admin");
  await recordRegulator(uae.organizationId, uae.organizationName, ["AE"], "Admin");
  await recordRegulator(gulf.organizationId, gulf.organizationName, ["AE", "SA"], "Admin");
});

async function screenIn(country: "AE" | "SA", area: string, checked = true) {
  const made = await registerScreen(owner, { name: `Screen ${area}`, area, venue: "Mall", country, permitRef: `P-${area}`, permitExpiresOn: inDays(300).slice(0, 10) }, false);
  if (checked) await reviewPermit(country === "SA" ? saudi : uae, made.screen.id, { decision: "accept" });
  return made.screen;
}

async function waitingAd(id: string, country: "AE" | "SA") {
  const at = new Date().toISOString();
  await recordStore().put({ kind: "submission", id, organizationId: brand.organizationId, status: "waiting", data: { country, title: id }, createdAt: at, updatedAt: at });
}

async function unapprovedPlays(screenId: string, count: number) {
  const device = (await governanceStore().getScreen(screenId))!;
  await recordPlays(device, Array.from({ length: count }, (_, i) => ({ tid: null, creativeSha256: String(i).repeat(64), startedAt: new Date(Date.now() - (i + 1) * 60_000).toISOString(), durationMs: 5_000 })));
}

test("Today counts only the reviewer's own countries: ads, permits, screens with alerts and plays without an approval", async () => {
  const dubai = await screenIn("AE", "Dubai Marina");
  const riyadh = await screenIn("SA", "Riyadh Olaya");
  await screenIn("AE", "Jumeirah", false); // a permit waiting in the UAE
  await screenIn("SA", "Jeddah", false); // and one in Saudi Arabia
  await waitingAd("sub-ae-1", "AE");
  await waitingAd("sub-ae-2", "AE");
  await waitingAd("sub-sa-1", "SA");
  await unapprovedPlays(dubai.id, 2);
  await unapprovedPlays(riyadh.id, 3);

  const dubaiToday = await reviewerToday(uae);
  assert.deepEqual(dubaiToday.countries, ["AE"]);
  assert.deepEqual(dubaiToday.orkivaCountries, []);
  assert.equal(dubaiToday.adsWaiting, 2);
  assert.equal(dubaiToday.permitsWaiting, 1);
  assert.equal(dubaiToday.playsWithoutApproval, 2);
  // The UAE office watches two screens; each has an alert (never connected, a permit waiting, plays without an approval).
  assert.equal(dubaiToday.screensWithAlerts, 2);

  const riyadhToday = await reviewerToday(saudi);
  assert.equal(riyadhToday.adsWaiting, 1);
  assert.equal(riyadhToday.permitsWaiting, 1);
  assert.equal(riyadhToday.playsWithoutApproval, 3);
  assert.equal(riyadhToday.screensWithAlerts, 2);

  // Nothing in it names a screen, an ad or a place.
  assert.deepEqual(Object.keys(dubaiToday).sort(), ["adsWaiting", "countries", "orkivaCountries", "permitsWaiting", "playsWithoutApproval", "screensWithAlerts", "since"]);

  // Screen health, where the alerts tile leads, counts the same screens for the office.
  const health = await screenHealth(uae);
  assert.equal(health.screens.length, 2);
  assert.equal(health.counts.attention + health.counts.problem, dubaiToday.screensWithAlerts);
  assert.ok(health.screens.every((s) => s.name !== `Screen Riyadh Olaya` && s.name !== "Screen Jeddah"));

  // Only reviewers see it.
  await assert.rejects(reviewerToday(owner), code("ROLE_FORBIDDEN"));
  await assert.rejects(reviewerToday(brand), code("ROLE_FORBIDDEN"));
});

test("a country on ORKIVA Verification has no government queue in Today", async () => {
  await screenIn("SA", "Riyadh Olaya");
  await screenIn("AE", "Jumeirah", false);
  await screenIn("SA", "Jeddah", false);
  await waitingAd("sub-ae-1", "AE");
  await waitingAd("sub-sa-1", "SA");
  await updateCountry(superAdmin, "SA", { approvalMode: "orkiva" });

  // An office for both countries now decides only the UAE's ads and permits, and is told Saudi Arabia is on ORKIVA Verification.
  const both = await reviewerToday(gulf);
  assert.deepEqual(both.countries, ["AE"]);
  assert.deepEqual(both.orkivaCountries, ["SA"]);
  assert.equal(both.adsWaiting, 1);
  assert.equal(both.permitsWaiting, 1);

  // The Saudi office has nothing to review at all: the server refuses it everywhere, Today included.
  assert.equal(await regulatorDisabled(saudi), true);
  await assert.rejects(reviewerToday(saudi), code("ROLE_DISABLED"));
});
