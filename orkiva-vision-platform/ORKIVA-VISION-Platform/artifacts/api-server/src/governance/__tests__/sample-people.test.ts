import { test } from "node:test";
import assert from "node:assert/strict";

/** The self-serve demo: its sample owner has no account or password, and still gets a working player key. */
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_SESSION_SECRET"] ??= "test-session-secret-that-is-long-enough-123";
process.env["ORKIVA_DEMO_PASSWORD"] ??= "sample-password-for-tests-only";

const { createSession, demoIdentities, isSampleIdentity } = await import("../../auth/session");
const { confirmSensitiveAction, AccountError } = await import("../../auth/accounts");
const { createMemoryStore, setGovernanceStoreForTests } = await import("../store");
const { authenticateDevice, registerScreen } = await import("../service");
const { replacePlayerKey } = await import("../player-key");

test("the demo's sample screen owner gets a new player key without a password", async () => {
  setGovernanceStoreForTests(createMemoryStore());
  const identity = demoIdentities.find((person) => person.email === "owner@marinamedia.demo");
  assert.ok(identity, "the demo has a sample screen owner");
  const { session } = createSession(identity);
  const { screen, deviceKey } = await registerScreen(session, { name: "Marina Walk", area: "Dubai Marina", country: "AE" }, false);
  const fresh = await replacePlayerKey(session, screen.id, {});
  assert.notEqual(fresh.deviceKey, deviceKey);
  assert.equal(await authenticateDevice(`Device ${deviceKey}`), null, "the old key stops working");
  assert.equal((await authenticateDevice(`Device ${fresh.deviceKey}`))?.id, screen.id);
});

test("anyone who isn't a sample person is still checked", async () => {
  assert.equal(isSampleIdentity("usr-someone-else"), false);
  await assert.rejects(confirmSensitiveAction({ sub: "usr-someone-else", authTime: Math.floor(Date.now() / 1000) }, "anything"),
    (error: unknown) => error instanceof AccountError && error.code === "ACCOUNT_NOT_FOUND");
});
