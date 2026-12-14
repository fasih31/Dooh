import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd, type Submission } from "../submissions";
import { setListing } from "../commerce";
import { adChanges, wordDiff, type AdSnapshot } from "../what-changed";
import { approvalTimes, approvalTimesFrom } from "../approval-times";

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
const HOUR = 3_600_000;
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

async function listed(name: string) {
  const made = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed: 500, resolution: "1920x1080", orientation: "landscape" });
  return made.screen.id;
}

test("the word diff keeps, adds and takes out words", () => {
  assert.deepEqual(wordDiff("Big sale 50% off today", "Big sale 30% off this week"), [
    { text: "Big sale", kind: "same" }, { text: "50%", kind: "removed" }, { text: "30%", kind: "added" },
    { text: "off", kind: "same" }, { text: "today", kind: "removed" }, { text: "this week", kind: "added" },
  ]);
});

test("moving only the start or end time counts as a change, shown in local time", () => {
  const ad: AdSnapshot = { title: "Sale", copy: "Sale", sha256: "x", creativeId: "c", mime: "image/png", screens: [], validFrom: "2026-12-20T05:00:00.000Z", validTo: "2026-12-25T18:00:00.000Z" };
  const later = { ...ad, validFrom: "2026-12-20T08:00:00.000Z" };
  const changes = adChanges(ad, later, "Asia/Dubai");
  assert.deepEqual(changes.map((c) => c.what), ["dates"]);
  assert.equal(changes[0]!.before, "2026-12-20 09:00 to 2026-12-25 22:00");
  assert.equal(changes[0]!.after, "2026-12-20 12:00 to 2026-12-25 22:00");
  // Whole days at local midnight show dates only.
  const days = { ...ad, validFrom: "2026-12-19T20:00:00.000Z", validTo: "2026-12-24T20:00:00.000Z" };
  const moved = adChanges(days, { ...days, validTo: "2026-12-25T20:00:00.000Z" }, "Asia/Dubai");
  assert.equal(moved[0]!.before, "2026-12-20 to 2026-12-25");
  assert.equal(moved[0]!.after, "2026-12-20 to 2026-12-26");
  assert.equal(adChanges(ad, { ...ad }).length, 0, "the same window is no change");
});

test("a refused ad sent again shows the reviewer the refusal note and what changed", async () => {
  const one = await listed("Atrium");
  const two = await listed("Food Court");
  const base = { title: "Winter sale", copy: "Winter sale 50% off عرض الشتاء", dataUrl: pngOf(1920, 1080, "first"), screens: [one], validFrom: inDays(1), validTo: inDays(6) };
  const first = await submitAd(brand, base);
  await assert.rejects(submitAd(brand, { ...base, fixes: first.id }), /Only a refused ad/);
  await decideSubmission(regulator, first.id, { decision: "refuse", note: "Show the discount terms in Arabic too" });

  await assert.rejects(submitAd(otherBrand, { ...base, fixes: first.id }), /not found/);
  // Nothing changed: refused before anything is uploaded or held.
  await assert.rejects(submitAd(brand, { ...base, fixes: first.id }), /Nothing is different/);

  // No new file: the refused ad's file is kept, and only the words and screens changed.
  const { dataUrl: _file, ...noFile } = base;
  const second = await submitAd(brand, { ...noFile, copy: "Winter sale 50% off عرض الشتاء خصم ٥٠٪ على كل شيء", screens: [one, two], fixes: first.id, fixNote: "Added the terms in Arabic" });
  const fix = second.data.fixOf!;
  assert.equal(fix.id, first.id);
  assert.equal(fix.note, "Show the discount terms in Arabic too");
  assert.equal(fix.sameFile, true);
  assert.equal(fix.brandNote, "Added the terms in Arabic");
  assert.deepEqual(fix.changes.map((c) => c.what), ["words", "screens"]);
  assert.deepEqual(fix.changes[1]!.added, ["Food Court"]);
  assert.ok(fix.changes[0]!.parts!.some((p) => p.kind === "added" && p.text.includes("خصم")));
  assert.equal(second.data.sha256, first.data.sha256);

  const refused = await recordStore().get<Submission>("submission", first.id);
  assert.equal(refused?.data.fixedBy?.id, second.id);

  // A new file is named as a change.
  await decideSubmission(regulator, second.id, { decision: "refuse", note: "Picture too dark" });
  const third = await submitAd(brand, { ...base, dataUrl: pngOf(1920, 1080, "brighter"), copy: second.data.copy, screens: [one, two], fixes: second.id });
  assert.equal(third.data.fixOf!.sameFile, false);
  assert.deepEqual(third.data.fixOf!.changes.map((c) => c.what), ["file"]);
});

test("the approval-time meter measures real decisions per country", async () => {
  const now = new Date("2026-12-14T08:00:00Z");
  const row = (status: string, createdHoursAgo: number, decidedHoursAgo: number | null, country = "AE") => ({
    status, createdAt: new Date(now.getTime() - createdHoursAgo * HOUR).toISOString(),
    data: { country, ...(decidedHoursAgo === null ? {} : { decision: { at: new Date(now.getTime() - decidedHoursAgo * HOUR).toISOString() } }) } as unknown as Submission,
  });
  const rows = [
    row("approved", 50, 48), row("approved", 30, 26), row("refused", 20, 14), row("approved", 12, 4), row("approved", 9, 1),
    row("waiting", 3, null), row("approved", 10, 2, "SA"),
  ];
  const ae = approvalTimesFrom(rows, "AE", now);
  assert.equal(ae.decided, 5);
  assert.equal(ae.typicalHours, 6);
  assert.equal(ae.mostHours, 8);
  assert.equal(ae.approvedPercent, 80);
  assert.equal(ae.waiting, 1);
  assert.equal(ae.slowerThanUsual, false);
  assert.ok(Date.parse(ae.suggestedStart) >= now.getTime() + 9 * HOUR);
  assert.match(ae.summary, /half of ads are decided within 6 hours/);

  // Too few decisions: no number is made up.
  const sa = approvalTimesFrom(rows, "SA", now);
  assert.equal(sa.typicalHours, null);
  assert.match(sa.summary, /Too few recent decisions/);

  // A queue stuck far past the usual time is called out, and the start moves later.
  const slow = approvalTimesFrom([...rows, row("waiting", 40, null)], "AE", now);
  assert.equal(slow.slowerThanUsual, true);
  assert.ok(Date.parse(slow.suggestedStart) >= now.getTime() + 40 * HOUR);

  // The live endpoint reads the store; empty is fine.
  const live = await approvalTimes(brand, "AE");
  assert.equal(live.countries.length, 1);
  assert.equal(live.countries[0]!.typicalHours, null);
  void governanceStore;
});
