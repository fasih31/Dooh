// VIS-02: a money-changing marketplace action runs once. Two copies sent at the same
// moment, or the same request sent again later (a retry, or a replay after a restart),
// give one booking, one payout and one payment decision, and every copy gets the
// first answer back. All data here is synthetic.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import { createSession, rememberIdentity, resolveRequestSession, type DemoIdentity, type SessionClaims } from "../../auth/session";
import marketRouter from "../../routes/marketplace";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { listInvoices, payInvoice, setListing } from "../commerce";
import { KEEP_DONE_DAYS, KEEP_PENDING_DAYS, purgeOldOnce, runOnce } from "../once";
import { daysPass, givePayoutAccount } from "./support/money";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const person = (sub: string, role: string, portal: DemoIdentity["portal"], organizationId: string, organizationName: string): DemoIdentity => ({
  sub, email: `${sub}@synthetic.example`, name: sub, initials: "X", password: "", role, portal, organizationId, organizationName, homePath: "/",
});
const ownerId = person("usr-once-owner", "Publisher Operations User", "publisher", "org-once-owner", "Synthetic Screens");
const brandId = person("usr-once-brand", "Campaign Manager", "advertiser", "org-once-brand", "Synthetic Brand");
const claims = (identity: DemoIdentity): SessionClaims => { rememberIdentity(identity); return createSession(identity).session; };
const tokenOf = (identity: DemoIdentity): string => { rememberIdentity(identity); return createSession(identity).token; };
const regulator = { ...claims(person("usr-once-reg", "Regulator", "compliance", "org-demo-authority", "Demo Advertising Authority")) };

const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("synthetic-png")]).toString("base64")}`;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use("/api", resolveRequestSession, marketRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
async function post(token: string, path: string, body: unknown, key?: string) {
  const response = await fetch(`${base}${path}`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(body),
  });
  return { status: response.status, replayed: response.headers.get("idempotency-replayed") === "true", body: await response.json() as Record<string, unknown> };
}

async function listedScreen() {
  const owner = claims(ownerId);
  const { screen } = await registerScreen(owner, { name: "Synthetic Screen", area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 1000, slots: 4 });
  return screen;
}

async function ownerWithEarnings() {
  const screen = await listedScreen();
  const brand = claims(brandId);
  const sent = await submitAd(brand, { title: "Synthetic launch", dataUrl: png, screens: [screen.id], validFrom: inDays(2), validTo: inDays(4) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const [invoice] = await listInvoices(brand);
  await payInvoice(brand, invoice!.id);
  await daysPass(5);
  await givePayoutAccount(claims(ownerId));
}

test("two copies of the same payout request at once make one payout", async () => {
  await ownerWithEarnings();
  const token = tokenOf(ownerId);
  const [a, b] = await Promise.all([post(token, "/market/payouts", { amountAed: 100 }), post(token, "/market/payouts", { amountAed: 100 })]);
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(b.status, 201, JSON.stringify(b.body));
  assert.equal(a.body.id, b.body.id, "both copies get the first payout back");
  assert.equal((await recordStore().list("payout", { organizationId: ownerId.organizationId, limit: "all" })).length, 1);
});

test("the same payout request sent again later is answered from the record, not run again", async () => {
  await ownerWithEarnings();
  const token = tokenOf(ownerId);
  const first = await post(token, "/market/payouts", { amountAed: 100 });
  // A new server process keeps nothing in memory; only the stored records survive.
  const again = await post(token, "/market/payouts", { amountAed: 100 });
  assert.equal(again.status, 201);
  assert.equal(again.replayed, true);
  assert.equal(again.body.id, first.body.id);
  assert.equal((await recordStore().list("payout", { organizationId: ownerId.organizationId, limit: "all" })).length, 1);
});

test("two copies of the same booking at once make one booking", async () => {
  const screen = await listedScreen();
  const token = tokenOf(brandId);
  const body = { title: "Synthetic ad", dataUrl: png, screens: [screen.id], validFrom: inDays(5), validTo: inDays(6) };
  const [a, b] = await Promise.all([post(token, "/market/submissions", body), post(token, "/market/submissions", body)]);
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(b.body.id, a.body.id);
  assert.equal((await recordStore().list("submission", { organizationId: brandId.organizationId, limit: "all" })).length, 1);
});

test("a client's Idempotency-Key replays its own request and refuses a different one", async () => {
  await ownerWithEarnings();
  const token = tokenOf(ownerId);
  const key = "synthetic-key-0001";
  const first = await post(token, "/market/payouts", { amountAed: 50 }, key);
  const replay = await post(token, "/market/payouts", { amountAed: 50 }, key);
  assert.equal(replay.body.id, first.body.id);
  const other = await post(token, "/market/payouts", { amountAed: 60 }, key);
  assert.equal(other.status, 409);
  assert.equal(other.body.code, "IDEMPOTENCY_CONFLICT");
  assert.equal((await post(token, "/market/payouts", { amountAed: 50 }, "short")).status, 422);
  // A deliberate second payout with a new key is a new payout.
  const second = await post(token, "/market/payouts", { amountAed: 50 }, "synthetic-key-0002");
  assert.notEqual(second.body.id, first.body.id);
});

test("a failed action is not kept, so the person can try it again", async () => {
  const owner = claims(ownerId);
  let runs = 0;
  const request = { method: "POST", path: "/api/market/payouts", body: { amountAed: 10 } };
  await assert.rejects(runOnce(owner, request, 201, async () => { runs++; throw new Error("synthetic failure"); }));
  const ok = await runOnce(owner, request, 201, async () => { runs++; return { id: "po-synthetic" }; });
  assert.equal(ok.replayed, false);
  assert.equal(runs, 2);
});

test("another person's or company's identical request is never answered from someone else's record", async () => {
  const request = { method: "POST", path: "/api/market/payouts", body: { amountAed: 10 } };
  let runs = 0;
  await runOnce(claims(ownerId), request, 201, async () => ({ id: `po-${++runs}` }));
  const other = await runOnce(claims(person("usr-once-other", "Publisher Operations User", "publisher", "org-once-other", "Other Screens")), request, 201, async () => ({ id: `po-${++runs}` }));
  assert.equal(other.replayed, false);
  assert.deepEqual(other.body, { id: "po-2" });
});

test("old records of finished actions are removed, and one that never finished stays longer", async () => {
  const brand = claims(brandId);
  const act = (key: string, work: () => Promise<unknown>) => runOnce(brand, { method: "POST", path: "/x", body: {}, idempotencyKey: key }, 200, work);
  await act("finished-action-key-1", async () => ({ n: 1 }));
  await assert.rejects(act("failed-action-key-001", async () => { throw new Error("no"); }));
  const at = new Date().toISOString();
  await recordStore().put({ kind: "idempotency", id: "idem-stuck", organizationId: brand.organizationId, status: "pending", createdAt: at, updatedAt: at, data: {} });
  const left = async () => (await recordStore().list("idempotency", { limit: "all" })).map((row) => row.status).sort();
  const later = (days: number) => new Date(Date.now() + days * 86_400_000);
  assert.equal(await purgeOldOnce(later(KEEP_DONE_DAYS - 1)), 0);
  assert.equal((await act("finished-action-key-1", async () => ({ n: 2 }))).replayed, true, "a copy still gets the first answer");
  assert.equal(await purgeOldOnce(later(KEEP_DONE_DAYS + 1)), 2);
  assert.deepEqual(await left(), ["pending"]);
  assert.equal(await purgeOldOnce(later(KEEP_PENDING_DAYS + 1)), 1);
  assert.deepEqual(await left(), []);
});
