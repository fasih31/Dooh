import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { issueApproval, manifestFor, registerScreen, reviewPermit, uploadCreative } from "../../governance/service";
import { governanceStore } from "../../governance/store";
import { setRecordStoreForTests } from "../records";
import { decideSubmission, listSubmissions, sendChanges, submitAd } from "../submissions";
import { setListing } from "../commerce";
import { checkAd, mediaFacts, previewAdCheck } from "../brand-safety";
import { brandResults, screenHealth } from "../insights";
import { bookableScreens } from "../submissions";
import { asInventory } from "../../ai/inventory-source";
import { checkLegibility } from "../../ai/legibility";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
delete process.env["ORKIVA_LIVE_SIGNALS"];

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const mall = session({ sub: "usr-mall", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const brand = session({ sub: "usr-advertiser", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const code = (wanted: string) => (error: unknown) => (error as { code?: string }).code === wanted;

function pngOf(width: number, height: number) {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(width, 16); head.writeUInt32BE(height, 20);
  return Buffer.concat([head, Buffer.from("rest-of-picture")]);
}
const dataUrl = `data:image/png;base64,${pngOf(1920, 1080).toString("base64")}`;

beforeEach(() => { setGovernanceStoreForTests(createMemoryStore()); setRecordStoreForTests(null); });

async function listed(name = "Atrium", details: Record<string, unknown> = { resolution: "1920x1080", orientation: "landscape" }) {
  const { screen } = await registerScreen(mall, { name, area: "Dubai Marina", venue: "Mall", permitRef: `P-${name}`, permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(mall, screen.id, { dailyAed: 500, slots: 4, ...details });
  return screen;
}
const ad = (screen: string, over: Record<string, unknown> = {}) => ({ title: "Winter coats", copy: "Winter coats معاطف الشتاء", dataUrl, screens: [screen], validFrom: inDays(2), validTo: inDays(9), ...over });

test("an ad for something that can't run here is stopped before anything is held, on the check and on sending", async () => {
  const screen = await listed();
  const check = await previewAdCheck(brand, { screens: [screen.id], title: "Friday", copy: "Cold vodka فودكا" });
  assert.equal(check.banned?.nouns[0], "alcohol");
  assert.match(check.summary, /can't be sent/);
  // It isn't put to the brand as a screen to remove.
  assert.equal(check.blockedScreens.length, 0);
  await assert.rejects(submitAd(brand, ad(screen.id, { copy: "كازينو" })), code("AD_BANNED"));
  assert.equal((await listSubmissions(brand)).length, 0);
  assert.equal((await previewAdCheck(brand, { screens: [screen.id], title: "Dress", copy: "Wine-red dress فستان" })).banned, undefined);
});

test("topics that usually need an ad permit ask for its number, and the reviewer gets it", async () => {
  const screen = await listed();
  const check = await previewAdCheck(brand, { screens: [screen.id], title: "Clinic", copy: "Dental clinic عيادة أسنان" });
  assert.equal(check.permitNeeded, true);
  assert.equal((await previewAdCheck(brand, { screens: [screen.id], title: "Coats", copy: "Coats معاطف" })).permitNeeded, undefined);
  const clinic = { copy: "Dental clinic عيادة أسنان" };
  const sent = await submitAd(brand, ad(screen.id, { ...clinic, adPermit: " MOH  12/34-A " }));
  assert.equal(sent.data.adPermit, "MOH 12/34-A");
  assert.ok(sent.data.check.findings.some((finding) => finding.permit));
  await assert.rejects(submitAd(brand, ad(screen.id, { ...clinic, adPermit: "<b>1</b>" })), code("AD_PERMIT_INVALID"));

  // Without one it still goes to the reviewer, who can ask for it; adding just the number counts as the change.
  const without = await submitAd(brand, ad(screen.id, clinic));
  assert.equal(without.data.adPermit, undefined);
  await decideSubmission(regulator, without.id, { decision: "changes", note: "Add the health permit number" });
  const back = await sendChanges(brand, without.id, { adPermit: "DHA-99" });
  assert.equal(back.data.adPermit, "DHA-99");
  assert.deepEqual(back.data.fixOf!.changes.map((change) => [change.what, change.after]), [["permit", "DHA-99"]]);
});

test("the plan's ages are kept with the ad, and a product that isn't for under-18s is flagged", async () => {
  const screen = await listed();
  const sent = await submitAd(brand, ad(screen.id, { targetAge: { min: 12, max: 17 } }));
  assert.deepEqual(sent.data.targetAge, { min: 12, max: 17 });
  const drink = await submitAd(brand, ad(screen.id, { copy: "Energy drink مشروب طاقة", targetAge: { min: 12, max: 17 } }));
  assert.ok(drink.data.check.findings.some((finding) => finding.ruleId === "not-for-minors"));
  assert.equal((await submitAd(brand, ad(screen.id, { targetAge: { min: "x" } }))).data.targetAge, undefined);
});

test("a moment with no readings is refused before anything is booked; one the server works out is taken", async () => {
  const screen = await listed();
  await assert.rejects(submitAd(brand, ad(screen.id, { moment: { action: "show", text: "above 38 degrees" } })), code("MOMENT_NO_DATA"));
  await assert.rejects(submitAd(brand, ad(screen.id, { moment: { action: "show", text: "when Al Ain wins" } })), code("MOMENT_NO_DATA"));
  assert.equal((await listSubmissions(brand)).length, 0);
  const sent = await submitAd(brand, ad(screen.id, { moment: { action: "pause", text: "during prayer times" } }));
  assert.equal(sent.data.moment?.description, "Pause the ad when it's prayer time.");
});

test("fixing a refused ad keeps its moment exactly", async () => {
  const screen = await listed();
  const moment = { action: "show", text: "between 22:00 and 04:00 on weekends" };
  const dates = { validFrom: inDays(2), validTo: inDays(9) };
  const sent = await submitAd(brand, ad(screen.id, { moment, ...dates }));
  await decideSubmission(regulator, sent.id, { decision: "refuse", note: "Change the headline" });
  // The booking page sends back what was saved: the conditions, with their description as the words.
  const saved = sent.data.moment!;
  const fixed = await submitAd(brand, ad(screen.id, { copy: "New coats معاطف جديدة", ...dates, fixes: sent.id, moment: { action: saved.action, text: saved.description, conditions: saved.conditions } }));
  assert.deepEqual(fixed.data.moment, saved);
  assert.deepEqual(fixed.data.fixOf!.changes.map((change) => change.what), ["words"]);
});

test("a square picture is called square", async () => {
  const wide = await listed("Wide");
  const tall = await listed("Tall", { resolution: "1080x1920", orientation: "portrait" });
  const media = mediaFacts(pngOf(1080, 1080), "image/png");
  const titles = async (id: string) => (await checkAd({ screens: [id], text: "قهوة", media })).findings.map((finding) => finding.title);
  assert.ok((await titles(wide.id)).includes("Landscape screens, square ad"));
  assert.ok((await titles(tall.id)).includes("Portrait screens, square ad"));
  const square = await listed("Square", { resolution: "1080x1080" });
  assert.ok(!(await titles(square.id)).some((title) => /square/.test(title)));
});

test("the readability check and the AI planner work on the listed screens", async () => {
  const wall = await listed("Wall", { resolution: "1920x1080", orientation: "landscape", widthM: 4, heightM: 2.25, dailyViews: 20_000 });
  const inventory = (await bookableScreens()).map(asInventory);
  assert.deepEqual(inventory.map((screen) => screen.id), [wall.id]);
  const screen = inventory[0]!;
  assert.ok(screen.cpm > 0 && screen.footfall > 0 && screen.verified && screen.availableSlots === 4);
  assert.equal(screen.country, "AE");
  const result = checkLegibility({ headline: "Winter coats", headlineSizePercent: 14, textColour: "#fff", backgroundColour: "#000", physicalHeightM: screen.heightM!, screen: { id: screen.id, name: screen.name, category: screen.category, resolution: screen.resolution, orientation: screen.orientation } });
  assert.equal(result.assumptions.physicalHeightM, 2.25);
  assert.ok(result.checks.length >= 4);
});

test("an ad waiting for its moment isn't reported as a broken screen", async () => {
  const screen = await listed();
  const creative = await uploadCreative(brand, { title: "Night offer", dataUrl });
  // Hours that are never now: an hour ago until half an hour ago, in the UAE.
  const clock = (minutes: number) => new Date(Date.now() + 4 * 3_600_000 + minutes * 60_000).toISOString().slice(11, 16);
  const approval = await issueApproval(regulator, { creativeId: creative.id, screens: [screen.id], validFrom: inDays(-1), validTo: inDays(5), moment: { action: "show", text: `between ${clock(-60)} and ${clock(-30)}` } });
  await governanceStore().touchScreen(screen.id, new Date().toISOString(), { playingTid: null, playerVersion: null, canVerify: true });

  const results = await brandResults(brand, { days: 7 });
  const row = results.ads.find((item) => item.tid === approval.tid)!;
  assert.equal(row.waitingForMoment, true);
  assert.ok(results.tips.some((tip) => /waiting for its moment/.test(tip)));
  assert.ok(!results.tips.some((tip) => /offline/.test(tip)));

  const health = await screenHealth(mall);
  assert.equal(health.screens[0]!.state, "good");
  assert.deepEqual(health.screens[0]!.reasons.map((reason) => reason.code), ["waiting_moment"]);
  const manifest = await manifestFor((await governanceStore().getScreen(screen.id))!);
  assert.equal(manifest.items.length, 0);
  assert.equal(manifest.waiting.moment, 1);

  // An ad with no moment and no plays is still worth a look.
  await issueApproval(regulator, { creativeId: creative.id, screens: [screen.id], validFrom: inDays(-1), validTo: inDays(5) });
  assert.ok((await brandResults(brand, { days: 7 })).tips.some((tip) => /1 running ad has no plays yet/.test(tip)));
  assert.ok((await screenHealth(mall)).screens[0]!.reasons.some((reason) => reason.code === "no_plays" && /^1 approved ad/.test(reason.text)));
});
