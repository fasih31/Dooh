import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { listListings, publicMarketScreens, setListing } from "../commerce";
import { bookableScreens } from "../submissions";
import { addScreenMedia, getScreenMedia, parseRange, publicMediaFile, removeScreenMedia } from "../screen-media";
import { mp4Bytes } from "./media-fixtures";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const otherOwner = session({ sub: "usr-other", name: "Other Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-other", organizationName: "Other Screens" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });

const jpeg = (tag = "photo") => `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(tag)]).toString("base64")}`;
const MP4 = mp4Bytes({ seconds: 12 });
const mp4 = () => `data:video/mp4;base64,${MP4.toString("base64")}`;
const idOf = (url: string) => url.split("/").pop()!;

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listedScreen() {
  const made = await registerScreen(owner, { name: "Marina Walk", area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: uaeToday(new Date(Date.now() + 300 * 86_400_000)) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed: 500, slots: 4 });
  return made.screen.id;
}

test("an owner adds photos and a video, and the marketplace shows them", async () => {
  const id = await listedScreen();
  await addScreenMedia(owner, id, { kind: "photo", name: "front.jpg", dataUrl: jpeg("one") });
  const added = await addScreenMedia(owner, id, { kind: "video", name: "loop.mp4", dataUrl: mp4() });
  assert.equal(added.photos.length, 1);
  assert.match(added.videoUrl!, /^\/api\/public\/screen-media\/[a-f0-9]{24}$/);

  const [card] = await publicMarketScreens();
  assert.equal(card!.imageUrl, added.photos[0]);
  assert.deepEqual(card!.photos, added.photos);
  assert.equal(card!.videoUrl, added.videoUrl);
  const [bookable] = await bookableScreens();
  assert.equal(bookable!.videoUrl, added.videoUrl);
  const [row] = await listListings(owner);
  assert.deepEqual(row!.photos, added.photos);

  const file = await publicMediaFile(idOf(added.videoUrl!));
  assert.equal(file.mimeType, "video/mp4");
  assert.equal(file.bytes.length, MP4.length);
});

test("only the screen's owner can add or remove its pictures", async () => {
  const id = await listedScreen();
  await assert.rejects(addScreenMedia(otherOwner, id, { kind: "photo", name: "x", dataUrl: jpeg() }), { code: "SCREEN_NOT_FOUND" });
  await assert.rejects(addScreenMedia(brand, id, { kind: "photo", name: "x", dataUrl: jpeg() }), { code: "SCREEN_NOT_FOUND" });
  await assert.rejects(getScreenMedia(otherOwner, id), { code: "SCREEN_NOT_FOUND" });
  const added = await addScreenMedia(owner, id, { kind: "photo", name: "x", dataUrl: jpeg() });
  await assert.rejects(removeScreenMedia(otherOwner, id, idOf(added.photos[0]!)), { code: "SCREEN_NOT_FOUND" });
});

test("files must be real photos or videos, within size and count", async () => {
  const id = await listedScreen();
  await assert.rejects(addScreenMedia(owner, id, { kind: "photo", name: "x", dataUrl: `data:image/jpeg;base64,${Buffer.from("<svg>").toString("base64")}` }), { code: "MEDIA_CONTENT" });
  await assert.rejects(addScreenMedia(owner, id, { kind: "photo", name: "x", dataUrl: mp4() }), { code: "MEDIA_TYPE" });
  await assert.rejects(addScreenMedia(owner, id, { kind: "video", name: "x", dataUrl: jpeg() }), { code: "MEDIA_TYPE" });
  await assert.rejects(addScreenMedia(owner, id, { kind: "photo", name: "x", dataUrl: "not a file" }), { code: "MEDIA_INVALID" });
  const big = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3 * 1024 * 1024)]).toString("base64")}`;
  await assert.rejects(addScreenMedia(owner, id, { kind: "photo", name: "x", dataUrl: big }), { code: "MEDIA_SIZE" });
  for (let i = 0; i < 4; i += 1) await addScreenMedia(owner, id, { kind: "photo", name: `p${i}`, dataUrl: jpeg(String(i)) });
  await assert.rejects(addScreenMedia(owner, id, { kind: "photo", name: "p5", dataUrl: jpeg() }), { code: "MEDIA_FULL" });
});

test("a removed or replaced file is no longer served", async () => {
  const id = await listedScreen();
  const first = await addScreenMedia(owner, id, { kind: "video", name: "a", dataUrl: mp4() });
  await publicMediaFile(idOf(first.videoUrl!));
  const second = await addScreenMedia(owner, id, { kind: "video", name: "b", dataUrl: mp4() });
  assert.notEqual(second.videoUrl, first.videoUrl);
  await assert.rejects(publicMediaFile(idOf(first.videoUrl!)), { code: "MEDIA_NOT_FOUND" });
  const photo = await addScreenMedia(owner, id, { kind: "photo", name: "p", dataUrl: jpeg() });
  const after = await removeScreenMedia(owner, id, idOf(photo.photos[0]!));
  assert.equal(after.photos.length, 0);
  await assert.rejects(publicMediaFile(idOf(photo.photos[0]!)), { code: "MEDIA_NOT_FOUND" });
  await assert.rejects(publicMediaFile("../../etc/passwd"), { code: "MEDIA_NOT_FOUND" });
});

test("video ranges are read the way browsers ask for them", () => {
  assert.equal(parseRange(undefined, 100), null);
  assert.deepEqual(parseRange("bytes=0-", 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange("bytes=10-19", 100), { start: 10, end: 19 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange("bytes=90-500", 100), { start: 90, end: 99 });
  assert.equal(parseRange("bytes=100-", 100), "bad");
  assert.equal(parseRange("bytes=5-1", 100), "bad");
  assert.equal(parseRange("items=0-1", 100), "bad");
});
