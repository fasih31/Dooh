import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createSession, rememberIdentity, verifySessionToken, type DemoIdentity } from "../../auth/session";
import { purposeKey } from "../purpose-key";

const SECRET = "test-session-secret-that-is-long-enough-123";
process.env["ORKIVA_SESSION_SECRET"] = SECRET;
const person: DemoIdentity = {
  sub: "usr-purpose", email: "a@b.example", password: "", name: "A", initials: "A", role: "Campaign Manager", portal: "advertiser",
  organizationId: "org-a", organizationName: "A", homePath: "/",
};
const signed = (payload: string, key: string | Buffer) => `${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;

test("each use of the secret has its own key", () => {
  const keys = (["session", "oidc-state", "uaepass-state"] as const).map((purpose) => purposeKey(SECRET, purpose).toString("hex"));
  assert.equal(new Set([...keys, Buffer.from(SECRET).toString("hex")]).size, 4);
});

test("sessions from before the change go on, and something signed for another purpose is never a session", () => {
  rememberIdentity(person);
  const { token, session } = createSession(person);
  const payload = token.split(".")[0]!;
  assert.equal(verifySessionToken(token)?.sessionId, session.sessionId);
  assert.equal(signed(payload, purposeKey(SECRET, "session")), token, "new sessions are signed with the session key");
  assert.equal(verifySessionToken(signed(payload, SECRET))?.sessionId, session.sessionId, "a session signed the earlier way still works");
  for (const purpose of ["oidc-state", "uaepass-state"] as const) assert.equal(verifySessionToken(signed(payload, purposeKey(SECRET, purpose))), null);
});

test("two hours after a start, only the session key is accepted", () => {
  rememberIdentity(person);
  const real = Date.now;
  try {
    Date.now = () => real() + 2 * 3_600_000 + 60_000;
    const payload = createSession(person).token.split(".")[0]!;
    assert.ok(verifySessionToken(signed(payload, purposeKey(SECRET, "session"))));
    assert.equal(verifySessionToken(signed(payload, SECRET)), null);
  } finally { Date.now = real; }
});
