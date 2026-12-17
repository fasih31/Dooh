import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { authenticateDemoIdentity, createReferenceRegistration } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, type ApprovalRecord } from "../../governance/store";
import { awaitingPayment, registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { recordStore, setRecordStoreForTests, type StoredRecord } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { confirmBooking, listInvoices, setListing } from "../commerce";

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
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const DAY = 86_400_000;
const dayIn = (days: number) => uaeToday(new Date(Date.now() + days * DAY));
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

function png(tag = "picture") {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(1920, 16); head.writeUInt32BE(1080, 20);
  return `data:image/png;base64,${Buffer.concat([head, Buffer.from(tag)]).toString("base64")}`;
}

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

const record = (id: string, at: string, org = "org-a"): StoredRecord<{ n: number }> =>
  ({ kind: "note", id, organizationId: org, status: "open", createdAt: at, updatedAt: at, data: { n: 1 } });

test("create never overwrites a record that is already there", async () => {
  const records = recordStore();
  assert.equal(await records.create(record("a", "2026-01-01T00:00:00.000Z")), true);
  assert.equal(await records.create({ ...record("a", "2026-01-02T00:00:00.000Z"), status: "changed" }), false);
  assert.equal((await records.get("note", "a"))?.status, "open");
});

test("listing with no limit returns every record, past the old 2,000 cap", async () => {
  const records = recordStore();
  for (let i = 0; i < 2_600; i += 1) await records.put(record(`r${String(i).padStart(5, "0")}`, "2026-01-01T00:00:00.000Z"));
  assert.equal((await records.list("note", { limit: "all" })).length, 2_600);
  assert.equal((await records.list("note", {})).length, 500, "the default page stays small");
});

test("pressing approve twice gives the brand one invoice, not two", async () => {
  const made = await registerScreen(owner, { name: "Lift Lobby", area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: dayIn(300) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed: 500, slots: 1 });
  const sent = await submitAd(brand, { title: "Winter sale", dataUrl: png(), screens: [made.screen.id], validFrom: inDays(3), validTo: inDays(5) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const first = (await listInvoices(brand)).filter((row) => row.data.submissionId === sent.id);
  assert.equal(first.length, 1);
  const bookingId = (await recordStore().get<{ bookingId?: string }>("submission", sent.id))?.data.bookingId;
  assert.ok(bookingId);
  const again = await confirmBooking(regulator, bookingId);
  assert.equal(again?.id, first[0]!.id);
  assert.equal((await listInvoices(brand)).filter((row) => row.data.submissionId === sent.id).length, 1);
});

test("a booked ad whose invoice is missing waits instead of playing unpaid", async () => {
  const approval = (permitRef: string) => ({ claims: { permitRef } }) as unknown as ApprovalRecord;
  const at = new Date().toISOString();
  await recordStore().put({ kind: "booking", id: "bk-1", organizationId: "org-northstar", status: "held", createdAt: at, updatedAt: at, data: {} });
  await recordStore().put({ kind: "submission", id: "sub-booked", organizationId: "org-northstar", status: "approved", createdAt: at, updatedAt: at, data: { bookingId: "bk-1" } });
  await recordStore().put({ kind: "submission", id: "sub-free", organizationId: "org-northstar", status: "approved", createdAt: at, updatedAt: at, data: {} });
  await recordStore().put({ kind: "submission", id: "sub-lost", organizationId: "org-northstar", status: "approved", createdAt: at, updatedAt: at, data: { invoiceId: "inv-gone" } });
  assert.equal(await awaitingPayment(approval("sub-booked")), true);
  assert.equal(await awaitingPayment(approval("sub-lost")), true);
  assert.equal(await awaitingPayment(approval("sub-free")), false, "an ad with no booking, like a public notice, isn't held");
});

test("sign-in refuses an account with no password, and new accounts get random ids", () => {
  const made = createReferenceRegistration({ name: "Test Person", email: "admin@orkiva.example", company: "Test Co", accountType: "advertiser" });
  assert.match(made.session.sub, /^usr-reg-[0-9a-f-]{36}$/);
  assert.match(made.session.organizationId, /^org-reg-[0-9a-f-]{36}$/);
  assert.equal(authenticateDemoIdentity("admin@orkiva.example", ""), null);
  assert.equal(authenticateDemoIdentity("admin@orkiva.example", "invalid-reference-credential"), null);
  assert.equal(authenticateDemoIdentity("nobody@orkiva.example", "anything"), null);
});
