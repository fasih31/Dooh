import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  AccountError, removeColleague, teamOf, signInWithPassword, bootstrapAdministrator, changePassword, exportAccountData, finishCodeSignIn, privacySettings, requestAccountDeletion, setSignInCode, TERMS_VERSION, finishPasswordLink, finishSignup, inviteMember, resendSignup,
  resetAccountsForTests, signInWithPassword, startPasswordReset, startSignup, teamOf,
} from "../accounts";
import { createSession, rememberIdentity, perspectiveFor, switchSessionPerspective, verifySessionToken, revokeOtherSessionsFor, type DemoIdentity, type SessionClaims } from "../session";
import { redactPersonalDetails } from "../../ai/gateway";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../../marketplace/records";
import { setListing, markInvoicePaid } from "../../marketplace/commerce";
import { decideSubmission, submitAd } from "../../marketplace/submissions";
import { canConfirmFinancial, spaceOf } from "../../marketplace/spaces";
import { officeFor, recordRegulator } from "../../marketplace/regulators";
import { accountForProfile, finishUaePass, profileFrom, startUaePass, UAEPASS_MESSAGES } from "../uaepass";
import { finishOidc, mfaRequired, oidcConfigured, startOidc } from "../oidc";
import {
  provisionOidcAccount, resendSignInCode, setAccountSuspended, setSignInPolicy, signInPolicy,
} from "../accounts";
import { listSecurityEvents } from "../../security/events";
import { logger } from "../../lib/logger";
/** The security record is fed from the log, so it is only checked when info-level logging is on. */
const recorded = () => logger.isLevelEnabled("info");
import { drainOutbox, purgeOutbox } from "../../email/mailer";
import { createSign, generateKeyPairSync } from "node:crypto";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["PUBLIC_SITE_URL"] = "https://digital.orkiva.io";
useTestTransport(async () => undefined);

const GOOD = "blue-lantern-harbour-42";

function mailsTo(to: string) {
  return memoryOutboxForTests().filter((mail) => mail.to === to);
}
function linkToken(to: string, path: string): string {
  const mail = [...mailsTo(to)].reverse().find((m) => m.text.includes(path));
  assert.ok(mail, `expected an email to ${to} with ${path}`);
  const match = mail.text.match(new RegExp(`${path.replace(/[/]/g, "\\/")}#token=([A-Za-z0-9_-]+)`));
  assert.ok(match, "the email carries a one-time link");
  return match[1]!;
}
/** The newest 6-digit sign-in code emailed to an address. */
function latestCode(to: string): string {
  const mail = [...mailsTo(to)].reverse().find((m) => /sign-in code/.test(m.subject));
  assert.ok(mail, `expected a sign-in code email to ${to}`);
  return mail.subject.match(/(\d{6})/)![1]!;
}
/** Finishes a password link: staff and reviewers get the emailed code step first. */
async function finished(result: Awaited<ReturnType<typeof finishPasswordLink>>, email: string) {
  if (!("challenge" in result)) return result;
  return finishCodeSignIn({ challenge: result.challenge, code: latestCode(email) });
}
async function signUp(email: string, accountType: "advertiser" | "agency" | "publisher", company = "Acme Media") {
  await startSignup({ name: "Sara Khan", email, company, accountType, password: GOOD, acceptTerms: true });
  return finishSignup({ token: linkToken(email, "/auth/verify-email"), password: GOOD });
}

beforeEach(() => {
  resetAccountsForTests();
  clearMemoryOutboxForTests();
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  delete process.env["ORKIVA_ADMIN_EMAIL"];
});

test("signing up creates nothing until the email is confirmed with the same password", async () => {
  await startSignup({ name: "Sara Khan", email: "Sara@Example.com", company: "Acme Media", accountType: "publisher", password: GOOD, acceptTerms: true });
  assert.deepEqual(await signInWithPassword("sara@example.com", GOOD), { ok: false, code: "EMAIL_NOT_VERIFIED" });
  assert.deepEqual(await signInWithPassword("sara@example.com", "wrong-password-123"), { ok: false, code: "INVALID_CREDENTIALS" });
  const token = linkToken("sara@example.com", "/auth/verify-email");
  await assert.rejects(finishSignup({ token, password: "another-password-9" }), (error: AccountError) => error.code === "PASSWORD_MISMATCH");
  const issued = await finishSignup({ token, password: GOOD });
  assert.equal(issued.session.portal, "publisher");
  assert.equal(issued.session.email, "sara@example.com");
  assert.equal(spaceOf(issued.session), "owners");
  assert.ok(issued.session.organizationId.startsWith("org-") && !issued.session.organizationId.startsWith("org-orkiva"));
  assert.ok(verifySessionToken(issued.token), "the new session verifies");
  assert.equal(mailsTo("sara@example.com").filter((m) => m.subject.startsWith("Welcome")).length, 1);
  await assert.rejects(finishSignup({ token, password: GOOD }), (error: AccountError) => error.code === "LINK_EXPIRED");
  const again = await signInWithPassword("SARA@example.com ", GOOD);
  assert.ok(again.ok);
});

test("a signed-in person changes their password: the current one first, the new one must be strong and new", async () => {
  const issued = await signUp("sam@example.com", "advertiser");
  const sub = issued.session.sub;
  await assert.rejects(changePassword(sub, { currentPassword: "not-the-password-1", newPassword: "green-river-stone-77" }), (error: AccountError) => error.code === "PASSWORD_WRONG");
  await assert.rejects(changePassword(sub, { currentPassword: GOOD, newPassword: "short" }), (error: AccountError) => error.code === "PASSWORD_WEAK");
  await assert.rejects(changePassword(sub, { currentPassword: GOOD, newPassword: GOOD }), (error: AccountError) => error.code === "PASSWORD_SAME");
  await changePassword(sub, { currentPassword: GOOD, newPassword: "green-river-stone-77" });
  assert.deepEqual(await signInWithPassword("sam@example.com", GOOD), { ok: false, code: "INVALID_CREDENTIALS" });
  assert.ok((await signInWithPassword("sam@example.com", "green-river-stone-77")).ok);
  assert.ok(mailsTo("sam@example.com").some((m) => /password/i.test(m.subject)), "the owner is told by email");
  assert.equal((await privacySettings(sub))?.hasPassword, true);
});

test("sign-up rejects weak passwords and bad details before sending anything", async () => {
  await assert.rejects(startSignup({ name: "Sara", email: "s@example.com", company: "Acme", accountType: "advertiser", password: "short", acceptTerms: true }), /at least 10/);
  await assert.rejects(startSignup({ name: "Sara", email: "s@example.com", company: "Acme", accountType: "advertiser", password: "password123", acceptTerms: true }), /too easy/);
  await assert.rejects(startSignup({ name: "Sara", email: "sara.long@example.com", company: "Acme", accountType: "advertiser", password: "sara.long-is-me", acceptTerms: true }), /email address/);
  await assert.rejects(startSignup({ name: "Sara", email: "not-an-email", company: "Acme", accountType: "advertiser", password: GOOD, acceptTerms: true }), /valid email/);
  await assert.rejects(startSignup({ name: "Sara", email: "s@example.com", company: "Acme", accountType: "regulator", password: GOOD, acceptTerms: true }), /brand, agency or screen owner/);
  assert.equal(memoryOutboxForTests().length, 0);
});

test("a sign-up for an address that already has an account emails the owner instead", async () => {
  await signUp("taken@example.com", "advertiser");
  clearMemoryOutboxForTests();
  await startSignup({ name: "Someone Else", email: "taken@example.com", company: "Other", accountType: "publisher", password: "different-pass-77", acceptTerms: true });
  const mails = mailsTo("taken@example.com");
  assert.equal(mails.length, 1);
  assert.match(mails[0]!.subject, /tried to sign up/);
  assert.doesNotMatch(mails[0]!.text, /verify-email/);
});

test("someone else's sign-up link can't be finished without their password, and dies after five tries", async () => {
  await startSignup({ name: "Attacker", email: "victim@example.com", company: "Evil", accountType: "advertiser", password: "attacker-pass-991", acceptTerms: true });
  const token = linkToken("victim@example.com", "/auth/verify-email");
  for (let i = 0; i < 4; i += 1)
    await assert.rejects(finishSignup({ token, password: "victim-own-pass-55" }), (error: AccountError) => error.code === "PASSWORD_MISMATCH");
  await assert.rejects(finishSignup({ token, password: "victim-own-pass-55" }), (error: AccountError) => error.code === "LINK_EXPIRED");
  await assert.rejects(finishSignup({ token, password: "attacker-pass-991" }), (error: AccountError) => error.code === "LINK_EXPIRED");
});

test("a fresh confirmation link can be sent, and HTML in a name is escaped", async () => {
  await startSignup({ name: "<b>Sara</b>", email: "resend@example.com", company: "Acme", accountType: "agency", password: GOOD, acceptTerms: true });
  assert.match(mailsTo("resend@example.com")[0]!.html, /&lt;b&gt;Sara&lt;\/b&gt;/);
  await resendSignup("resend@example.com");
  assert.equal(mailsTo("resend@example.com").length, 2);
  const issued = await finishSignup({ token: linkToken("resend@example.com", "/auth/verify-email"), password: GOOD });
  assert.equal(issued.session.portal, "agency");
  await resendSignup("nobody@example.com");
  assert.equal(mailsTo("nobody@example.com").length, 0);
});

test("a password reset works once, ends the other sessions and tells the owner", async () => {
  const first = await signUp("reset@example.com", "advertiser");
  await startPasswordReset("nobody@example.com");
  assert.equal(mailsTo("nobody@example.com").length, 0, "no email for an unknown address");
  await startPasswordReset("reset@example.com");
  const token = linkToken("reset@example.com", "/auth/reset-password");
  await assert.rejects(finishPasswordLink({ token, password: "short" }, "reset"), /at least 10/);
  const issued = await finishPasswordLink({ token, password: "new-harbour-lights-8" }, "reset");
  assert.ok("token" in issued && issued.token, "a customer is signed in straight away");
  assert.equal(verifySessionToken(first.token), null, "the old session ended");
  assert.match(mailsTo("reset@example.com").at(-1)!.subject, /password was changed/);
  await assert.rejects(finishPasswordLink({ token, password: "another-new-pass-9" }, "reset"), (error: AccountError) => error.code === "LINK_EXPIRED");
  assert.equal((await signInWithPassword("reset@example.com", GOOD)).ok, false);
  assert.equal((await signInWithPassword("reset@example.com", "new-harbour-lights-8")).ok, true);
  await assert.rejects(finishPasswordLink({ token: "made-up", password: "new-harbour-lights-8" }, "reset"), /expired/);
});

test("the first administrator is invited from ORKIVA_ADMIN_EMAIL and can invite a government reviewer", async () => {
  process.env["ORKIVA_ADMIN_EMAIL"] = "Boss@Orkiva.io";
  await bootstrapAdministrator();
  await bootstrapAdministrator();
  assert.equal(mailsTo("boss@orkiva.io").length, 1, "invited once");
  assert.equal((await signInWithPassword("boss@orkiva.io", GOOD)).ok, false);
  const admin = await finished(await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "boss@orkiva.io");
  assert.equal(admin.session.role, "Super Admin");
  assert.equal(spaceOf(admin.session), "team");
  await assert.rejects(inviteMember(admin.session, { email: "boss@orkiva.io", name: "Dup", kind: "team" }), (error: AccountError) => error.code === "ACCOUNT_EXISTS");
  await inviteMember(admin.session, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  const reviewer = await finished(await finishPasswordLink({ token: linkToken("reviewer@authority.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "reviewer@authority.ae");
  assert.equal(reviewer.session.role, "Regulator");
  assert.equal(reviewer.session.homePath, "/app/regulator");
  assert.equal(spaceOf(reviewer.session), "government");
});

test("from sign-up to a paid booking: everyone gets the right emails", async () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  process.env["ORKIVA_ADMIN_EMAIL"] = "boss@orkiva.io";
  await bootstrapAdministrator();
  const admin = (await finished(await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "boss@orkiva.io")).session;
  await inviteMember(admin, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  const regulator = (await finished(await finishPasswordLink({ token: linkToken("reviewer@authority.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "reviewer@authority.ae")).session;
  // As the invite form does: the office gets its country with the invitation.
  await recordRegulator(regulator.organizationId, "Dubai Municipality", ["AE"], admin.name);
  const owner: SessionClaims = (await signUp("owner@screens.ae", "publisher", "Marina Screens")).session;
  const brand: SessionClaims = (await signUp("brand@coffee.ae", "advertiser", "Harbor Coffee")).session;

  const { screen } = await registerScreen(owner, { name: "Marina Walk", area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  assert.equal(screen.ownerOrganizationName, "Marina Screens");
  assert.equal(screen.permitStatus, "unchecked", "an owner's permit waits for a reviewer");
  assert.ok(mailsTo("reviewer@authority.ae").some((m) => /permit/i.test(m.subject)), "the reviewer is asked to check the permit");
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  assert.ok(mailsTo("owner@screens.ae").some((m) => /permit/i.test(m.subject) && /accepted/i.test(m.subject)), "the owner hears the permit was accepted");
  await setListing(owner, screen.id, { dailyAed: 500, slots: 2 });
  const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png")]).toString("base64")}`;
  const sent = await submitAd(brand, { title: "Iced latte week", dataUrl: png, screens: [screen.id], validFrom: inDays(1), validTo: inDays(3) });
  assert.match(mailsTo("reviewer@authority.ae").at(-1)!.subject, /New ad to review: Iced latte week/);

  const approved = await decideSubmission(regulator, sent.id, { decision: "approve" });
  assert.equal(approved.status, "approved");
  const brandMail = mailsTo("brand@coffee.ae").at(-1)!;
  assert.match(brandMail.subject, /Approved: Iced latte week/);
  assert.match(brandMail.text, /AED 1,103/, "1,000 of screen time, the 5% brand fee and 5% VAT");
  const ownerMail = mailsTo("owner@screens.ae").at(-1)!;
  assert.match(ownerMail.subject, /Booked: Iced latte week/);
  assert.match(ownerMail.text, /AED 850/, "owner sees their share after the 15% fee");

  await markInvoicePaid(admin, approved.data.invoiceId!, { reference: "TRX-77881" });
  assert.match(mailsTo("brand@coffee.ae").at(-1)!.subject, /Payment received/);

  const second = await submitAd(brand, { title: "Bad ad", dataUrl: png, screens: [screen.id], validFrom: inDays(1), validTo: inDays(3) });
  await decideSubmission(regulator, second.id, { decision: "refuse", note: "Text too small to read" });
  const refused = mailsTo("brand@coffee.ae").at(-1)!;
  assert.match(refused.subject, /Not approved: Bad ad/);
  assert.match(refused.text, /Text too small to read/);
});

test("a new ad is emailed only to the reviewers of its country", async () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  process.env["ORKIVA_ADMIN_EMAIL"] = "boss@orkiva.io";
  await bootstrapAdministrator();
  const admin = (await finished(await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "boss@orkiva.io")).session;
  await inviteMember(admin, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  const uae = (await finished(await finishPasswordLink({ token: linkToken("reviewer@authority.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "reviewer@authority.ae")).session;
  // As the invite form does: the office gets its country with the invitation.
  await recordRegulator(uae.organizationId, "Dubai Municipality", ["AE"], admin.name);
  await inviteMember(admin, { email: "reviewer@gcam.sa", name: "Noura Reviewer", kind: "regulator", organizationName: "GCAM" });
  const ksa = (await finished(await finishPasswordLink({ token: linkToken("reviewer@gcam.sa", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "reviewer@gcam.sa")).session;
  await recordRegulator(ksa.organizationId, "GCAM", ["SA"], admin.name);
  const owner = (await signUp("owner@screens.ae", "publisher", "Gulf Screens")).session;
  const brand = (await signUp("brand@games.sa", "advertiser", "Pixel Quest")).session;
  const dubai = (await registerScreen(owner, { name: "Marina Walk", area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false)).screen;
  const riyadh = (await registerScreen(owner, { name: "Riyadh Park", area: "Riyadh", venue: "Mall", country: "SA", permitRef: "P-2", permitExpiresOn: inDays(300).slice(0, 10) }, false)).screen;
  await setListing(owner, dubai.id, { dailyAed: 500, slots: 2 });
  await setListing(owner, riyadh.id, { dailyAed: 500, slots: 2, country: "SA", latitude: 24.756, longitude: 46.63 });
  await reviewPermit(uae, dubai.id, { decision: "accept" });
  await governanceStore().reviewPermit(riyadh.id, { permitReview: "accepted", permitReviewedAt: new Date().toISOString(), permitReviewedBy: ksa.sub, permitReviewNote: null });
  const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png")]).toString("base64")}`;
  const waiting = (to: string) => mailsTo(to).filter((m) => /New ad to review/.test(m.subject)).map((m) => m.subject);
  await submitAd(brand, { title: "Saudi launch", dataUrl: png, screens: [riyadh.id], validFrom: inDays(1), validTo: inDays(3) });
  await submitAd(brand, { title: "Dubai launch", dataUrl: png, screens: [dubai.id], validFrom: inDays(1), validTo: inDays(3) });
  assert.deepEqual(waiting("reviewer@gcam.sa"), ["New ad to review: Saudi launch"], "the Saudi office hears only about the Saudi ad");
  assert.deepEqual(waiting("reviewer@authority.ae"), ["New ad to review: Dubai launch"], "the UAE office hears only about the Dubai ad");
});

test("ORKIVA staff and reviewers confirm each sign-in with an emailed code", async () => {
  process.env["ORKIVA_ADMIN_EMAIL"] = "boss@orkiva.io";
  await bootstrapAdministrator();
  await finished(await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "boss@orkiva.io");
  const first = await signInWithPassword("boss@orkiva.io", GOOD);
  assert.equal(first.ok, false);
  assert.equal(!first.ok && first.code, "CODE_REQUIRED");
  const challenge = !first.ok && first.code === "CODE_REQUIRED" ? first.challenge : "";
  const mail = mailsTo("boss@orkiva.io").at(-1)!;
  assert.match(mail.subject, /sign-in code/);
  const code = mail.subject.match(/(\d{6})/)![1]!;
  const wrong = code === "000000" ? "111111" : "000000";
  await assert.rejects(finishCodeSignIn({ challenge, code: wrong }), (error: AccountError) => error.code === "CODE_WRONG");
  const issued = await finishCodeSignIn({ challenge, code });
  assert.equal(issued.session.role, "Super Admin");
  await assert.rejects(finishCodeSignIn({ challenge, code }), (error: AccountError) => error.code === "CODE_EXPIRED", "a code works once");

  const again = await signInWithPassword("boss@orkiva.io", GOOD);
  const second = !again.ok && again.code === "CODE_REQUIRED" ? again.challenge : "";
  for (let i = 0; i < 4; i += 1) await assert.rejects(finishCodeSignIn({ challenge: second, code: wrong }));
  await assert.rejects(finishCodeSignIn({ challenge: second, code: wrong }), (error: AccountError) => error.code === "CODE_EXPIRED", "five wrong tries end the code");

  const brand = await signUp("brand@coffee.ae", "advertiser", "Harbor Coffee");
  assert.ok(brand.session);
  assert.equal((await signInWithPassword("brand@coffee.ae", GOOD)).ok, true, "customers sign in with a password alone");
});

test("a company owner removes a colleague who left: signed out at once, no way back in, and only the owner can", async () => {
  const owner = (await signUp("owner@screens.ae", "publisher", "Marina Screens")).session;
  await inviteMember(owner, { email: "ops@screens.ae", name: "Omar Ops", kind: "colleague" });
  const colleague = await finished(await finishPasswordLink({ token: linkToken("ops@screens.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "ops@screens.ae");
  const other = (await signUp("owner@desert.ae", "publisher", "Desert Screens")).session;
  const refused = (wanted: string) => (error: AccountError) => error.code === wanted;
  await assert.rejects(removeColleague(colleague.session, owner.sub), refused("ROLE_FORBIDDEN"));
  await assert.rejects(removeColleague(other, colleague.session.sub), refused("ACCOUNT_NOT_FOUND"));
  await assert.rejects(removeColleague(owner, owner.sub), refused("OWN_ACCOUNT"));
  assert.ok(verifySessionToken(colleague.token), "signed in before");
  await removeColleague(owner, colleague.session.sub);
  assert.equal(verifySessionToken(colleague.token), null, "signed out at once");
  assert.equal((await teamOf(owner)).some((member) => member.email === "ops@screens.ae"), false);
  await assert.rejects(signInWithPassword("ops@screens.ae", GOOD), refused("NO_ACCESS"));
  // Removed by mistake: inviting them again lets them back in with the password they had.
  await inviteMember(owner, { email: "ops@screens.ae", name: "Omar Ops", kind: "colleague" });
  assert.equal((await signInWithPassword("ops@screens.ae", GOOD)).ok, true);
});

test("a company owner invites colleagues, and nobody can lock an address out by inviting it", async () => {
  const owner = (await signUp("owner@screens.ae", "publisher", "Marina Screens")).session;
  await inviteMember(owner, { email: "ops@screens.ae", name: "Omar Ops", kind: "colleague" });
  const colleague = await finished(await finishPasswordLink({ token: linkToken("ops@screens.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "ops@screens.ae");
  assert.equal(colleague.session.organizationId, owner.organizationId);
  assert.equal(colleague.session.portal, "publisher");
  await assert.rejects(inviteMember(colleague.session, { email: "x@screens.ae", name: "Xena", kind: "colleague" }), (error: AccountError) => error.code === "ROLE_FORBIDDEN", "only the owner invites");
  await assert.rejects(inviteMember(owner, { email: "rev@gov.ae", name: "Rev", kind: "regulator", organizationName: "Gov" }), (error: AccountError) => error.code === "ROLE_FORBIDDEN", "customers can't invite reviewers");
  const team = await teamOf(owner);
  assert.deepEqual(team.map((m) => [m.email, m.role]).sort(), [["ops@screens.ae", "Member"], ["owner@screens.ae", "Owner"]]);

  const rival = (await signUp("boss@rival.ae", "advertiser", "Rival Ads")).session;
  await inviteMember(rival, { email: "ceo@target.ae", name: "Target CEO", kind: "colleague" });
  await startSignup({ name: "Real CEO", email: "ceo@target.ae", company: "Target Co", accountType: "advertiser", password: GOOD, acceptTerms: true });
  assert.ok(mailsTo("ceo@target.ae").some((m) => m.text.includes("/auth/verify-email")), "the real owner can still sign up");
  const real = await finishSignup({ token: linkToken("ceo@target.ae", "/auth/verify-email"), password: GOOD });
  assert.notEqual(real.session.organizationId, rival.organizationId);
  await assert.rejects(finishPasswordLink({ token: linkToken("ceo@target.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), (error: AccountError) => error.code === "LINK_EXPIRED", "the rival's invitation no longer works");
});

test("a person can turn on sign-in codes, sign out other devices, download their data and ask for deletion", async () => {
  const first = await signUp("privacy@example.com", "advertiser");
  const settings = await privacySettings(first.session.sub);
  assert.equal(settings?.termsVersion, TERMS_VERSION, "the terms version is recorded at sign-up");
  assert.equal(settings?.signinCode, false);
  await assert.rejects(setSignInCode(first.session.sub, true, "not-my-password"), (error: AccountError) => error.code === "PASSWORD_WRONG");
  await setSignInCode(first.session.sub, true, GOOD);
  const next = await signInWithPassword("privacy@example.com", GOOD);
  assert.equal(next.ok, false);
  assert.equal((next as { code: string }).code, "CODE_REQUIRED", "a code is now asked for");
  await setSignInCode(first.session.sub, false, GOOD);
  const second = await signInWithPassword("privacy@example.com", GOOD);
  assert.ok(second.ok);
  const ended = await revokeOtherSessionsFor(first.session.sub, second.issued.session.sessionId);
  assert.ok(ended >= 1);
  assert.equal(verifySessionToken(first.token), null, "the other device is signed out");
  assert.ok(verifySessionToken(second.issued.token), "this device stays signed in");
  const data = await exportAccountData(first.session.sub);
  assert.equal(data.account.email, "privacy@example.com");
  assert.equal(data.memberships.length, 2);
  assert.doesNotMatch(JSON.stringify(data), /passwordHash|scrypt/);
  const deletion = await requestAccountDeletion(first.session.sub, GOOD);
  assert.ok(deletion.requestedAt);
  assert.equal(verifySessionToken(second.issued.token), null, "every device is signed out after a deletion request");
  assert.ok(mailsTo("privacy@example.com").some((m) => /delete your ORKIVA VISION account/.test(m.subject)));
});

test("staff can't turn sign-in codes off, and AI requests never carry contact details", async () => {
  process.env["ORKIVA_ADMIN_EMAIL"] = "boss@example.com";
  await bootstrapAdministrator();
  const token = linkToken("boss@example.com", "/auth/accept-invite");
  const boss = await finished(await finishPasswordLink({ token, password: GOOD, acceptTerms: true }, "invite"), "boss@example.com");
  await assert.rejects(setSignInCode(boss.session.sub, false, GOOD), (error: AccountError) => error.code === "CODE_REQUIRED_BY_ROLE");
  const result = await signInWithPassword("boss@example.com", GOOD);
  assert.equal((result as { code?: string }).code, "CODE_REQUIRED");
  assert.equal(redactPersonalDetails("Call +971 50 123 4567 or mail me@x.ae about 12-17 year olds, AED 50000"),
    "Call [phone removed] or mail [email removed] about 12-17 year olds, AED 50000");
});

test("sign-up needs a yes to the terms, and email offers stay off unless chosen", async () => {
  await assert.rejects(startSignup({ name: "Mona Aziz", email: "mona@example.com", company: "Desert Juice", accountType: "advertiser", password: GOOD }),
    (error: AccountError) => error.code === "TERMS_REQUIRED");
  const { privacySettings: settingsOf, setMarketingEmails, acceptCurrentTerms } = await import("../accounts");
  await startSignup({ name: "Mona Aziz", email: "mona@example.com", company: "Desert Juice", accountType: "advertiser", password: GOOD, acceptTerms: true });
  const issued = await finishSignup({ token: linkToken("mona@example.com", "/auth/verify-email"), password: GOOD });
  let settings = await settingsOf(issued.session.sub);
  assert.equal(settings?.termsVersion, TERMS_VERSION);
  assert.equal(settings?.marketingEmails, false, "no offers by email without a yes");
  await setMarketingEmails(issued.session.sub, true);
  settings = await settingsOf(issued.session.sub);
  assert.equal(settings?.marketingEmails, true);
  assert.ok(settings?.marketingEmailsAt, "the time of the choice is kept");
  await setMarketingEmails(issued.session.sub, false);
  assert.equal((await settingsOf(issued.session.sub))?.marketingEmails, false, "the yes can be taken back");
  await acceptCurrentTerms(issued.session.sub);
  const exported = await exportAccountData(issued.session.sub);
  assert.equal(exported.account.marketingEmails, false);
  assert.deepEqual(exported.supportRequests, []);
});

test("the data download holds the person's own support requests, without team names", async () => {
  const { openTicket } = await import("../../marketplace/assistant");
  const { recordStore } = await import("../../marketplace/records");
  const mona = await signUp("mona.tickets@example.com", "advertiser", "Desert Juice");
  const other = await signUp("other.tickets@example.com", "advertiser", "Other Juice");
  const ticket = await openTicket(mona.session, { subject: "My bill", message: "The total looks wrong." });
  await openTicket(other.session, { subject: "Not hers", message: "Someone else's question." });
  const at = new Date().toISOString();
  await recordStore().put({ ...ticket, data: { ...ticket.data, messages: [...ticket.data.messages, { from: "team", name: "Team Person", at, text: "We are checking." }] } });
  const { supportRequests } = await exportAccountData(mona.session.sub);
  assert.deepEqual(supportRequests.map((row) => row.subject), ["My bill"]);
  assert.deepEqual(supportRequests[0]!.messages.map((m) => [m.from, m.text]), [[mona.session.name, "The total looks wrong."], ["ORKIVA team", "We are checking."]]);
  assert.doesNotMatch(JSON.stringify(supportRequests), /Team Person|Not hers/);
});

test("with email off, sign-in codes can't be turned on, and the first administrator is invited again once it works", async () => {
  const person = await signUp("lockout@example.com", "advertiser", "Lock Coffee");
  const realEnv = process.env["NODE_ENV"];
  useTestTransport(null);
  process.env["NODE_ENV"] = "production";
  try {
    await assert.rejects(setSignInCode(person.session.sub, true, GOOD), (error: AccountError) => error.code === "EMAIL_OFF");
    process.env["ORKIVA_ADMIN_EMAIL"] = "first.admin@orkiva.io";
    await bootstrapAdministrator();
    const invites = () => memoryOutboxForTests().filter((m) => m.to === "first.admin@orkiva.io").length;
    assert.equal(invites(), 1);
    clearMemoryOutboxForTests();
    await bootstrapAdministrator();
    assert.equal(invites(), 0, "email is still off");
    process.env["SMTP_HOST"] = "smtp.mail-provider.example"; process.env["EMAIL_FROM"] = "no-reply@orkiva.io";
    useTestTransport(async () => undefined);
    await bootstrapAdministrator();
    assert.equal(invites(), 1);
    await bootstrapAdministrator();
    assert.equal(invites(), 1, "once is enough");
  } finally {
    process.env["NODE_ENV"] = realEnv; delete process.env["SMTP_HOST"]; delete process.env["EMAIL_FROM"];
    useTestTransport(async () => undefined);
  }
});

test("an invitation can't be accepted without a yes to the terms", async () => {
  process.env["ORKIVA_ADMIN_EMAIL"] = "boss2@orkiva.io";
  await bootstrapAdministrator();
  await assert.rejects(finishPasswordLink({ token: linkToken("boss2@orkiva.io", "/auth/accept-invite"), password: GOOD }, "invite"),
    (error: AccountError) => error.code === "TERMS_REQUIRED");
});

// ------------------------------------------------------------------ UAE PASS

test("UAE PASS signs in a verified person to their existing account, links it once by UUID, and turns away SOP1", async () => {
  await signUp("lina@desertcafe.example", "advertiser");
  assert.deepEqual(await accountForProfile(profileFrom({ uuid: "u-1", email: "lina@desertcafe.example", userType: "SOP1" })), { ok: false, reason: "sop1" });
  const first = await accountForProfile(profileFrom({ uuid: "u-1", email: "LINA@desertcafe.example", userType: "SOP3", fullnameEN: "Lina Saeed" }));
  assert.equal(first.ok && first.account.email, "lina@desertcafe.example");
  const later = await accountForProfile(profileFrom({ uuid: "u-1", email: "new-address@other.example", userType: "SOP2" }));
  assert.equal(later.ok && later.account.email, "lina@desertcafe.example", "after the first link, the UUID decides, not the email");
  assert.deepEqual(await accountForProfile(profileFrom({ uuid: "u-2", email: "nobody@other.example", userType: "SOP2" })), { ok: false, reason: "not_registered" });
  assert.match(UAEPASS_MESSAGES.sop1, /not eligible/);
});

test("the UAE PASS callback checks state, handles a cancel, and exchanges the code with the standard parameters", async () => {
  process.env["UAEPASS_ENABLED"] = "true"; process.env["UAEPASS_CLIENT_ID"] = "orkiva_web_stage"; process.env["UAEPASS_CLIENT_SECRET"] = "s3cret";
  process.env["UAEPASS_REDIRECT_URI"] = "https://api.digital.orkiva.io/api/auth/uaepass/callback"; process.env["ORKIVA_SESSION_SECRET"] ??= "test-session-secret-that-is-long-enough-123";
  const realFetch = globalThis.fetch;
  try {
    await signUp("omar@gulfscreens.example", "publisher");
    const fakeRes = () => { const r: { headers: Record<string, string>; location?: string; status?: number } = { headers: {} };
      return Object.assign(r, { setHeader: (k: string, v: string) => { r.headers[k] = v; }, redirect: (s: number, l: string) => { r.status = s; r.location = l; return r; }, status: (s: number) => ({ json: () => { r.status = s; return r; } }) }); };
    const start = fakeRes();
    startUaePass({ query: { lang: "ar" } } as never, start as never);
    const url = new URL(start.location!);
    assert.equal(url.origin + url.pathname, "https://stg-id.uaepass.ae/idshub/authorize");
    assert.deepEqual([url.searchParams.get("scope"), url.searchParams.get("acr_values"), url.searchParams.get("ui_locales"), url.searchParams.get("response_type")],
      ["urn:uae:digitalid:profile:general", "urn:safelayer:tws:policies:authentication:level:low", "ar", "code"]);
    const state = url.searchParams.get("state")!;
    const cookie = `orkiva_uaepass_state=${encodeURIComponent(state)}`;

    const cancelled = fakeRes();
    await finishUaePass({ query: { error: "access_denied", state }, headers: { cookie } } as never, cancelled as never);
    assert.match(cancelled.location!, /uaepass_error=cancelled/);
    const forged = fakeRes();
    await finishUaePass({ query: { code: "c", state: `${state}x` }, headers: { cookie } } as never, forged as never);
    assert.match(forged.location!, /uaepass_error=failed/);

    const calls: Array<{ url: string; auth: string }> = [];
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      calls.push({ url: String(input), auth: String((init?.headers as Record<string, string>)?.["authorization"] ?? "") });
      if (String(input).endsWith("/token")) return new Response(JSON.stringify({ access_token: "at" }), { status: 200 });
      return new Response(JSON.stringify({ uuid: "u-9", email: "omar@gulfscreens.example", userType: "SOP3" }), { status: 200 });
    }) as typeof fetch;
    const done = fakeRes();
    await finishUaePass({ query: { code: "abc", state }, headers: { cookie } } as never, done as never);
    assert.match(done.location!, /^https:\/\/digital\.orkiva\.io\/sign-in#orkiva_challenge=[A-Za-z0-9_-]+&via=uaepass$/, "UAE PASS ends with the emailed code, never a session");
    assert.doesNotMatch(done.location!, /orkiva_token/);
    assert.equal(calls[0]!.auth, `Basic ${Buffer.from("orkiva_web_stage:s3cret").toString("base64")}`);
    assert.equal(calls[1]!.auth, "Bearer at");
    const challenge = decodeURIComponent(new URL(done.location!).hash.match(/orkiva_challenge=([^&]+)/)![1]!);
    const issued = await finishCodeSignIn({ challenge, code: latestCode("omar@gulfscreens.example") });
    assert.equal(issued.session.email, "omar@gulfscreens.example");

    process.env["UAEPASS_ACR_VALUES"] = "urn:safelayer:tws:policies:authentication:level:high";
    const stronger = fakeRes();
    startUaePass({ query: {} } as never, stronger as never);
    assert.equal(new URL(stronger.location!).searchParams.get("acr_values"), "urn:safelayer:tws:policies:authentication:level:high", "the level asked for can be set");
  } finally {
    globalThis.fetch = realFetch;
    for (const k of ["UAEPASS_ENABLED", "UAEPASS_CLIENT_ID", "UAEPASS_CLIENT_SECRET", "UAEPASS_REDIRECT_URI", "UAEPASS_ACR_VALUES"]) delete process.env[k];
  }
});

// ------------------------------------------------------------------ sign-in hardening

const fakeResponse = () => {
  const r: { headers: Record<string, string>; location?: string; status?: number; body?: unknown } = { headers: {} };
  return Object.assign(r, {
    setHeader: (k: string, v: string) => { r.headers[k] = v; },
    redirect: (s: number, l: string) => { r.status = s; r.location = l; return r; },
    status: (s: number) => ({ json: (body: unknown) => { r.status = s; r.body = body; return r; } }),
  });
};
async function inviteAdmin(email = "boss@orkiva.io") {
  process.env["ORKIVA_ADMIN_EMAIL"] = email;
  await bootstrapAdministrator();
  return (await finished(await finishPasswordLink({ token: linkToken(email, "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), email)) as { token: string; session: SessionClaims };
}

test("a staff password reset or invitation opens nothing until the emailed code is entered", async () => {
  process.env["ORKIVA_ADMIN_EMAIL"] = "boss@orkiva.io";
  await bootstrapAdministrator();
  const accepted = await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite");
  assert.ok("challenge" in accepted && !("token" in accepted), "an accepted staff invitation asks for the code first");
  const session = await finishCodeSignIn({ challenge: (accepted as { challenge: string }).challenge, code: latestCode("boss@orkiva.io") });
  assert.equal(session.session.role, "Super Admin");

  await startPasswordReset("boss@orkiva.io");
  const reset = await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/reset-password"), password: "new-harbour-lights-8" }, "reset");
  assert.ok("challenge" in reset, "a staff reset link asks for the code too");
  assert.equal(verifySessionToken(session.token), null, "the reset still ends the old sessions");
  const after = await finishCodeSignIn({ challenge: (reset as { challenge: string }).challenge, code: latestCode("boss@orkiva.io") });
  assert.equal(after.session.email, "boss@orkiva.io");
});

test("signing in to an invitation nobody accepted answers like a wrong password", async () => {
  const admin = await inviteAdmin();
  await inviteMember(admin.session, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  assert.deepEqual(await signInWithPassword("reviewer@authority.ae", GOOD), { ok: false, code: "INVALID_CREDENTIALS" });
  assert.deepEqual(await signInWithPassword("reviewer@authority.ae", ""), { ok: false, code: "INVALID_CREDENTIALS" });
});

test("ORKIVA can ask every account for sign-in codes, and the change is recorded", async () => {
  const admin = await inviteAdmin();
  await signUp("brand@coffee.ae", "advertiser", "Harbor Coffee");
  assert.equal((await signInWithPassword("brand@coffee.ae", GOOD)).ok, true);
  assert.equal((await signInPolicy()).everyone, false, "off by default");
  await setSignInPolicy(admin.session, true);
  const next = await signInWithPassword("brand@coffee.ae", GOOD);
  assert.equal(!next.ok && next.code, "CODE_REQUIRED", "a customer now confirms with a code");
  const brandId = (await signInPolicy()) && (await finishCodeSignIn({ challenge: (next as { challenge: string }).challenge, code: latestCode("brand@coffee.ae") })).session.sub;
  const settings = await privacySettings(brandId);
  assert.equal(settings?.signinCode, true);
  assert.equal(settings?.signinCodeRequiredByRole, true, "the person can't turn it off");
  await assert.rejects(setSignInCode(brandId, false, GOOD), (error: AccountError) => error.code === "CODE_REQUIRED_BY_POLICY");
  const events = await listSecurityEvents({ actorId: admin.session.sub });
  if (recorded()) assert.ok(events.some((e) => e.event === "security.signin_policy.changed" && e.detail.enabled === true), "the change is in the security record");
  await setSignInPolicy(admin.session, false);
  assert.equal((await signInWithPassword("brand@coffee.ae", GOOD)).ok, true);
});

test("a new code can be sent for the same challenge, and wrong codes add up across challenges", async () => {
  await inviteAdmin();
  const first = await signInWithPassword("boss@orkiva.io", GOOD);
  const challenge = (first as { challenge: string }).challenge;
  const oldCode = latestCode("boss@orkiva.io");
  await resendSignInCode({ challenge });
  const newCode = latestCode("boss@orkiva.io");
  let failures = 0;
  if (oldCode !== newCode) { await assert.rejects(finishCodeSignIn({ challenge, code: oldCode }), (error: AccountError) => error.code === "CODE_WRONG", "the earlier code stops working"); failures += 1; }
  const issued = await finishCodeSignIn({ challenge, code: newCode });
  assert.equal(issued.session.email, "boss@orkiva.io");
  await assert.rejects(resendSignInCode({ challenge }), (error: AccountError) => error.code === "CODE_EXPIRED", "no new code for a used challenge");

  const wrongFor = (code: string) => (code === "000000" ? "111111" : "000000");
  // Three more challenges, a few wrong codes each: a new challenge doesn't start the count again.
  for (const tries of [4, 4 - failures]) {
    const step = await signInWithPassword("boss@orkiva.io", GOOD);
    const c = (step as { challenge: string }).challenge;
    const code = latestCode("boss@orkiva.io");
    for (let i = 0; i < tries; i += 1) { await assert.rejects(finishCodeSignIn({ challenge: c, code: wrongFor(code) })); failures += 1; }
  }
  const third = await signInWithPassword("boss@orkiva.io", GOOD);
  const lastChallenge = (third as { challenge: string }).challenge;
  const lastCode = latestCode("boss@orkiva.io");
  await assert.rejects(finishCodeSignIn({ challenge: lastChallenge, code: wrongFor(lastCode) }), (error: AccountError) => error.code === "CODE_WRONG");
  await assert.rejects(finishCodeSignIn({ challenge: lastChallenge, code: wrongFor(lastCode) }), (error: AccountError) => error.code === "CODE_LOCKED" && error.status === 429);
  assert.equal(failures + 2, 10);
  await assert.rejects(finishCodeSignIn({ challenge: lastChallenge, code: lastCode }), (error: AccountError) => error.code === "CODE_LOCKED", "even the right code waits");
  await assert.rejects(signInWithPassword("boss@orkiva.io", GOOD), (error: AccountError) => error.code === "CODE_LOCKED", "and no new code is sent");
  await assert.rejects(resendSignInCode({ challenge: lastChallenge }), (error: AccountError) => error.code === "CODE_LOCKED");
});

test("a Super Admin suspends an account, which signs it out everywhere until it is reactivated", async () => {
  const admin = await inviteAdmin();
  const brand = await signUp("brand@coffee.ae", "advertiser", "Harbor Coffee");
  await startPasswordReset("brand@coffee.ae");
  const resetToken = linkToken("brand@coffee.ae", "/auth/reset-password");
  await assert.rejects(setAccountSuspended(admin.session, { email: "boss@orkiva.io" }, true), (error: AccountError) => error.code === "OWN_ACCOUNT");
  await assert.rejects(setAccountSuspended(admin.session, { email: "nobody@orkiva.io" }, true), (error: AccountError) => error.code === "ACCOUNT_NOT_FOUND");
  const done = await setAccountSuspended(admin.session, { email: "Brand@Coffee.ae" }, true);
  assert.equal(done.status, "suspended");
  assert.equal(verifySessionToken(brand.token), null, "the live session ended");
  assert.deepEqual(await signInWithPassword("brand@coffee.ae", GOOD), { ok: false, code: "ACCOUNT_SUSPENDED" });
  await assert.rejects(finishPasswordLink({ token: resetToken, password: "new-harbour-lights-8" }, "reset"), (error: AccountError) => error.code === "LINK_EXPIRED", "open links stop working");
  clearMemoryOutboxForTests();
  await startPasswordReset("brand@coffee.ae");
  assert.equal(mailsTo("brand@coffee.ae").length, 0, "no reset link for a suspended account");
  const events = await listSecurityEvents({ actorId: admin.session.sub });
  if (recorded()) assert.ok(events.some((e) => e.event === "account.suspended" && e.detail.target === brand.session.sub), "the suspension is in the security record");
  const back = await setAccountSuspended(admin.session, { accountId: brand.session.sub }, false);
  assert.equal(back.status, "active");
  assert.equal((await signInWithPassword("brand@coffee.ae", GOOD)).ok, true);
  if (recorded()) assert.ok((await listSecurityEvents({ actorId: admin.session.sub })).some((e) => e.event === "account.reactivated"));
});

test("UAE PASS never opens a staff or reviewer account, by email or by an older link", async () => {
  const admin = await inviteAdmin();
  assert.deepEqual(await accountForProfile(profileFrom({ uuid: "u-staff", email: "boss@orkiva.io", userType: "SOP3" })), { ok: false, reason: "staff" });
  await inviteMember(admin.session, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  assert.deepEqual(await accountForProfile(profileFrom({ uuid: "u-rev", email: "reviewer@authority.ae", userType: "SOP2" })), { ok: false, reason: "staff" });
  const { recordStore } = await import("../../marketplace/records");
  const at = new Date().toISOString();
  await recordStore().put({ kind: "identity-link", id: "uaepass:u-old", organizationId: "org-orkiva", status: "linked", data: { accountId: admin.session.sub, linkedAt: at }, createdAt: at, updatedAt: at });
  assert.deepEqual(await accountForProfile(profileFrom({ uuid: "u-old", email: "other@example.com", userType: "SOP3" })), { ok: false, reason: "staff" });
  assert.match(UAEPASS_MESSAGES.staff, /email and password/);
});

test("Microsoft sign-in needs the admin group, asks for the emailed code, and leaves a suspended account suspended", async () => {
  const env = {
    ENTRA_TENANT_ID: "tenant-1", ENTRA_CLIENT_ID: "client-1", ENTRA_CLIENT_SECRET: "secret-1",
    OIDC_REDIRECT_URI: "https://api.digital.orkiva.io/api/auth/oidc/callback",
  };
  Object.assign(process.env, env);
  process.env["ORKIVA_SESSION_SECRET"] ??= "test-session-secret-that-is-long-enough-123";
  const realFetch = globalThis.fetch;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" };
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const idToken = (nonce: string, groups: string[]) => {
    const head = b64({ alg: "RS256", kid: "k1", typ: "JWT" });
    const body = b64({ iss: "https://login.microsoftonline.com/tenant-1/v2.0", aud: "client-1", nonce, exp: Math.floor(Date.now() / 1000) + 600, email: "ops@orkiva.io", name: "Ops Person", oid: "entra-oid-1", groups });
    const signer = createSign("RSA-SHA256"); signer.update(`${head}.${body}`); signer.end();
    return `${head}.${body}.${signer.sign(privateKey).toString("base64url")}`;
  };
  async function signInWithMicrosoft(groups: string[]) {
    const start = fakeResponse();
    await startOidc({ query: {} } as never, start as never);
    const url = new URL(start.location!);
    const state = url.searchParams.get("state")!;
    const nonce = url.searchParams.get("nonce")!;
    globalThis.fetch = (async (input: string) => {
      const href = String(input);
      if (href.endsWith("/oauth2/v2.0/token")) return new Response(JSON.stringify({ id_token: idToken(nonce, groups), access_token: "at" }), { status: 200 });
      if (href.endsWith("/discovery/v2.0/keys")) return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      if (href.startsWith("https://graph.microsoft.com/")) return new Response(JSON.stringify({ value: [] }), { status: 200 });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    const done = fakeResponse();
    await finishOidc({ query: { state, code: "auth-code" }, headers: { cookie: `orkiva_oidc_state=${encodeURIComponent(state)}` } } as never, done as never);
    return done.location!;
  }
  try {
    delete process.env["ORKIVA_SUPER_ADMIN_GROUP_ID"];
    assert.equal(oidcConfigured(), false, "without the group, single sign-on stays off");
    const closed = fakeResponse();
    await startOidc({ query: {} } as never, closed as never);
    assert.equal(closed.status, 503);

    process.env["ORKIVA_SUPER_ADMIN_GROUP_ID"] = "group-1";
    assert.equal(oidcConfigured(), true);
    assert.match(await signInWithMicrosoft(["another-group"]), /oidc_error=not_authorized/);
    const location = await signInWithMicrosoft(["group-1"]);
    assert.match(location, /^https:\/\/digital\.orkiva\.io\/sign-in#orkiva_challenge=[A-Za-z0-9_-]+&via=oidc$/, "a code step, never a session in the address");
    const challenge = decodeURIComponent(location.match(/orkiva_challenge=([^&]+)/)![1]!);
    const issued = await finishCodeSignIn({ challenge, code: latestCode("ops@orkiva.io") });
    assert.equal(issued.session.role, "Super Admin");

    const other = await inviteAdmin();
    await setAccountSuspended(other.session, { email: "ops@orkiva.io" }, true);
    assert.match(await signInWithMicrosoft(["group-1"]), /oidc_error=suspended/, "signing in again doesn't lift a suspension");
    assert.equal((await provisionOidcAccount({ sub: "entra-oid-1", email: "ops@orkiva.io", name: "Ops" })).status, "suspended");

    const realEnv = process.env["NODE_ENV"];
    try {
      process.env["NODE_ENV"] = "production";
      delete process.env["ENTRA_REQUIRE_MFA"];
      assert.equal(mfaRequired(), true, "multi-factor sign-in is required on the live site by default");
      process.env["ENTRA_REQUIRE_MFA"] = "false";
      assert.equal(mfaRequired(), false, "unless it is switched off on purpose");
    } finally { process.env["NODE_ENV"] = realEnv; delete process.env["ENTRA_REQUIRE_MFA"]; }
  } finally {
    globalThis.fetch = realFetch;
    for (const k of [...Object.keys(env), "ORKIVA_SUPER_ADMIN_GROUP_ID"]) delete process.env[k];
  }
});

test("the outbox forgets sent emails after a week", async () => {
  clearMemoryOutboxForTests();
  await signUp("week@coffee.ae", "advertiser", "Week Coffee");
  await drainOutbox();
  const sent = memoryOutboxForTests().filter((m) => m.status === "sent");
  assert.ok(sent.length >= 1);
  (sent[0] as { sentAt?: string }).sentAt = new Date(Date.now() - 8 * 86_400_000).toISOString();
  const before = memoryOutboxForTests().length;
  assert.equal(await purgeOutbox(), 1);
  assert.equal(memoryOutboxForTests().length, before - 1);
});


test("with email off, forgot password says nothing was sent, the same for every address, and makes no link", async () => {
  process.env["ORKIVA_HUMAN_CHECK_BITS"] = "10";
  const express = (await import("express")).default;
  const { default: accountsRouter } = await import("../../routes/accounts");
  const { issueChallenge } = await import("../../security/human-check");
  const { solve } = await import("../../../../orkiva-vision/src/lib/human-check-solver");
  await signUp("has.account@example.com", "advertiser", "Known Coffee");
  const app = express().use(express.json()).use(accountsRouter);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const ask = async (email: string) => {
    const challenge = issueChallenge("forgot");
    const response = await fetch(`${base}/auth/password/forgot`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, humanCheck: { token: challenge.token, nonce: solve(challenge.salt, challenge.bits) } }) });
    return { status: response.status, body: await response.json() };
  };
  const realEnv = process.env["NODE_ENV"];
  try {
    clearMemoryOutboxForTests();
    useTestTransport(null);
    process.env["NODE_ENV"] = "production";
    const known = await ask("has.account@example.com");
    const unknown = await ask("nobody.here@example.com");
    assert.equal(known.status, 202);
    assert.deepEqual(known, unknown, "the answer never tells whether an account exists");
    assert.match(known.body.message, /no email was sent/);
    assert.equal(memoryOutboxForTests().length, 0);
    assert.deepEqual((await (await fetch(`${base}/auth/options`)).json()).email, { configured: false });
    useTestTransport(async () => undefined);
    const on = await ask("has.account@example.com");
    assert.match(on.body.message, /Check your inbox/);
    assert.equal(memoryOutboxForTests().filter((m) => m.to === "has.account@example.com").length, 1);
  } finally { process.env["NODE_ENV"] = realEnv; useTestTransport(async () => undefined); server.close(); }
});

test("same role in two organizations uses distinct perspective IDs and switches to the selected tenant", () => {
  const a = perspectiveFor({portal:"advertiser", role:"Campaign Manager", organizationId:"synthetic-a", organizationName:"A"});
  const b = perspectiveFor({portal:"advertiser", role:"Campaign Manager", organizationId:"synthetic-b", organizationName:"B"});
  const identity: DemoIdentity = { sub:"synthetic-multi-tenant-user", email:"test@example.invalid", password:"", name:"Synthetic", initials:"S", role:a.role, portal:a.portal, organizationId:a.organizationId, organizationName:a.organizationName, homePath:a.homePath, perspectives:[a,b] };
  rememberIdentity(identity);
  assert.notEqual(a.id, b.id);
  const first = createSession(identity, a.id);
  assert.equal(first.session.organizationId, a.organizationId);
  const switched = switchSessionPerspective(first.session, b.id);
  assert.equal(switched?.session.organizationId, b.organizationId);
  assert.equal(verifySessionToken(first.token), null);
  assert.equal(switchSessionPerspective(switched!.session, "not-assigned"), null);
  assert.throws(() => createSession(identity, "not-assigned"));
  assert.throws(() => createSession({...identity, perspectives:[a,{...b,id:a.id}]},a.id));
});


test("team invitations are least privilege; finance is explicit and limited to ORKIVA", async () => {
 process.env["ORKIVA_ADMIN_EMAIL"] = "boss@orkiva.io";
 await bootstrapAdministrator();
 const admin = await finished(await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "boss@orkiva.io");
 await inviteMember(admin.session, { email: "support@example.com", name: "Support Member", kind: "team" });
 const support = await finished(await finishPasswordLink({ token: linkToken("support@example.com", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "support@example.com");
 assert.equal(support.session.role, "Support Agent");
 assert.equal(canConfirmFinancial(support.session), false);
 await assert.rejects(markInvoicePaid(support.session, "synthetic", { reference: "TEST-ONLY" }), (error: { code?: string }) => error.code === "ROLE_FORBIDDEN");
 await inviteMember(admin.session, { email: "finance@example.com", name: "Finance Member", kind: "team", teamRole: "finance" });
 const finance = await finished(await finishPasswordLink({ token: linkToken("finance@example.com", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite"), "finance@example.com");
 assert.equal(finance.session.role, "ORKIVA Finance Admin");
 assert.equal(canConfirmFinancial(finance.session), true);
 assert.equal(canConfirmFinancial({...finance.session, organizationId: "org-orkiva-fake"}), false);
 assert.equal(canConfirmFinancial({...finance.session, role: "Regulator"}), false);
});

test("with email off an invitation hands back a one-time link, logs it, and doesn't call the address confirmed", async () => {
  const owner = (await signUp("owner@noemail.example", "publisher", "Quiet Screens")).session;
  useTestTransport(null);
  const kept = { host: process.env["SMTP_HOST"], from: process.env["EMAIL_FROM"] };
  delete process.env["SMTP_HOST"]; delete process.env["EMAIL_FROM"];
  try {
    const before = memoryOutboxForTests().length;
    const invited = await inviteMember(owner, { email: "ops@noemail.example", name: "Omar Ops", kind: "colleague" });
    assert.match(invited.link ?? "", /^https:\/\/digital\.orkiva\.io\/auth\/accept-invite#token=[A-Za-z0-9_-]{20,}$/);
    assert.equal(memoryOutboxForTests().length, before, "nothing pretends to be an email on its way");
    const token = invited.link!.split("#token=")[1]!;
    const joined = await finishPasswordLink({ token, password: GOOD, acceptTerms: true }, "invite");
    assert.ok("session" in joined);
    assert.equal(joined.session.organizationId, owner.organizationId);
    assert.equal((await exportAccountData(joined.session.sub)).account.emailVerifiedAt, null);
    await assert.rejects(finishPasswordLink({ token, password: GOOD, acceptTerms: true }, "invite"), (error: AccountError) => error.code === "LINK_EXPIRED", "the link works once");
  } finally {
    if (kept.host) process.env["SMTP_HOST"] = kept.host;
    if (kept.from) process.env["EMAIL_FROM"] = kept.from;
    useTestTransport(async () => undefined);
  }
  assert.equal((await inviteMember(owner, { email: "two@noemail.example", name: "Two Ops", kind: "colleague" })).link, undefined, "with email on, no link is handed back");
});

test("another reviewer joins the office that is already here, and a second office of the same name is refused", async () => {
  await recordRegulator("org-gov-dm", "Dubai Municipality", ["AE"], "Admin");
  assert.deepEqual(await officeFor("org-gov-dm", ""), { organizationId: "org-gov-dm", name: "Dubai Municipality" });
  await assert.rejects(officeFor("org-gov-nope", ""), (error: { code?: string }) => error.code === "OFFICE_NOT_FOUND");
  await assert.rejects(officeFor("", " dubai  MUNICIPALITY "), (error: { code?: string }) => error.code === "OFFICE_EXISTS");
  assert.equal(await officeFor("", "Sharjah Municipality"), null);
  const admin = { sub: "usr-boss", name: "Boss", role: "Super Admin", organizationId: "org-orkiva" } as SessionClaims;
  const invited = await inviteMember(admin, { email: "second@dm.example", name: "Second Reviewer", kind: "regulator" }, { organizationId: "org-gov-dm", name: "Dubai Municipality" });
  assert.equal(invited.organizationId, "org-gov-dm");
});
