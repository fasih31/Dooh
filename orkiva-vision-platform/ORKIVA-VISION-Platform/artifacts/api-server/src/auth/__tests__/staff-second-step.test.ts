import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  AccountError, bootstrapAdministrator, finishCodeSignIn, finishPasswordLink, inviteMember, needsSignInCode, resetAccountsForTests, signInWithPassword,
} from "../accounts";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { setRecordStoreForTests } from "../../marketplace/records";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["PUBLIC_SITE_URL"] = "https://digital.orkiva.io";
useTestTransport(async () => undefined);

const GOOD = "blue-lantern-harbour-42";

function inviteToken(to: string): string {
  const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === to && m.text.includes("/auth/accept-invite"));
  assert.ok(mail, `expected an invitation to ${to}`);
  return mail.text.match(/\/auth\/accept-invite#token=([A-Za-z0-9_-]+)/)![1]!;
}
function latestCode(to: string): string {
  const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === to && /sign-in code/.test(m.subject));
  assert.ok(mail, `expected a sign-in code email to ${to}`);
  return mail.subject.match(/(\d{6})/)![1]!;
}
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

beforeEach(() => {
  resetAccountsForTests();
  clearMemoryOutboxForTests();
  setRecordStoreForTests(null);
  delete process.env["ORKIVA_ADMIN_EMAIL"];
});

test("every ORKIVA staff and reviewer account needs a second step, whatever the environment says", async () => {
  // No environment setting turns the second step off for these accounts.
  process.env["ORKIVA_STAFF_SIGNIN_CODE"] = "off";
  try {
    for (const membership of [
      { organizationId: "org-orkiva", organizationName: "ORKIVA", portal: "admin" as const, role: "Super Admin" },
      { organizationId: "org-orkiva", organizationName: "ORKIVA", portal: "operations" as const, role: "Support Agent" },
      { organizationId: "org-orkiva", organizationName: "ORKIVA", portal: "finance" as const, role: "ORKIVA Finance Admin" },
      { organizationId: "org-gov-1", organizationName: "Municipality", portal: "compliance" as const, role: "Regulator" },
    ]) assert.equal(needsSignInCode({ memberships: [membership] }, { everyone: false }), true, `${membership.role} needs a second step`);

    process.env["ORKIVA_ADMIN_EMAIL"] = "boss@example.com";
    await bootstrapAdministrator();
    const accepted = await finishPasswordLink({ token: inviteToken("boss@example.com"), password: GOOD, acceptTerms: true }, "invite");
    assert.ok("challenge" in accepted, "accepting the invitation does not open the admin account by itself");

    const password = await signInWithPassword("boss@example.com", GOOD);
    assert.equal(password.ok, false, "a right password alone does not sign an admin in");
    assert.equal((password as { code: string }).code, "CODE_REQUIRED");
    const challenge = (password as { challenge: string }).challenge;
    await assert.rejects(finishCodeSignIn({ challenge }), (error: AccountError) => error.code === "CODE_WRONG", "no code, no session");
    await assert.rejects(finishCodeSignIn({ challenge, code: wrong(latestCode("boss@example.com")) }), (error: AccountError) => error.code === "CODE_WRONG");
    await assert.rejects(finishCodeSignIn({ challenge: "made-up", code: "123456" }), (error: AccountError) => error.code === "CODE_EXPIRED");
    const boss = await finishCodeSignIn({ challenge, code: latestCode("boss@example.com") });
    assert.equal(boss.session.role, "Super Admin");

    await inviteMember(boss.session, { kind: "regulator", email: "reviewer@example.com", name: "Rana Reviewer", organizationName: "Dubai Municipality" });
    await inviteMember(boss.session, { kind: "team", email: "agent@example.com", name: "Sami Support" });
    for (const email of ["reviewer@example.com", "agent@example.com"]) {
      const first = await finishPasswordLink({ token: inviteToken(email), password: GOOD, acceptTerms: true }, "invite");
      assert.ok("challenge" in first, `${email}: an invitation link alone never opens a staff or reviewer account`);
      const again = await signInWithPassword(email, GOOD);
      assert.equal((again as { code?: string }).code, "CODE_REQUIRED", `${email}: password sign-in asks for the second step`);
    }
  } finally {
    delete process.env["ORKIVA_STAFF_SIGNIN_CODE"];
  }
});
