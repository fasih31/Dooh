import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
process.env["ORKIVA_HUMAN_CHECK_BITS"] = "10";
import { issueChallenge, verifyHumanCheck } from "../human-check";
import { solve } from "../../../../orkiva-vision/src/lib/human-check-solver";

function zeros(salt: string, nonce: string) {
  const digest = createHash("sha256").update(`${salt}:${nonce}`).digest();
  let bits = 0;
  for (const byte of digest) { if (byte === 0) { bits += 8; continue; } return bits + Math.clz32(byte) - 24; }
  return bits;
}

test("the browser's solver finds an answer the API accepts, once", () => {
  const challenge = issueChallenge("signup");
  assert.equal(challenge.bits, 10);
  const nonce = solve(challenge.salt, challenge.bits)!;
  assert.ok(zeros(challenge.salt, nonce) >= 10);
  assert.deepEqual(verifyHumanCheck({ token: challenge.token, nonce }, "signup"), { ok: true });
  // The same answer cannot be used again.
  assert.equal(verifyHumanCheck({ token: challenge.token, nonce }, "signup").ok, false);
});

test("an answer for one form does not open another", () => {
  const challenge = issueChallenge("contact");
  const nonce = solve(challenge.salt, challenge.bits)!;
  assert.deepEqual(verifyHumanCheck({ token: challenge.token, nonce }, "forgot"), { ok: false, code: "HUMAN_CHECK_FAILED" });
});

test("a wrong answer, a changed token or no answer is refused", () => {
  const challenge = issueChallenge("signup");
  let wrong = 0;
  while (zeros(challenge.salt, String(wrong)) >= 10) wrong += 1;
  assert.equal(verifyHumanCheck({ token: challenge.token, nonce: String(wrong) }, "signup").ok, false);
  const nonce = solve(challenge.salt, challenge.bits)!;
  const [body, mac] = challenge.token.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), b: 1 })).toString("base64url");
  assert.equal(verifyHumanCheck({ token: `${forged}.${mac}`, nonce }, "signup").ok, false);
  assert.deepEqual(verifyHumanCheck(undefined, "signup"), { ok: false, code: "HUMAN_CHECK_REQUIRED" });
  assert.equal(verifyHumanCheck({ token: challenge.token, nonce: "1; drop table" }, "signup").ok, false);
});

test("an old challenge has run out", () => {
  const realNow = Date.now;
  const challenge = issueChallenge("forgot");
  const nonce = solve(challenge.salt, challenge.bits)!;
  Date.now = () => realNow() + 6 * 60_000;
  try {
    assert.deepEqual(verifyHumanCheck({ token: challenge.token, nonce }, "forgot"), { ok: false, code: "HUMAN_CHECK_EXPIRED" });
  } finally { Date.now = realNow; }
});

import { browserGuard, crawlerGuard, isAiCrawler, looksLikeBrowser } from "../bot-guard";

function fakeRequest(headers: Record<string, string>, path = "/market/plan") {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { path, header: (name: string) => lower[name.toLowerCase()] } as never;
}
function run(guard: typeof browserGuard, req: never) {
  let status = 0; let passed = false;
  const res = { status(code: number) { status = code; return { json: () => undefined }; } } as never;
  guard(req, res, () => { passed = true; });
  return passed ? "next" : status;
}
const CHROME = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", accept: "application/json", "accept-language": "en-GB", "sec-fetch-mode": "cors" };

test("AI crawlers are turned away everywhere", () => {
  for (const agent of ["Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)", "ClaudeBot/1.0", "CCBot/2.0", "Mozilla/5.0 (compatible; PerplexityBot/1.0)", "Bytespider"])
    assert.equal(isAiCrawler(agent), true, agent);
  assert.equal(isAiCrawler(CHROME["user-agent"]), false);
  assert.equal(run(crawlerGuard, fakeRequest({ "user-agent": "GPTBot/1.2" })), 403);
});

test("on the live site, only browsers reach the signed-in API", () => {
  const before = process.env["ORKIVA_BROWSER_ONLY"];
  process.env["ORKIVA_BROWSER_ONLY"] = "on";
  try {
    assert.equal(looksLikeBrowser(fakeRequest(CHROME)), true);
    assert.equal(run(browserGuard, fakeRequest(CHROME)), "next");
    assert.equal(run(browserGuard, fakeRequest({ "user-agent": "curl/8.4.0", accept: "*/*" })), 403);
    assert.equal(run(browserGuard, fakeRequest({ "user-agent": "python-requests/2.31" })), 403);
    assert.equal(run(browserGuard, fakeRequest({})), 403);
    // The hosting company's health check stays open.
    assert.equal(run(browserGuard, fakeRequest({ "user-agent": "curl/8.4.0" }, "/healthz")), "next");
    // A path that only has a callback's name somewhere in it is an ordinary path.
    for (const path of ["/webhook", "/market/webhook", "/market/screens/webhook-1", "/auth/webhooks"])
      assert.equal(run(browserGuard, fakeRequest({ "user-agent": "curl/8.4.0" }, path)), 403, path);
  } finally {
    if (before === undefined) delete process.env["ORKIVA_BROWSER_ONLY"]; else process.env["ORKIVA_BROWSER_ONLY"] = before;
  }
});


import { idempotencyGuard } from "../middleware";
import type { Request, Response } from "express";

test("concurrent duplicate work never reaches the business handler while the first request is pending", () => {
  const req = (amount: number) => ({ method:"POST", originalUrl:"/api/grid/campaigns", body:{amount}, header:(key:string)=> key==="idempotency-key"?"synthetic-key-unique-0001":key==="authorization"?"Bearer synthetic-only":undefined }) as unknown as Request;
  const response = () => {
    const state = { statusCode:200, body:undefined as unknown, headers:{} as Record<string,string>, once(){return this}, status(code:number){this.statusCode=code;return this}, json(body:unknown){this.body=body;return this}, setHeader(name:string,value:string){this.headers[name]=value;return this} };
    return state;
  };
  let executions=0;
  const first=response(); const next=()=>{executions++};
  idempotencyGuard(req(100), first as unknown as Response, next);
  const duplicate=response(); idempotencyGuard(req(100), duplicate as unknown as Response,next);
  assert.equal(duplicate.statusCode,409); assert.equal((duplicate.body as {code:string}).code,"IDEMPOTENCY_IN_PROGRESS");
  const conflict=response(); idempotencyGuard(req(200), conflict as unknown as Response,next);
  assert.equal(conflict.statusCode,409); assert.equal((conflict.body as {code:string}).code,"IDEMPOTENCY_CONFLICT");
  first.status(201).json({id:"synthetic"});
  const replay=response();idempotencyGuard(req(100),replay as unknown as Response,next);
  assert.equal(replay.statusCode,201);assert.deepEqual(replay.body,{id:"synthetic"});assert.equal(replay.headers["Idempotency-Replayed"],"true");
  assert.equal(executions,1);
});


test("late finish callback from failed request cannot release the next request reservation", () => {
  const req = {method:"POST",originalUrl:"/api/grid/campaigns",body:{test:true},header:(key:string)=>key==="idempotency-key"?"synthetic-key-unique-0002":key==="authorization"?"Bearer synthetic-only":undefined} as unknown as Request;
  const makeResponse = () => ({statusCode:200, body:undefined as unknown, finish:undefined as (()=>void)|undefined, once(_event:string,fn:()=>void){this.finish=fn;return this},status(n:number){this.statusCode=n;return this},json(body:unknown){this.body=body;return this},setHeader(){return this}});
  let executions=0;const next=()=>{executions++};const first=makeResponse();const retry=makeResponse();const duplicate=makeResponse();
  idempotencyGuard(req, first as unknown as Response,next);first.status(503).json({failed:true});
  idempotencyGuard(req,retry as unknown as Response,next);first.finish?.();
  idempotencyGuard(req,duplicate as unknown as Response,next);
  assert.equal(executions,2);assert.equal(duplicate.statusCode,409);assert.equal((duplicate.body as {code:string}).code,"IDEMPOTENCY_IN_PROGRESS");
  retry.json({ok:true});
});
