import assert from "node:assert/strict";
import test, { after } from "node:test";
import { closeDatabase } from "@workspace/db";
import { withLock } from "../records";

/** Needs a throwaway PostgreSQL: set ORKIVA_TEST_DATABASE_URL to run it. */
const testDatabase = process.env["ORKIVA_TEST_DATABASE_URL"];
if (testDatabase) { process.env["DATABASE_URL"] = testDatabase; process.env["DB_POOL_MAX"] = "3"; }
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
after(() => (testDatabase ? closeDatabase() : undefined));

test("with one place for lock holders, a payment that also needs the ad's lock finishes while a cancel of that ad waits", { skip: testDatabase ? false : "ORKIVA_TEST_DATABASE_URL is not set", timeout: 15_000 }, async () => {
  const order: string[] = [];
  const busy = withLock("plays:screen", () => wait(200));
  await wait(30);
  const pay = withLock("once:pay", () => withLock("submission:ad", () => withLock("invoice:bill", async () => { await wait(20); order.push("pay"); })));
  await wait(10);
  const cancel = withLock("submission:ad", () => withLock("invoice:bill", async () => { order.push("cancel"); }));
  await Promise.all([busy, pay, cancel, withLock("bookings", async () => { order.push("booking"); })]);
  assert.equal(order.length, 3);
  assert.ok(order.indexOf("pay") < order.indexOf("cancel"));
});

test("work left running after its lock ended takes its own place and connection", { skip: testDatabase ? false : "ORKIVA_TEST_DATABASE_URL is not set", timeout: 15_000 }, async () => {
  let later: Promise<string> = Promise.resolve("");
  await withLock("first", async () => { later = wait(50).then(() => withLock("second", async () => "done")); });
  assert.equal(await later, "done");
  assert.equal(await withLock("first", async () => "free"), "free");
});
