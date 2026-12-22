import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import type { SessionClaims } from "../../auth/session";
import { finishSignup, resetAccountsForTests, startSignup } from "../../auth/accounts";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { playSecondsFor, signApproval, slotClaim, slotSecondsFor, verifyApproval, type ApprovalClaims } from "../../governance/token";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd, type Submission } from "../submissions";
import { setListing, type Booking } from "../commerce";
import { checkAd, mediaFacts, previewAdCheck } from "../brand-safety";
import { probeVideo } from "../media-probe";
import { addScreenMedia } from "../screen-media";
import { NOT_REVIEWED_NOTE, runWorkflowSweep } from "../workflows";
import { dataUrlOf, mp4Bytes, pngBytes, webmBytes } from "./media-fixtures";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";
useTestTransport(async () => undefined);

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const DAY = 86_400_000;
const HOUR = 3_600_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  clearMemoryOutboxForTests();
});

async function listed(name: string, details: Record<string, unknown>) {
  const { screen } = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 500, ...details });
  return screen.id;
}

// ------------------------------------------------------------------ the probe

test("the probe reads an MP4's length, size, encoding and frame rate, and honours a turned phone video", () => {
  assert.deepEqual(probeVideo(mp4Bytes({ seconds: 8, width: 1920, height: 1080, fps: 25 })), {
    container: "mp4", seconds: 8, width: 1920, height: 1080, codec: "h264", codecTag: "avc1", framesPerSecond: 25, frameRateVaries: false, rotation: 0,
  });
  const phone = probeVideo(mp4Bytes({ seconds: 14.5, width: 1920, height: 1080, codec: "hvc1", rotation: 90, fps: 30, moovLast: true }));
  assert.deepEqual([phone.width, phone.height, phone.rotation, phone.codec, phone.seconds, phone.framesPerSecond], [1080, 1920, 90, "hevc", 14.5, 30]);
  assert.equal(probeVideo(mp4Bytes({ rotation: 270 })).height, 1920);
  assert.equal(probeVideo(mp4Bytes({ rotation: 180 })).width, 1920, "upside down keeps its shape");
  assert.equal(probeVideo(mp4Bytes({ codec: "apcn" })).codec, "prores");
  assert.equal(probeVideo(mp4Bytes({ codec: "vp09" })).codec, "vp9");
  assert.equal(probeVideo(mp4Bytes({ codec: "av01" })).codec, "av1");
  assert.equal(probeVideo(mp4Bytes({ codec: "xyz1" })).codec, "other");
  assert.equal(probeVideo(mp4Bytes({ codec: null })).codec, null);
  assert.equal(probeVideo(mp4Bytes({ seconds: null })).seconds, null);
});

test("the probe reads a WebM's length, size and encoding", () => {
  assert.deepEqual(probeVideo(webmBytes({ seconds: 6, width: 1080, height: 1920, codec: "V_VP9", fps: 30 })), {
    container: "webm", seconds: 6, width: 1080, height: 1920, codec: "vp9", codecTag: "V_VP9", framesPerSecond: 30, frameRateVaries: false, rotation: 0,
  });
  assert.equal(probeVideo(webmBytes({ codec: "V_VP8" })).codec, "vp8");
  assert.equal(probeVideo(webmBytes({ codec: "V_AV1", unknownSegment: true })).codec, "av1", "a live recording with no segment size");
  assert.equal(probeVideo(webmBytes({ codec: "V_MPEGH/ISO/HEVC" })).codec, "hevc");
  assert.equal(probeVideo(webmBytes({ seconds: null })).seconds, null, "a browser recording often has no length");
  const facts = mediaFacts(webmBytes({ seconds: 6 }), "video/webm");
  assert.deepEqual([facts.kind, facts.probed, facts.seconds, facts.codec], ["video", true, 6, "vp9"]);
});

test("the probe never throws or hangs on cut, damaged or hostile files", () => {
  const samples = [mp4Bytes(), mp4Bytes({ moovLast: true }), webmBytes(), webmBytes({ unknownSegment: true })];
  const started = Date.now();
  for (const sample of samples) {
    for (let cut = 0; cut < sample.length; cut += 3) {
      const probe = probeVideo(sample.subarray(0, cut));
      assert.ok(probe.seconds === null || probe.seconds > 0);
    }
    for (let round = 0; round < 300; round += 1) {
      const broken = Buffer.from(sample);
      for (let flips = 0; flips < 4; flips += 1) broken[Math.floor(Math.random() * broken.length)] = Math.floor(Math.random() * 256);
      probeVideo(broken);
    }
  }
  for (let round = 0; round < 300; round += 1) probeVideo(randomBytes(Math.floor(Math.random() * 400)));
  // A box that says it is enormous, and boxes nested far deeper than any real file.
  const huge = Buffer.concat([mp4Bytes().subarray(0, 32), Buffer.from([0, 0, 0, 1]), Buffer.from("moov"), Buffer.from([0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])]);
  assert.equal(probeVideo(huge).codec, null);
  let deep = Buffer.alloc(0);
  for (let i = 0; i < 5_000; i += 1) { const head = Buffer.alloc(8); head.writeUInt32BE(8 + deep.length, 0); head.write("moov", 4, "latin1"); deep = Buffer.concat([head, deep]); }
  assert.equal(probeVideo(Buffer.concat([mp4Bytes().subarray(0, 32), deep])).seconds, null);
  assert.equal(probeVideo(Buffer.from("not a video at all")).container, null);
  assert.ok(Date.now() - started < 20_000, "bounded work");
});

// ------------------------------------------------------------------ what stops an ad

test("a video longer than a screen's slot, in an encoding screens can't play, or unreadable, is blocked with a plain fix", async () => {
  const ten = await listed("Lobby Ten", { resolution: "1920x1080", spotSeconds: 10 });
  const thirty = await listed("Lobby Thirty", { resolution: "1920x1080", spotSeconds: 30 });
  const facts = (bytes: Buffer, mime = "video/mp4") => mediaFacts(bytes, mime);
  const words = "Winter sale عرض";

  const fits = await checkAd({ screens: [ten, thirty], text: words, media: facts(mp4Bytes({ seconds: 10.4 })) });
  assert.equal(fits.blockedScreens.length, 0, "half a second over is allowed");

  const long = await checkAd({ screens: [ten, thirty], text: words, media: facts(mp4Bytes({ seconds: 20 })) });
  assert.deepEqual(long.blockedScreens.map((s) => s.id), [ten]);
  assert.match(long.blockedScreens[0]!.reasons[0]!, /20 seconds, longer than this screen's 10-second slot/);
  assert.equal(long.findings.find((f) => f.id === "video-long-10")!.level, "blocked");
  assert.equal(long.summary, "This file can't play on 1 of 2 screens. Fix the file, or remove that screen to send.");

  const hevc = await checkAd({ screens: [ten, thirty], text: words, media: facts(mp4Bytes({ codec: "hvc1" })) });
  assert.equal(hevc.blockedScreens.length, 2);
  assert.match(hevc.findings.find((f) => f.id === "video-codec-hevc")!.detail, /HEVC \(H\.265\), which the screens can't play\. Export it again as an H\.264 MP4/);
  assert.equal((await checkAd({ screens: [ten], text: words, media: facts(mp4Bytes({ codec: "apcn" })) })).findings[0]!.id, "video-codec-prores");
  for (const ok of [mp4Bytes({ codec: "avc1" }), mp4Bytes({ codec: "vp09" }), mp4Bytes({ codec: "av01" }), webmBytes({ codec: "V_VP8" })])
    assert.equal((await checkAd({ screens: [ten], text: words, media: facts(ok, ok[0] === 0x1a ? "video/webm" : "video/mp4") })).blockedScreens.length, 0);

  for (const unreadable of [facts(mp4Bytes({ seconds: null })), facts(webmBytes({ seconds: null }), "video/webm"), facts(mp4Bytes({ codec: null })), facts(Buffer.concat([Buffer.from([0, 0, 0, 0x10]), Buffer.from("ftypisom"), Buffer.alloc(40, 7)]))]) {
    const check = await checkAd({ screens: [ten], text: words, media: unreadable });
    assert.equal(check.findings[0]!.id, "video-unreadable");
    assert.match(check.findings[0]!.detail, /Export it again as an H\.264 MP4/);
    assert.equal(check.summary, "This file can't play on this screen. Fix the file to send.");
  }

  // Sizes the browser measured, without the file: the encoding can't be judged yet, so only the length counts.
  const measured = await previewAdCheck(brand, { screens: [ten], title: words, media: { kind: "video", width: 1920, height: 1080, seconds: 8 } });
  assert.equal(measured.blockedScreens.length, 0);

  // Sending refuses the file before anything is stored or held, with the plain fix.
  await assert.rejects(
    submitAd(brand, { title: "Winter sale", copy: "عرض", dataUrl: dataUrlOf(mp4Bytes({ codec: "hvc1" }), "video/mp4"), screens: [ten], validFrom: inDays(2), validTo: inDays(5) }),
    (error: Error & { code?: string }) => error.code === "AD_FILE_BLOCKED" && /HEVC/.test(error.message),
  );
  await assert.rejects(
    submitAd(brand, { title: "Winter sale", copy: "عرض", dataUrl: dataUrlOf(mp4Bytes({ seconds: 20, codec: "vp08" }), "video/mp4"), screens: [ten, thirty], validFrom: inDays(2), validTo: inDays(5) }),
    (error: Error & { code?: string }) => error.code === "AD_FILE_BLOCKED" && /Cut it to 10 seconds or less/.test(error.message) && !/other problems/.test(error.message),
  );
  await assert.rejects(
    submitAd(brand, { title: "Winter sale", copy: "عرض", dataUrl: dataUrlOf(mp4Bytes({ seconds: 20, codec: "hvc1" }), "video/mp4"), screens: [ten], validFrom: inDays(2), validTo: inDays(5) }),
    (error: Error & { code?: string }) => error.code === "AD_FILE_BLOCKED" && /HEVC/.test(error.message) && / Check the ad again to see the other problems\.$/.test(error.message),
  );
  assert.equal((await recordStore().list<Booking>("booking", { limit: "all" })).length, 0, "nothing was held");
  const sent = await submitAd(brand, { title: "Winter sale", copy: "عرض", dataUrl: dataUrlOf(mp4Bytes({ seconds: 20 }), "video/mp4"), screens: [thirty], validFrom: inDays(2), validTo: inDays(5) });
  assert.equal(sent.status, "waiting");
  assert.equal(sent.data.check.media?.codec, "h264");
});

test("the probe reads common frame rates and tells a variable frame rate from a steady one", () => {
  for (const fps of [23.98, 25, 29.97, 30, 50, 59.94, 60, 120]) {
    assert.equal(probeVideo(mp4Bytes({ fps })).framesPerSecond, fps, `MP4 at ${fps}`);
    assert.equal(probeVideo(webmBytes({ fps })).framesPerSecond, fps, `WebM at ${fps}`);
  }
  // A phone video: frames of 33 and 34 ms, about 30 a second on average.
  const phone = probeVideo(mp4Bytes({ timing: [[150, 33], [150, 34]] }));
  assert.equal(phone.frameRateVaries, true);
  assert.equal(Math.round(phone.framesPerSecond!), 30);
  // A last frame of its own length doesn't make a steady video variable.
  assert.equal(probeVideo(mp4Bytes({ timing: [[249, 40], [1, 25]] })).frameRateVaries, false);
  assert.equal(probeVideo(mp4Bytes({ fps: 25 })).frameRateVaries, false);
});

test("a video above 60 frames a second, or a steady one under 10, is blocked with the frame rate and what to use", async () => {
  const screen = await listed("Atrium", { resolution: "1920x1080", spotSeconds: 15 });
  const words = "Winter sale عرض";
  const check = (bytes: Buffer, mime = "video/mp4") => checkAd({ screens: [screen], text: words, media: mediaFacts(bytes, mime) });

  for (const fine of [mp4Bytes({ fps: 23.98 }), mp4Bytes({ fps: 25 }), mp4Bytes({ fps: 29.97 }), mp4Bytes({ fps: 50 }), mp4Bytes({ fps: 59.94 }), mp4Bytes({ fps: 60 }), mp4Bytes({ fps: 10 })])
    assert.equal((await check(fine)).blockedScreens.length, 0, "common frame rates play");

  const fast = await check(mp4Bytes({ fps: 120 }));
  assert.equal(fast.blockedScreens.length, 1);
  assert.match(fast.blockedScreens[0]!.reasons[0]!, /^the video's frame rate is 120, more than the 60 frames a second screens can show$/);
  const high = fast.findings.find((f) => f.id === "video-fps-high")!;
  assert.equal(high.level, "blocked");
  assert.equal(high.detail, "Your video's frame rate is 120. The screens and the web player can't show more than 60 frames a second smoothly. Export it again at 25, 30, 50 or 60 frames a second and upload it.");
  assert.equal((await check(webmBytes({ fps: 90 }), "video/webm")).findings[0]!.id, "video-fps-high", "WebM too");
  assert.equal((await check(mp4Bytes({ timing: [[600, 8], [600, 9]] }))).findings[0]!.id, "video-fps-high", "a variable rate averaging over 60");

  const slow = await check(mp4Bytes({ fps: 5 }));
  const low = slow.findings.find((f) => f.id === "video-fps-low")!;
  assert.equal(low.level, "blocked");
  assert.equal(low.detail, "Your video's frame rate is 5, under 10 frames a second, so it would look jerky or the file may be damaged. Export it again at 25, 30, 50 or 60 frames a second and upload it.");

  // Not refused on the frame rate alone: a variable rate with a low average (a mostly still screen recording),
  // and a video whose frame rate can't be read, like a browser recording with no frame length.
  assert.equal((await check(mp4Bytes({ timing: [[20, 40], [5, 2000]] }))).blockedScreens.length, 0);
  const noRate = Buffer.from(webmBytes({ fps: 25 }));
  const marker = noRate.indexOf(Buffer.from([0x23, 0xe3, 0x83]));
  noRate[marker] = 0xec; noRate[marker + 1] = 0xec; noRate[marker + 2] = 0xec; // turns the frame length into an unknown element
  const unknownRate = mediaFacts(noRate, "video/webm");
  assert.deepEqual([unknownRate.framesPerSecond, unknownRate.codec, unknownRate.seconds], [null, "vp9", 8]);
  assert.equal((await checkAd({ screens: [screen], text: words, media: unknownRate })).blockedScreens.length, 0);

  // Sending refuses it before anything is stored or held, and says what to use.
  await assert.rejects(
    submitAd(brand, { title: "Winter sale", copy: "عرض", dataUrl: dataUrlOf(mp4Bytes({ fps: 120 }), "video/mp4"), screens: [screen], validFrom: inDays(2), validTo: inDays(5) }),
    (error: Error & { code?: string }) => error.code === "AD_FILE_BLOCKED" && /frame rate is 120/.test(error.message) && /25, 30, 50 or 60 frames a second/.test(error.message),
  );
  assert.equal((await recordStore().list<Booking>("booking", { limit: "all" })).length, 0, "nothing was held");
});

test("an ad file over 8 MB is refused before anything is checked or held, with how to make it smaller", async () => {
  const screen = await listed("Gate", { resolution: "1920x1080", spotSeconds: 15 });
  const ad = { title: "Winter sale", copy: "عرض", screens: [screen], validFrom: inDays(2), validTo: inDays(5) };
  const bigVideo = mp4Bytes({ seconds: 15, mdat: 9 * 1024 * 1024 });
  await assert.rejects(submitAd(brand, { ...ad, dataUrl: dataUrlOf(bigVideo, "video/mp4") }), (error: Error & { code?: string; status?: number }) =>
    error.code === "CREATIVE_SIZE" && error.status === 413
    && error.message === "This video is 9.1 MB and ad files can be up to 8 MB. Export it again as an H.264 MP4 at the screen's size, at about 4 Mbps for a 15 second ad or 2 Mbps for 30 seconds, and remove the sound, which screens don't play.");
  const bigPicture = Buffer.concat([pngBytes(1920, 1080), Buffer.alloc(8 * 1024 * 1024 + 1)]);
  await assert.rejects(submitAd(brand, { ...ad, dataUrl: dataUrlOf(bigPicture, "image/png") }), (error: Error) =>
    /^This picture is 8\.1 MB and ad files can be up to 8 MB\. Save it as a JPEG or WebP at the screen's size\.$/.test(error.message));
  assert.equal((await recordStore().list<Booking>("booking", { limit: "all" })).length, 0, "nothing was held");
  // Exactly 8 MB still goes.
  const { refuseAdFileSize } = await import("../../governance/service");
  assert.doesNotThrow(() => refuseAdFileSize(8 * 1024 * 1024, "video/mp4"));
  assert.throws(() => refuseAdFileSize(0, "video/mp4"), /The file is empty/);
});

test("an owner's workflow for trusted brands never lets through a file the screens can't play", async () => {
  const { createWorkflow } = await import("../workflows");
  const { setMyRules } = await import("../brand-safety");
  const manager = { ...owner, profile: "Owner" };
  const screen = await listed("Arcade", { resolution: "1920x1080", spotSeconds: 10 });
  await setMyRules(manager, { words: ["Desert"] });
  await createWorkflow(manager, { name: "Accept clear ads", trigger: "ad_for_my_screens", conditions: [{ kind: "ai_clear" }], actions: [{ kind: "auto_approve" }], enabled: true });
  const ad = { title: "Desert deals", copy: "عروض الصحراء", screens: [screen], validFrom: inDays(2), validTo: inDays(5) };
  await assert.rejects(submitAd(brand, { ...ad, dataUrl: dataUrlOf(mp4Bytes({ seconds: 25 }), "video/mp4") }), { code: "AD_FILE_BLOCKED" });
  const sent = await submitAd(brand, { ...ad, dataUrl: dataUrlOf(mp4Bytes({ seconds: 9 }), "video/mp4") });
  assert.ok(sent.data.check.fit!.some((f) => f.id === "owner-allowed"), "the owner's own rule is still lifted for a file that plays");
});

test("a picture or video stretched more than twice its size on a screen is below the minimum and blocked", async () => {
  const big = await listed("Big Wall", { resolution: "1920x1080", spotSeconds: 10 });
  const tiny = mediaFacts(pngBytes(800, 450), "image/png");
  const check = await checkAd({ screens: [big], text: "Sale عرض", media: tiny });
  assert.equal(check.blockedScreens.length, 1);
  assert.equal(check.findings[0]!.id, "too-small-1920x1080");
  assert.match(check.findings[0]!.detail, /Your picture is 800×450 and these screens are 1920×1080\. .* Send it at the screen's size, 1920×1080\./);
  // Between half and three-fifths of the screen it still goes, with a tip.
  const soft = await checkAd({ screens: [big], text: "Sale عرض", media: mediaFacts(pngBytes(1000, 560), "image/png") });
  assert.equal(soft.blockedScreens.length, 0);
  assert.equal(soft.findings.find((f) => f.id === "too-small")?.level, "tip");
  // A narrow banner isn't too small just because one side is short: it isn't stretched.
  assert.equal((await checkAd({ screens: [big], text: "Sale عرض", media: mediaFacts(pngBytes(1920, 300), "image/png") })).blockedScreens.length, 0);
  const smallVideo = await checkAd({ screens: [big], text: "Sale عرض", media: mediaFacts(mp4Bytes({ width: 640, height: 360 }), "video/mp4") });
  assert.match(smallVideo.blockedScreens[0]!.reasons[0]!, /the video is 640×360, too small for this 1920×1080 screen/);
  await assert.rejects(
    submitAd(brand, { title: "Sale", copy: "عرض", dataUrl: dataUrlOf(pngBytes(800, 450), "image/png"), screens: [big], validFrom: inDays(2), validTo: inDays(5) }),
    { code: "AD_FILE_BLOCKED" },
  );
});

test("a screen's listing video must be readable and in an encoding browsers play", async () => {
  const id = await listed("Marina Walk", {});
  await assert.rejects(addScreenMedia(owner, id, { kind: "video", name: "x", dataUrl: dataUrlOf(mp4Bytes({ codec: "hvc1" }), "video/mp4") }), (error: Error & { code?: string }) => error.code === "MEDIA_CODEC" && /HEVC \(H\.265\)/.test(error.message));
  await assert.rejects(addScreenMedia(owner, id, { kind: "video", name: "x", dataUrl: dataUrlOf(webmBytes({ seconds: null }), "video/webm") }), { code: "MEDIA_UNREADABLE" });
  await assert.rejects(addScreenMedia(owner, id, { kind: "video", name: "x", dataUrl: dataUrlOf(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(200, 7)]), "video/mp4") }), { code: "MEDIA_UNREADABLE" });
  const added = await addScreenMedia(owner, id, { kind: "video", name: "loop.webm", dataUrl: dataUrlOf(webmBytes({ seconds: 12 }), "video/webm") });
  assert.ok(added.videoUrl);
});

// ------------------------------------------------------------------ the slot in the approval

test("the booked slot goes into the signed approval, and the player stops each ad at it", async () => {
  const ten = await listed("Lobby Ten", { resolution: "1920x1080", spotSeconds: 10 });
  const thirty = await listed("Lobby Thirty", { resolution: "1920x1080", spotSeconds: 30 });
  const printed = await listed("Road Poster", { format: "printed", widthM: 4, heightM: 3, minDays: 1 });
  const sent = await submitAd(brand, { title: "Winter sale", copy: "عرض", dataUrl: dataUrlOf(pngBytes(1920, 1080), "image/png"), screens: [ten, thirty], validFrom: inDays(2), validTo: inDays(5) });
  assert.deepEqual(sent.data.slotSeconds, { [ten]: 10, [thirty]: 30 });

  // Only screens in the approval, whole seconds in range.
  assert.deepEqual(slotClaim({ [ten]: 10, [thirty]: 30, [printed]: 15, other: 20 }, [ten, thirty]), { slotSeconds: { [ten]: 10, [thirty]: 30 } });
  assert.deepEqual(slotClaim({ [ten]: 0, [thirty]: 7.5 }, [ten, thirty]), {});
  assert.deepEqual(slotClaim({ [ten]: "10" }, [ten]), {});
  assert.deepEqual(slotClaim(undefined, [ten]), {});
  assert.deepEqual(slotClaim([10], [ten]), {});
  assert.deepEqual(slotClaim(JSON.parse(`{"__proto__": 10}`), ["__proto__"]), {}, "a key that would reach the object's prototype is dropped");

  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const base: ApprovalClaims = {
    tid: "apr-1", kid: "k1", creativeId: "cre-1", creativeSha256: "a".repeat(64), title: "Winter sale", screens: [ten, thirty],
    validFrom: inDays(0), validTo: inDays(3), issuedBy: { name: "R", organization: "Authority" }, issuedAt: inDays(0),
  };
  const verified = verifyApproval(signApproval({ ...base, ...slotClaim(sent.data.slotSeconds, base.screens) }, privateKey), publicKey);
  assert.ok(verified.ok);
  const claims = verified.claims;
  assert.equal(slotSecondsFor(claims, ten), 10);
  assert.equal(playSecondsFor(claims, ten, false), 10, "a picture shows for its slot");
  assert.equal(playSecondsFor(claims, thirty, true), 30, "a video is cut at its slot");
  assert.equal(playSecondsFor(claims, "scr-elsewhere", false), 10, "a screen the claim doesn't list uses the default");
  assert.equal(playSecondsFor({ slotSeconds: { [ten]: 9_999 } }, ten, true), 60, "an out-of-range slot is ignored");
  // Approvals issued before the slot was carried keep playing as before.
  const old = verifyApproval(signApproval(base, privateKey), publicKey);
  assert.ok(old.ok);
  assert.equal(slotSecondsFor(old.claims, ten), null);
  assert.equal(playSecondsFor(old.claims, ten, false), 10);
  assert.equal(playSecondsFor(old.claims, ten, true), 60);
  // Changing the slot breaks the signature: a screen can't be told to play an ad longer than approved.
  const token = signApproval({ ...base, slotSeconds: { [ten]: 10 } }, privateKey);
  const [prefix, , signature] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...base, slotSeconds: { [ten]: 60 } })).toString("base64url");
  assert.equal(verifyApproval(`${prefix}.${forged}.${signature}`, publicKey).ok, false);
});

// ------------------------------------------------------------------ ads not reviewed in time

const GOOD = "blue-lantern-harbour-42";
async function brandAccount(email: string) {
  await startSignup({ name: "Sara Khan", email, company: "Harbor Coffee", accountType: "advertiser", password: GOOD, acceptTerms: true });
  const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === email && m.text.includes("/auth/verify-email"))!;
  const token = mail.text.match(/\/auth\/verify-email#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await finishSignup({ token, password: GOOD })).session;
}

test("an ad not decided by its start date is refused, its screens released and the brand told", async () => {
  resetAccountsForTests();
  const screen = await listed("Marina Walk", { resolution: "1920x1080", spotSeconds: 10 });
  const coffee = await brandAccount("brand@coffee.ae");
  const later = await submitAd(coffee, { title: "Iced latte week", copy: "عرض", dataUrl: dataUrlOf(pngBytes(1920, 1080, "a"), "image/png"), screens: [screen], validFrom: inDays(2), validTo: inDays(6) });
  const now = await submitAd(coffee, { title: "Flash sale", copy: "عرض", dataUrl: dataUrlOf(pngBytes(1920, 1080, "b"), "image/png"), screens: [screen], validTo: inDays(6) });
  const decided = await submitAd(coffee, { title: "Approved one", copy: "عرض", dataUrl: dataUrlOf(pngBytes(1920, 1080, "c"), "image/png"), screens: [screen], validFrom: inDays(1), validTo: inDays(6) });
  await decideSubmission(regulator, decided.id, { decision: "approve" });

  // Before the start date nothing changes.
  const early = await runWorkflowSweep(new Date(Date.now() + DAY - HOUR));
  assert.equal(early.unreviewed, 0);
  assert.equal((await recordStore().get<Submission>("submission", later.id))!.status, "waiting");

  // An ad that starts straight away still gets a working day in the queue.
  const swept = await runWorkflowSweep(new Date(Date.now() + DAY + HOUR));
  assert.equal(swept.unreviewed, 1);
  const flash = (await recordStore().get<Submission>("submission", now.id))!;
  assert.equal(flash.status, "refused");
  assert.equal(flash.data.decision!.note, NOT_REVIEWED_NOTE);
  assert.equal((await recordStore().get<Booking>("booking", flash.data.bookingId!))!.status, "released");
  assert.equal((await recordStore().get<Submission>("submission", later.id))!.status, "waiting");
  assert.equal((await recordStore().get<Submission>("submission", decided.id))!.status, "approved", "a decided ad is left alone");

  const past = await runWorkflowSweep(new Date(Date.now() + 2 * DAY + HOUR));
  assert.equal(past.unreviewed, 1);
  const refused = (await recordStore().get<Submission>("submission", later.id))!;
  assert.equal(refused.status, "refused");
  assert.equal((await recordStore().get<Booking>("booking", refused.data.bookingId!))!.status, "released");
  const mail = memoryOutboxForTests().filter((m) => m.to === "brand@coffee.ae" && /Not approved: Iced latte week/.test(m.subject));
  assert.equal(mail.length, 1);
  assert.match(mail[0]!.text, /Not reviewed before its start date/);
  // The regulator can no longer decide it, and a second sweep changes nothing.
  await assert.rejects(decideSubmission(regulator, later.id, { decision: "approve" }), { code: "ALREADY_DECIDED" });
  assert.equal((await runWorkflowSweep(new Date(Date.now() + 3 * DAY))).unreviewed, 0);
});
