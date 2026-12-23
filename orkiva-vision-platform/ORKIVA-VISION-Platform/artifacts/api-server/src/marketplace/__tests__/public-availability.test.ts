// The public free-days count (GET /api/public/availability): anyone may ask, without
// signing in, which listed screens have a free slot on each day of a stretch. The
// answer is checked, short, read-only and limited per address. All data here is synthetic.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import { resolveRequestSession, type SessionClaims } from "../../auth/session";
import marketRouter from "../../routes/marketplace";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { setListing } from "../commerce";
import { closeDays } from "../availability";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@synthetic.example", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-pub-owner", name: "Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-pub-owner", organizationName: "Synthetic Screens" });
const DAY = 86_400_000;
const dayIn = (days: number) => uaeToday(new Date(Date.now() + days * DAY));

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

const app = express();
app.set("trust proxy", true);
app.use("/api", resolveRequestSession, marketRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
let address = 0;
/** Each call comes from its own address unless one is given, so the per-address limit only trips where a test means it to. */
async function ask(query: string, from = `10.20.0.${++address % 250}`) {
  const response = await fetch(`${base}/public/availability?${query}`, { headers: { "x-forwarded-for": from } });
  return { status: response.status, headers: response.headers, body: await response.json() as Record<string, unknown> };
}

async function listed(name: string, slots = 1) {
  const { screen } = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Synthetic Mall", permitRef: "P-1", permitExpiresOn: dayIn(300) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 750, slots });
  return screen.id;
}

test("the dates asked for are checked: real days, in order, at most 62 days, not too far away", async () => {
  for (const [query, code] of [
    ["", "DATES_INVALID"],
    ["from=soon&to=later", "DATES_INVALID"],
    [`from=${dayIn(5)}&to=${dayIn(2)}`, "DATES_INVALID"],
    [`from=${dayIn(1)}&to=${dayIn(63)}`, "DATES_TOO_LONG"],
    [`from=${dayIn(900)}&to=${dayIn(901)}`, "DATES_OUT_OF_RANGE"],
    [`from=${dayIn(1)}&screens=${Array.from({ length: 401 }, (_, i) => `scr-${i}`).join(",")}`, "SCREENS_TOO_MANY"],
  ] as const) {
    const reply = await ask(query);
    assert.equal(reply.status, 422, `${query} -> ${JSON.stringify(reply.body)}`);
    assert.equal(reply.body.code, code);
    assert.equal(typeof reply.body.error, "string");
  }
  assert.equal((await ask(`from=${dayIn(1)}&to=${dayIn(62)}`)).status, 200, "62 days is allowed");
});

test("the answer holds screen ids and whole counts only, with no prices, bookings, owners or places", async () => {
  const lobby = await listed("Lift Lobby");
  const road = await listed("Bridge Screen", 2);
  await closeDays(owner, road, { from: dayIn(4), to: dayIn(4), note: "Private event for Acme" });

  const reply = await ask(`from=${dayIn(3)}&to=${dayIn(5)}`);
  assert.equal(reply.status, 200);
  assert.match(reply.headers.get("cache-control") ?? "", /public, max-age=60/);
  assert.deepEqual(Object.keys(reply.body).sort(), ["days", "free", "from", "full", "to", "today", "total"]);
  const days = reply.body.days as Array<Record<string, unknown>>;
  assert.equal(days.length, 3);
  for (const day of days) assert.deepEqual(Object.keys(day).sort(), ["date", "free", "past"]);
  assert.equal(reply.body.total, 2);
  assert.equal(days[1]!.free, 1, "the bridge is closed on the middle day");
  assert.deepEqual(reply.body.free, [lobby]);
  assert.deepEqual(reply.body.full, [road]);
  const text = JSON.stringify(reply.body);
  for (const secret of ["Acme", "750", "Synthetic Mall", "Synthetic Screens", "Dubai Marina", "latitude", "owner", "dailyAed"]) assert.ok(!text.includes(secret), `${secret} stays private`);

  // Naming screens narrows the count; unknown ids are simply not counted.
  const narrowed = await ask(`from=${dayIn(3)}&to=${dayIn(3)}&screens=${road},scr-unknown`);
  assert.equal(narrowed.body.total, 1);
  assert.deepEqual(narrowed.body.free, [road]);
});

test("the count is read-only and limited per address", async () => {
  const post = await fetch(`${base}/public/availability?from=${dayIn(1)}`, { method: "POST" });
  assert.equal(post.status, 404, "there is no way to write through it");
  const statuses: number[] = [];
  for (let i = 0; i < 42; i += 1) statuses.push((await ask(`from=${dayIn(1)}`, "10.30.0.7")).status);
  assert.equal(statuses.filter((s) => s === 200).length, 40);
  const limited = await ask(`from=${dayIn(1)}`, "10.30.0.7");
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, "RATE_LIMITED");
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal((await ask(`from=${dayIn(1)}`, "10.30.0.8")).status, 200, "another address is not held back");
});
