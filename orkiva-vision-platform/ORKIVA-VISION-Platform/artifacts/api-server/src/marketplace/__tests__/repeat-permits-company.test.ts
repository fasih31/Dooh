import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { permitStatus, registerScreen, renewalWaiting, reviewPermit, uaeToday, updatePermit } from "../../governance/service";
import { permitsToCheck } from "../../governance/permits";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideSubmission, repeatAd, submitAd } from "../submissions";
import { requestPayout, setListing } from "../commerce";
import { daysUntil, runPermitReminders, stageFor } from "../permit-reminders";
import { companyCheckFile, decideCompanyCheck, listCompanyChecks, myCompanyCheck, sendCompanyCheck, setCheckSettings, validNumber } from "../company-checks";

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
const team = session({ sub: "usr-admin", name: "Ava", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const DAY = 86_400_000;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();
const dayIn = (days: number) => uaeToday(new Date(startedAt + days * DAY));

function png(tag = "picture") {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(1920, 16); head.writeUInt32BE(1080, 20);
  return `data:image/png;base64,${Buffer.concat([head, Buffer.from(tag)]).toString("base64")}`;
}
const pdf = () => ({ name: "licence.pdf", mimeType: "application/pdf", dataBase64: Buffer.from(`%PDF-1.4\n${"x".repeat(200)}\n%%EOF`).toString("base64") });

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  delete process.env["ORKIVA_COMPANY_CHECKS"];
});
afterEach(() => { process.env["ORKIVA_COMPANY_CHECKS"] = "off"; });

async function listed(name: string, permitDays = 300) {
  const made = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: dayIn(permitDays) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed: 500 });
  return made.screen.id;
}

test("a brand books a past ad again with one call, on the screens that can still be booked", async () => {
  process.env["ORKIVA_COMPANY_CHECKS"] = "off";
  const lobby = await listed("Lift Lobby");
  const road = await listed("Bridge Screen");
  const first = await submitAd(brand, { title: "Winter sale", copy: "Half price", dataUrl: png(), screens: [lobby, road], validFrom: inDays(1), validTo: inDays(5) });

  await assert.rejects(repeatAd(brand, first.id, { validFrom: inDays(10), validTo: inDays(14) }), /still waiting for review/);
  await decideSubmission(regulator, first.id, { decision: "approve" });
  await assert.rejects(repeatAd(otherBrand, first.id, { validFrom: inDays(10), validTo: inDays(14) }), /not found/);
  await assert.rejects(repeatAd(owner, first.id, { validFrom: inDays(10), validTo: inDays(14) }), /Only brands/);

  // The road screen is no longer listed, so it is left out and named.
  await setListing(owner, road, { dailyAed: 500, paused: true });
  const again = await repeatAd(brand, first.id, { validFrom: inDays(10), validTo: inDays(14) });
  assert.equal(again.submission.status, "waiting");
  assert.deepEqual(again.submission.data.screens, [lobby]);
  assert.deepEqual(again.submission.data.repeatOf, { id: first.id, title: "Winter sale" });
  assert.equal(again.submission.data.title, "Winter sale");
  assert.equal(again.submission.data.copy, "Half price");
  assert.deepEqual(again.leftOut.map((s) => s.name), ["Bridge Screen"]);

  const refused = await submitAd(brand, { title: "Other", dataUrl: png("b"), screens: [lobby], validFrom: inDays(1), validTo: inDays(3) });
  await decideSubmission(regulator, refused.id, { decision: "refuse", note: "Not allowed here" });
  await assert.rejects(repeatAd(brand, refused.id, { validFrom: inDays(10), validTo: inDays(14) }), /wasn't approved/);
});

test("a permit being renewed keeps the screen bookable up to the old permit's end", async () => {
  process.env["ORKIVA_COMPANY_CHECKS"] = "off";
  const id = await listed("Atrium", 20);
  await updatePermit(owner, id, { permitRef: "P-2", permitExpiresOn: dayIn(400) });
  const screen = (await governanceStore().getScreen(id))!;
  assert.equal(screen.permitReview, "pending");
  assert.ok(renewalWaiting(screen));
  assert.equal(permitStatus(screen), "valid");
  const queue = await permitsToCheck(regulator);
  assert.equal(JSON.stringify(queue).includes(id), true, "the government still checks the renewal");

  await assert.rejects(submitAd(brand, { title: "Long", dataUrl: png(), screens: [id], validFrom: inDays(1), validTo: inDays(60) }), /still being checked/);
  const short = await submitAd(brand, { title: "Short", dataUrl: png("s"), screens: [id], validFrom: inDays(1), validTo: inDays(10) });
  assert.equal(short.status, "waiting");

  // A refused renewal doesn't stop bookings before the old permit ends.
  await reviewPermit(regulator, id, { decision: "refuse", note: "Wrong document" });
  assert.equal(permitStatus((await governanceStore().getScreen(id))!), "valid");
  await assert.rejects(submitAd(brand, { title: "Long", dataUrl: png(), screens: [id], validFrom: inDays(1), validTo: inDays(60) }), /wasn't accepted/);
  await updatePermit(owner, id, { permitRef: "P-3", permitExpiresOn: dayIn(400) });
  await reviewPermit(regulator, id, { decision: "accept" });
  assert.ok(!renewalWaiting((await governanceStore().getScreen(id))!));
  const long = await submitAd(brand, { title: "Long", dataUrl: png("l"), screens: [id], validFrom: inDays(1), validTo: inDays(60) });
  assert.equal(long.status, "waiting");
});

test("owners hear about a permit 30 and 7 days before it ends, once each", async () => {
  assert.equal(stageFor(45), null);
  assert.equal(stageFor(30), "30");
  assert.equal(stageFor(8), "30");
  assert.equal(stageFor(7), "7");
  assert.equal(stageFor(0), "7");
  assert.equal(stageFor(-1), "expired");
  assert.equal(daysUntil(dayIn(10), new Date(startedAt)), 10);

  const soon = await listed("Soon", 25);
  await listed("Later", 200);
  const first = await runPermitReminders(new Date(startedAt));
  assert.deepEqual(first.map((r) => [r.screenId, r.stage]), [[soon, "30"]]);
  assert.deepEqual(await runPermitReminders(new Date(startedAt)), [], "the same reminder is never sent twice");
  const week = await runPermitReminders(new Date(startedAt + 20 * DAY));
  assert.deepEqual(week.map((r) => r.stage), ["7"]);
  const after = await runPermitReminders(new Date(startedAt + 26 * DAY));
  assert.deepEqual(after.map((r) => r.stage), ["expired"]);
  assert.deepEqual(await runPermitReminders(new Date(startedAt + 40 * DAY)), [], "nothing more once it's long gone");
});

test("a brand can't send ads, nor an owner take payouts, until the company is verified", async () => {
  const lobby = await listed("Lift Lobby");
  const ad = { title: "Sale", dataUrl: png(), screens: [lobby], validFrom: inDays(1), validTo: inDays(5) };
  await assert.rejects(submitAd(brand, ad), (error: { code?: string }) => error.code === "COMPANY_CHECK_REQUIRED");
  await assert.rejects(requestPayout(owner, {}), (error: { code?: string }) => error.code === "COMPANY_CHECK_REQUIRED");
  assert.equal((await myCompanyCheck(brand)).status, "missing");
  assert.equal((await myCompanyCheck(brand)).required, true);
  await assert.rejects(myCompanyCheck(regulator), /brands and screen owners/);

  // Checks before anything is stored.
  const good = { country: "SA", legalName: "Northstar Retail Co", number: "1010123456", authority: "Ministry of Commerce", expiresOn: dayIn(200), file: pdf() };
  await assert.rejects(sendCompanyCheck(brand, { ...good, number: "99" }), /doesn't look right/);
  await assert.rejects(sendCompanyCheck(brand, { ...good, expiresOn: dayIn(-2) }), /expired/);
  await assert.rejects(sendCompanyCheck(brand, { ...good, file: { ...pdf(), dataBase64: Buffer.from("not a pdf at all ".repeat(10)).toString("base64") } }), /isn't the type/);
  assert.equal(validNumber("SA", "7001234567"), true);
  assert.equal(validNumber("SA", "8001234567"), false);
  assert.equal(validNumber("AE", "CN-1234567"), true);

  const sent = await sendCompanyCheck(brand, good);
  assert.equal(sent.status, "waiting");
  assert.ok(sent.check!.checks.every((check) => check.passed));
  await assert.rejects(submitAd(brand, ad), /still checking/);

  // The same number from another company is flagged for the team.
  const copied = await sendCompanyCheck(otherBrand, { ...good, legalName: "Other Brand LLC" });
  assert.equal(copied.check!.checks.find((check) => check.name === "Not used by another company")!.passed, false);

  // Only the team decides, and sees the file; a company sees only its own.
  await assert.rejects(listCompanyChecks(brand), /Only the ORKIVA team/);
  await assert.rejects(decideCompanyCheck(brand, brand.organizationId, { decision: "verify" }), /Only the ORKIVA team/);
  await assert.rejects(companyCheckFile(otherBrand, brand.organizationId), /your own company's/);
  assert.equal((await companyCheckFile(team, brand.organizationId)).mimeType, "application/pdf");
  assert.equal((await listCompanyChecks(team)).checks.length, 2);
  await assert.rejects(decideCompanyCheck(team, otherBrand.organizationId, { decision: "refuse" }), /Say why/);
  assert.equal((await decideCompanyCheck(team, otherBrand.organizationId, { decision: "refuse", note: "Number belongs to another company" })).status, "refused");
  assert.equal((await decideCompanyCheck(team, brand.organizationId, { decision: "verify" })).status, "verified");
  await assert.rejects(decideCompanyCheck(team, brand.organizationId, { decision: "refuse", note: "again" }), /already been decided/);

  assert.equal((await submitAd(brand, ad)).status, "waiting");
  await assert.rejects(submitAd(otherBrand, ad), /wasn't accepted/);

  // A verified document that has since expired stops new ads again.
  const stored = (await recordStore().get<{ expiresOn: string }>("company_check", brand.organizationId))!;
  await recordStore().put({ ...stored, data: { ...stored.data, expiresOn: dayIn(-1) } });
  await assert.rejects(submitAd(brand, ad), /has expired/);

  // The team can switch the owners' rule off.
  await assert.rejects(setCheckSettings(owner, { ownersBeforePayout: false }), /Only the ORKIVA team/);
  await setCheckSettings(team, { ownersBeforePayout: false });
  await assert.rejects(requestPayout(owner, {}), /nothing ready to pay out/);
});
