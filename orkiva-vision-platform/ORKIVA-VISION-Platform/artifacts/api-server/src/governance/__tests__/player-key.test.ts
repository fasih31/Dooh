import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import { bootstrapAdministrator, finishCodeSignIn, finishPasswordLink, finishSignup, resetAccountsForTests, startSignup } from "../../auth/accounts";
import { resolveRequestSession, type SessionClaims } from "../../auth/session";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../store";
import { setRecordStoreForTests } from "../../marketplace/records";
import { subscribeScreen } from "../events";
import { authenticateDevice, registerScreen } from "../service";
import { PLAYER_KEY_ACTION, replacePlayerKey, resetPlayerKeyTriesForTests } from "../player-key";
import governanceRouter from "../../routes/governance";
import playerRouter from "../../routes/player";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["PUBLIC_SITE_URL"] = "https://digital.orkiva.io";
process.env["ORKIVA_HUMAN_CHECK"] = "off";
process.env["ORKIVA_SESSION_SECRET"] ??= "test-session-secret-that-is-long-enough-123";
useTestTransport(async () => undefined);

const GOOD = "blue-lantern-harbour-42";

function linkToken(to: string, path: string): string {
  const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === to && m.text.includes(path));
  assert.ok(mail, `expected an email to ${to} with ${path}`);
  return mail.text.match(new RegExp(`${path.replace(/[/]/g, "\\/")}#token=([A-Za-z0-9_-]+)`))![1]!;
}
async function signUp(email: string, accountType: "advertiser" | "publisher", company: string) {
  await startSignup({ name: "Sara Khan", email, company, accountType, password: GOOD, acceptTerms: true });
  return finishSignup({ token: linkToken(email, "/auth/verify-email"), password: GOOD });
}
async function superAdmin(email = "boss@orkiva.io") {
  process.env["ORKIVA_ADMIN_EMAIL"] = email;
  await bootstrapAdministrator();
  const accepted = await finishPasswordLink({ token: linkToken(email, "/auth/accept-invite"), password: GOOD, acceptTerms: true }, "invite");
  if (!("challenge" in accepted)) return accepted;
  const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === email && /sign-in code/.test(m.subject))!;
  return finishCodeSignIn({ challenge: accepted.challenge, code: mail.subject.match(/(\d{6})/)![1]! });
}
async function ownerWithScreen(email = "owner@screens.example", company = "Marina Screens") {
  const owner = await signUp(email, "publisher", company);
  const { screen, deviceKey } = await registerScreen(owner.session, { name: "Marina Walk 1", area: "Dubai Marina", country: "AE" }, false);
  return { owner, screen, deviceKey };
}
const regulator = (): SessionClaims => ({
  sub: "usr-reg", email: "reg@authority.example", name: "Reviewer", initials: "R", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Authority", homePath: "/app/regulator", activePerspectiveId: "p",
  profile: "Reviewer", perspectives: [], sessionId: "s-reg", authTime: Math.floor(Date.now() / 1000), issuedAt: 0, exp: 0,
});

beforeEach(() => {
  resetAccountsForTests();
  clearMemoryOutboxForTests();
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  resetPlayerKeyTriesForTests();
  delete process.env["ORKIVA_ADMIN_EMAIL"];
});

const app = express();
app.use(express.json());
app.use("/api/player", playerRouter);
app.use("/api", resolveRequestSession, governanceRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
async function call(auth: string | null, method: "GET" | "POST", path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { ...(auth ? { authorization: auth } : {}), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, body: await response.json() as Record<string, unknown> };
}

test("the owner's administrator gets a new key: the old key gets 401 at once and the new one works", async () => {
  const { owner, screen, deviceKey } = await ownerWithScreen();
  assert.equal((await call(`Device ${deviceKey}`, "GET", "/player/manifest")).status, 200, "the first key works");
  const answer = await call(`Bearer ${owner.token}`, "POST", `/governance/screens/${screen.id}/player-key`, { password: GOOD });
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get("cache-control"), "no-store");
  const fresh = String(answer.body.deviceKey);
  assert.match(fresh, new RegExp(`^${screen.id}\\.[A-Za-z0-9_-]{40,}$`));
  assert.notEqual(fresh, deviceKey);
  assert.equal((await call(`Device ${deviceKey}`, "GET", "/player/manifest")).status, 401, "the old key is refused");
  assert.equal((await call(`Device ${deviceKey}`, "POST", "/player/heartbeat", {})).status, 401);
  assert.equal((await call(`Device ${fresh}`, "GET", "/player/manifest")).status, 200, "the new key works");
  assert.equal((await authenticateDevice(`Device ${deviceKey}`)), null);
  // Only the hash is kept, never the key itself.
  const stored = (await governanceStore().getScreen(screen.id))!;
  assert.ok(!JSON.stringify(stored).includes(fresh.split(".")[1]!));
});

test("a live connection opened with the old key is closed", async () => {
  const { owner, screen } = await ownerWithScreen();
  const seen: string[] = [];
  const stop = subscribeScreen(screen.id, (event) => seen.push(event.type));
  await replacePlayerKey(owner.session, screen.id, { password: GOOD });
  stop();
  assert.deepEqual(seen, ["key-replaced"]);
});

test("the audit record says who, when and which screen, and never the key; the owner's admins get an email without it", async () => {
  const { owner, screen } = await ownerWithScreen();
  clearMemoryOutboxForTests();
  const { deviceKey, replacedAt } = await replacePlayerKey(owner.session, screen.id, { password: GOOD });
  const record = (await governanceStore().listActions(10)).find((a) => a.action === PLAYER_KEY_ACTION)!;
  assert.ok(record, "an audit record is written");
  assert.equal(record.subject, screen.id);
  assert.equal(record.actorId, owner.session.sub);
  assert.ok(Math.abs(Date.parse(record.at) - Date.parse(replacedAt)) < 5_000);
  const secret = deviceKey.split(".")[1]!;
  assert.ok(!JSON.stringify(record).includes(secret), "the key is not in the audit record");
  const mails = memoryOutboxForTests().filter((m) => /New player key/.test(m.subject));
  assert.deepEqual(mails.map((m) => m.to), ["owner@screens.example"]);
  assert.ok(mails.every((m) => !m.text.includes(secret) && !m.html.includes(secret)), "the key is not in the email");
  assert.match(mails[0]!.text, /Marina Walk 1/);
});

test("other companies, brands, regulators and an owner's non-admin staff are refused", async () => {
  const { owner, screen, deviceKey } = await ownerWithScreen();
  const other = await signUp("other@screens.example", "publisher", "Other Screens");
  const brand = await signUp("brand@coffee.example", "advertiser", "Desert Coffee");
  const path = `/governance/screens/${screen.id}/player-key`;
  assert.equal((await call(null, "POST", path, { password: GOOD })).status, 401, "signed out");
  assert.equal((await call(`Bearer ${other.token}`, "POST", path, { password: GOOD })).status, 404, "another owner's company");
  assert.equal((await call(`Bearer ${brand.token}`, "POST", path, { password: GOOD })).status, 403, "a brand");
  await assert.rejects(replacePlayerKey(regulator(), screen.id, { password: GOOD }), (e: { status?: number }) => e.status === 403, "a regulator");
  const staff: SessionClaims = { ...owner.session, role: "Publisher Operations User", profile: "Operator", perspectives: [] };
  // An invited colleague carries the company's role name; only their place in the company counts.
  await assert.rejects(replacePlayerKey({ ...staff, role: "Publisher Administrator" }, screen.id, { password: GOOD }), (e: { code?: string }) => e.code === "OWNER_ADMIN_ONLY", "an invited colleague");
  await assert.rejects(replacePlayerKey(staff, screen.id, { password: GOOD }), (e: { status?: number; code?: string }) => e.status === 403 && e.code === "OWNER_ADMIN_ONLY", "an operations user of the same company");
  assert.ok(await authenticateDevice(`Device ${deviceKey}`), "nothing changed");
  assert.equal((await governanceStore().listActions(10)).filter((a) => a.action === PLAYER_KEY_ACTION).length, 0);
});

test("the password is asked again, and a wrong one changes nothing", async () => {
  const { owner, screen, deviceKey } = await ownerWithScreen();
  const path = `/governance/screens/${screen.id}/player-key`;
  const missing = await call(`Bearer ${owner.token}`, "POST", path, {});
  assert.equal(missing.status, 401);
  const wrong = await call(`Bearer ${owner.token}`, "POST", path, { password: "not-the-password-1" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.code, "PASSWORD_WRONG");
  assert.ok(await authenticateDevice(`Device ${deviceKey}`), "the old key still works");
});

test("the ORKIVA Super Admin can get a new key for any owner's screen", async () => {
  const { screen, deviceKey } = await ownerWithScreen();
  const admin = await superAdmin();
  const answer = await call(`Bearer ${admin.token}`, "POST", `/governance/screens/${screen.id}/player-key`, { password: GOOD });
  assert.equal(answer.status, 200);
  assert.equal(await authenticateDevice(`Device ${deviceKey}`), null);
  const record = (await governanceStore().listActions(10)).find((a) => a.action === PLAYER_KEY_ACTION)!;
  assert.equal(record.detail.byOrkiva, true);
});

test("a screen gets at most 3 new keys an hour", async () => {
  const { owner, screen } = await ownerWithScreen();
  const path = `/governance/screens/${screen.id}/player-key`;
  for (let i = 0; i < 3; i++) assert.equal((await call(`Bearer ${owner.token}`, "POST", path, { password: GOOD })).status, 200);
  const fourth = await call(`Bearer ${owner.token}`, "POST", path, { password: GOOD });
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.code, "RATE_LIMITED");
  assert.equal(fourth.headers.get("retry-after"), "3600");
  assert.equal((await governanceStore().listActions(10)).filter((a) => a.action === PLAYER_KEY_ACTION).length, 3);
});

test("wrong passwords are limited per person", async () => {
  const { owner, screen } = await ownerWithScreen();
  const path = `/governance/screens/${screen.id}/player-key`;
  for (let i = 0; i < 10; i++) assert.equal((await call(`Bearer ${owner.token}`, "POST", path, { password: "wrong-guess-123" })).status, 401);
  const blocked = await call(`Bearer ${owner.token}`, "POST", path, { password: GOOD });
  assert.equal(blocked.status, 429, "even the right password waits after too many tries");
});
