import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import {
  GovernanceError, issueApproval, issueDirectApproval, listScreensFor, pullApproval, pullApprovalAsReviewer, registerScreen, reviewPermit,
  setRegulatorCountryLookup, uploadCreative,
} from "../../governance/service";
import { permitsToCheck } from "../../governance/permits";
import { recordStore, setRecordStoreForTests } from "../records";
import { officeSeesCreative, recordRegulator, regulatorCountries } from "../regulators";
import { listBookings, listInvoices, setListing } from "../commerce";
import { decideSubmission, expireWaitingReviews, listSubmissions, submitAd, type Submission } from "../submissions";
import { endAlert, issueAlert, listAlertsFor } from "../alerts";
import { commissionFor } from "../commission";
import { lockedStepMessage } from "../workflow-rules";
import { emails } from "../../email/templates";
import {
  approvalAuthorityFor, canReview, forgetApprovalAuthority, publicApprovalAuthority, regulatorDisabled, reviewerName, setApprovalAuthority,
} from "../approval-authority";

process.env["ORKIVA_AI_DISABLED"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const uae = session({});
const saudi = session({ sub: "usr-gcam", organizationId: "org-gcam", organizationName: "Saudi reviewer" });
const owner = session({ sub: "usr-publisher", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const superAdmin = session({ sub: "usr-super", name: "Maya", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const teamAdmin = session({ sub: "usr-admin", name: "Admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const support = session({ sub: "usr-support", role: "Support Agent", portal: "operations", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();

beforeEach(async () => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  forgetApprovalAuthority();
  // As the server wires it at start-up: the governance service asks the marketplace which countries an office reviews.
  setRegulatorCountryLookup(regulatorCountries);
  await recordRegulator(saudi.organizationId, saudi.organizationName, ["SA"], "Admin");
  await recordRegulator(uae.organizationId, uae.organizationName, ["AE"], "Admin");
});

async function screenIn(country: "AE" | "SA", area: string) {
  const { screen } = await registerScreen(owner, { name: `Screen ${area}`, area, venue: "Mall", country, permitRef: `P-${area}`, permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(country === "SA" ? saudi : uae, screen.id, { decision: "accept" });
  return screen;
}

const code = (expected: string) => (error: unknown) => error instanceof GovernanceError && error.code === expected;

test("a Saudi reviewer sees, approves and pulls only Saudi screens", async () => {
  const dubai = await screenIn("AE", "Dubai Marina");
  const riyadh = await screenIn("SA", "Riyadh Olaya");

  assert.deepEqual((await listScreensFor(saudi, false)).map((s) => s.id), [riyadh.id]);
  assert.deepEqual((await listScreensFor(uae, false)).map((s) => s.id), [dubai.id]);

  // A direct approval: only the office's own notice, only on its own countries' screens.
  const notice = await uploadCreative(saudi, { title: "Public notice", dataUrl: png });
  const window = { validFrom: new Date(Date.now() - 60_000).toISOString(), validTo: inDays(5) };
  await assert.rejects(issueDirectApproval(saudi, { creativeId: notice.id, screens: [dubai.id], ...window }), code("COUNTRY_FORBIDDEN"));
  const own = await issueDirectApproval(saudi, { creativeId: notice.id, screens: [riyadh.id], ...window });
  assert.deepEqual(own.claims.screens, [riyadh.id]);

  // A brand's file can't be put on air from the console, unbooked and unpaid, nor can a booked ad's reference be borrowed.
  const brandFile = await uploadCreative(brand, { title: "Brand ad", dataUrl: png });
  await assert.rejects(issueDirectApproval(saudi, { creativeId: brandFile.id, screens: [riyadh.id], ...window }), code("DIRECT_APPROVAL_OWN_FILES"));
  const uaeNotice = await uploadCreative(uae, { title: "UAE notice", dataUrl: png });
  await assert.rejects(issueDirectApproval(uae, { creativeId: uaeNotice.id, screens: [dubai.id], permitRef: "sub-123456789abc", ...window }), code("DIRECT_APPROVAL_REF"));
  await assert.rejects(issueDirectApproval(owner, { creativeId: uaeNotice.id, screens: [dubai.id], ...window }), code("ROLE_FORBIDDEN"));

  // The UAE office's approval can't be pulled by the Saudi office.
  const uaeApproval = await issueDirectApproval(uae, { creativeId: uaeNotice.id, screens: [dubai.id], ...window });
  await assert.rejects(pullApprovalAsReviewer(saudi, uaeApproval.tid, "Not allowed here"), code("APPROVAL_NOT_ACTIVE"));
  await assert.rejects(pullApprovalAsReviewer(brand, uaeApproval.tid, "Not allowed here"), code("ROLE_FORBIDDEN"));
  // Nor can it open the UAE office's files; the UAE office can.
  assert.equal(await officeSeesCreative(saudi, uaeNotice.id, uae.organizationId), false);
  assert.equal(await officeSeesCreative(uae, uaeNotice.id, uae.organizationId), true);
  assert.equal(await officeSeesCreative(saudi, notice.id, saudi.organizationId), true);
  const pulled = await pullApprovalAsReviewer(uae, uaeApproval.tid, "Replaced by a newer notice");
  assert.equal(pulled.approval.status, "pulled");

  // Permits: each office checks only its own country's.
  await registerScreen(owner, { name: "Second Riyadh", area: "Riyadh", country: "SA", permitRef: "SA-2", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  assert.deepEqual((await permitsToCheck(uae)).permits.length, 0);
  assert.deepEqual((await permitsToCheck(saudi)).permits.map((p) => p.name), ["Second Riyadh"]);
});

const arabic = { headlineAr: "تنبيه", messageAr: "ابقوا في الداخل" };

test("emergency messages reach, list and end only in the office's own countries", async () => {
  const dubai = await screenIn("AE", "Dubai Marina");
  const riyadh = await screenIn("SA", "Riyadh Olaya");
  const sent = await issueAlert(saudi, { headline: "Sandstorm", message: "Stay indoors", ...arabic, minutes: 30, everyScreen: true });
  assert.deepEqual(sent.data.claims.screens, [riyadh.id], "no UAE screen gets a Saudi message");
  await assert.rejects(issueAlert(saudi, { headline: "Test", message: "Test", ...arabic, minutes: 30, areas: [dubai.area] }), code("ALERT_NO_SCREENS"));
  assert.equal((await listAlertsFor(uae)).length, 0, "the UAE office doesn't see the Saudi message");
  assert.equal((await listAlertsFor(saudi)).length, 1);
  assert.equal((await listAlertsFor(teamAdmin)).length, 1, "the ORKIVA team sees every message");
  await assert.rejects(endAlert(uae, sent.id), code("ALERT_NOT_FOUND"));
  await assert.rejects(issueAlert(teamAdmin, { headline: "Test", message: "Test", ...arabic, minutes: 30, everyScreen: true }), code("ROLE_FORBIDDEN"), "the team doesn't send them while the government reviews");
  assert.equal((await endAlert(saudi, sent.id)).status, "ended");
});

test("ORKIVA switches government review off: the team reviews every country, the government role is refused, no government share is charged", async () => {
  const dubai = await screenIn("AE", "Dubai Marina");
  await setListing(owner, dubai.id, { dailyAed: 500, slots: 6 });

  assert.equal((await publicApprovalAuthority()).mode, "government");
  assert.equal(await canReview(uae), true);
  assert.equal(await canReview(teamAdmin), false);

  // In government mode the team's Approve is refused.
  const first = await submitAd(brand, { title: "Before the switch", copy: "Sale", dataUrl: png, screens: [dubai.id], validFrom: new Date().toISOString(), validTo: inDays(5) });
  await assert.rejects(decideSubmission(teamAdmin, first.id, { decision: "approve" }), code("ROLE_FORBIDDEN"));
  await decideSubmission(uae, first.id, { decision: "approve" });

  // Only a Super Admin switches, and only to one of the two modes.
  await assert.rejects(setApprovalAuthority(teamAdmin, { mode: "orkiva" }), code("ROLE_FORBIDDEN"));
  await assert.rejects(setApprovalAuthority(uae, { mode: "orkiva" }), code("ROLE_FORBIDDEN"));
  await assert.rejects(setApprovalAuthority(superAdmin, { mode: "nobody" }), code("MODE_INVALID"));
  const switched = await setApprovalAuthority(superAdmin, { mode: "orkiva" });
  assert.equal(switched.mode, "orkiva");
  assert.equal(switched.reviewerName, "ORKIVA Verification");
  assert.equal(switched.updatedBy?.name, "Maya");
  assert.ok((await governanceStore().listActions(20)).some((a) => a.action === "approval_authority.changed" && a.detail["to"] === "orkiva"), "the switch is in the audit record");
  assert.equal("updatedBy" in (await approvalAuthorityFor(brand)), false, "a brand sees the mode, not who changed it");

  assert.equal(await regulatorDisabled(uae), true, "the government reviewer's sign-in is refused");
  assert.equal(await canReview(uae), false);
  assert.equal(await canReview(teamAdmin), true);
  assert.equal(await canReview(support), false, "support staff don't review");
  assert.equal(reviewerName(), "ORKIVA Verification");

  const ad = await submitAd(brand, { title: "After the switch", copy: "Sale", dataUrl: png, screens: [dubai.id], validFrom: new Date().toISOString(), validTo: inDays(5) });
  await assert.rejects(decideSubmission(uae, ad.id, { decision: "approve" }), code("ROLE_DISABLED"));
  await assert.rejects(listSubmissions(uae), code("ROLE_DISABLED"));
  const decided = await decideSubmission(teamAdmin, ad.id, { decision: "approve" });
  assert.equal(decided.status, "approved");
  assert.equal(decided.data.decision?.reviewer, "orkiva");

  // The team checks permits and sends emergency messages too, in every country.
  const riyadh = await registerScreen(owner, { name: "Olaya", area: "Riyadh", country: "SA", permitRef: "SA-9", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  assert.deepEqual((await permitsToCheck(teamAdmin)).permits.map((p) => p.id), [riyadh.screen.id]);
  assert.equal((await reviewPermit(teamAdmin, riyadh.screen.id, { decision: "accept" })).permitStatus, "valid");
  await assert.rejects(reviewPermit(uae, dubai.id, { decision: "accept" }), code("ROLE_FORBIDDEN"));
  const alert = await issueAlert(teamAdmin, { headline: "Test", message: "Test message", ...arabic, minutes: 15, everyScreen: true });
  assert.equal(alert.data.claims.screens.length, 2, "ORKIVA Verification reaches every country");

  // No government share on invoices issued while ORKIVA reviews; earlier ones keep theirs.
  const team = await listInvoices(teamAdmin);
  const before = team.find((row) => row.data.submissionId === first.id)!;
  const after = team.find((row) => row.data.submissionId === ad.id)!;
  assert.ok((before.data.governmentShareRate ?? 0) > 0);
  assert.equal(after.data.governmentShareRate, 0);
  assert.equal(after.data.reviewAuthority, "orkiva");
  assert.equal((await commissionFor(teamAdmin) as { governmentShareCharged?: boolean }).governmentShareCharged, false);

  // The words people read follow the switch.
  assert.match(emails.adApproved("a@b.c", "Ad").text, /approved by ORKIVA Verification/);
  assert.match(lockedStepMessage(), /ORKIVA Verification/);

  await setApprovalAuthority(superAdmin, { mode: "government" });
  assert.equal(await regulatorDisabled(uae), false);
  assert.match(emails.adApproved("a@b.c", "Ad").text, /approved by the government/);
});

test("a brand never sees the government's share or the owners' commission on its bills", async () => {
  const dubai = await screenIn("AE", "Dubai Marina");
  await setListing(owner, dubai.id, { dailyAed: 500, slots: 6 });
  const ad = await submitAd(brand, { title: "Bills", copy: "Sale", dataUrl: png, screens: [dubai.id], validFrom: new Date().toISOString(), validTo: inDays(5) });
  await decideSubmission(uae, ad.id, { decision: "approve" });
  const [mine] = await listInvoices(brand);
  assert.ok(mine);
  assert.equal("governmentShareRate" in mine.data, false);
  assert.equal("feeRate" in mine.data, false);
  assert.equal(mine.data.lines.some((line) => "ownerFeeRate" in line), false);
  assert.equal(JSON.stringify(mine).includes("governmentShare"), false);
  const [booking] = await listBookings(brand);
  assert.equal(booking!.data.lines.some((line) => "ownerFeeRate" in line), false);
  const [teamView] = await listInvoices(teamAdmin);
  assert.ok(typeof teamView!.data.governmentShareRate === "number", "the ORKIVA team still sees it");
});

test("an ad nobody reviewed in time is cancelled and its screens released", async () => {
  const dubai = await screenIn("AE", "Dubai Marina");
  await setListing(owner, dubai.id, { dailyAed: 500, slots: 1 });
  const ad = await submitAd(brand, { title: "Waiting", copy: "Sale", dataUrl: png, screens: [dubai.id], validFrom: new Date().toISOString(), validTo: inDays(20) });
  assert.equal((await expireWaitingReviews(new Date(startedAt + 86_400_000))).expired, 0, "a day's wait is fine");
  assert.equal((await expireWaitingReviews(new Date(startedAt + 8 * 86_400_000))).expired, 1);
  const after = await recordStore().get<Submission>("submission", ad.id);
  assert.equal(after?.status, "cancelled");
  assert.equal(after?.data.cancelled?.expired, true);
  assert.equal((await recordStore().get<{ status: string }>("booking", ad.data.bookingId!))?.status, "released");
  await assert.rejects(decideSubmission(uae, ad.id, { decision: "approve" }), /already/);
});

test("internal pulls still work for a brand cancelling its own ad", async () => {
  // pullApproval itself trusts its caller (a brand cancelling, the team refunding); the console uses pullApprovalAsReviewer.
  const dubai = await screenIn("AE", "Dubai Marina");
  const notice = await uploadCreative(uae, { title: "Notice", dataUrl: png });
  const approval = await issueApproval(uae, { creativeId: notice.id, screens: [dubai.id], validTo: inDays(3) });
  assert.equal((await pullApproval(brand, approval.tid, "Cancelled by the brand")).approval.status, "pulled");
});
