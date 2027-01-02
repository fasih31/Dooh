import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { deflateSync } from "node:zlib";
import { emails } from "../../email/templates";
import { permitFileFor, permitsToCheck, readPermitDetails } from "../permits";
import type { SessionClaims } from "../../auth/session";
import { signApproval, verifyApproval, playBlockedReason, publicKeyFromRaw, type ApprovalClaims } from "../token";
import { chainEntries, verifyChain, type LedgerFields } from "../ledger";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../store";
import { subscribeScreen } from "../events";
import { signingKey } from "../keys";
import {
  GovernanceError, authenticateDevice, canSeeAllScreens, issueApproval, manifestFor, pullApproval,
  recordPlays, registerScreen, reviewPermit, setRegulatorCountryLookup, updatePermit, uploadCreative, verifyWholeLedger,
} from "../service";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-publisher", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;

const baseClaims = (over: Partial<ApprovalClaims> = {}): ApprovalClaims => ({
  tid: "apr-1", kid: "k", creativeId: "cre-1", creativeSha256: "a".repeat(64), title: "Ad", screens: ["scr-1"],
  validFrom: "2026-12-01T00:00:00.000Z", validTo: "2026-12-31T00:00:00.000Z", issuedBy: { name: "R", organization: "A" },
  issuedAt: "2026-12-01T00:00:00.000Z", ...over,
});

beforeEach(() => setGovernanceStoreForTests(createMemoryStore()));

test("a signed approval verifies, and any change to it is caught", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const token = signApproval(baseClaims(), privateKey);
  assert.equal(verifyApproval(token, publicKey).ok, true);
  const [prefix, payload, sig] = token.split(".");
  const changed = JSON.parse(Buffer.from(payload!, "base64url").toString());
  changed.screens.push("scr-2");
  const forged = `${prefix}.${Buffer.from(JSON.stringify(changed)).toString("base64url")}.${sig}`;
  assert.equal(verifyApproval(forged, publicKey).ok, false);
  const other = generateKeyPairSync("ed25519");
  assert.equal(verifyApproval(token, other.publicKey).ok, false);
  const jwk = publicKey.export({ format: "jwk" }) as { x: string };
  assert.equal(verifyApproval(token, publicKeyFromRaw(jwk.x)).ok, true);
});

test("an approval only allows its own screens, dates and hours", () => {
  const claims = baseClaims({ dailyHours: { start: "07:00", end: "23:00" } });
  assert.equal(playBlockedReason(claims, "scr-1", new Date("2026-12-10T08:00:00Z")), null); // 12:00 in the UAE
  assert.ok(playBlockedReason(claims, "scr-2", new Date("2026-12-10T08:00:00Z")));
  assert.ok(playBlockedReason(claims, "scr-1", new Date("2027-01-02T08:00:00Z")));
  assert.ok(playBlockedReason(claims, "scr-1", new Date("2026-12-10T21:00:00Z"))); // 01:00 in the UAE
  const overnight = baseClaims({ dailyHours: { start: "22:00", end: "02:00" } });
  assert.equal(playBlockedReason(overnight, "scr-1", new Date("2026-12-10T20:30:00Z")), null); // 00:30
  assert.ok(playBlockedReason(overnight, "scr-1", new Date("2026-12-10T08:00:00Z")));
});

test("the play record shows where it was changed", () => {
  const fields = (n: number): LedgerFields => ({ screenId: "scr-1", tid: "apr-1", creativeSha256: "a".repeat(64), playedAt: `2026-12-10T08:00:0${n}.000Z`, durationMs: 10_000, outcome: "played", reason: null, recordedAt: "2026-12-10T08:01:00.000Z" });
  const entries = chainEntries(null, [fields(1), fields(2), fields(3)]);
  assert.equal(verifyChain(entries).ok, true);
  const edited = entries.map((e) => ({ ...e }));
  edited[1]!.durationMs = 99_000;
  const result = verifyChain(edited);
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.brokenAtSeq, 2);
  const removed = [entries[0]!, entries[2]!];
  assert.equal(verifyChain(removed).ok, false);
});

async function setUpScreen(permit = true) {
  const { screen, deviceKey } = await registerScreen(owner, { name: "Marina Walk 1", area: "Dubai Marina", ...(permit ? { permitRef: "DM-123", permitExpiresOn: "2030-01-01" } : {}) }, false);
  if (permit) await reviewPermit(regulator, screen.id, { decision: "accept" });
  return { screen, deviceKey };
}

test("screens sign in with their own key only", async () => {
  const { screen, deviceKey } = await setUpScreen();
  assert.equal((await authenticateDevice(`Device ${deviceKey}`))?.id, screen.id);
  assert.equal(await authenticateDevice(`Device ${screen.id}.${"x".repeat(43)}`), null);
  assert.equal(await authenticateDevice(undefined), null);
  assert.equal(screen.ownerOrganizationId, "org-marina");
});

test("only screens with a valid permit can be approved", async () => {
  const { screen } = await setUpScreen(false);
  const creative = await uploadCreative(regulator, { title: "Launch", dataUrl: png });
  await assert.rejects(issueApproval(regulator, { creativeId: creative.id, screens: [screen.id], validTo: "2030-01-01T00:00:00Z" }), (e: unknown) => e instanceof GovernanceError && e.code === "SCREEN_PERMIT");
});

test("the whole path: approve, play, pull, and catch plays after the pull", async () => {
  const { screen, deviceKey } = await setUpScreen();
  const device = (await authenticateDevice(`Device ${deviceKey}`))!;
  const creative = await uploadCreative(regulator, { title: "Launch", dataUrl: png });
  const approval = await issueApproval(regulator, { creativeId: creative.id, screens: [screen.id], validFrom: new Date(Date.now() - 3_600_000).toISOString(), validTo: new Date(Date.now() + 30 * 86_400_000).toISOString() });
  const manifest = await manifestFor(device);
  assert.equal(manifest.items.length, 1);
  assert.equal(manifest.items[0]!.sha256, creative.sha256);
  assert.equal(verifyApproval(manifest.items[0]!.token, publicKeyFromRaw(manifest.signingKey.x)).ok, true);

  const before = new Date(Date.now() - 60_000).toISOString();
  const ok = await recordPlays(device, [{ tid: approval.tid, creativeSha256: creative.sha256, startedAt: before, durationMs: 10_000 }]);
  assert.equal(ok.violations, 0);
  const wrongFile = await recordPlays(device, [{ tid: approval.tid, creativeSha256: "b".repeat(64), startedAt: before, durationMs: 10_000 }]);
  assert.equal(wrongFile.violations, 1);
  const unapproved = await recordPlays(device, [{ creativeSha256: "c".repeat(64), startedAt: before, durationMs: 10_000 }]);
  assert.equal(unapproved.violations, 1);

  const events: string[] = [];
  const stop = subscribeScreen(screen.id, (event) => events.push(event.type));
  await assert.rejects(pullApproval(regulator, approval.tid, "no"), (e: unknown) => e instanceof GovernanceError && e.code === "PULL_REASON_REQUIRED");
  const pulled = await pullApproval(regulator, approval.tid, "Misleading health claim");
  stop();
  assert.equal(pulled.screensNotifiedNow, 1);
  assert.deepEqual(events, ["pull"]);
  assert.equal((await manifestFor(device)).items.length, 0);
  assert.deepEqual((await manifestFor(device)).pulled, [approval.tid]);

  const after = await recordPlays(device, [{ tid: approval.tid, creativeSha256: creative.sha256, startedAt: new Date().toISOString(), durationMs: 10_000 }]);
  assert.equal(after.violations, 1);
  assert.match(after.recorded[0]!.reason ?? "", /taken off the screens/);
  // A play from before the pull still counts as played.
  const earlier = new Date(Date.parse(before) - 30_000).toISOString();
  const late = await recordPlays(device, [{ tid: approval.tid, creativeSha256: creative.sha256, startedAt: earlier, durationMs: 10_000 }]);
  assert.equal(late.violations, 0);
  // Sent again after a lost answer, or made up on top of a play that ran: never counted twice, and never hides a violation.
  const again = await recordPlays(device, [
    { tid: approval.tid, creativeSha256: creative.sha256, startedAt: earlier, durationMs: 10_000 },
    { tid: approval.tid, creativeSha256: creative.sha256, startedAt: new Date(Date.parse(earlier) + 2_000).toISOString(), durationMs: 10_000 },
  ]);
  assert.deepEqual([again.recorded.length, again.skipped], [0, 2]);

  const check = await verifyWholeLedger();
  assert.equal(check.ok, true);
  assert.equal(check.checked, 5);
  const actions = await governanceStore().listActions(50);
  assert.ok(actions.some((a) => a.action === "approval.pulled"));
  assert.ok(signingKey().kid.length === 16);
});

test("who can see every screen", () => {
  // A government office sees only its own countries' screens (see approval-authority.test.ts); ORKIVA staff see all.
  assert.equal(canSeeAllScreens(regulator), false);
  assert.equal(canSeeAllScreens(owner), false);
  assert.equal(canSeeAllScreens(session({ role: "ORKIVA Compliance Admin", organizationId: "org-orkiva" })), true);
  assert.equal(canSeeAllScreens(session({ role: "Compliance Reviewer", organizationId: "org-northstar" })), false);
});

test("bad play reports are refused", async () => {
  const { deviceKey } = await setUpScreen();
  const device = (await authenticateDevice(`Device ${deviceKey}`))!;
  await assert.rejects(recordPlays(device, []), (e: unknown) => e instanceof GovernanceError);
  await assert.rejects(recordPlays(device, [{ creativeSha256: "a".repeat(64), startedAt: "2020-01-01T00:00:00Z", durationMs: 1 }]), (e: unknown) => e instanceof GovernanceError && e.code === "PLAY_TIME");
  await assert.rejects(recordPlays(device, Array.from({ length: 201 }, () => ({}))), (e: unknown) => e instanceof GovernanceError && e.code === "TOO_MANY_PLAYS");
});

test("an upload whose contents don't match its stated type is refused", async () => {
  const advertiser = session({ sub: "usr-adv", role: "Advertiser", portal: "advertiser", organizationId: "org-northstar" });
  const html = `data:image/png;base64,${Buffer.from("<html><script>alert(1)</script></html>").toString("base64")}`;
  await assert.rejects(uploadCreative(advertiser, { title: "Not a picture", dataUrl: html }), (error: unknown) =>
    error instanceof GovernanceError && error.status === 415);
  const webm = `data:video/webm;base64,${Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]).toString("base64")}`;
  const ok = await uploadCreative(advertiser, { title: "Real webm header", dataUrl: webm });
  assert.equal(ok.mime, "video/webm");
});

test("a government reviewer checks each owner's permit before the screen can be booked", async () => {
  const { screen } = await registerScreen(owner, { name: "Creek Walk", area: "Dubai Creek", permitRef: "DC-9", permitExpiresOn: "2030-01-01" }, false);
  assert.equal(screen.permitStatus, "unchecked");
  await assert.rejects(reviewPermit(owner, screen.id, { decision: "accept" }), (error: GovernanceError) => error.code === "ROLE_FORBIDDEN", "owners can't accept their own permit");
  await assert.rejects(reviewPermit(regulator, screen.id, { decision: "refuse" }), (error: GovernanceError) => error.code === "NOTE_REQUIRED");
  const refused = await reviewPermit(regulator, screen.id, { decision: "refuse", note: "The permit number is for another site" });
  assert.equal(refused.permitStatus, "refused");
  const resent = await updatePermit(owner, screen.id, { permitRef: "DC-10", permitExpiresOn: "2030-01-01" });
  assert.equal(resent.permitStatus, "unchecked", "a new permit goes back for a check");
  const other = { ...owner, organizationId: "org-other", sub: "usr-other" };
  await assert.rejects(updatePermit(other, screen.id, { permitRef: "X-1", permitExpiresOn: "2030-01-01" }), (error: GovernanceError) => error.code === "SCREEN_NOT_FOUND");
  const accepted = await reviewPermit(regulator, screen.id, { decision: "accept" });
  assert.equal(accepted.permitStatus, "valid");
  const byRegulator = await registerScreen(regulator, { name: "Gov Screen", area: "Deira", ownerOrganizationId: "org-marina", permitRef: "G-1", permitExpiresOn: "2030-01-01" }, true);
  assert.equal(byRegulator.screen.permitStatus, "valid", "a reviewer's own registration counts as checked");
});

test("moment rules and live text are signed into the approval and steer the screen's list", async () => {
  const { setManualSignal, clearManualSignal } = await import("../../ai/signals");
  const { readLiveLine, readMoment } = await import("../moments");
  const { screen, deviceKey } = await setUpScreen();
  const device = (await authenticateDevice(`Device ${deviceKey}`))!;
  const window = { validFrom: new Date(Date.now() - 3_600_000).toISOString(), validTo: new Date(Date.now() + 30 * 86_400_000).toISOString() };
  const hot = await uploadCreative(regulator, { title: "Cold drinks", dataUrl: png });
  const plain = await uploadCreative(regulator, { title: "Always on", dataUrl: `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("other")]).toString("base64")}` });

  await assert.rejects(issueApproval(regulator, { creativeId: hot.id, screens: [screen.id], ...window, moment: { action: "show", text: "whenever the vibes are right" } }), (e: unknown) => e instanceof GovernanceError && e.code === "MOMENT_NOT_UNDERSTOOD");
  await assert.rejects(issueApproval(regulator, { creativeId: hot.id, screens: [screen.id], ...window, liveLine: "Only {price} today" }), (e: unknown) => e instanceof GovernanceError && e.code === "LIVE_TOKEN_UNKNOWN");
  assert.throws(() => readLiveLine("No values here"), (e: unknown) => e instanceof GovernanceError && e.code === "LIVE_LINE_NO_VALUE");
  assert.throws(() => readLiveLine("Ends in {countdown}"), (e: unknown) => e instanceof GovernanceError && e.code === "LIVE_TOKEN_TARGET");
  assert.throws(() => readLiveLine("<b>{temperature}</b>"), (e: unknown) => e instanceof GovernanceError && e.code === "LIVE_LINE_INVALID");
  assert.equal(readMoment({ action: "pause", text: "after iftar" })!.description.startsWith("Pause the ad when"), true);

  const approval = await issueApproval(regulator, { creativeId: hot.id, screens: [screen.id], ...window, moment: { action: "show", text: "when it's above 35°C" }, liveLine: { template: "{temperature} in Dubai. Sale ends in {countdown:2030-01-01T00:00}", position: "top" } });
  await issueApproval(regulator, { creativeId: plain.id, screens: [screen.id], ...window });
  assert.equal(approval.claims.moment?.action, "show");
  assert.equal(approval.claims.liveLine?.position, "top");
  // The rule travels inside the signed token, so a screen can't be told otherwise.
  const verified = verifyApproval(approval.token, publicKeyFromRaw(signingKey().publicRaw));
  assert.ok(verified.ok && verified.claims.moment?.conditions[0]?.signal === "temperature_c");

  try {
    setManualSignal("temperature_c", 30, "test");
    let manifest = await manifestFor(device);
    assert.deepEqual(manifest.items.map((i) => i.title), ["Always on"]);
    assert.equal(manifest.live?.temperature, 30);
    setManualSignal("temperature_c", 41, "test");
    manifest = await manifestFor(device);
    assert.deepEqual(manifest.items.map((i) => i.title).sort(), ["Always on", "Cold drinks"]);

    const boosted = await uploadCreative(regulator, { title: "Heat deal", dataUrl: `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("boost")]).toString("base64")}` });
    await issueApproval(regulator, { creativeId: boosted.id, screens: [screen.id], ...window, moment: { action: "boost", text: "above 35 degrees" } });
    const paused = await uploadCreative(regulator, { title: "Hot coffee", dataUrl: `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("pause")]).toString("base64")}` });
    await issueApproval(regulator, { creativeId: paused.id, screens: [screen.id], ...window, moment: { action: "pause", text: "above 35 degrees" } });
    manifest = await manifestFor(device);
    const titles = manifest.items.map((i) => i.title);
    assert.equal(titles.filter((t) => t === "Heat deal").length, 2);
    assert.equal(titles.includes("Hot coffee"), false);
    setManualSignal("temperature_c", 20, "test");
    manifest = await manifestFor(device);
    assert.deepEqual(manifest.items.map((i) => i.title).sort(), ["Always on", "Heat deal", "Hot coffee"]);
  } finally {
    clearManualSignal("temperature_c");
  }
});

// ------------------------------------------------------------------ permit files and countries

const pdfWith = (text: string, zipped = true) => {
  const content = Buffer.from(`BT /F1 12 Tf 72 700 Td (${text}) Tj ET`);
  const body = zipped ? deflateSync(content) : content;
  const pdf = Buffer.concat([Buffer.from(`%PDF-1.4\n4 0 obj << /Length ${body.length}${zipped ? " /Filter /FlateDecode" : ""} >>\nstream\n`), body, Buffer.from("\nendstream\nendobj\n%%EOF")]);
  return { name: "permit.pdf", dataUrl: `data:application/pdf;base64,${pdf.toString("base64")}` };
};
const saudi = session({ sub: "usr-gcam", organizationId: "org-gcam", organizationName: "Saudi reviewer" });

test("an owner attaches a permit file, and only that country's reviewer sees and opens it", async () => {
  setRegulatorCountryLookup(async (orgId) => (orgId === "org-gcam" ? ["SA"] : ["AE"]));
  try {
    const uae = await registerScreen(owner, { name: "Marina Gate", area: "Dubai Marina", permitRef: "DM-555", permitExpiresOn: "2030-01-01", permitFile: pdfWith("Permit DM-555 valid until 2030-01-01") }, false);
    const ksa = await registerScreen(owner, { name: "Olaya Tower", area: "Riyadh", country: "SA", permitRef: "RY-77", permitExpiresOn: "2030-01-01", permitFile: pdfWith("Licence RY-77", false) }, false);
    assert.equal(ksa.screen.country, "SA");

    const forUae = await permitsToCheck(regulator);
    assert.deepEqual(forUae.permits.map((p) => p.name), ["Marina Gate"], "the UAE office sees only UAE permits");
    const checks = Object.fromEntries(forUae.permits[0]!.checks.map((c) => [c.id, c.ok]));
    assert.equal(checks["file"], true);
    assert.equal(checks["number-in-file"], true, "the number is read out of a zipped PDF");
    assert.equal(checks["date-in-file"], true);
    assert.equal(checks["duplicate-number"], true);
    assert.equal(forUae.permits[0]!.flagged, 0);

    const forKsa = await permitsToCheck(saudi);
    assert.deepEqual(forKsa.permits.map((p) => p.name), ["Olaya Tower"]);
    assert.equal(forKsa.permits[0]!.checks.find((c) => c.id === "date-in-file")?.ok, null, "a date it can't find is left to the reviewer");

    assert.equal((await permitFileFor(owner, uae.screen.id)).mime, "application/pdf", "the owner can open their own file");
    assert.equal((await permitFileFor(regulator, uae.screen.id)).fileName, "permit.pdf");
    await assert.rejects(permitFileFor(saudi, uae.screen.id), (error: GovernanceError) => error.code === "PERMIT_FILE_NOT_FOUND", "another country's reviewer can't open it");
    await assert.rejects(permitFileFor(session({ role: "Advertiser", organizationId: "org-brand" }), uae.screen.id), (error: GovernanceError) => error.code === "PERMIT_FILE_NOT_FOUND");
    await assert.rejects(permitsToCheck(owner), (error: GovernanceError) => error.code === "ROLE_FORBIDDEN");

    await assert.rejects(reviewPermit(saudi, uae.screen.id, { decision: "accept" }), (error: GovernanceError) => error.code === "SCREEN_NOT_FOUND", "a Saudi reviewer can't decide a UAE permit");
    assert.equal((await reviewPermit(saudi, ksa.screen.id, { decision: "accept" })).permitStatus, "valid");
  } finally {
    setRegulatorCountryLookup(async () => ["AE"]);
  }
});

test("automatic checks point out a reused permit, a wrong number and a fake file", async () => {
  await registerScreen(owner, { name: "First", area: "Deira", permitRef: "DX-1", permitExpiresOn: "2030-01-01", permitFile: pdfWith("Permit DX-1") }, false);
  const copy = await registerScreen(owner, { name: "Second", area: "Deira", permitRef: "dx 1", permitExpiresOn: "2030-01-01", permitFile: pdfWith("Permit DX-1") }, false);
  const wrong = await registerScreen(owner, { name: "Third", area: "Deira", permitRef: "DX-3", permitExpiresOn: "2030-01-01", permitFile: pdfWith("Permit DX-9") }, false);
  const { permits } = await permitsToCheck(regulator);
  const of = (id: string) => Object.fromEntries(permits.find((p) => p.id === id)!.checks.map((c) => [c.id, c.ok]));
  assert.equal(of(copy.screen.id)["duplicate-number"], false);
  assert.equal(of(copy.screen.id)["duplicate-file"], false);
  assert.equal(of(wrong.screen.id)["number-in-file"], false);
  await assert.rejects(registerScreen(owner, { name: "Fake", area: "Deira", permitRef: "F-1", permitExpiresOn: "2030-01-01", permitFile: { name: "x.pdf", dataUrl: `data:application/pdf;base64,${Buffer.from("<html>not a pdf").toString("base64")}` } }, false),
    (error: GovernanceError) => error.code === "PERMIT_FILE_CONTENT");
  await assert.rejects(registerScreen(owner, { name: "Word", area: "Deira", permitRef: "F-2", permitExpiresOn: "2030-01-01", permitFile: { name: "x.docx", dataUrl: "data:application/msword;base64,AAAA" } }, false),
    (error: GovernanceError) => error.code === "PERMIT_FILE_TYPE");
  await assert.rejects(registerScreen(owner, { name: "Nowhere", area: "X", country: "FR" }, false), (error: GovernanceError) => error.code === "COUNTRY_INVALID");
  const renewed = await updatePermit(owner, wrong.screen.id, { permitRef: "DX-9", permitExpiresOn: "2030-01-01" });
  assert.equal(renewed.permitStatus, "unchecked");
  const after = (await permitsToCheck(regulator)).permits.find((p) => p.id === wrong.screen.id)!;
  assert.equal(after.checks.find((c) => c.id === "number-in-file")?.ok, true, "the file kept from before now matches the new number");
});

test("branded emails carry a thin country line and the country's name", () => {
  const uae = emails.adReceived("a@x.example", "Brunch", ["Marina"], "2027-01-01", "2027-01-05", 1000, "AED");
  assert.match(uae.html, /#b8323f/);
  assert.match(uae.html, /United Arab Emirates/);
  assert.match(uae.text, /AED 1,000/);
  const ksa = emails.paymentReceipt("a@x.example", "INV-1", 2300, "REF", "Bank transfer", "SAR");
  assert.match(ksa.html, /Saudi Arabia/);
  assert.match(ksa.text, /SAR 2,300/);
  const plain = emails.verify("a@x.example", "Sara", "t");
  assert.doesNotMatch(plain.html, /United Arab Emirates|Saudi Arabia/);
  const permit = emails.permitWaiting("r@x.example", "Olaya <Tower>", "Riyadh", "Gulf", "SA", true);
  assert.match(permit.html, /Olaya &lt;Tower&gt;/);
  assert.match(permit.text, /automatic checks/);
});

test("the permit reader fills the number and expiry from the document, and leaves unreadable photos to the owner", async () => {
  const read = await readPermitDetails(pdfWith("Dubai Municipality. Advertising Permit No: DM-ADV-20431. Issued 01/02/2026. Valid until 31/01/2027."));
  assert.deepEqual([read.permitRef, read.expiresOn, read.readable], ["DM-ADV-20431", "2027-01-31", true]);
  const saudiRead = await readPermitDetails(pdfWith("Licence number RY-7781 expires 15 Mar 2028", false));
  assert.deepEqual([saudiRead.permitRef, saudiRead.expiresOn], ["RY-7781", "2028-03-15"]);
  // OCR is off in these tests (ocr.test.ts runs it), so a photo is left to the owner.
  assert.equal((await readPermitDetails({ name: "p.png", dataUrl: png })).readable, false);
});
