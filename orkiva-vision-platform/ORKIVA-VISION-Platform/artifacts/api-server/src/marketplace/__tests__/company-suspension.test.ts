// Suspending a company closes every door it has at once, and lifting it opens them again. All data is made up.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { AccountError, finishSignup, inviteMember, listAccounts, resetAccountsForTests, signInWithPassword, startPasswordReset, startSignup } from "../../auth/accounts";
import { createSession, resolveRequestSession, getSessionClaims, verifySessionToken } from "../../auth/session";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { manifestFor, mediaFor } from "../../governance/service";
import { governanceStore } from "../../governance/store";
import { runPermitEndSweep } from "../ad-ends";
import { freeScreensByDay } from "../availability";
import { decidePayout, marketMap, ownerEarnings, payInvoice, publicMarketScreens, quoteFor, requestPayout } from "../commerce";
import { setOrganizationSuspended } from "../company-suspension";
import { authenticatePartner, createPartner } from "../partners";
import { listRefunds } from "../refunds";
import { bookableScreens } from "../submissions";
import { approvedAd, brand, code, finance, freshStores, inDays, listed, otherOwner, owner, session, team } from "./support/people";
import { daysPass, givePayoutAccount } from "./support/money";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
useTestTransport(async () => undefined);

const PASSWORD = "blue-lantern-harbour-42";
const admin = session({ sub: "usr-super", name: "Super", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const suspend = (organizationId: string, suspended = true) => setOrganizationSuspended(admin, { organizationId, suspended, reason: "Forged trade licence" });

beforeEach(() => { freshStores(); resetAccountsForTests(); clearMemoryOutboxForTests(); });

async function signedUp(email: string, accountType: "advertiser" | "publisher") {
  await startSignup({ name: "Sara Khan", email, company: "Harbor Coffee", accountType, password: PASSWORD, acceptTerms: true });
  const token = [...memoryOutboxForTests()].reverse().find((mail) => mail.to === email)!.text.match(/verify-email#token=([A-Za-z0-9_-]+)/)![1]!;
  return finishSignup({ token, password: PASSWORD });
}
const suspendedCode = (error: unknown) => error instanceof AccountError && error.code === "ORGANIZATION_SUSPENDED";

test("only a Super Admin suspends a company, with a reason, never ORKIVA, and it is logged", async () => {
  const { session: person } = await signedUp("sara@coffee.ae", "advertiser");
  await assert.rejects(setOrganizationSuspended(team, { organizationId: person.organizationId, suspended: true, reason: "Forged licence" }), code("ROLE_FORBIDDEN"));
  await assert.rejects(setOrganizationSuspended(admin, { organizationId: person.organizationId, suspended: true }), code("REASON_REQUIRED"));
  await assert.rejects(suspend("org-orkiva"), code("OWN_COMPANY"));
  await assert.rejects(suspend("org-nobody"), code("ORGANIZATION_NOT_FOUND"));
  assert.equal((await suspend(person.organizationId)).suspended, true);
  const log = (await governanceStore().listActions(20)).find((row) => row.action === "organization.suspended")!;
  assert.deepEqual([log.subject, log.detail["reason"]], [person.organizationId, "Forged trade licence"]);
});

test("its people are signed out, can't sign in, reset a password or be invited, until it is lifted", async () => {
  const issued = await signedUp("sara@coffee.ae", "advertiser");
  const org = issued.session.organizationId;
  assert.equal((await listAccounts({})).accounts.find((row) => row.email === "sara@coffee.ae")?.organizationSuspended, false);
  await suspend(org);
  assert.equal(verifySessionToken(issued.token), null, "signed out everywhere");
  assert.deepEqual(await signInWithPassword("sara@coffee.ae", PASSWORD), { ok: false, code: "ACCOUNT_SUSPENDED" });
  const sent = memoryOutboxForTests().length;
  await startPasswordReset("sara@coffee.ae");
  assert.equal(memoryOutboxForTests().length, sent, "no reset link goes out");
  await assert.rejects(inviteMember(issued.session, { kind: "colleague", email: "sam@coffee.ae", name: "Sam" }), suspendedCode);
  const row = (await listAccounts({})).accounts.find((account) => account.email === "sara@coffee.ae")!;
  assert.deepEqual([row.organizationSuspended, row.organizations.every((o) => o.suspended)], [true, true]);

  await suspend(org, false);
  assert.ok((await signInWithPassword("sara@coffee.ae", PASSWORD)).ok);
});

test("a session made in another way is refused on its next request", async () => {
  const person = { sub: "usr-two", email: "two@x.example", password: "", name: "Two", initials: "T", role: "Campaign Manager", portal: "advertiser" as const, organizationId: "org-marina", organizationName: "Marina", homePath: "/" };
  const { rememberIdentity } = await import("../../auth/session");
  await listed();
  await suspend(owner.organizationId);
  rememberIdentity(person);
  const { token } = createSession(person);
  const request = { header: (name: string) => (name === "authorization" ? `Bearer ${token}` : undefined) } as unknown as Parameters<typeof resolveRequestSession>[0];
  await resolveRequestSession(request, {} as never, () => undefined);
  assert.equal(getSessionClaims(request), null);
});

test("an owner's screens leave every list, can't be booked, play nothing and get no payout", async () => {
  const mine = await listed({ name: "Lift Lobby" });
  const other = await listed({ name: "Palm Gate", by: otherOwner });
  const ad = await approvedAd([mine, other], inDays(0.001), inDays(10));
  await payInvoice(brand, ad.invoiceId);
  await daysPass(4.5);
  await givePayoutAccount(owner);
  const payout = await requestPayout(owner, {});
  const screen = (await governanceStore().getScreen(mine))!;
  assert.equal((await manifestFor(screen)).items.length, 1);
  const file = (await governanceStore().getApproval(ad.tid))!.claims.creativeId;
  await mediaFor(screen, file);

  await suspend(owner.organizationId);
  assert.deepEqual((await bookableScreens()).map((row) => row.id), [other]);
  assert.deepEqual((await publicMarketScreens()).map((row) => row.id), [other]);
  assert.deepEqual((await marketMap(brand)).screens.map((row) => row.id), [other]);
  assert.equal((await freeScreensByDay({ from: inDays(20).slice(0, 10) })).total, 1);
  await assert.rejects(quoteFor(brand, { screens: [mine], validFrom: inDays(20), validTo: inDays(22) }), code("SCREEN_PAUSED"));
  assert.equal((await manifestFor(screen)).items.length, 0);
  await assert.rejects(mediaFor(screen, file), code("MEDIA_NOT_APPROVED"));
  await assert.rejects(decidePayout(finance, payout.id, { decision: "paid-by-transfer", reference: "FT-1234" }), code("ORGANIZATION_SUSPENDED"));
  await assert.rejects(requestPayout(owner, {}), code("ORGANIZATION_SUSPENDED"));

  // The brand gets its money back for the days that won't play there, after an hour to put a mistake right.
  assert.equal((await runPermitEndSweep()).stopped, 0);
  assert.equal((await runPermitEndSweep(new Date(Date.now() + 2 * 3_600_000))).stopped, 1);
  const [request] = await listRefunds(team);
  assert.equal(request!.data.why, "unavailable");
  assert.equal(request!.data.suggestedAed, 5512.5, "five whole days on the one screen");
  assert.equal((await ownerEarnings(otherOwner)).totals.grossAed, 10_000, "the other owner keeps earning");
  assert.equal((await decidePayout(finance, payout.id, { decision: "reject", note: "Company suspended" })).status, "rejected");
});

test("a suspended partner's key is refused, and works again once it is lifted", async () => {
  const { partner, key } = await createPartner(admin, { name: "Synthetic DSP", contactEmail: "ops@dsp.example" });
  const org = `org-dsp-${partner.id.slice(4)}`;
  assert.ok(await authenticatePartner(`Partner ${key}`));
  await suspend(org);
  assert.equal(await authenticatePartner(`Partner ${key}`), null);
  await suspend(org, false);
  assert.ok(await authenticatePartner(`Partner ${key}`));
});
