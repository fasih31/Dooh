import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { finishSignup, resetAccountsForTests, startSignup } from "../../auth/accounts";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { cancelSubmission, decideSubmission, listSubmissions, MAX_CHANGE_ROUNDS, repeatAd, sendChanges, submitAd, type Submission } from "../submissions";
import { setListing, type Booking, type Invoice } from "../commerce";
import { CHANGES_NOT_SENT_NOTE, runWorkflowSweep } from "../workflows";
import type { ShortLink } from "../links";
import { dataUrlOf, pngBytes } from "./media-fixtures";
import { forgetApprovalAuthority, setApprovalAuthority } from "../approval-authority";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";
useTestTransport(async () => undefined);

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({ name: "Reviewer One" });
const owner = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-other", name: "Omar", role: "Campaign Manager", portal: "advertiser", organizationId: "org-other", organizationName: "Other Brand" });
const DAY = 86_400_000;
const HOUR = 3_600_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const png = (tag: string) => dataUrlOf(pngBytes(1920, 1080, tag), "image/png");

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  clearMemoryOutboxForTests();
  forgetApprovalAuthority();
});

async function listed(name: string) {
  const { screen } = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 500, resolution: "1920x1080", spotSeconds: 10 });
  return screen.id;
}
async function brandAccount(email: string) {
  await startSignup({ name: "Sara Khan", email, company: "Harbor Coffee", accountType: "advertiser", password: "blue-lantern-harbour-42", acceptTerms: true });
  const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === email && m.text.includes("/auth/verify-email"))!;
  return (await finishSignup({ token: mail.text.match(/\/auth\/verify-email#token=([A-Za-z0-9_-]+)/)![1]!, password: "blue-lantern-harbour-42" })).session;
}
const booking = async (id: string | undefined) => (await recordStore().get<Booking>("booking", id!))!;
const ad = async (id: string) => (await recordStore().get<Submission>("submission", id))!;

test("asking for changes keeps the booking held, needs a note and is recorded like a decision", async () => {
  resetAccountsForTests();
  const screen = await listed("Atrium");
  const coffee = await brandAccount("media@coffee.ae");
  const sent = await submitAd(coffee, { title: "Winter sale", copy: "Winter sale 50% off عرض الشتاء", dataUrl: png("first"), screens: [screen], validFrom: inDays(2), validTo: inDays(8) });

  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "changes" }), /Say what to change/);
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "maybe" }), /approve, ask for changes or refuse/);
  await assert.rejects(decideSubmission(brand, sent.id, { decision: "changes", note: "Add the terms" }), (error: { status?: number }) => error.status === 403);

  const asked = await decideSubmission(regulator, sent.id, { decision: "changes", note: "Show the discount terms in Arabic too" });
  assert.equal(asked.status, "changes");
  assert.equal(asked.data.changesAsked?.note, "Show the discount terms in Arabic too");
  assert.equal(asked.data.changesAsked?.name, "Reviewer One");
  assert.equal(asked.data.changeRounds?.length, 1);
  assert.equal(asked.data.decision, undefined, "no final decision yet");
  assert.equal(asked.data.invoiceId, undefined, "nothing to pay yet");
  assert.equal((await booking(asked.data.bookingId)).status, "held", "the screens and dates stay held");

  const logged = (await governanceStore().listActions(20)).find((a) => a.action === "submission.changes_asked" && a.subject === sent.id);
  assert.ok(logged, "the request is in the audit log");
  assert.equal(logged!.detail["note"], "Show the discount terms in Arabic too");

  const mail = memoryOutboxForTests().filter((m) => m.to === "media@coffee.ae" && /^Changes asked: Winter sale/.test(m.subject));
  assert.equal(mail.length, 1, "the brand gets one email");
  assert.ok(mail[0]!.text.includes(`/campaigns/${sent.id}`), "the email opens the ad itself");
  assert.ok(mail[0]!.text.includes("Show the discount terms in Arabic too"));

  // It's no longer the reviewer's to decide until the brand sends it back.
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "approve" }), /Changes were already asked for/);
  // Nor can it be booked again before it's fixed.
  await assert.rejects(repeatAd(coffee, sent.id, { validFrom: inDays(10), validTo: inDays(12) }), /Send the changes first/);
  // The reviewer still sees it, under its own status.
  assert.ok((await listSubmissions(regulator, ["changes"])).some((row) => row.id === sent.id));
});

test("the brand sends the changed ad back to the same queue, and the reviewer sees what changed", async () => {
  const screen = await listed("Atrium");
  const sent = await submitAd(brand, { title: "Winter sale", copy: "Winter sale 50% off عرض الشتاء", dataUrl: png("first"), screens: [screen], validFrom: inDays(2), validTo: inDays(8), landingUrl: "https://northstar.example/winter" });
  const heldBooking = sent.data.bookingId;
  await assert.rejects(sendChanges(brand, sent.id, { copy: "Winter sale" }), /No changes were asked/);
  await decideSubmission(regulator, sent.id, { decision: "changes", note: "Show the discount terms in Arabic too" });

  await assert.rejects(sendChanges(otherBrand, sent.id, { copy: "x" }), /not found/);
  await assert.rejects(sendChanges(regulator, sent.id, { copy: "x" }), (error: { status?: number }) => error.status === 403);
  await assert.rejects(sendChanges(brand, sent.id, {}), /Nothing is different yet/);
  await assert.rejects(sendChanges(brand, sent.id, { landingUrl: "" }), /QR codes are already made/);

  const back = await sendChanges(brand, sent.id, { copy: "Winter sale 50% off عرض الشتاء خصم ٥٠٪ الشروط تنطبق", landingUrl: "https://northstar.example/winter-terms", fixNote: "Added the terms in Arabic" });
  assert.equal(back.id, sent.id, "the same ad, not a new one");
  assert.equal(back.status, "waiting", "back in the queue");
  assert.equal(back.data.bookingId, heldBooking, "the same booking");
  assert.equal((await booking(heldBooking)).status, "held");
  assert.equal(back.data.changesAsked, undefined);
  assert.equal(back.data.creativeId, sent.data.creativeId, "no new file, the same file");
  const fix = back.data.fixOf!;
  assert.equal(fix.asked, true);
  assert.equal(fix.id, sent.id);
  assert.equal(fix.note, "Show the discount terms in Arabic too");
  assert.equal(fix.refusedBy, "Reviewer One");
  assert.equal(fix.sameFile, true);
  assert.equal(fix.brandNote, "Added the terms in Arabic");
  assert.deepEqual(fix.changes.map((c) => c.what).sort(), ["website", "words"]);
  assert.equal(back.data.changeRounds?.[0]?.sentAt, back.updatedAt);
  // The QR codes keep their codes and now open the new page.
  for (const link of back.data.links ?? []) assert.equal((await recordStore().get<ShortLink>("link", link.code))!.data.url, "https://northstar.example/winter-terms");
  assert.ok((await governanceStore().listActions(30)).some((a) => a.action === "submission.changes_sent" && a.subject === sent.id));

  // A new picture is a change too, and approving the changed ad works as usual.
  await decideSubmission(regulator, sent.id, { decision: "changes", note: "The picture is too dark to read" });
  const brighter = await sendChanges(brand, sent.id, { dataUrl: png("brighter") });
  assert.notEqual(brighter.data.creativeId, sent.data.creativeId);
  assert.equal(brighter.data.fixOf!.sameFile, false);
  assert.deepEqual(brighter.data.fixOf!.changes.map((c) => c.what), ["file"]);
  assert.equal(brighter.data.changeRounds?.length, 2);
  const approved = await decideSubmission(regulator, sent.id, { decision: "approve" });
  assert.equal(approved.status, "approved");
  assert.ok(approved.data.invoiceId);
  const invoice = (await recordStore().get<Invoice>("invoice", approved.data.invoiceId!))!;
  assert.equal(invoice.data.totalAed, sent.data.price!.totalAed, "the price is the one held when it was sent");
  assert.equal((await booking(heldBooking)).status, "confirmed");
});

test("changes can be asked for a few times, then the reviewer decides", async () => {
  const screen = await listed("Atrium");
  const sent = await submitAd(brand, { title: "Sale", copy: "Sale عرض", dataUrl: png("a"), screens: [screen], validFrom: inDays(2), validTo: inDays(8) });
  for (let round = 1; round <= MAX_CHANGE_ROUNDS; round += 1) {
    await decideSubmission(regulator, sent.id, { decision: "changes", note: `Round ${round}: change the words` });
    await sendChanges(brand, sent.id, { copy: `Sale عرض ${round}` });
  }
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "changes", note: "One more change please" }), /Approve or refuse this ad/);
  const refused = await decideSubmission(regulator, sent.id, { decision: "refuse", note: "Still not right" });
  assert.equal(refused.status, "refused");
  assert.equal((await booking(refused.data.bookingId)).status, "released");
});

test("the brand can cancel while fixing, and unsent changes end the ad at its start date", async () => {
  resetAccountsForTests();
  const screen = await listed("Atrium");
  const cancelled = await submitAd(brand, { title: "Cancel me", copy: "عرض", dataUrl: png("c"), screens: [screen], validFrom: inDays(2), validTo: inDays(8) });
  await decideSubmission(regulator, cancelled.id, { decision: "changes", note: "Change the words please" });
  const gone = await cancelSubmission(brand, cancelled.id);
  assert.equal(gone.status, "cancelled");
  assert.equal((await booking(gone.data.bookingId)).status, "released");

  const coffee = await brandAccount("brand@coffee.ae");
  const late = await submitAd(coffee, { title: "Iced latte", copy: "عرض", dataUrl: png("d"), screens: [screen], validFrom: inDays(1), validTo: inDays(6) });
  await decideSubmission(regulator, late.id, { decision: "changes", note: "Change the words please" });
  const early = await runWorkflowSweep(new Date(Date.now() + HOUR));
  assert.equal(early.unreviewed, 0);
  assert.equal((await ad(late.id)).status, "changes");
  const swept = await runWorkflowSweep(new Date(Date.now() + 2 * DAY));
  assert.equal(swept.unreviewed, 1);
  const ended = await ad(late.id);
  assert.equal(ended.status, "refused");
  assert.equal(ended.data.decision!.note, CHANGES_NOT_SENT_NOTE);
  assert.equal(ended.data.changesAsked, undefined);
  assert.equal((await booking(ended.data.bookingId)).status, "released");
  await assert.rejects(sendChanges(coffee, late.id, { copy: "عرض جديد" }), /No changes were asked/);
});

test("with ORKIVA Verification reviewing, the team asks for changes the same way", async () => {
  const superAdmin = session({ sub: "usr-super", name: "Maya", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
  const teamAdmin = session({ sub: "usr-admin", name: "Team Admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
  const screen = await listed("Atrium");
  await setApprovalAuthority(superAdmin, { mode: "orkiva" });
  const sent = await submitAd(brand, { title: "Team review", copy: "Sale عرض", dataUrl: png("t"), screens: [screen], validFrom: inDays(2), validTo: inDays(8) });
  await assert.rejects(decideSubmission(regulator, sent.id, { decision: "changes", note: "Change the words please" }), (error: { code?: string }) => error.code === "ROLE_DISABLED");
  const asked = await decideSubmission(teamAdmin, sent.id, { decision: "changes", note: "Change the words please" });
  assert.equal(asked.status, "changes");
  assert.equal(asked.data.changesAsked?.reviewer, "orkiva");
  const back = await sendChanges(brand, sent.id, { copy: "Sale عرض جديد" });
  assert.equal(back.status, "waiting");
  assert.equal((await decideSubmission(teamAdmin, sent.id, { decision: "approve" })).data.decision?.reviewer, "orkiva");
});
