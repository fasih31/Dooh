import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { submitAd } from "../submissions";
import { setListing } from "../commerce";
import { checkAd, mediaFacts, myRules, previewAdCheck, setMyRules } from "../brand-safety";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const mall = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const roads = session({ sub: "usr-roads", role: "Publisher Operations User", portal: "publisher", organizationId: "org-roads", organizationName: "Road Screens" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const DAY = 86_400_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

/** A real PNG header: 1080 wide, 1920 tall. */
function pngOf(width: number, height: number) {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(width, 16); head.writeUInt32BE(height, 20);
  return Buffer.concat([head, Buffer.from("rest-of-picture")]);
}
const dataUrl = (bytes: Buffer, mime = "image/png") => `data:${mime};base64,${bytes.toString("base64")}`;

/** A tiny MP4 with a 30-second movie header and a 1920×1080 track. */
function mp4Of(seconds: number, width: number, height: number) {
  const box = (type: string, body: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32BE(8 + body.length, 0); head.write(type, 4, "ascii"); return Buffer.concat([head, body]); };
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(seconds * 1000, 16);
  const tkhd = Buffer.alloc(84); tkhd.writeUInt32BE(width * 65536, 76); tkhd.writeUInt32BE(height * 65536, 80);
  const ftyp = box("ftyp", Buffer.from("isom\0\0\0\0isom"));
  return Buffer.concat([ftyp, box("moov", Buffer.concat([box("mvhd", mvhd), box("trak", box("tkhd", tkhd))]))]);
}

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listed(by: SessionClaims, name: string, venue: string, details: Record<string, unknown>) {
  const { screen } = await registerScreen(by, { name, area: "Dubai Marina", venue, permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(by, screen.id, { dailyAed: 500, ...details });
  return screen;
}

test("screen owners keep topics and named brands off their screens, and brands can't send ads that break them", async () => {
  const atrium = await listed(mall, "Atrium Screen", "Mall", { resolution: "1080x1920", orientation: "portrait" });
  const road = await listed(roads, "Sheikh Zayed Road", "Highway", { resolution: "1920x1080", orientation: "landscape" });

  const start = await myRules(mall);
  assert.equal(start.rules.protectKids, true);
  assert.deepEqual(start.rules.topics, []);
  assert.ok(start.topics.some((topic) => topic.id === "fast-food"));

  const saved = await setMyRules(mall, { topics: ["fast-food", "energy-drinks"], words: "Burger Barn\nCity Centre\n" });
  assert.deepEqual(saved.rules.words, ["Burger Barn", "City Centre"]);
  await assert.rejects(setMyRules(mall, { topics: ["anything"] }), /from the list/);
  await assert.rejects(setMyRules(brand, { topics: [] }), /Only screen owners/);
  await assert.rejects(myRules(brand), /Only screen owners/);

  const check = await previewAdCheck(brand, { screens: [atrium.id, road.id], title: "New burgers", copy: "Two burgers for 25. Only at Burger Barn. برجر" });
  assert.equal(check.blockedScreens.length, 1);
  assert.equal(check.blockedScreens[0]!.id, atrium.id);
  assert.ok(check.blockedScreens[0]!.reasons.some((reason) => reason.includes("fast food")));
  assert.ok(check.blockedScreens[0]!.reasons.some((reason) => reason.includes("Burger Barn")));
  assert.match(check.summary, /1 of 2 screens/);

  // A brand word doesn't match inside another word.
  const clean = await checkAd({ screens: [atrium.id], text: "Visit the city centrepiece" });
  assert.equal(clean.blockedScreens.length, 0);

  await assert.rejects(
    submitAd(brand, { title: "New burgers", copy: "Only at Burger Barn", dataUrl: dataUrl(pngOf(1920, 1080)), screens: [atrium.id, road.id], validTo: inDays(5) }),
    (error: Error & { code?: string }) => error.code === "OWNER_RULES" && /Atrium Screen/.test(error.message) && !/Sheikh Zayed/.test(error.message),
  );
  const sent = await submitAd(brand, { title: "New burgers", copy: "Only at Burger Barn عرض", dataUrl: dataUrl(pngOf(1920, 1080)), screens: [road.id], validTo: inDays(5) });
  assert.equal(sent.data.check.media?.width, 1920);
});

test("screens near schools and kids areas keep products that can't be shown to children off them", async () => {
  const school = await listed(mall, "School Gate", "Street", { nearby: ["school"] });
  const office = await listed(mall, "Office Lobby", "Tower", { nearby: ["offices"] });
  const vape = await checkAd({ screens: [school.id, office.id], text: "New vape flavours" });
  assert.deepEqual(vape.blockedScreens.map((screen) => screen.id), [school.id]);
  assert.match(vape.blockedScreens[0]!.reasons[0]!, /school or kids area/);

  await setMyRules(mall, { protectKids: false });
  const after = await checkAd({ screens: [school.id], text: "New vape flavours" });
  assert.equal(after.blockedScreens.length, 0, "the owner can turn the guard off");
});

test("the check reads the file's own size and length and compares them with each screen", async () => {
  assert.deepEqual([mediaFacts(pngOf(1080, 1920), "image/png").width, mediaFacts(pngOf(1080, 1920), "image/png").height], [1080, 1920]);
  const video = mediaFacts(mp4Of(30, 1920, 1080), "video/mp4");
  assert.deepEqual([video.kind, video.width, video.height, video.seconds], ["video", 1920, 1080, 30]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0xd0, 0x05, 0x00, 0x03]);
  assert.deepEqual([mediaFacts(jpeg, "image/jpeg").width, mediaFacts(jpeg, "image/jpeg").height], [1280, 720]);
  assert.equal(mediaFacts(Buffer.from("not a picture"), "image/png").width, null);

  const portrait = await listed(mall, "Lift Lobby", "Mall", { resolution: "1080x1920", spotSeconds: 10 });
  const road = await listed(roads, "Bridge Screen", "Highway bridge", { resolution: "1920x1080" });
  const check = await checkAd({ screens: [portrait.id, road.id], text: "Summer sale on every sofa chair table and lamp in the whole store now", media: video });
  const ids = check.findings.map((finding) => finding.id);
  assert.ok(ids.includes("shape-turned"), "a landscape video on a portrait screen");
  assert.ok(ids.includes("video-long-10"), "a 30-second video in a 10-second slot");
  assert.ok(ids.includes("roadside-words"), "too many words for the bridge");
  assert.ok(ids.includes("arabic"), "no Arabic in the UAE");
  assert.equal(check.findings.find((finding) => finding.id === "shape-turned")!.screens[0]!.id, portrait.id);
  assert.match(check.summary, /to fix/);
  assert.equal(check.blockedScreens.length, 0);

  // The browser can send the sizes it measured instead of the file.
  const measured = await previewAdCheck(brand, { screens: [portrait.id], title: "عرض الصيف", media: { kind: "image", width: 1080, height: 1920 } });
  assert.equal(measured.findings.length, 0);
  assert.equal(measured.summary, "Fits every screen you picked.");
  await assert.rejects(previewAdCheck(mall, { screens: [portrait.id] }), /Only brands/);
});

test("the AI planner leaves out screens whose owners don't show the product", async () => {
  const { planCampaign } = await import("../planner");
  const mallScreen = await listed(mall, "Food Court Screen", "Mall", { nearby: ["mall", "food"] });
  const roadScreen = await listed(roads, "Ring Road Screen", "Mall", { nearby: ["mall", "food"] });
  await setMyRules(mall, { topics: ["fast-food"] });
  const result = await planCampaign(brand, { brief: "New burger meal for families in Dubai, budget 20,000 AED for 7 days" });
  const picked = new Set(result.plans.flatMap((plan) => plan.screens.map((screen) => screen.id)));
  assert.ok(!picked.has(mallScreen.id), "the mall owner doesn't show fast food");
  assert.ok(picked.has(roadScreen.id));
  assert.ok(result.ask.notes.some((note) => note.includes("left out")));
});
