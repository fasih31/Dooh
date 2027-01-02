// What was signed off, reviewed or agreed to is the ad and the price that were on the screen, never a later version.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { setListing, type Booking } from "../commerce";
import { recordStore } from "../records";
import { decideSubmission, listSubmissions, repeatAd, sendChanges, submitAd } from "../submissions";
import { createWorkflow, decideSignoff, mySignoffs, setPeopleLookupForTests } from "../workflows";
import { ad, brand, code, freshStores, inDays, listed, owner, picture, regulator, session, team } from "./support/people";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const manager = session({ sub: "usr-lina", name: "Lina", role: "Organization Owner", portal: "workspace-admin", organizationId: brand.organizationId, organizationName: brand.organizationName, profile: "Owner" });
const colleague = session({ sub: "usr-sami", name: "Sami", role: "Campaign Manager", portal: "advertiser", organizationId: brand.organizationId, organizationName: brand.organizationName, profile: "Administrator" });
const person = (who: typeof brand) => ({ id: who.sub, name: who.name, email: `${who.sub}@brand.example`, roles: [who.role], manager: who.profile === "Owner" || who.profile === "Administrator" });

beforeEach(() => {
  freshStores();
  setPeopleLookupForTests(async (id) => (id === brand.organizationId ? [brand, manager, colleague].map(person) : id === team.organizationId ? [team].map(person) : []));
});

const send = (screen: string, more: Record<string, unknown> = {}) => submitAd(brand, { title: "Winter sale", copy: "Half price", dataUrl: picture(), screens: [screen], validFrom: inDays(2), validTo: inDays(6), ...more });
const askChanges = (id: string) => decideSubmission(regulator, id, { decision: "changes", note: "Show the end date" });

test("an ad changed after it was signed off is signed off again before the reviewer sees it", async () => {
  await createWorkflow(manager, { name: "Managers sign", trigger: "ad_sent", conditions: [], actions: [{ kind: "require_approval", steps: [{ kind: "managers" }] }], enabled: true });
  const sent = await send(await listed());
  const sign = async (who: typeof brand) => decideSignoff(who, (await mySignoffs(who)).mine[0]!.id, { decision: "approve" });
  await sign(manager);
  assert.equal((await ad(sent.id)).status, "waiting");
  await askChanges(sent.id);

  // Sami sends new words: the ad waits for a manager again, and not for Sami himself.
  const changed = await sendChanges(colleague, sent.id, { copy: "Half price until 20 January" });
  assert.equal(changed.status, "signoff");
  assert.equal((await listSubmissions(regulator)).length, 0, "the reviewer doesn't see it yet");
  assert.equal((await recordStore().list<Booking>("booking"))[0]!.status, "held", "the screens stay held");
  assert.equal((await mySignoffs(colleague)).mine.length, 0);
  await sign(manager);
  const [row] = await listSubmissions(regulator);
  assert.equal(row!.data.copy, "Half price until 20 January");
  assert.equal(row!.data.fixOf?.note, "Show the end date", "and still sees what was asked");

  // A permit number alone changes nothing a manager signed.
  await askChanges(sent.id);
  assert.equal((await sendChanges(brand, sent.id, { adPermit: "AD-1234" })).status, "waiting");
});

test("the ORKIVA team's check runs again too", async () => {
  await createWorkflow(team, { name: "Second look", trigger: "ad_sent", conditions: [], actions: [{ kind: "require_approval", steps: [{ kind: "member", memberId: team.sub }] }], enabled: true });
  const sent = await send(await listed());
  const sign = async () => decideSignoff(team, (await mySignoffs(team)).mine[0]!.id, { decision: "approve" });
  await sign();
  await askChanges(sent.id);
  assert.equal((await sendChanges(brand, sent.id, { dataUrl: picture("a new file") })).status, "signoff");
  await sign();
  assert.equal((await ad(sent.id)).status, "waiting");
});

test("a decision on an older version of the ad is refused, and one that doesn't say what was seen still works", async () => {
  const sent = await send(await listed());
  const [before] = await listSubmissions(regulator);
  const seen = { sha256: before!.data.sha256, updatedAt: before!.updatedAt };
  await askChanges(sent.id);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await sendChanges(brand, sent.id, { copy: "Free for everyone" });
  for (const old of [{ seen }, { version: (before as unknown as { version: string }).version }, { seen: { sha256: "0".repeat(64) } }])
    await assert.rejects(decideSubmission(regulator, sent.id, { decision: "approve", ...old }), code("VERSION_CHANGED"));
  const [now] = await listSubmissions(regulator);
  const done = await decideSubmission(regulator, sent.id, { decision: "approve", version: (now as unknown as { version: string }).version, seen: { sha256: now!.data.sha256, updatedAt: now!.updatedAt } });
  assert.equal(done.status, "approved");
  const other = await send(await listed());
  assert.equal((await decideSubmission(regulator, other.id, { decision: "refuse", note: "Not this one" })).status, "refused");
});

test("a price that went up since the brand saw it is refused with the new total, and nothing is booked", async () => {
  const lobby = await listed({ dailyAed: 1000 });
  await setListing(owner, lobby, { dailyAed: 1500 });
  await assert.rejects(send(lobby, { seenTotalAed: 4410, seenCurrency: "AED" }), (error: unknown) => {
    code("PRICE_CHANGED")(error);
    assert.deepEqual((error as { details?: unknown }).details, { totalAed: 6615, currency: "AED" });
    return true;
  });
  assert.equal((await recordStore().list("booking")).length, 0);
  await assert.rejects(send(lobby, { seenTotalAed: 6615, seenCurrency: "SAR" }), code("PRICE_CHANGED"));
  const sent = await send(lobby, { seenTotalAed: 7000 });
  assert.equal(sent.data.price?.totalAed, 6615, "a lower price goes through");
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  await assert.rejects(repeatAd(brand, sent.id, { validFrom: inDays(10), validTo: inDays(14), seenTotalAed: 4410 }), code("PRICE_CHANGED"));
  assert.ok(await send(lobby), "a request without a price is taken as it is");
});
