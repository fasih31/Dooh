import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import {
  EMAIL_HINTS, EXPIRED_NOTE, TEST_ADDRESS_NOTE, cleanEmailError, clearMemoryOutboxForTests, drainOutbox, emailCanSend, emailErrorHint, emailHealth, isReservedTestAddress,
  memoryOutboxForTests, purgeOutbox, pushQueuedForTests, queueEmail, resetTransportForTests, sendTestEmail, smtpPort, useTestTransport, type OutgoingEmail,
} from "../mailer";
import { emails } from "../templates";
import { createSession, rememberIdentity, resolveRequestSession, type DemoIdentity } from "../../auth/session";
import emailAdminRouter, { EMAIL_ADMIN_MESSAGES, resetEmailAdminForTests } from "../../routes/email-admin";

// The memory outbox, never a database, and nothing ever leaves this process.
delete process.env["DATABASE_URL"];
const FAKE_PASSWORD = "fake-smtp-secret-for-tests-7731";
const SMTP_KEYS = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM", "EMAIL_REPLY_TO"] as const;

let delivered: OutgoingEmail[] = [];
const capture = async (email: OutgoingEmail) => { delivered.push(email); };
const mail = (to: string): OutgoingEmail => ({ to, subject: "Hello", text: "Hello", html: "<p>Hello</p>" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  for (const key of SMTP_KEYS) delete process.env[key];
  clearMemoryOutboxForTests();
  resetTransportForTests();
  resetEmailAdminForTests();
  delivered = [];
  useTestTransport(capture);
});

test("reserved test domains are recognised, real ones are not", () => {
  for (const address of [
    "admin@example.com", "a@mail.example.com", "b@example.net", "c@example.org", "ops@gulfscreens.example", "x@site.test",
    "y@nowhere.invalid", "z@box.localhost", "advertiser@northstar.demo", "p@printer.local", "Admin@EXAMPLE.COM", "q@sub.example.org.",
  ]) assert.equal(isReservedTestAddress(address), true, address);
  for (const address of ["owner@orkiva.io", "a@example.co", "b@myexample.com", "c@example.com.sa", "d@testing.ae", "e@local-media.ae", "not-an-address"]) {
    assert.equal(isReservedTestAddress(address), false, address);
  }
});

test("email to a test address is skipped when queued and never handed to the mail server", async () => {
  await queueEmail(mail("ops@gulfscreens.example"));
  await queueEmail(mail("admin@example.com"));
  await queueEmail(mail("owner@orkiva.io"));
  await settle();
  await drainOutbox();
  assert.deepEqual(delivered.map((email) => email.to), ["owner@orkiva.io"]);
  const kept = memoryOutboxForTests().filter((email) => isReservedTestAddress(email.to));
  assert.equal(kept.length, 2, "kept in the outbox so the test-site seed can still read its links");
  for (const email of kept) {
    assert.equal(email.status, "failed");
    assert.equal(email.lastError, TEST_ADDRESS_NOTE);
    assert.equal(email.attempts, 0);
  }
});

test("email queued for a test address before this change is marked not sent, not delivered", async () => {
  pushQueuedForTests(mail("reviewer@gcam.example"));
  pushQueuedForTests(mail("officer@dubaimunicipality.example"));
  pushQueuedForTests(mail("owner@orkiva.io"));
  await drainOutbox();
  assert.deepEqual(delivered.map((email) => email.to), ["owner@orkiva.io"]);
  const [first, second, real] = memoryOutboxForTests();
  for (const email of [first!, second!]) {
    assert.equal(email.status, "failed");
    assert.equal(email.lastError, TEST_ADDRESS_NOTE);
    assert.equal(email.attempts, 0, "tries are left as they were");
  }
  assert.equal(real!.status, "sent");
  const health = await emailHealth();
  assert.equal(health.sent, 1);
  assert.equal(health.failed, 0, "test addresses are not counted as problems");
  assert.equal(health.testAddresses, 2);
  assert.ok(health.lastSentAt);
});

test("each kind of mail server error gets its own plain hint", () => {
  const error = (fields: Record<string, unknown>) => Object.assign(new Error(String(fields["message"] ?? "failed")), fields);
  assert.equal(emailErrorHint(error({ code: "ETIMEDOUT", message: "Connection timeout" }), 465), EMAIL_HINTS.blockedPort);
  assert.equal(emailErrorHint(error({ code: "ECONNREFUSED" }), 587), EMAIL_HINTS.blockedPort);
  assert.equal(emailErrorHint(error({ code: "ESOCKET" }), 587), EMAIL_HINTS.blockedPort);
  assert.equal(emailErrorHint(error({ code: "ECONNECTION", message: "Greeting never received" }), 465), EMAIL_HINTS.blockedPort);
  assert.equal(emailErrorHint(error({ message: "Timed out after 15000 ms" }), 587), EMAIL_HINTS.blockedPort);
  assert.equal(emailErrorHint(error({ code: "ETIMEDOUT" }), 2525), EMAIL_HINTS.unreachable);
  assert.equal(emailErrorHint(error({ code: "EAUTH", message: "Invalid login: 535 Authentication failed" }), 2525), EMAIL_HINTS.auth);
  assert.equal(emailErrorHint(error({ responseCode: 535, message: "Authentication credentials invalid" }), 587), EMAIL_HINTS.auth);
  assert.equal(emailErrorHint(error({ code: "EENVELOPE", responseCode: 550, message: "550 Sender address rejected: domain not verified" }), 2525), EMAIL_HINTS.sender);
  assert.equal(emailErrorHint(error({ code: "EMESSAGE", responseCode: 553, message: "553 5.7.1 The from address does not match a verified sender" }), 587), EMAIL_HINTS.sender);
  assert.equal(emailErrorHint(error({ code: "EENVELOPE", responseCode: 550, message: "550 Mailbox unavailable" }), 2525), EMAIL_HINTS.other);
});

test("the test email says what to add when no mail server is set", async () => {
  useTestTransport(null);
  const result = await sendTestEmail(emails.emailTest("owner@orkiva.io", "Owner"));
  assert.deepEqual(result, { ok: false, error: "Email is not set up.", hint: EMAIL_HINTS.notConfigured });
});

test("the test email never gives back the password or an address", async () => {
  process.env["SMTP_HOST"] = "smtp.mail-provider.example";
  process.env["SMTP_PORT"] = "2525";
  process.env["SMTP_USER"] = "sender-login@mail-provider.example";
  process.env["SMTP_PASS"] = FAKE_PASSWORD;
  process.env["EMAIL_FROM"] = "ORKIVA VISION <no-reply@mail-provider.example>";
  useTestTransport(async () => {
    throw Object.assign(new Error(`Invalid login: 535 user sender-login@mail-provider.example pass ${FAKE_PASSWORD} refused for owner@orkiva.io`), { code: "EAUTH", responseCode: 535 });
  });
  const result = await sendTestEmail(emails.emailTest("owner@orkiva.io", "Owner"));
  assert.equal(result.ok, false);
  const text = JSON.stringify(result);
  assert.ok(!text.includes(FAKE_PASSWORD), "no password");
  assert.ok(!text.includes("@"), "no address");
  assert.equal(!result.ok && result.hint, EMAIL_HINTS.auth);
  assert.ok(cleanEmailError(`x ${FAKE_PASSWORD} y`).includes("[hidden]"));
});

test("a real connection that is refused on port 587 points to Render's blocked ports, without the password", async () => {
  useTestTransport(null);
  process.env["SMTP_HOST"] = "127.0.0.1";
  process.env["SMTP_PORT"] = "587";
  process.env["SMTP_USER"] = "sender-login";
  process.env["SMTP_PASS"] = FAKE_PASSWORD;
  process.env["EMAIL_FROM"] = "no-reply@mail-provider.example";
  const result = await sendTestEmail(emails.emailTest("owner@orkiva.io", "Owner"));
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.hint === EMAIL_HINTS.blockedPort, `hint was: ${result.hint} (${result.error})`);
    assert.ok(!JSON.stringify(result).includes(FAKE_PASSWORD));
  }
});

test("SMTP_PORT must be a whole port number, or 465 is used", () => {
  assert.equal(smtpPort(), 465);
  for (const [value, port] of [["2525", 2525], ["587", 587], [" 465 ", 465], ["abc", 465], ["0", 465], ["70000", 465], ["25.5", 465], ["-1", 465]] as const) {
    process.env["SMTP_PORT"] = value;
    assert.equal(smtpPort(), port, value);
  }
});

test("email status shows the server, never the user name or password, and hides addresses in the last problem", async () => {
  process.env["SMTP_HOST"] = "smtp-relay.mail-provider.example";
  process.env["SMTP_PORT"] = "2525";
  process.env["SMTP_USER"] = "sender-login";
  process.env["SMTP_PASS"] = FAKE_PASSWORD;
  process.env["EMAIL_FROM"] = "ORKIVA VISION <no-reply@mail-provider.example>";
  useTestTransport(async (email) => { throw new Error(`550 Mailbox unavailable for ${email.to}`); });
  await queueEmail(mail("owner@orkiva.io"));
  await settle();
  await drainOutbox();
  const health = await emailHealth();
  assert.equal(health.configured, true);
  assert.equal(health.host, "smtp-relay.mail-provider.example");
  assert.equal(health.port, 2525);
  assert.equal(health.from, "ORKIVA VISION <no-reply@mail-provider.example>");
  assert.equal(health.queued, 1);
  assert.equal(health.lastError, "550 Mailbox unavailable for [address]");
  const text = JSON.stringify(health);
  assert.ok(!text.includes(FAKE_PASSWORD) && !text.includes("sender-login") && !text.includes("owner@orkiva.io"));
});

// ------------------------------------------------------------------ routes

const identity = (sub: string, email: string, team: boolean): DemoIdentity => ({
  sub, email, name: team ? "Team Member" : "Brand Person", initials: "TM", password: "",
  role: team ? "Super Admin" : "Campaign Manager", portal: team ? "admin" : "advertiser",
  organizationId: team ? "org-orkiva" : "org-acme-brand", organizationName: team ? "ORKIVA" : "Acme Brand", homePath: team ? "/admin-overview" : "/app/advertiser",
});
function tokenFor(person: DemoIdentity): string {
  rememberIdentity(person);
  return createSession(person).token;
}

const app = express();
app.use(express.json());
app.use("/api", resolveRequestSession, emailAdminRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
async function call(token: string, method: "GET" | "POST", path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

test("only the ORKIVA team can read email status or send a test", async () => {
  const brand = tokenFor(identity("usr-email-brand", "brand.person@orkiva.io", false));
  for (const [method, path] of [["GET", "/admin/email"], ["POST", "/admin/email/test"]] as const) {
    const answer = await call(brand, method, path, method === "POST" ? {} : undefined);
    assert.equal(answer.status, 403);
    assert.equal(answer.body["error"], EMAIL_ADMIN_MESSAGES.forbidden);
  }
  assert.equal(delivered.length, 0);
  const anonymous = await fetch(`${base}/admin/email`);
  assert.equal(anonymous.status, 401);
});

test("the team sees the email status", async () => {
  process.env["SMTP_HOST"] = "smtp-relay.mail-provider.example";
  process.env["SMTP_PORT"] = "2525";
  process.env["SMTP_PASS"] = FAKE_PASSWORD;
  process.env["EMAIL_FROM"] = "no-reply@mail-provider.example";
  const team = tokenFor(identity("usr-email-team", "ops@orkiva.io", true));
  const answer = await call(team, "GET", "/admin/email");
  assert.equal(answer.status, 200);
  assert.equal(answer.body["configured"], true);
  assert.equal(answer.body["host"], "smtp-relay.mail-provider.example");
  assert.equal(answer.body["port"], 2525);
  for (const key of ["queued", "sent", "failed", "testAddresses", "lastError", "lastSentAt", "from"]) assert.ok(key in answer.body, key);
  assert.ok(!JSON.stringify(answer.body).includes(FAKE_PASSWORD));
});

test("the test email goes only to the signed-in person's own address, at most 3 times in 10 minutes", async () => {
  process.env["SMTP_HOST"] = "smtp-relay.mail-provider.example";
  process.env["EMAIL_FROM"] = "no-reply@mail-provider.example";
  const team = tokenFor(identity("usr-email-team-2", "ops.lead@orkiva.io", true));
  for (let n = 0; n < 3; n++) {
    const answer = await call(team, "POST", "/admin/email/test", { to: "someone.else@orkiva.io", email: "other@orkiva.io" });
    assert.equal(answer.status, 200);
    assert.equal(answer.body["ok"], true);
    assert.equal(answer.body["message"], EMAIL_ADMIN_MESSAGES.sent);
  }
  assert.deepEqual(delivered.map((email) => email.to), ["ops.lead@orkiva.io", "ops.lead@orkiva.io", "ops.lead@orkiva.io"]);
  assert.equal(delivered[0]!.subject, "ORKIVA email test");
  assert.equal(memoryOutboxForTests().length, 0, "sent straight away, not through the outbox");
  const fourth = await call(team, "POST", "/admin/email/test", {});
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body["error"], EMAIL_ADMIN_MESSAGES.tooMany);
  assert.equal(delivered.length, 3);
});

test("a team account on a test address is told it can't receive the test", async () => {
  process.env["SMTP_HOST"] = "smtp-relay.mail-provider.example";
  process.env["EMAIL_FROM"] = "no-reply@mail-provider.example";
  const team = tokenFor(identity("usr-email-team-3", "admin@example.com", true));
  const answer = await call(team, "POST", "/admin/email/test", {});
  assert.equal(answer.status, 422);
  assert.equal(answer.body["error"], EMAIL_ADMIN_MESSAGES.testAddress);
  assert.equal(delivered.length, 0);
});

test("a failed test send answers with the error and the hint", async () => {
  process.env["SMTP_HOST"] = "smtp-relay.mail-provider.example";
  process.env["SMTP_PORT"] = "465";
  process.env["EMAIL_FROM"] = "no-reply@mail-provider.example";
  useTestTransport(async () => { throw Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" }); });
  const team = tokenFor(identity("usr-email-team-4", "ops.night@orkiva.io", true));
  const answer = await call(team, "POST", "/admin/email/test", {});
  assert.equal(answer.status, 200);
  assert.equal(answer.body["ok"], false);
  assert.equal(answer.body["hint"], EMAIL_HINTS.blockedPort);
});

test("the team's email for a contact message names its topic in the subject and heading", () => {
  const base = { id: "ref-1", name: "Mariam", email: "mariam@office.example", organization: "Media Office", role: "Government", message: "We would like a briefing.\nNext week works.", source: "government-briefing" };
  const briefing = emails.contactAlert("team@orkiva.example", base);
  assert.equal(briefing.subject, "Government briefing request: Media Office");
  assert.match(briefing.html, /<h1[^>]*>Government briefing request<\/h1>/);
  assert.match(briefing.text, /^Government briefing request/);
  assert.match(briefing.text, /Next week works\./);
  assert.equal(emails.contactAlert("team@orkiva.example", { ...base, source: "book-demo", role: "Brand" }).subject, "Demo request: Media Office");
  assert.equal(emails.contactAlert("team@orkiva.example", { ...base, source: "premium-public", role: "بلاغ أمني" }).subject, "Security report: Media Office");
  assert.equal(emails.contactAlert("team@orkiva.example", { ...base, source: "premium-public", role: "Privacy request" }).subject, "Privacy request: Media Office");
  assert.equal(emails.contactAlert("team@orkiva.example", { ...base, source: "premium-public", role: "Brand" }).subject, "Contact request: Media Office");
  assert.doesNotMatch(emails.contactAlert("team@orkiva.example", { ...base, organization: "<b>Acme</b>" }).html, /<b>Acme/);
});

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

test("an unsent code or link is blanked after an hour, and any unsent email is gone after a week", async () => {
  useTestTransport(null);
  const realEnv = process.env["NODE_ENV"];
  process.env["NODE_ENV"] = "production";
  try {
    assert.equal(emailCanSend(), false, "live without a mailbox, nothing can be sent");
    pushQueuedForTests(emails.signInCode("staff@orkiva.io", "482913"), ago(2 * HOUR));
    pushQueuedForTests(emails.reset("owner@coffee.ae", "secret-token-value-1"), ago(2 * HOUR));
    pushQueuedForTests(emails.invite("new@coffee.ae", "Nora", "a member of the team", "Coffee", "Omar", "secret-token-value-2"), ago(2 * HOUR));
    pushQueuedForTests(emails.signInCode("fresh@orkiva.io", "771204"), ago(HOUR / 2));
    pushQueuedForTests(mail("bill@coffee.ae"), ago(6 * 24 * HOUR));
    pushQueuedForTests(mail("old@coffee.ae"), ago(8 * 24 * HOUR));
    await drainOutbox();
    assert.equal(delivered.length, 0);
    assert.equal(await purgeOutbox(), 1, "the week-old email is deleted");
    const kept = memoryOutboxForTests();
    assert.equal(kept.length, 5);
    for (const to of ["staff@orkiva.io", "owner@coffee.ae", "new@coffee.ae"]) {
      const email = kept.find((row) => row.to === to)!;
      assert.deepEqual([email.status, email.text, email.html, email.lastError], ["failed", "", "", EXPIRED_NOTE], to);
      assert.doesNotMatch(JSON.stringify(email), /482913|secret-token/, "the code or link is gone");
    }
    assert.match(kept.find((row) => row.to === "fresh@orkiva.io")!.text, /771204/, "a code from this hour stays");
    assert.equal(kept.find((row) => row.to === "bill@coffee.ae")!.text, "Hello");
    assert.equal(await purgeOutbox(Date.now() + 8 * 24 * HOUR), 5, "then everything unsent goes");
    assert.equal(memoryOutboxForTests().length, 0);
  } finally { process.env["NODE_ENV"] = realEnv; }
});

test("once email is switched on, a code that waited too long is not sent late", async () => {
  pushQueuedForTests(emails.signInCode("staff@orkiva.io", "482913"), ago(2 * HOUR));
  pushQueuedForTests(mail("bill@coffee.ae"), ago(2 * HOUR));
  await drainOutbox();
  assert.deepEqual(delivered.map((email) => email.to), ["bill@coffee.ae"]);
});

test("an email given up on keeps no text", async () => {
  useTestTransport(async () => { throw new Error("550 mailbox unavailable"); });
  pushQueuedForTests(mail("gone@coffee.ae"));
  const email = memoryOutboxForTests()[0] as { nextAttemptAt: number; status: string; text: string; html: string };
  for (let i = 0; i < 5; i += 1) { email.nextAttemptAt = 0; await drainOutbox(); }
  assert.deepEqual([email.status, email.text, email.html], ["failed", "", ""]);
});
