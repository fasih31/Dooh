import { separateStatements } from "../../persistence/database";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  finishSignup, privacySettings, requestAccountDeletion, resetAccountsForTests, signInWithPassword, startSignup, accountById,
} from "../../auth/accounts";
import { verifySessionToken } from "../../auth/session";
import { clearMemoryOutboxForTests, memoryOutboxForTests, purgeOutbox, useTestTransport } from "../../email/mailer";
import { recordStore, setRecordStoreForTests } from "../../marketplace/records";
import { purgeOldContactMessages } from "../retention";
import { listSecurityEvents, resetSecurityEventsForTests } from "../../security/events";
import { logger } from "../../lib/logger";
import { approveDeletionRequest, ERASED_NAME, ErasureError, listDeletionRequests, pseudonymFor, runErasureSweep } from "../erasure";
import { erasureDays, erasureDueAt } from "../erasure-schedule";
import { closeDatabase, getPool } from "@workspace/db";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["PUBLIC_SITE_URL"] = "https://digital.orkiva.io";
useTestTransport(async () => undefined);

const GOOD = "blue-lantern-harbour-42";
const DAY = 86_400_000;
const recorded = () => logger.isLevelEnabled("info");

function linkToken(to: string): string {
  const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === to && m.text.includes("/auth/verify-email"));
  assert.ok(mail, `expected a confirmation email to ${to}`);
  return mail.text.match(/\/auth\/verify-email#token=([A-Za-z0-9_-]+)/)![1]!;
}
async function signUp(email: string, name = "Sara Khan") {
  await startSignup({ name, email, company: "Acme Media", accountType: "advertiser", password: GOOD, acceptTerms: true });
  return finishSignup({ token: linkToken(email), password: GOOD });
}

beforeEach(() => {
  resetAccountsForTests();
  clearMemoryOutboxForTests();
  setRecordStoreForTests(null);
  resetSecurityEventsForTests();
  delete process.env["ORKIVA_ERASURE_AFTER_DAYS"];
});

test("a deletion request runs by itself once it falls due, within the 30 days the notice promises", async () => {
  assert.equal(erasureDays(), 25);
  process.env["ORKIVA_ERASURE_AFTER_DAYS"] = "45";
  assert.equal(erasureDays(), 25, "a setting past the promised 30 days is ignored");
  process.env["ORKIVA_ERASURE_AFTER_DAYS"] = "7";
  assert.equal(erasureDays(), 7);
  delete process.env["ORKIVA_ERASURE_AFTER_DAYS"];

  const signed = await signUp("leaving@example.com");
  const account = (organizationId: string, id: string) => recordStore().put({ kind: "setting", id: `payout-account:${organizationId}`, organizationId, status: "active", createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z", data: { sealed: "v1.x", tail: "AE •••• 3456", updatedBy: { id, name: "x", at: "2027-01-01T00:00:00.000Z" } } });
  await account("org-a", signed.session.sub);
  await account("org-b", "usr-someone-else");
  const { requestedAt, dueAt } = await requestAccountDeletion(signed.session.sub, GOOD);
  assert.equal(dueAt, erasureDueAt(requestedAt));
  assert.ok(Date.parse(dueAt) - Date.parse(requestedAt) <= 30 * DAY);
  const settings = await privacySettings(signed.session.sub);
  assert.equal(settings?.deletionDueAt, dueAt, "the person sees when it will be done");
  assert.match(memoryOutboxForTests().find((m) => m.to === "leaving@example.com" && /received your request/.test(m.subject))!.text, new RegExp(dueAt.slice(0, 10)));

  const [waiting] = await listDeletionRequests();
  assert.deepEqual({ ...waiting, requestedAt: undefined }, { accountId: signed.session.sub, requestedAt: undefined, dueAt, approvedAt: null, completedAt: null, status: "waiting" });

  assert.deepEqual(await runErasureSweep(Date.now()), { erased: 0, failed: 0 }, "nothing runs before it is due");
  assert.equal((await accountById(signed.session.sub))?.email, "leaving@example.com");

  assert.deepEqual(await runErasureSweep(Date.now() + 26 * DAY), { erased: 1, failed: 0 });
  assert.equal(await recordStore().get("setting", "payout-account:org-a"), null, "the sealed bank account the person entered goes too");
  assert.ok(await recordStore().get("setting", "payout-account:org-b"), "another person's stays");
  const erased = await accountById(signed.session.sub);
  assert.equal(erased?.email, pseudonymFor(signed.session.sub).email);
  assert.equal(erased?.name, ERASED_NAME);
  assert.equal(erased?.passwordHash, null);
  assert.equal(erased?.memberships.length, 0);
  assert.deepEqual(await signInWithPassword("leaving@example.com", GOOD), { ok: false, code: "INVALID_CREDENTIALS" });
  assert.ok(memoryOutboxForTests().some((m) => m.to === "leaving@example.com" && /has been deleted/.test(m.subject)), "the person is told it is done");
  const [done] = await listDeletionRequests();
  assert.equal(done?.status, "completed");
  assert.ok(done?.completedAt);
  if (recorded()) {
    const events = await listSecurityEvents({ actorId: signed.session.sub });
    assert.ok(events.some((e) => e.event === "privacy.deletion.completed" && e.detail.reason === "due"), "the security record keeps the completion");
    assert.ok(events.some((e) => e.event === "privacy.deletion.requested"), "earlier security events stay");
  }
  assert.deepEqual(await runErasureSweep(Date.now() + 40 * DAY), { erased: 0, failed: 0 }, "a request runs once");
});

test("a Super Admin can run a request at once, but only an open one and not their own", async () => {
  const signed = await signUp("quick@example.com");
  const other = await signUp("stays@example.com", "Omar Saleh");
  await assert.rejects(approveDeletionRequest({ sub: "usr-admin" }, other.session.sub), (error: ErasureError) => error.code === "NO_OPEN_REQUEST");
  await requestAccountDeletion(signed.session.sub, GOOD);
  await assert.rejects(approveDeletionRequest({ sub: signed.session.sub }, signed.session.sub), (error: ErasureError) => error.code === "OWN_ACCOUNT");
  const outcome = await approveDeletionRequest({ sub: "usr-admin" }, signed.session.sub);
  assert.equal(outcome.reason, "approved");
  assert.equal(verifySessionToken(signed.token), null);
  assert.equal((await accountById(signed.session.sub))?.name, ERASED_NAME);
  assert.equal((await accountById(other.session.sub))?.email, "stays@example.com", "other accounts are untouched");
  await assert.rejects(approveDeletionRequest({ sub: "usr-admin" }, signed.session.sub), (error: ErasureError) => error.code === "NO_OPEN_REQUEST");
});

test("with email off, nothing is queued to the address of someone just erased", async () => {
  const signed = await signUp("silent@coffee.ae");
  await requestAccountDeletion(signed.session.sub, GOOD);
  clearMemoryOutboxForTests();
  const realEnv = process.env["NODE_ENV"];
  useTestTransport(null);
  process.env["NODE_ENV"] = "production";
  try {
    await approveDeletionRequest({ sub: "usr-admin" }, signed.session.sub);
    assert.deepEqual(memoryOutboxForTests().filter((m) => m.to === "silent@coffee.ae"), []);
  } finally { process.env["NODE_ENV"] = realEnv; useTestTransport(async () => undefined); }
});

test("support requests made from a contact message go 12 months after they are done; other tickets stay", async () => {
  const now = Date.parse("2027-01-02T00:00:00Z");
  const ticket = (id: string, status: string, updatedAt: string, guest = true) => ({
    kind: "support" as const, id, organizationId: guest ? "orkiva-guests" : "org-acme", status, createdAt: updatedAt, updatedAt,
    data: { subject: "Hello", createdBy: { id: "usr-1", name: "Nora" }, messages: [], ...(guest ? { guest: { name: "Nora", email: "nora@coffee.ae", organization: "Coffee", contactRequestId: "c1" } } : {}) },
  });
  const store = recordStore();
  await store.put(ticket("old", "closed", "2025-12-01T00:00:00Z"));
  await store.put(ticket("old-open", "open", "2025-12-01T00:00:00Z"));
  await store.put(ticket("recent", "closed", "2026-02-01T00:00:00Z"));
  await store.put(ticket("account", "closed", "2025-01-01T00:00:00Z", false));
  assert.deepEqual(await purgeOldContactMessages(now), { messages: 0, requests: 1 });
  assert.deepEqual((await store.list("support")).map((row) => row.id).sort(), ["account", "old-open", "recent"]);
});

// With a database: point ORKIVA_TEST_DATABASE_URL at an empty, throwaway PostgreSQL database.
// The test wipes its public schema and applies every migration.
const testDatabase = process.env["ORKIVA_TEST_DATABASE_URL"]?.trim();
after(async () => { if (testDatabase) await closeDatabase(); });

test("with a database, erasure removes the person's data from every table and keeps legal records under a pseudonym", { skip: testDatabase ? false : "ORKIVA_TEST_DATABASE_URL is not set" }, async () => {
  process.env["DATABASE_URL"] = testDatabase!;
  process.env["DB_SSL"] = "false";
  try {
    const pool = getPool();
    await pool.query("drop schema public cascade; create schema public");
    const migrations = path.resolve(process.cwd(), "../../lib/db/migrations");
    for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(path.join(migrations, file), "utf8");
      for (const statement of separateStatements(sql) ?? [sql]) await pool.query(statement);
    }

    const id = "usr-leaving";
    const keep = "usr-staying";
    const email = "layla.haddad@example.com";
    const name = "Layla Haddad";
    await pool.query(`insert into organizations(id,name,slug,kind,status) values('org-acme','Acme Media','acme','advertiser','active')`);
    await pool.query(`insert into identities(id,email,display_name,status,password_hash,deletion_requested_at,totp_secret,totp_enabled_at,marketing_emails)
                      values($1,$2,$3,'active','scrypt$x',now() - interval '26 days','sealed',now(),true),
                            ($4,'omar@example.com','Omar Saleh','active','scrypt$y',now() - interval '2 days',null,null,false)`, [id, email, name, keep]);
    await pool.query(`insert into memberships(organization_id,identity_id,portal,role,profile) values('org-acme',$1,'advertiser','Advertiser — Brand','Administrator'),('org-acme',$2,'advertiser','Advertiser — Brand','Administrator')`, [id, keep]);
    await pool.query(`insert into sessions(id,identity_id,organization_id,active_portal,auth_time,last_seen_at,expires_at) values(gen_random_uuid(),$1,'org-acme','advertiser',now(),now(),now()+interval '1 hour')`, [id]);
    await pool.query(`insert into auth_tokens(token_hash,purpose,email,identity_id,expires_at) values('h1','reset',$2,$1,now()+interval '1 hour')`, [id, email]);
    await pool.query(`insert into user_preferences(identity_id,organization_id,preferences) values($1,'org-acme','{"theme":"dark"}')`, [id]);
    await pool.query(`insert into email_outbox(id,to_email,subject,body_text,body_html) values(gen_random_uuid(),$1,'Invoice','x','x'),(gen_random_uuid(),'omar@example.com','Invoice','x','x')`, [email]);
    await pool.query(`insert into contact_requests(id,name,email,organization,message) values(gen_random_uuid(),$1,$2,'Acme','Please call me back about pricing.')`, [name, email]);
    await pool.query(`insert into crm_notes(id,owner_organization_id,customer_id,kind,body,author_id,author_name) values('n1','org-orkiva','org-acme','note','Called the client',$1,$2)`, [id, name]);
    const invoice = { number: "INV-1001", totalAed: 1050, billTo: { company: "Acme Media", contact: name, email: email.toUpperCase() }, note: `Sent to ${email} on request`, createdBy: id };
    await pool.query(`insert into orkiva_records(kind,id,organization_id,status,data) values('invoice','inv-1','org-acme','paid',$1),('support','t-1','org-acme','open',$2),('invoice','inv-2','org-acme','paid',$3)`,
      [JSON.stringify(invoice), JSON.stringify({ requester: name, requesterEmail: email, message: `Hi, ${name} here` }), JSON.stringify({ billTo: { contact: "Omar Saleh", email: "omar@example.com" } })]);
    await pool.query(`insert into tenant_state_snapshots(environment,namespace,organization_id,state) values('production','screenos','org-acme',$1)`, [JSON.stringify({ users: [{ id, name, email }] })]);
    await pool.query(`insert into ai_plans(id,organization_id,created_by,status,brief) values('p1','org-acme',$1,'draft',$2)`, [id, JSON.stringify({ text: `Contact ${email}` })]);
    await pool.query(`insert into audit_events(id,organization_id,actor_identity_id,action,resource_type,resource_id,outcome) values(gen_random_uuid(),'org-acme',$1,'booking.created','booking','b1','allowed')`, [id]);
    await pool.query(`insert into governance_actions(id,actor_id,actor_name,action,subject,detail,at) values('a1',$1,$2,'approve','sub-1','{}',now())`, [id, `${name} (Acme Media)`]);
    await pool.query(`insert into security_events(event,actor_id,organization_id) values('auth.login.succeeded',$1,'org-acme')`, [id]);

    const listed = await listDeletionRequests();
    assert.deepEqual(listed.map((r) => [r.accountId, r.status]), [[id, "waiting"], [keep, "waiting"]]);
    assert.doesNotMatch(JSON.stringify(listed), /layla|haddad|omar@/i, "the admin list shows account numbers, not names or emails");

    assert.deepEqual(await runErasureSweep(), { erased: 1, failed: 0 }, "only the request that fell due runs");
    const pseudonym = pseudonymFor(id);
    const identity = (await pool.query("select * from identities where id=$1", [id])).rows[0];
    assert.equal(identity.email, pseudonym.email);
    assert.equal(identity.display_name, ERASED_NAME);
    assert.equal(identity.status, "deleted");
    assert.equal(identity.password_hash, null);
    assert.equal(identity.totp_secret, null);
    assert.equal(identity.marketing_emails, false);
    assert.ok(identity.deletion_completed_at, "completion is recorded");
    const count = async (sql: string, values: unknown[] = [id]) => Number((await pool.query(sql, values)).rows[0].n);
    assert.equal(await count("select count(*) n from memberships where identity_id=$1"), 0);
    assert.equal(await count("select count(*) n from sessions where identity_id=$1"), 0);
    assert.equal(await count("select count(*) n from auth_tokens where identity_id=$1"), 0);
    assert.equal(await count("select count(*) n from user_preferences where identity_id=$1"), 0);
    assert.equal(await count("select count(*) n from contact_requests where email=$1", [email]), 0);
    assert.equal(await count("select count(*) n from email_outbox where to_email=$1 and subject='Invoice'", [email]), 0);
    assert.equal(await count("select count(*) n from email_outbox where to_email=$1 and subject like '%has been deleted%'", [email]), 1, "one email tells the person it is done");
    assert.equal((await pool.query("select author_name from crm_notes where id='n1'")).rows[0].author_name, ERASED_NAME);

    const kept = (await pool.query("select data from orkiva_records where id='inv-1'")).rows[0].data;
    assert.equal(kept.number, "INV-1001", "the invoice is kept");
    assert.equal(kept.totalAed, 1050);
    assert.equal(kept.billTo.company, "Acme Media");
    assert.equal(kept.billTo.contact, ERASED_NAME);
    assert.equal(kept.billTo.email, pseudonym.email);
    assert.equal(kept.note, `Sent to ${pseudonym.email} on request`);
    assert.equal(kept.createdBy, id, "kept records still point to the same account number");
    const everything = async (sql: string) => JSON.stringify((await pool.query(sql)).rows);
    for (const sql of ["select data from orkiva_records where id in ('inv-1','t-1')", "select state from tenant_state_snapshots", "select brief from ai_plans", "select * from identities where id='usr-leaving'", "select * from crm_notes", "select * from contact_requests", "select * from memberships"])
      assert.doesNotMatch(await everything(sql), /layla|haddad/i, `nothing of the person is left: ${sql}`);
    assert.match(await everything("select data from orkiva_records where id='inv-2'"), /Omar Saleh/, "other people's records are untouched");
    assert.equal((await pool.query("select email from identities where id=$1", [keep])).rows[0].email, "omar@example.com");
    assert.equal(await count("select count(*) n from memberships where identity_id=$1", [keep]), 1);

    assert.equal((await pool.query("select actor_name from governance_actions where id='a1'")).rows[0].actor_name, `${name} (Acme Media)`, "the regulator action log stays as it was");
    assert.equal(await count("select count(*) n from audit_events where actor_identity_id=$1"), 1, "the audit trail stays as it was");
    assert.equal(await count("select count(*) n from security_events where actor_id=$1 and event='auth.login.succeeded'"), 1, "the security record stays as it was");
    if (recorded()) {
      for (let i = 0; i < 20 && !(await count("select count(*) n from security_events where actor_id=$1 and event='privacy.deletion.completed'")); i += 1) await new Promise((r) => setTimeout(r, 50));
      assert.equal(await count("select count(*) n from security_events where actor_id=$1 and event='privacy.deletion.completed'"), 1, "the completion is written to the security record");
    }

    await pool.query(`insert into contact_requests(id,name,email,organization,message,created_at) values(gen_random_uuid(),'Old Sender','old@coffee.ae','Coffee','An old message here.',now() - interval '13 months'),(gen_random_uuid(),'New Sender','new@coffee.ae','Coffee','A newer message here.',now() - interval '11 months')`);
    assert.equal((await purgeOldContactMessages()).messages, 1, "contact messages go after 12 months");
    assert.equal(await count("select count(*) n from contact_requests where email=$1", ["new@coffee.ae"]), 1);

    await pool.query(`insert into email_outbox(id,to_email,subject,body_text,body_html,status,created_at) values
      (gen_random_uuid(),'code@coffee.ae','Your ORKIVA sign-in code: 482913','x 482913','x','queued',now() - interval '2 hours'),
      (gen_random_uuid(),'link@coffee.ae','Reset','https://digital.orkiva.io/auth/reset-password#token=abc','x','failed',now() - interval '2 hours'),
      (gen_random_uuid(),'bill@coffee.ae','Bill','Your bill','x','queued',now() - interval '2 hours'),
      (gen_random_uuid(),'week@coffee.ae','Bill','Your bill','x','queued',now() - interval '8 days')`);
    assert.ok((await purgeOutbox()) >= 1);
    const outbox = (await pool.query("select to_email, subject, body_text, status from email_outbox where to_email like '%coffee.ae' order by to_email")).rows;
    assert.deepEqual(outbox, [
      { to_email: "bill@coffee.ae", subject: "Bill", body_text: "Your bill", status: "queued" },
      { to_email: "code@coffee.ae", subject: "Sign-in email", body_text: "", status: "failed" },
      { to_email: "link@coffee.ae", subject: "Sign-in email", body_text: "", status: "failed" },
    ]);

    const finished = await listDeletionRequests();
    assert.deepEqual(finished.map((r) => [r.accountId, r.status]), [[keep, "waiting"], [id, "completed"]]);
    const run = await approveDeletionRequest({ sub: "usr-admin" }, keep);
    assert.equal(run.reason, "approved");
    const approved = (await pool.query("select email, deletion_approved_by, deletion_completed_at from identities where id=$1", [keep])).rows[0];
    assert.equal(approved.email, pseudonymFor(keep).email);
    assert.equal(approved.deletion_approved_by, "usr-admin");
    assert.ok(approved.deletion_completed_at);
    assert.match(await everything("select data from orkiva_records where id='inv-2'"), new RegExp(pseudonymFor(keep).email));
  } finally {
    await closeDatabase();
    delete process.env["DATABASE_URL"];
  }
});
