// The same answers from PostgreSQL as from memory, for the reads that fetch many at once or filter in the query, and
// the migration that builds their indexes. The database part runs only with ORKIVA_TEST_DATABASE_URL, an empty
// throwaway database: it is wiped.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { closeDatabase, getPool } from "@workspace/db";
import { createSession, getSessionClaims, perspectiveFor, persistSession, resolveRequestSession } from "../../auth/session";
import { saveSuspension } from "../../auth/organizations";
import { createMemoryStore, createPostgresStore, setGovernanceStoreForTests, type GovernanceStore, type ScreenRecord } from "../../governance/store";
import { recordStore, setRecordStoreForTests, type ListFilter, type RecordStore } from "../../marketplace/records";
import { separateStatements } from "../database";

const testDatabase = process.env["ORKIVA_TEST_DATABASE_URL"]?.trim();
const skip = testDatabase ? false : "ORKIVA_TEST_DATABASE_URL is not set";
after(async () => { if (testDatabase) await closeDatabase(); });
const migrations = path.resolve(process.cwd(), "../../lib/db/migrations");

test("index builds that don't lock the table run one statement at a time, and every other migration runs whole", () => {
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(path.join(migrations, file), "utf8");
    const separate = separateStatements(sql);
    assert.equal(Boolean(separate), /CREATE INDEX CONCURRENTLY/u.test(sql), file);
    if (separate) assert.ok(separate.every((statement) => (statement.match(/CREATE INDEX CONCURRENTLY/gu) ?? []).length <= 1), file);
  }
});

const at = (day: number) => new Date(Date.UTC(2027, 0, day)).toISOString();
const screen = (n: number, owner: string): ScreenRecord => ({
  id: `scr-${String(n).padStart(10, "0")}`, name: `Screen ${n}`, area: "Dubai Marina", venue: "Mall", ownerOrganizationId: owner, ownerOrganizationName: owner, permitRef: "P", permitExpiresOn: "2027-12-31",
  deviceSecretHash: "x", registeredAt: at(1), registeredBy: "u", lastSeenAt: null, lastReport: null, permitReview: "accepted", permitReviewedAt: at(1), permitReviewedBy: "u", permitReviewNote: null, country: "AE", acceptedUntil: "2027-12-31",
});

async function fill(store: GovernanceStore, records: RecordStore) {
  for (let n = 1; n <= 4; n += 1) await store.insertScreen(screen(n, n < 3 ? "org-a" : "org-b"));
  for (const [tid, creativeId, n] of [["apr-1", "cre-1", 1], ["apr-2", "cre-2", 2], ["apr-3", "cre-1", 3]] as const)
    await store.insertApproval({ tid, token: "t", claims: { tid, creativeId, screens: [screen(n, "").id], validFrom: at(1), validTo: at(20) } as never, status: "active", issuedBy: "u", issuedAt: at(n), pulledBy: null, pulledAt: null, pullReason: null });
  await store.appendLedger([1, 2, 3].flatMap((n) => [0, 1].map((hour) => ({
    screenId: screen(n, "").id, tid: `apr-${n}`, creativeSha256: "a".repeat(64), playedAt: new Date(Date.UTC(2027, 0, 5, hour)).toISOString(), durationMs: 10_000, outcome: "played" as const, reason: null, recordedAt: at(6),
  }))));
  await store.appendLedger((["played", "violation", "violation", "violation"] as const).map((outcome, n) => ({
    screenId: screen(4, "").id, tid: null, creativeSha256: "b".repeat(64), playedAt: new Date(Date.UTC(2027, 0, 5, n)).toISOString(), durationMs: 10_000, outcome, reason: outcome === "violation" ? `reason ${n % 2}` : null, recordedAt: at(6),
  })));
  const booking = (id: string, org: string, owner: string, to: string, day: number) => records.put({ kind: "booking", id, organizationId: org, status: "confirmed", createdAt: at(day), updatedAt: at(day), data: { to, lines: [{ ownerOrganizationId: owner, screenId: "s" }] } });
  await booking("bk-1", "org-x", "org-a", at(10), 1);
  await booking("bk-2", "org-x", "org-b", at(20), 2);
  await booking("bk-3", "org-y", "org-a", at(30), 3);
  for (const [id, status, day] of [["i-1", "done", 1], ["i-2", "pending", 1], ["i-3", "done", 9]] as const)
    await records.put({ kind: "idempotency", id, organizationId: "org-x", status, createdAt: at(day), updatedAt: at(day), data: {} });
}

async function answers(store: GovernanceStore, records: RecordStore) {
  const ids = (filter: ListFilter) => records.list("booking", filter).then((rows) => rows.map((row) => row.id));
  return {
    screens: [...(await store.getScreens([screen(1, "").id, screen(4, "").id, "scr-none"])).values()].map((row) => [row.id, row.acceptedUntil]).sort(),
    none: [(await store.getScreens([])).size, (await records.getMany("booking", [])).size, (await store.listApprovalsForCreatives([])).length],
    approvals: (await store.listApprovalsForCreatives(["cre-1"])).map((row) => row.tid),
    totals: (await store.playTotals({ from: at(5), to: at(6), screenIds: [screen(1, "").id, screen(2, "").id] })).map((row) => [row.screenId, row.plays]).sort(),
    counted: await store.countLedger({ screenId: screen(4, "").id, playedFrom: at(5), playedTo: at(6) }).then((count) => ({ ...count, reasons: count.reasons.sort() })),
    countedNone: await store.countLedger({ screenId: screen(4, "").id, playedFrom: at(7), playedTo: at(8) }),
    many: [...(await records.getMany("booking", ["bk-3", "bk-1", "bk-none"])).keys()].sort(),
    owner: await ids({ lineOwner: "org-a", limit: 1 }),
    ends: await ids({ endsAfter: at(15) }),
    made: await ids({ createdFrom: at(2), organizationIds: ["org-x"] }),
    removed: [await records.removeOlder("idempotency", at(5), ["done", "failed"]), (await records.list("idempotency")).map((row) => row.id).sort()],
  };
}

test("PostgreSQL and memory give the same answers", { skip }, async () => {
  const memory = createMemoryStore();
  setRecordStoreForTests(null);
  await fill(memory, recordStore());
  const expected = await answers(memory, recordStore());
  assert.deepEqual([expected.owner, expected.many, expected.removed], [["bk-3"], ["bk-1", "bk-3"], [1, ["i-2", "i-3"]]], "and they are the right ones");

  assert.deepEqual([expected.counted, expected.countedNone], [{ played: 1, violation: 3, reasons: ["reason 0", "reason 1"] }, { played: 0, violation: 0, reasons: [] }]);

  process.env["DATABASE_URL"] = testDatabase!;
  process.env["DB_SSL"] = "false";
  try {
    const pool = getPool();
    await pool.query("drop schema public cascade; create schema public");
    // Twice: every migration is safe to run again.
    for (let round = 0; round < 2; round += 1) {
      for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
        const sql = readFileSync(path.join(migrations, file), "utf8");
        if (round && !separateStatements(sql)) continue;
        for (const statement of separateStatements(sql) ?? [sql]) await pool.query(statement);
      }
    }
    const indexes = (await pool.query<{ indexname: string }>("select indexname from pg_indexes where indexname in ('governance_ledger_screen_time_idx','governance_approvals_creative_idx','orkiva_records_lines_idx')")).rows;
    assert.equal(indexes.length, 3);
    setRecordStoreForTests(null);
    const database = createPostgresStore();
    await fill(database, recordStore());
    assert.deepEqual(await answers(database, recordStore()), expected);

    // A session: its "last seen" is written at most once a minute, and it ends when its company is suspended.
    await pool.query("insert into organizations(id,name,slug,kind,status) values('org-acme','Acme','acme','advertiser','active')");
    await pool.query("insert into identities(id,email,display_name,status) values('usr-1','sara@acme.example','Sara Khan','active')");
    await pool.query("insert into memberships(organization_id,identity_id,portal,role,profile,status) values('org-acme','usr-1','advertiser','Campaign Manager','Operator','active')");
    const place = perspectiveFor({ portal: "advertiser", role: "Campaign Manager", profile: "Operator", organizationId: "org-acme", organizationName: "Acme" });
    const { token, session } = createSession({ sub: "usr-1", email: "sara@acme.example", password: "", name: "Sara Khan", initials: "SK", role: place.role, portal: place.portal, organizationId: "org-acme", organizationName: "Acme", homePath: place.homePath, perspectives: [place] });
    await persistSession(session);
    const ask = async () => {
      const request = { header: (name: string) => (name === "authorization" ? `Bearer ${token}` : undefined) } as unknown as Parameters<typeof resolveRequestSession>[0];
      let failed: unknown;
      await resolveRequestSession(request, {} as never, (error?: unknown) => { failed = error; });
      assert.equal(failed, undefined);
      return getSessionClaims(request);
    };
    const seen = async () => (await pool.query<{ at: Date }>("select last_seen_at at from sessions where id=$1", [session.sessionId])).rows[0]!.at.getTime();
    await pool.query("update sessions set last_seen_at=now()-interval '30 seconds'");
    const before = await seen();
    assert.equal((await ask())?.sub, "usr-1");
    assert.equal(await seen(), before, "seen half a minute ago: nothing to write");
    await pool.query("update sessions set last_seen_at=now()-interval '2 minutes'");
    assert.ok(await ask());
    assert.ok(await seen() > before, "written again after a minute");
    const now = new Date().toISOString();
    await saveSuspension({ organizationId: "org-acme", name: "Acme", reason: "Synthetic", by: "Super", at: now }, true);
    assert.equal(await ask(), null);
    await saveSuspension({ organizationId: "org-acme", name: "Acme", reason: "Synthetic", by: "Super", at: now }, false);
    assert.ok(await ask());
  } finally {
    setGovernanceStoreForTests(null);
    delete process.env["DATABASE_URL"];
    setRecordStoreForTests(null);
  }
});
