import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { issueApproval, manifestFor, mediaFor, recordPlays, registerScreen, reviewPermit } from "../../governance/service";
import { fileFor } from "../../governance/token";
import { setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd, uploadAdVersion } from "../submissions";
import { listInvoices, payInvoice, setListing } from "../commerce";
import { previewAdCheck } from "../brand-safety";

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

function pngOf(width: number, height: number, tag = "picture") {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(width, 16); head.writeUInt32BE(height, 20);
  return `data:image/png;base64,${Buffer.concat([head, Buffer.from(tag)]).toString("base64")}`;
}

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listed(name: string, details: Record<string, unknown>) {
  const made = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed: 500, ...details });
  const device = (await governanceStore().getScreen(made.deviceKey.split(".")[0]!))!;
  return { id: made.screen.id, device };
}

test("each screen plays the version of the ad made for its shape, and only that one", async () => {
  const road = await listed("Bridge Screen", { resolution: "1920x1080", orientation: "landscape" });
  const lobby = await listed("Lift Lobby", { resolution: "1080x1920", orientation: "portrait" });
  const banner = await listed("Atrium Banner", { resolution: "3840x720" });

  const tall = await uploadAdVersion(brand, { title: "Sale 1080×1920", dataUrl: pngOf(1080, 1920, "tall") });
  assert.deepEqual([tall.width, tall.height], [1080, 1920]);
  await assert.rejects(uploadAdVersion(owner, { dataUrl: pngOf(1080, 1920) }), /Only brands/);
  await assert.rejects(uploadAdVersion(brand, { dataUrl: "data:video/mp4;base64,AAAA" }), /PNG, JPEG or WebP/);

  // The check stops warning about shape once a screen has its own version.
  const before = await previewAdCheck(brand, { screens: [road.id, lobby.id], title: "عرض", media: { kind: "image", width: 1920, height: 1080 } });
  assert.ok(before.findings.some((f) => f.id === "shape-turned"));
  const after = await previewAdCheck(brand, { screens: [road.id, lobby.id], title: "عرض", media: { kind: "image", width: 1920, height: 1080 }, versions: [{ width: 1080, height: 1920, screens: [lobby.id] }] });
  assert.ok(!after.findings.some((f) => f.id === "shape-turned"));

  // Versions must be the brand's own pictures, shaped like the screens they're for, each screen once.
  const base = { title: "Winter sale", copy: "عرض الشتاء", dataUrl: pngOf(1920, 1080, "main"), screens: [road.id, lobby.id, banner.id], validFrom: new Date(startedAt - 3_600_000).toISOString(), validTo: inDays(5) };
  const theirs = await uploadAdVersion(otherBrand, { dataUrl: pngOf(1080, 1920, "theirs") });
  await assert.rejects(submitAd(brand, { ...base, versions: [{ creativeId: theirs.id, screens: [lobby.id] }] }), /not found/);
  await assert.rejects(submitAd(brand, { ...base, versions: [{ creativeId: tall.id, screens: [banner.id] }] }), /shape of Atrium Banner/);
  await assert.rejects(submitAd(brand, { ...base, versions: [{ creativeId: tall.id, screens: [lobby.id] }, { creativeId: tall.id, screens: [lobby.id] }] }), /each screen once/);
  await assert.rejects(submitAd(brand, { ...base, versions: [{ creativeId: tall.id, screens: ["scr-elsewhere"] }] }), /each screen once/);

  const wide = await uploadAdVersion(brand, { dataUrl: pngOf(3840, 720, "wide") });
  const sent = await submitAd(brand, { ...base, versions: [{ creativeId: tall.id, screens: [lobby.id], fit: "crop" }, { creativeId: wide.id, screens: [banner.id] }] });
  assert.equal(sent.data.versions?.length, 2);
  assert.deepEqual(sent.data.versions!.map((v) => [v.width, v.height, v.fit]), [[1080, 1920, "crop"], [3840, 720, "fill"]]);
  assert.ok(!(sent.data.check.fit ?? []).some((f) => f.id === "shape-turned" || f.id === "shape-off"), "no shape warnings for screens that have their version");

  const approved = await decideSubmission(regulator, sent.id, { decision: "approve" });
  const approval = (await governanceStore().getApproval(approved.data.decision!.tid!))!;
  assert.equal(approval.claims.versions?.length, 2, "the signed approval names every version");
  assert.equal(fileFor(approval.claims, lobby.id).sha256, tall.sha256);
  assert.equal(fileFor(approval.claims, road.id).sha256, approval.claims.creativeSha256);

  const [invoice] = await listInvoices(brand);
  await payInvoice(brand, invoice!.id);

  const roadItems = (await manifestFor(road.device)).items;
  const lobbyItems = (await manifestFor(lobby.device)).items;
  assert.equal(roadItems[0]!.mediaPath, `/api/player/media/${approval.claims.creativeId}`);
  assert.equal(lobbyItems[0]!.mediaPath, `/api/player/media/${tall.id}`);
  assert.equal(lobbyItems[0]!.sha256, tall.sha256);

  await mediaFor(lobby.device, tall.id);
  await assert.rejects(mediaFor(road.device, tall.id), /no active approval/);
  await assert.rejects(mediaFor(lobby.device, wide.id), /no active approval/);

  const at = new Date(startedAt + 60_000).toISOString();
  const good = await recordPlays(lobby.device, [{ tid: approval.tid, creativeSha256: tall.sha256, startedAt: at, durationMs: 10_000 }]);
  assert.equal(good.violations, 0);
  const wrong = await recordPlays(lobby.device, [{ tid: approval.tid, creativeSha256: approval.claims.creativeSha256, startedAt: new Date(startedAt + 90_000).toISOString(), durationMs: 10_000 }]);
  assert.equal(wrong.violations, 1, "the main file on a screen that has its own version is a violation");
});

test("an approval can't carry versions from another organisation or for screens it doesn't cover", async () => {
  const road = await listed("Bridge Screen", { resolution: "1920x1080" });
  const lobby = await listed("Lift Lobby", { resolution: "1080x1920" });
  const sent = await submitAd(brand, { title: "Ad", copy: "عرض", dataUrl: pngOf(1920, 1080), screens: [road.id], validTo: inDays(5) });
  const tall = await uploadAdVersion(brand, { dataUrl: pngOf(1080, 1920, "tall") });
  const theirs = await uploadAdVersion(otherBrand, { dataUrl: pngOf(1080, 1920, "theirs") });
  const input = { creativeId: sent.data.creativeId, screens: [road.id], validTo: inDays(5) };
  await assert.rejects(issueApproval(regulator, { ...input, versions: [{ creativeId: tall.id, screens: [lobby.id] }] }), (e: Error & { code?: string }) => e.code === "VERSION_SCREENS");
  await assert.rejects(issueApproval(regulator, { ...input, versions: [{ creativeId: theirs.id, screens: [road.id] }] }), (e: Error & { code?: string }) => e.code === "VERSION_NOT_FOUND");
});
