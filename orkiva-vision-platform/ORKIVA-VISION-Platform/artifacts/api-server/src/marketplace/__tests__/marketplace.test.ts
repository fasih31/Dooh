import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { signingKey } from "../../governance/keys";
import { GovernanceError, recordPlays, registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests, recordStore } from "../records";
import { spaceOf } from "../spaces";
import { setListing } from "../commerce";
import { decideSubmission, listSubmissions, submitAd } from "../submissions";
import { alertsForScreen, endAlert, issueAlert, verifyAlert } from "../alerts";
import { brandResults, governmentReport, healthReasons, hourlyPrices, hourlyPricing, screenHealth } from "../insights";
import { askOrkiva, askSupport, listTickets, looksLikeBrief, matchActions, openTicket, replyTicket, searchHelp } from "../assistant";

process.env["ORKIVA_AI_DISABLED"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-publisher", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-smb", role: "Advertiser — Individual / SMB", portal: "advertiser", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee" });
const team = session({ sub: "usr-admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;
// One starting time for the whole file, so two dates N days apart are exactly N days apart.
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function screen(area = "Dubai Marina", permit = true) {
  const made = await registerScreen(owner, { name: `Screen ${area}`, area, venue: "Mall", permitRef: permit ? "DM-1" : undefined, permitExpiresOn: permit ? inDays(200).slice(0, 10) : undefined }, false);
  if (permit) await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed: 500, slots: 6 });
  return made;
}

test("each person lands in exactly one of four spaces", () => {
  assert.equal(spaceOf(regulator), "government");
  assert.equal(spaceOf(owner), "owners");
  assert.equal(spaceOf(session({ role: "Publisher Finance User", organizationId: "org-marina" })), "owners");
  assert.equal(spaceOf(brand), "brands");
  assert.equal(spaceOf(session({ role: "Finance / Billing User", organizationId: "org-northstar" })), "brands");
  assert.equal(spaceOf(team), "team");
  assert.equal(spaceOf(session({ role: "Support Agent", organizationId: "org-orkiva-ops" })), "team");
});

test("a brand sends an ad, the regulator approves it, and it plays only then", async () => {
  const { screen: s } = await screen();
  const sent = await submitAd(brand, { title: "Winter sale", copy: "Winter sale at Northstar", dataUrl: png, screens: [s.id], validFrom: new Date().toISOString(), validTo: inDays(10) });
  assert.equal(sent.status, "waiting");
  assert.equal(sent.data.check.ai.mode, "rules");
  assert.equal((await listSubmissions(brand)).length, 1);
  const [forReviewer] = await listSubmissions(regulator);
  assert.deepEqual((forReviewer!.data as { places?: Array<{ name: string; area: string; venue: string }> }).places?.map((p) => [p.name, p.area, p.venue]), [[s.name, "Dubai Marina", "Mall"]], "the reviewer sees where it would show");
  assert.equal((await listSubmissions(otherBrand)).length, 0, "another brand can't see it");
  await assert.rejects(listSubmissions(owner), GovernanceError);
  await assert.rejects(decideSubmission(brand, sent.id, { decision: "approve" }), GovernanceError);
  const decided = await decideSubmission(regulator, sent.id, { decision: "approve" });
  assert.equal(decided.status, "approved");
  const approval = await governanceStore().getApproval(decided.data.decision!.tid!);
  assert.ok(approval);
  assert.deepEqual(approval.claims.screens, [s.id]);
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "refuse", note: "too late" }), /already/);
});

test("a refusal needs a reason, and a screen without a permit can't be picked", async () => {
  const { screen: s } = await screen();
  const { screen: bare } = await screen("Deira", false);
  await assert.rejects(submitAd(brand, { title: "Ad", dataUrl: png, screens: [bare.id], validTo: inDays(5) }), /permit/);
  await assert.rejects(submitAd(owner, { title: "Ad", dataUrl: png, screens: [s.id], validTo: inDays(5) }), GovernanceError);
  const sent = await submitAd(brand, { title: "Ad", dataUrl: png, screens: [s.id], validTo: inDays(5) });
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "refuse", note: "" }), /why/);
  assert.equal((await decideSubmission(regulator, sent.id, { decision: "refuse", note: "Claim needs proof" })).status, "refused");
});

test("emergency messages are signed, reach the chosen areas and can be ended", async () => {
  const { screen: marina } = await screen("Dubai Marina");
  const { screen: deira } = await screen("Deira");
  await assert.rejects(issueAlert(owner, { headline: "x", message: "y", minutes: 5 }), GovernanceError);
  const words = { headline: "Storm warning", message: "Stay indoors until 6 PM.", headlineAr: "تحذير من عاصفة", messageAr: "ابقوا في الداخل", minutes: 30 };
  const refused = (code: string) => (error: unknown) => error instanceof GovernanceError && error.code === code;
  await assert.rejects(issueAlert(regulator, { ...words, headlineAr: "", areas: ["Deira"] }), refused("ALERT_FIELDS_REQUIRED"), "Arabic is needed, like English");
  await assert.rejects(issueAlert(regulator, { ...words, messageAr: "Stay in", areas: ["Deira"] }), refused("ALERT_ARABIC"));
  await assert.rejects(issueAlert(regulator, words), refused("ALERT_WHERE"), "no area picked never means every screen by accident");
  assert.equal((await issueAlert(regulator, { ...words, everyScreen: true })).data.claims.screens.length, 2);
  for (const row of await recordStore().list("alert")) await endAlert(regulator, row.id);
  const alert = await issueAlert(regulator, { ...words, areas: ["Deira"] });
  const claims = verifyAlert(alert.data.token, signingKey().publicKey);
  assert.ok(claims);
  assert.deepEqual(claims.screens, [deira.id]);
  assert.equal((await alertsForScreen(deira.id)).length, 1);
  assert.equal((await alertsForScreen(marina.id)).length, 0);
  const tampered = alert.data.token.replace(/\.([^.]+)\./, (_m, p: string) => `.${p.slice(0, -2)}xx.`);
  assert.equal(verifyAlert(tampered, signingKey().publicKey), null);
  await endAlert(regulator, alert.id);
  assert.equal((await alertsForScreen(deira.id)).length, 0);
});

test("reports, results and health add up the same plays", async () => {
  const { screen: s, deviceKey } = await screen();
  const sent = await submitAd(brand, { title: "Ad", dataUrl: png, screens: [s.id], validFrom: new Date().toISOString(), validTo: inDays(5) });
  const decided = await decideSubmission(regulator, sent.id, { decision: "approve" });
  const approval = (await governanceStore().getApproval(decided.data.decision!.tid!))!;
  const device = (await governanceStore().getScreen(deviceKey.split(".")[0]!))!;
  await recordPlays(device, [
    { tid: approval.tid, creativeSha256: approval.claims.creativeSha256, startedAt: new Date(Date.now() + 1_000).toISOString(), durationMs: 10_000 },
    { tid: approval.tid, creativeSha256: approval.claims.creativeSha256, startedAt: new Date(Date.now() + 12_000).toISOString(), durationMs: 10_000 },
    { tid: null, creativeSha256: "b".repeat(64), startedAt: new Date(Date.now() - 20_000).toISOString(), durationMs: 5_000 },
  ]);
  const report = await governmentReport(regulator, { days: 7 });
  assert.equal(report.totals.screens, 1);
  assert.equal(report.totals.plays, 2);
  assert.equal(report.totals.violations, 1);
  assert.equal(report.totals.approvalsIssued, 1);
  assert.equal(report.ai.mode, "rules");
  await assert.rejects(governmentReport(brand, {}), GovernanceError);

  const results = await brandResults(brand, { days: 7 });
  assert.equal(results.ads.length, 1);
  assert.equal(results.ads[0]!.plays, 2);
  assert.equal((await brandResults(otherBrand, {})).ads.length, 0);

  const health = await screenHealth(owner);
  assert.equal(health.screens.length, 1);
  assert.ok(health.screens[0]!.reasons.some((r) => r.code === "violations"));
  assert.equal(health.screens[0]!.state, "problem");
  await assert.rejects(screenHealth(brand), GovernanceError);
});

test("health reasons cover offline, signatures and permits", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  const base = { id: "scr-aaaaaaaaaa", name: "S", area: "A", venue: "V", ownerOrganizationId: "o", ownerOrganizationName: "O", deviceSecretHash: "", registeredAt: "", registeredBy: "", permitReview: "accepted" as const };
  const offline = healthReasons({ ...base, permitRef: "P", permitExpiresOn: "2026-12-20", lastSeenAt: "2026-12-11T07:00:00Z", lastReport: { playingTid: null, playerVersion: null, canVerify: false } }, [], [], now);
  const codes = offline.map((r) => r.code);
  assert.ok(codes.includes("offline"));
  assert.ok(codes.includes("cannot_verify"));
  assert.ok(codes.includes("permit_expiring"));
  assert.match(offline.find((r) => r.code === "offline")!.text, /3 hours/);
  const fine = healthReasons({ ...base, permitRef: "P", permitExpiresOn: "2027-12-20", lastSeenAt: "2026-12-11T09:59:30Z", lastReport: null }, [], [], now);
  assert.deepEqual(fine, []);
});

test("hourly prices stay within the floor's band and model nudges are capped", () => {
  const busy = Array.from({ length: 24 }, (_v, h) => (h === 19 ? 1 : h === 3 ? 0 : 0.5));
  const prices = hourlyPrices(20, busy);
  assert.equal(prices[19]!.band, "peak");
  assert.equal(prices[19]!.cpm, 26);
  assert.equal(prices[3]!.band, "quiet");
  assert.equal(prices[3]!.cpm, 13);
  const nudged = hourlyPrices(20, busy, { peak: 50 });
  assert.equal(nudged[19]!.cpm, 28.6, "a +50% nudge is capped at +10%");
});

test("Ask ORKIVA routes in English and Arabic, and prefills a brief", async () => {
  assert.equal(matchActions("government", "send an emergency alert to Deira")[0]?.id, "emergency");
  assert.equal(matchActions("owners", "my screen is offline")[0]?.id, "health");
  assert.equal(matchActions("brands", "أريد خطة حملة")[0]?.id, "plan");
  assert.ok(looksLikeBrief("50 screens in Dubai Marina for two weeks, AED 40,000"));
  const answer = await askOrkiva(brand, "50 screens in Dubai Marina for two weeks, AED 40,000");
  assert.equal(answer.actions[0]!.id, "plan");
  assert.match(answer.actions[0]!.path, /^\/send-ad\?ask=50%20screens/);
  const gov = await askOrkiva(regulator, "show me violations by area");
  assert.equal(gov.actions[0]!.path, "/area-reports");
});

test("support answers from help articles and hands the rest to a person", async () => {
  assert.equal(searchHelp("owners", "my screen is offline")[0]?.id, "offline");
  const known = await askSupport(brand, "how long does approval take?");
  assert.equal(known.answered, true);
  const unknown = await askSupport(brand, "can you sponsor my football team");
  assert.equal(unknown.answered, false);
  const ticket = await openTicket(brand, { subject: "Invoice question", message: "Where is my November invoice?" });
  assert.equal((await listTickets(brand)).length, 1);
  assert.equal((await listTickets(otherBrand)).length, 0);
  assert.equal((await listTickets(team)).length, 1);
  await assert.rejects(replyTicket(otherBrand, ticket.id, { message: "hi" }), GovernanceError);
  const replied = await replyTicket(team, ticket.id, { message: "It's under Billing now." });
  assert.equal(replied.status, "answered");
  assert.equal(replied.data.messages.at(-1)!.from, "team");
});

test("one approval over two areas counts once in the city totals", async () => {
  const marina = await screen("Dubai Marina");
  const deira = await screen("Deira");
  const sent = await submitAd(brand, { title: "Two areas", dataUrl: png, screens: [marina.screen.id, deira.screen.id], validFrom: inDays(0.01), validTo: inDays(3) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const report = await governmentReport(regulator, { days: 7 });
  assert.equal(report.areas.filter((a) => a.approvalsIssued === 1).length, 2);
  assert.equal(report.totals.approvalsIssued, 1);
});

test("two regulators deciding the same ad at once give one decision", async () => {
  const s = (await screen()).screen;
  const sent = await submitAd(brand, { title: "Race", dataUrl: png, screens: [s.id], validFrom: inDays(0.01), validTo: inDays(3) });
  const results = await Promise.allSettled([
    decideSubmission(regulator, sent.id, { decision: "approve" }),
    decideSubmission(regulator, sent.id, { decision: "refuse", note: "Wrong permit number" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await governanceStore().listApprovals()).length, 1 - results.findIndex((r) => r.status === "fulfilled"));
});

test("a screen is priced in its own country, wherever most of the owner's screens are", async () => {
  await screen("Dubai Marina");
  await screen("Downtown Dubai");
  const made = [];
  for (const area of ["Jeddah Corniche", "Riyadh Olaya"]) {
    const one = await registerScreen(owner, { name: `Screen ${area}`, area, venue: "Mall", country: "SA", permitRef: "SA-1", permitExpiresOn: inDays(200).slice(0, 10) }, false);
    await setListing(owner, one.screen.id, { dailyAed: 900, slots: 6, country: "SA", latitude: 21.54, longitude: 39.15 });
    made.push(one.screen);
  }
  const ask = { category: "Mall", location: "Jeddah Corniche", footfall: 20_000 };
  const jeddah = await hourlyPricing(owner, { ...ask, screenId: made[0]!.id });
  assert.equal(jeddah.currency, "SAR");
  assert.deepEqual(jeddah.weekendDays, [5, 6], "the Saudi weekend is Friday and Saturday");
  assert.match(jeddah.explanation, /Friday and Saturday/);
  assert.ok(!jeddah.floor.adjustments.join(" ").includes("AED"));
  assert.ok(jeddah.floor.suggestedCpm > 0);
  // A screen that isn't listed yet follows the country the owner picks.
  assert.equal((await hourlyPricing(owner, { ...ask, country: "SA" })).currency, "SAR");
  assert.equal((await hourlyPricing(owner, { ...ask, location: "Dubai Marina", country: "AE" })).currency, "AED");
});

test("with too few similar screens to compare with, the suggestion starts from the owner's own price", async () => {
  const one = async (name: string, venue: string, dailyAed: number) => {
    const made = await registerScreen(owner, { name, area: "Jeddah Corniche", venue, country: "SA", permitRef: "SA-1", permitExpiresOn: inDays(200).slice(0, 10) }, false);
    await setListing(owner, made.screen.id, { dailyAed, slots: 4, country: "SA", latitude: 21.54, longitude: 39.15, dailyViews: 20_000 });
    return made.screen;
  };
  const road = await one("Road screen", "Roadside", 1000);
  await one("Office lobby", "Office tower", 5000);
  const ask = { category: "Outdoor / Roadside", location: "Jeddah Corniche", footfall: 20_000 };
  const priced = await hourlyPricing(owner, { ...ask, screenId: road.id });
  assert.equal(priced.floor.basis, "own price");
  assert.equal(priced.floor.suggestedCpm, 200, "SAR 1,000 a day for a quarter of 20,000 views");
  const fresh = await hourlyPricing(owner, { ...ask, country: "SA" });
  assert.deepEqual([fresh.floor.basis, fresh.floor.suggestedCpm], ["none", 0]);
});
