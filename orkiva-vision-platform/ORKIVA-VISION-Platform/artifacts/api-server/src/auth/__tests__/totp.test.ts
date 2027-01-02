import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createSign, generateKeyPairSync } from "node:crypto";
import express from "express";
import {
  AccountError, bootstrapAdministrator, confirmTotpSetup, disableTotp, exportAccountData, finishCodeSignIn, finishPasswordLink, finishSignup,
  listAccounts, privacySettings, renewRecoveryCodes, resendSignInCode, resetAccountsForTests, setAccountSuspended, setTotpClockForTests,
  signInWithPassword, startSignup, startTotpSetup,
} from "../accounts";
import { base32Decode, base32Encode, hotp, otpauthUri, totpAt, verifyTotp } from "../totp";
import { open, seal, secretBoxReady } from "../../security/secret-box";
import { resolveRequestSession, type SessionClaims } from "../session";
import { finishOidc, startOidc } from "../oidc";
import authRouter from "../../routes/auth";
import accountsRouter from "../../routes/accounts";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { setRecordStoreForTests } from "../../marketplace/records";
import { listSecurityEvents } from "../../security/events";
import { logger } from "../../lib/logger";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["PUBLIC_SITE_URL"] = "https://digital.orkiva.io";
process.env["ORKIVA_HUMAN_CHECK"] = "off";
// Set before any app key is sealed: outside production the key is derived from it.
process.env["ORKIVA_SESSION_SECRET"] ??= "test-session-secret-that-is-long-enough-123";
useTestTransport(async () => undefined);
const recorded = () => logger.isLevelEnabled("info");

const GOOD = "blue-lantern-harbour-42";
/** A fixed time at the start of a 30-second step, so the tests never cross a step by chance. */
const T0 = 1_900_000_020_000;
let now = T0;
const STEP = 30_000;

function mailsTo(to: string) {
  return memoryOutboxForTests().filter((mail) => mail.to === to);
}
function linkToken(to: string, path: string): string {
  const mail = [...mailsTo(to)].reverse().find((m) => m.text.includes(path));
  assert.ok(mail, `expected an email to ${to} with ${path}`);
  return mail.text.match(new RegExp(`${path.replace(/[/]/g, "\\/")}#token=([A-Za-z0-9_-]+)`))![1]!;
}
function latestCode(to: string): string {
  const mail = [...mailsTo(to)].reverse().find((m) => /sign-in code/.test(m.subject));
  assert.ok(mail, `expected a sign-in code email to ${to}`);
  return mail.subject.match(/(\d{6})/)![1]!;
}
async function signUp(email: string, company = "Harbor Coffee") {
  await startSignup({ name: "Sara Khan", email, company, accountType: "advertiser", password: GOOD, acceptTerms: true });
  return finishSignup({ token: linkToken(email, "/auth/verify-email"), password: GOOD });
}
async function inviteAdmin(email = "boss@orkiva.io") {
  process.env["ORKIVA_ADMIN_EMAIL"] = email;
  await bootstrapAdministrator();
  const accepted = await finishPasswordLink({ token: linkToken(email, "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite");
  if (!("challenge" in accepted)) return accepted;
  return finishCodeSignIn({ challenge: accepted.challenge, code: latestCode(email) });
}
/** Turns the app on for a signed-in person and answers its key and the recovery codes. */
async function turnOnApp(session: SessionClaims, password: unknown = GOOD) {
  const setup = await startTotpSetup(session, password);
  const secret = base32Decode(setup.key);
  const { recoveryCodes } = await confirmTotpSetup(session, totpAt(secret, now));
  return { secret, recoveryCodes, setup };
}
const challengeOf = (result: Awaited<ReturnType<typeof signInWithPassword>>) => {
  assert.ok(!result.ok && result.code === "CODE_REQUIRED", "the code step comes after the password");
  return result as { challenge: string; method: string };
};
const wrongFor = (code: string) => (code === "000000" ? "111111" : "000000");

beforeEach(() => {
  resetAccountsForTests();
  clearMemoryOutboxForTests();
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  delete process.env["ORKIVA_ADMIN_EMAIL"];
  now = T0;
  setTotpClockForTests(() => now);
});
after(() => setTotpClockForTests(null));

test("TOTP matches the RFC 6238 SHA-1 test values and allows one step either side", () => {
  const secret = Buffer.from("12345678901234567890", "ascii");
  for (const [seconds, code] of [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]] as const)
    assert.equal(totpAt(secret, seconds * 1000, 8), code, `RFC 6238 value at T=${seconds}`);
  assert.equal(totpAt(secret, 59_000), "287082", "six digits are the last six of the RFC value");
  assert.equal(hotp(secret, 0, 6), "755224", "RFC 4226 HOTP value for count 0");
  const at = 1111111109_000;
  assert.equal(verifyTotp(secret, totpAt(secret, at), at), Math.floor(at / STEP));
  assert.equal(verifyTotp(secret, totpAt(secret, at - STEP), at), Math.floor(at / STEP) - 1, "the step before still works");
  assert.equal(verifyTotp(secret, totpAt(secret, at + STEP), at), Math.floor(at / STEP) + 1, "the step after still works");
  assert.equal(verifyTotp(secret, totpAt(secret, at - 2 * STEP), at), null, "two steps old is too old");
  assert.equal(verifyTotp(secret, "12345", at), null);
  assert.equal(base32Encode(secret), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.deepEqual(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq"), secret);
  assert.equal(otpauthUri(secret, "sara@example.com"),
    "otpauth://totp/Orkiva%20Vision:sara%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Orkiva%20Vision&algorithm=SHA1&digits=6&period=30");
});

test("the app's key is sealed with AES-256-GCM, tied to its account, and needs ORKIVA_TOTP_KEY on the live site", () => {
  const sealed = seal(Buffer.from("secret-bytes"), "totp:usr-1");
  assert.ok(!sealed.includes("secret-bytes"));
  assert.notEqual(seal(Buffer.from("secret-bytes"), "totp:usr-1"), sealed, "a fresh nonce each time");
  assert.equal(open(sealed, "totp:usr-1").toString(), "secret-bytes");
  assert.throws(() => open(sealed, "totp:usr-2"), "copied to another account, it doesn't open");
  const realEnv = process.env["NODE_ENV"], realDemo = process.env["ORKIVA_REFERENCE_BUILD"];
  try {
    process.env["NODE_ENV"] = "production";
    delete process.env["ORKIVA_TOTP_KEY"];
    delete process.env["ORKIVA_REFERENCE_BUILD"];
    assert.equal(secretBoxReady(), false, "no derived key on the live site");
    process.env["ORKIVA_REFERENCE_BUILD"] = "false";
    assert.equal(secretBoxReady(), false, "switched off is not the demo");
    process.env["ORKIVA_REFERENCE_BUILD"] = "true";
    assert.equal(secretBoxReady(), true, "the demo keeps nothing, so it works without setup");
    delete process.env["ORKIVA_REFERENCE_BUILD"];
    process.env["ORKIVA_TOTP_KEY"] = Buffer.alloc(16, 7).toString("base64");
    assert.equal(secretBoxReady(), false, "a key that isn't 32 bytes is refused");
    process.env["ORKIVA_TOTP_KEY"] = Buffer.alloc(32, 7).toString("base64");
    assert.equal(secretBoxReady(), true);
    assert.equal(open(seal(Buffer.from("x"), "o"), "o").toString(), "x");
  } finally {
    process.env["NODE_ENV"] = realEnv; delete process.env["ORKIVA_TOTP_KEY"];
    if (realDemo === undefined) delete process.env["ORKIVA_REFERENCE_BUILD"]; else process.env["ORKIVA_REFERENCE_BUILD"] = realDemo;
  }
});

test("turning the app on needs the password and a current code, and gives ten recovery codes once", async () => {
  const brand = await signUp("brand@coffee.example");
  await assert.rejects(startTotpSetup(brand.session, "not-my-password"), (error: AccountError) => error.code === "PASSWORD_WRONG");
  const setup = await startTotpSetup(brand.session, GOOD);
  assert.match(setup.key, /^[A-Z2-7]{32}$/, "20 random bytes as base32");
  assert.ok(setup.uri.startsWith("otpauth://totp/Orkiva%20Vision:brand%40coffee.example?secret="));
  const secret = base32Decode(setup.key);
  await assert.rejects(confirmTotpSetup(brand.session, wrongFor(totpAt(secret, now))), (error: AccountError) => error.code === "CODE_WRONG");
  assert.equal((await privacySettings(brand.session.sub))?.authenticatorApp.enabled, false, "still off after a wrong code");

  // Setup that waits too long has to start again.
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 16 * 60_000;
    await assert.rejects(confirmTotpSetup(brand.session, totpAt(secret, now)), (error: AccountError) => error.code === "TOTP_SETUP_EXPIRED");
  } finally { Date.now = realNow; }

  const { recoveryCodes } = await turnOnApp(brand.session);
  assert.equal(recoveryCodes.length, 10);
  assert.equal(new Set(recoveryCodes).size, 10);
  for (const code of recoveryCodes) assert.match(code, /^[a-z2-7]{5}-[a-z2-7]{5}$/);
  const settings = await privacySettings(brand.session.sub);
  assert.equal(settings?.authenticatorApp.enabled, true);
  assert.equal(settings?.authenticatorApp.recoveryCodesLeft, 10);
  await assert.rejects(startTotpSetup(brand.session, GOOD), (error: AccountError) => error.code === "TOTP_ALREADY_ON");
  assert.ok(mailsTo("brand@coffee.example").some((m) => m.text.includes("An authenticator app is now on")), "the owner is told by email");
  const data = await exportAccountData(brand.session.sub);
  assert.equal(data.account.authenticatorApp, true);
  assert.ok(!JSON.stringify(data).includes(base32Encode(secret)) && !JSON.stringify(data).includes(recoveryCodes[0]!), "the data file holds no key or code");
  if (recorded()) assert.ok((await listSecurityEvents({ actorId: brand.session.sub })).some((e) => e.event === "security.totp.enabled"), "recorded");
});

test("with the app on, sign-in asks for its code instead of emailing one, and each code works once", async () => {
  const brand = await signUp("brand@coffee.example");
  const { secret } = await turnOnApp(brand.session);
  clearMemoryOutboxForTests();

  const first = challengeOf(await signInWithPassword("brand@coffee.example", GOOD));
  assert.equal(first.method, "app");
  assert.equal(mailsTo("brand@coffee.example").filter((m) => /sign-in code/.test(m.subject)).length, 0, "no code is emailed");
  await assert.rejects(resendSignInCode({ challenge: first.challenge }), (error: AccountError) => error.code === "CODE_BY_APP" && error.status === 409, "and none can be asked for");

  await assert.rejects(finishCodeSignIn({ challenge: first.challenge, code: totpAt(secret, now) }), (error: AccountError) => error.code === "CODE_REUSED",
    "the code used to turn the app on can't be used again");
  now += STEP;
  const code = totpAt(secret, now);
  const issued = await finishCodeSignIn({ challenge: first.challenge, code });
  assert.equal(issued.session.email, "brand@coffee.example");

  const second = challengeOf(await signInWithPassword("brand@coffee.example", GOOD));
  await assert.rejects(finishCodeSignIn({ challenge: second.challenge, code }), (error: AccountError) => error.code === "CODE_REUSED", "a replay in the same window fails");
  await assert.rejects(finishCodeSignIn({ challenge: second.challenge, code: totpAt(secret, now - STEP) }), (error: AccountError) => error.code === "CODE_REUSED",
    "so does an older code that is still in the window");
  await assert.rejects(finishCodeSignIn({ challenge: second.challenge, code: wrongFor(totpAt(secret, now + STEP)) }), (error: AccountError) => error.code === "CODE_WRONG");
  now += STEP;
  assert.ok((await finishCodeSignIn({ challenge: second.challenge, code: totpAt(secret, now) })).token);
});

test("a recovery code signs in once, is recorded, and the owner is told", async () => {
  const brand = await signUp("brand@coffee.example");
  const { recoveryCodes } = await turnOnApp(brand.session);
  const first = challengeOf(await signInWithPassword("brand@coffee.example", GOOD));
  const issued = await finishCodeSignIn({ challenge: first.challenge, recoveryCode: recoveryCodes[3]!.toUpperCase().replace("-", " ") });
  assert.equal(issued.session.email, "brand@coffee.example", "case and spacing don't matter");
  assert.equal((await privacySettings(brand.session.sub))?.authenticatorApp.recoveryCodesLeft, 9);
  assert.ok(mailsTo("brand@coffee.example").some((m) => m.text.includes("You have 9 recovery codes left")));
  if (recorded()) assert.ok((await listSecurityEvents({ actorId: brand.session.sub })).some((e) => e.event === "security.totp.recovery_code_used" && e.detail.count === 9));
  const second = challengeOf(await signInWithPassword("brand@coffee.example", GOOD));
  await assert.rejects(finishCodeSignIn({ challenge: second.challenge, recoveryCode: recoveryCodes[3]! }), (error: AccountError) => error.code === "RECOVERY_CODE_WRONG", "single use");
  await assert.rejects(finishCodeSignIn({ challenge: second.challenge, recoveryCode: "aaaaa-bbbbb" }), (error: AccountError) => error.code === "RECOVERY_CODE_WRONG");
});

test("wrong app codes, replays and wrong recovery codes all count towards the account's lock-out", async () => {
  const brand = await signUp("brand@coffee.example");
  const { secret, recoveryCodes } = await turnOnApp(brand.session);
  const used = totpAt(secret, now);
  let failures = 0;
  for (let round = 0; round < 2; round += 1) {
    const { challenge } = challengeOf(await signInWithPassword("brand@coffee.example", GOOD));
    for (let i = 0; i < 4; i += 1) { await assert.rejects(finishCodeSignIn({ challenge, code: wrongFor(totpAt(secret, now)) })); failures += 1; }
  }
  const { challenge } = challengeOf(await signInWithPassword("brand@coffee.example", GOOD));
  await assert.rejects(finishCodeSignIn({ challenge, recoveryCode: "zzzzz-zzzzz" }), (error: AccountError) => error.code === "RECOVERY_CODE_WRONG");
  failures += 1;
  await assert.rejects(finishCodeSignIn({ challenge, code: used }), (error: AccountError) => error.code === "CODE_LOCKED" && error.status === 429, "the tenth try, a replay, locks");
  assert.equal(failures + 1, 10);
  now += STEP;
  await assert.rejects(finishCodeSignIn({ challenge, code: totpAt(secret, now) }), (error: AccountError) => error.code === "CODE_LOCKED", "even the right code waits");
  await assert.rejects(finishCodeSignIn({ challenge, recoveryCode: recoveryCodes[0]! }), (error: AccountError) => error.code === "CODE_LOCKED", "and so does a recovery code");
  await assert.rejects(signInWithPassword("brand@coffee.example", GOOD), (error: AccountError) => error.code === "CODE_LOCKED");
});

test("turning the app off needs the password and a code; recovery codes can be renewed", async () => {
  const brand = await signUp("brand@coffee.example");
  const { secret, recoveryCodes } = await turnOnApp(brand.session);
  now += STEP;
  await assert.rejects(renewRecoveryCodes(brand.session, { password: GOOD, code: wrongFor(totpAt(secret, now)) }), (error: AccountError) => error.code === "CODE_WRONG");
  const renewed = await renewRecoveryCodes(brand.session, { password: GOOD, code: totpAt(secret, now) });
  assert.equal(renewed.recoveryCodes.length, 10);
  await assert.rejects(disableTotp(brand.session, { password: GOOD, recoveryCode: recoveryCodes[0]! }), (error: AccountError) => error.code === "RECOVERY_CODE_WRONG", "old recovery codes stopped working");
  await assert.rejects(disableTotp(brand.session, { password: "wrong-password-1", recoveryCode: renewed.recoveryCodes[0]! }), (error: AccountError) => error.code === "PASSWORD_WRONG");
  await disableTotp(brand.session, { password: GOOD, recoveryCode: renewed.recoveryCodes[0]! });
  const settings = await privacySettings(brand.session.sub);
  assert.equal(settings?.authenticatorApp.enabled, false);
  assert.equal((await signInWithPassword("brand@coffee.example", GOOD)).ok, true, "back to the password alone for a brand");
  if (recorded()) {
    const events = (await listSecurityEvents({ actorId: brand.session.sub })).map((e) => e.event);
    assert.ok(events.includes("security.totp.disabled") && events.includes("security.totp.recovery_codes_renewed"));
  }
});

test("staff with the app on use it after a password link, and Microsoft sign-in ends in the app's code step", async () => {
  const admin = await inviteAdmin();
  const { secret } = await turnOnApp(admin.session);
  // Microsoft (OIDC) sign-in for an ORKIVA team member.
  const env = { ENTRA_TENANT_ID: "tenant-1", ENTRA_CLIENT_ID: "client-1", ENTRA_CLIENT_SECRET: "secret-1", OIDC_REDIRECT_URI: "https://api.digital.orkiva.io/api/auth/oidc/callback", ORKIVA_SUPER_ADMIN_GROUP_ID: "group-1" };
  Object.assign(process.env, env);
  const realFetch = globalThis.fetch;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" };
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const fake = () => {
    const r: { headers: Record<string, string>; location?: string; status?: number } = { headers: {} };
    return Object.assign(r, { setHeader: (k: string, v: string) => { r.headers[k] = v; }, redirect: (s: number, l: string) => { r.status = s; r.location = l; return r; }, status: (s: number) => ({ json: () => { r.status = s; return r; } }) });
  };
  async function signInWithMicrosoft() {
    const start = fake();
    await startOidc({ query: {} } as never, start as never);
    const url = new URL(start.location!);
    const state = url.searchParams.get("state")!;
    const nonce = url.searchParams.get("nonce")!;
    const head = b64({ alg: "RS256", kid: "k1", typ: "JWT" });
    const body = b64({ iss: "https://login.microsoftonline.com/tenant-1/v2.0", aud: "client-1", nonce, exp: Math.floor(Date.now() / 1000) + 600, email: "ops@orkiva.io", name: "Ops Person", oid: "entra-oid-1", groups: ["group-1"] });
    const signer = createSign("RSA-SHA256"); signer.update(`${head}.${body}`); signer.end();
    const idToken = `${head}.${body}.${signer.sign(privateKey).toString("base64url")}`;
    globalThis.fetch = (async (input: string) => {
      const href = String(input);
      if (href.endsWith("/oauth2/v2.0/token")) return new Response(JSON.stringify({ id_token: idToken, access_token: "at" }), { status: 200 });
      if (href.endsWith("/discovery/v2.0/keys")) return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      return new Response(JSON.stringify({ value: [] }), { status: 200 });
    }) as typeof fetch;
    const done = fake();
    await finishOidc({ query: { state, code: "auth-code" }, headers: { cookie: `orkiva_oidc_state=${encodeURIComponent(state)}` } } as never, done as never);
    globalThis.fetch = realFetch;
    return done.location!;
  }
  try {
    // First Microsoft sign-in: the emailed code. The person then turns on an app with no password (a fresh sign-in stands in).
    const firstLocation = await signInWithMicrosoft();
    assert.match(firstLocation, /#orkiva_challenge=[A-Za-z0-9_-]+&via=oidc$/);
    const ops = await finishCodeSignIn({ challenge: decodeURIComponent(firstLocation.match(/orkiva_challenge=([^&]+)/)![1]!), code: latestCode("ops@orkiva.io") });
    const opsApp = await turnOnApp(ops.session, undefined);
    await assert.rejects(startTotpSetup({ ...ops.session, authTime: Math.floor(Date.now() / 1000) - 3600 }, undefined), (error: AccountError) => error.code === "SIGN_IN_AGAIN",
      "without a password, only a recent sign-in can change the app");
    clearMemoryOutboxForTests();
    now += STEP;
    const location = await signInWithMicrosoft();
    assert.match(location, /^https:\/\/digital\.orkiva\.io\/sign-in#orkiva_challenge=[A-Za-z0-9_-]+&via=oidc&method=app$/, "the code step says to use the app");
    assert.equal(mailsTo("ops@orkiva.io").length, 0, "no emailed code");
    const issued = await finishCodeSignIn({ challenge: decodeURIComponent(location.match(/orkiva_challenge=([^&]+)/)![1]!), code: totpAt(opsApp.secret, now) });
    assert.equal(issued.session.role, "Super Admin");
  } finally {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(env)) delete process.env[k];
  }

  // A password reset for staff with the app on still ends in the app's code step.
  const { startPasswordReset } = await import("../accounts");
  await startPasswordReset("boss@orkiva.io");
  const reset = await finishPasswordLink({ token: linkToken("boss@orkiva.io", "/auth/reset-password"), password: "new-harbour-lights-8" }, "reset");
  assert.ok("challenge" in reset && reset.method === "app");
  await assert.rejects(finishCodeSignIn({ challenge: reset.challenge, code: totpAt(secret, now - STEP) }), (error: AccountError) => error.code === "CODE_REUSED");
  assert.ok((await finishCodeSignIn({ challenge: reset.challenge, code: totpAt(secret, now) })).token);
});

test("an account whose app key can't be opened can still use a recovery code", async () => {
  const brand = await signUp("brand@coffee.example");
  const { recoveryCodes } = await turnOnApp(brand.session);
  const realSecret = process.env["ORKIVA_SESSION_SECRET"];
  try {
    process.env["ORKIVA_SESSION_SECRET"] = "a-different-session-secret-so-the-dev-key-changes";
    const first = challengeOf(await signInWithPassword("brand@coffee.example", GOOD));
    await assert.rejects(finishCodeSignIn({ challenge: first.challenge, code: "123456" }), (error: AccountError) => error.code === "TOTP_UNAVAILABLE" && error.status === 503);
    assert.ok((await finishCodeSignIn({ challenge: first.challenge, recoveryCode: recoveryCodes[0]! })).token);
  } finally {
    if (realSecret === undefined) delete process.env["ORKIVA_SESSION_SECRET"]; else process.env["ORKIVA_SESSION_SECRET"] = realSecret;
  }
});

// ------------------------------------------------------------------ over HTTP: the Super Admin's account list and the sign-in routes

const app = express();
app.use(express.json());
app.use("/api", resolveRequestSession, authRouter, accountsRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
async function call(token: string | null, method: "GET" | "POST", path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

test("only a Super Admin lists accounts, with no secrets, and sees who is suspended", async () => {
  const admin = await inviteAdmin();
  const brand = await signUp("brand@coffee.example");
  await turnOnApp(brand.session);
  assert.equal((await call(null, "GET", "/admin/accounts")).status, 401);
  assert.equal((await call(brand.token, "GET", "/admin/accounts")).status, 403, "a customer can't list accounts");
  const all = await call(admin.token, "GET", "/admin/accounts");
  assert.equal(all.status, 200);
  const rows = all.body.accounts as Array<Record<string, unknown>>;
  assert.equal(all.body.total, 2);
  const row = rows.find((r) => r.email === "brand@coffee.example")!;
  assert.deepEqual(Object.keys(row).sort(), ["authenticatorApp", "email", "emailVerified", "id", "name", "organizationSuspended", "organizations", "status"]);
  assert.equal(row.status, "active");
  assert.equal(row.authenticatorApp, true);
  assert.ok(!/passwordHash|scrypt|argon|totp_secret|recovery/i.test(JSON.stringify(all.body)), "no password hash, key or recovery code");

  const suspended = await call(admin.token, "POST", "/admin/accounts/suspend", { accountId: row.id });
  assert.equal(suspended.status, 200);
  const found = await call(admin.token, "GET", "/admin/accounts?status=suspended");
  assert.deepEqual((found.body.accounts as Array<{ email: string; status: string }>).map((r) => [r.email, r.status]), [["brand@coffee.example", "suspended"]]);
  assert.equal((await call(admin.token, "GET", "/admin/accounts?q=harbor")).body.total, 1, "searched by company too");
  assert.equal((await call(brand.token, "GET", "/auth/privacy")).status, 401, "the suspended person was signed out");
  await call(admin.token, "POST", "/admin/accounts/reactivate", { accountId: row.id });
  assert.equal(((await listAccounts({ q: "brand@" })).accounts[0])?.status, "active");
  await setAccountSuspended(admin.session, { email: "brand@coffee.example" }, false);
});

test("over HTTP, sign-in with the app on answers method app, and a recovery code finishes it", async () => {
  const brand = await signUp("brand@coffee.example");
  const { recoveryCodes } = await turnOnApp(brand.session);
  const login = await call(null, "POST", "/auth/login", { email: "brand@coffee.example", password: GOOD });
  assert.equal(login.status, 202);
  assert.equal(login.body.code, "CODE_REQUIRED");
  assert.equal(login.body.method, "app");
  assert.equal(login.body.message, "Enter the code from your authenticator app to finish signing in.");
  assert.equal((await call(null, "POST", "/auth/login/code/resend", { challenge: login.body.challenge })).status, 409);
  const wrong = await call(null, "POST", "/auth/login/code", { challenge: login.body.challenge, recoveryCode: "aaaaa-aaaaa" });
  assert.equal(wrong.status, 401);
  const done = await call(null, "POST", "/auth/login/code", { challenge: login.body.challenge, recoveryCode: recoveryCodes[1] });
  assert.equal(done.status, 200);
  assert.ok(typeof done.body.token === "string");
  const settings = await call(done.body.token as string, "GET", "/auth/privacy");
  assert.equal((settings.body.settings as { authenticatorApp: { recoveryCodesLeft: number } }).authenticatorApp.recoveryCodesLeft, 9);
});
