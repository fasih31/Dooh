import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  AccountError, bootstrapAdministrator, exportAccountData, finishCodeSignIn, privacySettings, requestAccountDeletion, setSignInCode, TERMS_VERSION, finishPasswordLink, finishSignup, inviteMember, resendSignup,
  resetAccountsForTests, signInWithPassword, startPasswordReset, startSignup, teamOf,
} from "../accounts";
import { verifySessionToken, revokeOtherSessionsFor, type SessionClaims } from "../session";
import { redactPersonalDetails } from "../../ai/gateway";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../../marketplace/records";
import { setListing, markInvoicePaid } from "../../marketplace/commerce";
import { decideSubmission, submitAd } from "../../marketplace/submissions";
import { spaceOf } from "../../marketplace/spaces";
import { recordRegulator } from "../../marketplace/regulators";
import { accountForProfile, finishUaePass, profileFrom, startUaePass, UAEPASS_MESSAGES } from "../uaepass";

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
  assert.ok(issued.token);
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
  const admin = await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite");
  assert.equal(admin.session.role, "Super Admin");
  assert.equal(spaceOf(admin.session), "team");
  await assert.rejects(inviteMember(admin.session, { email: "boss@orkiva.io", name: "Dup", kind: "team" }), (error: AccountError) => error.code === "ACCOUNT_EXISTS");
  await inviteMember(admin.session, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  const reviewer = await finishPasswordLink({ token: linkToken("reviewer@authority.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite");
  assert.equal(reviewer.session.role, "Regulator");
  assert.equal(reviewer.session.homePath, "/app/regulator");
  assert.equal(spaceOf(reviewer.session), "government");
});

test("from sign-up to a paid booking: everyone gets the right emails", async () => {
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  process.env["ORKIVA_ADMIN_EMAIL"] = "boss@orkiva.io";
  await bootstrapAdministrator();
  const admin = (await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite")).session;
  await inviteMember(admin, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  const regulator = (await finishPasswordLink({ token: linkToken("reviewer@authority.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite")).session;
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
  const admin = (await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite")).session;
  await inviteMember(admin, { email: "reviewer@authority.ae", name: "Khalid Reviewer", kind: "regulator", organizationName: "Dubai Municipality" });
  const uae = (await finishPasswordLink({ token: linkToken("reviewer@authority.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite")).session;
  await inviteMember(admin, { email: "reviewer@gcam.sa", name: "Noura Reviewer", kind: "regulator", organizationName: "GCAM" });
  const ksa = (await finishPasswordLink({ token: linkToken("reviewer@gcam.sa", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite")).session;
  await recordRegulator(ksa.organizationId, "GCAM", ["SA"], admin.name);
  const owner = (await signUp("owner@screens.ae", "publisher", "Gulf Screens")).session;
  const brand = (await signUp("brand@games.sa", "advertiser", "Pixel Quest")).session;
  const dubai = (await registerScreen(owner, { name: "Marina Walk", area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false)).screen;
  const riyadh = (await registerScreen(owner, { name: "Riyadh Park", area: "Riyadh", venue: "Mall", permitRef: "P-2", permitExpiresOn: inDays(300).slice(0, 10) }, false)).screen;
  await setListing(owner, dubai.id, { dailyAed: 500, slots: 2 });
  await setListing(owner, riyadh.id, { dailyAed: 500, slots: 2, country: "SA", latitude: 24.756, longitude: 46.63 });
  await reviewPermit(uae, dubai.id, { decision: "accept" });
  await reviewPermit(ksa, riyadh.id, { decision: "accept" });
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
  await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite");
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

test("a company owner invites colleagues, and nobody can lock an address out by inviting it", async () => {
  const owner = (await signUp("owner@screens.ae", "publisher", "Marina Screens")).session;
  await inviteMember(owner, { email: "ops@screens.ae", name: "Omar Ops", kind: "colleague" });
  const colleague = await finishPasswordLink({ token: linkToken("ops@screens.ae", "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite");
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
  const boss = await finishPasswordLink({ token, password: GOOD, acceptTerms: true }, "invite");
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
    assert.match(done.location!, /^https:\/\/digital\.orkiva\.io\/sign-in#orkiva_token=.+&via=uaepass$/);
    assert.equal(calls[0]!.auth, `Basic ${Buffer.from("orkiva_web_stage:s3cret").toString("base64")}`);
    assert.equal(calls[1]!.auth, "Bearer at");
  } finally {
    globalThis.fetch = realFetch;
    for (const k of ["UAEPASS_ENABLED", "UAEPASS_CLIENT_ID", "UAEPASS_CLIENT_SECRET", "UAEPASS_REDIRECT_URI"]) delete process.env[k];
  }
});
