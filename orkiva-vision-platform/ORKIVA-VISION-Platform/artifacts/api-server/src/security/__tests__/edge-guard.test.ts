// Website-only access (ORKIVA_EDGE_SECRET): the API refuses requests that didn't come through the website's
// nginx, except the health checks. All values here are made up for the test.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import { EDGE_MIN_LENGTH, edgeGuard, readEdgeConfiguration } from "../edge-guard";
import { LOG_REDACT_PATHS } from "../../lib/logger";

const SECRET = "edge-test-value-A1b2C3d4E5f6G7h8I9j0K1l2M3n4";
const PREVIOUS = "edge-test-older-Z9y8X7w6V5u4T3s2R1q0P9o8N7m6";
const SAME_LENGTH_WRONG = SECRET.slice(0, -1) + (SECRET.endsWith("4") ? "5" : "4");
assert.ok(SECRET.length >= EDGE_MIN_LENGTH && PREVIOUS.length >= EDGE_MIN_LENGTH);
assert.equal(SAME_LENGTH_WRONG.length, SECRET.length);

type Captured = { level: string; args: unknown[] };
function fakeLogger() {
  const lines: Captured[] = [];
  const at = (level: string) => (...args: unknown[]) => { lines.push({ level, args }); };
  return { log: { info: at("info"), warn: at("warn"), error: at("error") } as never, lines };
}

const servers: Server[] = [];
after(() => { for (const server of servers) server.close(); });

/** A small app shaped like app.ts: the guard first, then health checks and an echo of what the handler saw. */
async function start(environment: Record<string, string | undefined>, logStream?: Writable) {
  const guardLog = fakeLogger();
  const app = express();
  if (logStream) {
    // A logger that writes every request header, to show the header has already gone and would be hidden anyway.
    const logger = pino({ redact: LOG_REDACT_PATHS }, logStream);
    app.use(pinoHttp({ logger, serializers: { req: (req) => ({ method: req.method, url: req.url, headers: req.headers }) } }));
  }
  app.use(edgeGuard(readEdgeConfiguration(environment), guardLog.log));
  app.get("/api/healthz", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/readyz", (_req, res) => res.json({ status: "ready" }));
  app.use((req, res) => {
    if (logStream) req.log.info({ headers: req.headers, ORKIVA_EDGE_SECRET: environment["ORKIVA_EDGE_SECRET"] }, "handler saw the request");
    res.json({ ok: true, path: req.path, sawHeader: "x-orkiva-edge" in req.headers });
  });
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, guardLog };
}

async function call(base: string, path: string, edge?: string | null, method = "GET") {
  const headers: Record<string, string> = { accept: "application/json" };
  if (typeof edge === "string") headers["x-orkiva-edge"] = edge;
  const response = await fetch(`${base}${path}`, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : "{}" });
  const text = method === "HEAD" ? "" : await response.text();
  return { status: response.status, text, body: text ? JSON.parse(text) : null };
}

const REFUSED = { error: "Not available", code: "EDGE_REQUIRED" };

test("settings: off when absent, empty or blank; too short is ignored", () => {
  assert.deepEqual(readEdgeConfiguration({}), { active: false, digests: [], problems: [] });
  assert.equal(readEdgeConfiguration({ ORKIVA_EDGE_SECRET: "" }).active, false);
  assert.equal(readEdgeConfiguration({ ORKIVA_EDGE_SECRET: "   " }).active, false);
  const short = readEdgeConfiguration({ ORKIVA_EDGE_SECRET: "x".repeat(EDGE_MIN_LENGTH - 1) });
  assert.equal(short.active, false);
  assert.deepEqual(short.problems, ["too_short"]);
  assert.equal(readEdgeConfiguration({ ORKIVA_EDGE_SECRET: SECRET }).active, true);
  // A pasted value with a stray space or line end still works.
  assert.equal(readEdgeConfiguration({ ORKIVA_EDGE_SECRET: ` ${SECRET}\n` }).digests.length, 1);
  assert.deepEqual(readEdgeConfiguration({ ORKIVA_EDGE_SECRET_PREVIOUS: PREVIOUS }).problems, ["previous_without_current"]);
  assert.deepEqual(readEdgeConfiguration({ ORKIVA_EDGE_SECRET: SECRET, ORKIVA_EDGE_SECRET_PREVIOUS: "short" }).problems, ["previous_too_short"]);
  assert.equal(readEdgeConfiguration({ ORKIVA_EDGE_SECRET: SECRET, ORKIVA_EDGE_SECRET_PREVIOUS: PREVIOUS }).digests.length, 2);
});

test("off when the setting is absent: everything passes, with or without the header", async () => {
  const { base, guardLog } = await start({});
  assert.equal((await call(base, "/api/public/legal-details")).status, 200);
  assert.equal((await call(base, "/api/partner/inventory", "anything")).status, 200);
  assert.equal((await call(base, "/go/abcdefg")).status, 200);
  // The header is dropped even when the check is off.
  assert.equal((await call(base, "/api/x", "anything")).body.sawHeader, false);
  assert.equal(guardLog.lines.length, 0);
});

test("a value shorter than the minimum leaves the check off and says so, without the value", async () => {
  const short = "Short-But-Not-Empty-1234";
  const { base, guardLog } = await start({ ORKIVA_EDGE_SECRET: short });
  assert.equal((await call(base, "/api/public/legal-details")).status, 200);
  assert.equal(guardLog.lines.length, 1);
  assert.equal(guardLog.lines[0]!.level, "error");
  assert.doesNotMatch(JSON.stringify(guardLog.lines), new RegExp(short));
});

test("on: the right header passes; a wrong, missing, empty, longer, shorter or doubled one gets 403 with no detail", async () => {
  const { base } = await start({ ORKIVA_EDGE_SECRET: SECRET });
  const ok = await call(base, "/api/public/legal-details", SECRET);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.sawHeader, false, "the header is removed before anything else sees it");
  for (const wrong of [undefined, "", SAME_LENGTH_WRONG, SECRET + "x", SECRET.slice(0, 20), SECRET.toUpperCase(), `${SECRET}, ${SECRET}`, PREVIOUS]) {
    for (const path of ["/api/public/legal-details", "/api/partner/inventory", "/api/player/manifest", "/go/abcdefg", "/", "/api/healthz/../public"]) {
      const refused = await call(base, path, wrong);
      assert.equal(refused.status, 403, `${path} with ${wrong === undefined ? "no header" : "a wrong header"}`);
      assert.deepEqual(refused.body, REFUSED);
      assert.doesNotMatch(refused.text, /edge-test|secret|header/i);
    }
  }
  const post = await call(base, "/api/auth/login", undefined, "POST");
  assert.equal(post.status, 403);
  assert.deepEqual(post.body, REFUSED);
  assert.equal((await call(base, "/api/auth/login", SECRET, "POST")).status, 200);
});

test("on: the health checks answer without the header, and only by GET or HEAD on their exact paths", async () => {
  const { base } = await start({ ORKIVA_EDGE_SECRET: SECRET });
  assert.equal((await call(base, "/api/healthz")).status, 200);
  assert.equal((await call(base, "/api/healthz", "wrong")).status, 200);
  assert.equal((await call(base, "/api/healthz", undefined, "HEAD")).status, 200);
  assert.equal((await call(base, "/api/healthz/")).status, 200);
  assert.equal((await call(base, "/api/readyz")).status, 200);
  assert.equal((await call(base, "/api/healthz", undefined, "POST")).status, 403);
  assert.equal((await call(base, "/api/healthzz")).status, 403);
  assert.equal((await call(base, "/api/healthz/more")).status, 403);
  assert.equal((await call(base, "/healthz")).status, 403);
});

test("rotation: the previous value works next to the new one, and stops once removed", async () => {
  const both = await start({ ORKIVA_EDGE_SECRET: SECRET, ORKIVA_EDGE_SECRET_PREVIOUS: PREVIOUS });
  assert.equal((await call(both.base, "/api/x", SECRET)).status, 200);
  assert.equal((await call(both.base, "/api/x", PREVIOUS)).status, 200);
  assert.equal((await call(both.base, "/api/x", SAME_LENGTH_WRONG)).status, 403);
  assert.equal((await call(both.base, "/api/x")).status, 403);
  const newOnly = await start({ ORKIVA_EDGE_SECRET: SECRET });
  assert.equal((await call(newOnly.base, "/api/x", PREVIOUS)).status, 403);
  // A previous value that is too short is ignored; the current one still works.
  const shortPrevious = await start({ ORKIVA_EDGE_SECRET: SECRET, ORKIVA_EDGE_SECRET_PREVIOUS: "short-old" });
  assert.equal((await call(shortPrevious.base, "/api/x", "short-old")).status, 403);
  assert.equal((await call(shortPrevious.base, "/api/x", SECRET)).status, 200);
  assert.doesNotMatch(JSON.stringify(shortPrevious.guardLog.lines), /short-old|edge-test/);
});

test("the secret never appears in the log, even from a logger that writes every header", async () => {
  let written = "";
  const stream = new Writable({ write(chunk, _encoding, done) { written += chunk.toString(); done(); } });
  const { base, guardLog } = await start({ ORKIVA_EDGE_SECRET: SECRET, ORKIVA_EDGE_SECRET_PREVIOUS: PREVIOUS }, stream);
  await call(base, "/api/x", SECRET);
  await call(base, "/api/x", PREVIOUS);
  await call(base, "/api/x", SAME_LENGTH_WRONG);
  await call(base, "/api/x");
  await call(base, "/api/healthz", SECRET);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.match(written, /handler saw the request/, "the capture saw the request logs");
  assert.match(written, /"statusCode":403|"statusCode": 403/);
  for (const value of [SECRET, PREVIOUS, SAME_LENGTH_WRONG]) {
    assert.ok(!written.includes(value), "no header or setting value in the request log");
    assert.ok(!JSON.stringify(guardLog.lines).includes(value), "no value in the guard's own messages");
  }
  assert.ok(guardLog.lines.some((line) => line.level === "info"), "start-up says the check is on");
  // The redaction list also hides the header and the setting if anything logs them directly.
  let direct = "";
  const logger = pino({ redact: LOG_REDACT_PATHS }, new Writable({ write(chunk, _encoding, done) { direct += chunk.toString(); done(); } }));
  logger.info({ req: { headers: { "x-orkiva-edge": SECRET } }, headers: { "x-orkiva-edge": SECRET }, ORKIVA_EDGE_SECRET: SECRET, ORKIVA_EDGE_SECRET_PREVIOUS: PREVIOUS }, "direct");
  assert.ok(direct.includes("direct") && !direct.includes(SECRET) && !direct.includes(PREVIOUS));
});

test("the real API (app.ts) with the setting on: refuses direct calls, lets the website's and the health check through", async () => {
  process.env["ORKIVA_EDGE_SECRET"] = SECRET;
  process.env["ORKIVA_HUMAN_CHECK"] = "off";
  try {
    const { default: app } = await import("../../app");
    const server = app.listen(0, "127.0.0.1");
    servers.push(server);
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    assert.equal((await call(base, "/api/healthz")).status, 200);
    for (const path of ["/api/public/legal-details", "/api/partner/inventory", "/api/player/manifest", "/go/abcdefg", "/api/auth/session"]) {
      const refused = await call(base, path);
      assert.equal(refused.status, 403, path);
      assert.deepEqual(refused.body, REFUSED);
    }
    assert.equal((await call(base, "/api/public/legal-details", SECRET)).status, 200);
    // With the header, each route answers as it normally would: the partner and player routes ask for their own key.
    assert.equal((await call(base, "/api/partner/inventory", SECRET)).status, 401);
    assert.equal((await call(base, "/api/player/manifest", SECRET)).status, 401);
    assert.equal((await call(base, "/api/auth/session", SECRET)).status, 401);
  } finally {
    delete process.env["ORKIVA_EDGE_SECRET"];
  }
});
