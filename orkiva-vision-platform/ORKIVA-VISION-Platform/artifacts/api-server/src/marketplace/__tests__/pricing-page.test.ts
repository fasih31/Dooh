import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";

// The memory stores, never a database. A quick human check, still switched on.
delete process.env["DATABASE_URL"];
delete process.env["ORKIVA_ADMIN_EMAIL"];
process.env["ORKIVA_HUMAN_CHECK_BITS"] = "8";
process.env["ORKIVA_HUMAN_CHECK"] = "on";

import { createSession, rememberIdentity, resolveRequestSession, type DemoIdentity, type SessionClaims } from "../../auth/session";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { issueChallenge } from "../../security/human-check";
import { solve } from "../../../../orkiva-vision/src/lib/human-check-solver";
import { BUILT_IN_PRICING } from "../../../../orkiva-vision/src/lib/pricing-content";
import siteArabicFile from "../../../../orkiva-vision/src/lib/site-ar.json";
import pricingRouter, { resetDealLimitForTests } from "../../routes/pricing";
import { setCommission, setCommissionDeal } from "../commission";
import { defaultPricingPage, fillRates, isInternalPath, publicPricing, readPricingPage, savePricingPage } from "../pricing-page";
import { recordStore, setRecordStoreForTests } from "../records";

const siteArabic = siteArabicFile as Record<string, string>;

const identity = (sub: string, team: boolean, over: Partial<DemoIdentity> = {}): DemoIdentity => ({
  sub, email: `${sub}@orkiva.io`, name: team ? "Team Member" : "Brand Person", initials: "TM", password: "",
  role: team ? "Super Admin" : "Campaign Manager", portal: team ? "admin" : "advertiser",
  organizationId: team ? "org-orkiva" : "org-acme-brand", organizationName: team ? "ORKIVA" : "Acme Brand", homePath: team ? "/admin-overview" : "/app/advertiser",
  ...over,
});
const sessionOf = (person: DemoIdentity): SessionClaims => ({
  sub: person.sub, email: person.email, name: person.name, initials: person.initials, role: person.role, portal: person.portal,
  organizationId: person.organizationId, organizationName: person.organizationName, homePath: person.homePath,
  activePerspectiveId: "p", profile: "x", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0,
} as unknown as SessionClaims);
const teamPerson = identity("usr-pricing-team", true);
const brandPerson = identity("usr-pricing-brand", false);
const ownerPerson = identity("usr-pricing-owner", false, { role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const regulatorPerson = identity("usr-pricing-gov", false, { role: "Regulator", portal: "compliance", organizationId: "org-demo-authority", organizationName: "Authority" });
const team = sessionOf(teamPerson);
const brand = sessionOf(brandPerson);
function tokenFor(person: DemoIdentity): string {
  rememberIdentity(person);
  return createSession(person).token;
}

const app = express();
app.use(express.json());
app.use("/api", resolveRequestSession, pricingRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
async function call(token: string | null, method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, body: await response.json() as Record<string, unknown> };
}
const humanCheck = () => {
  const challenge = issueChallenge("contact");
  return { token: challenge.token, nonce: solve(challenge.salt, challenge.bits)! };
};
const dealForm = (over: Record<string, unknown> = {}) => ({
  name: "Layla Haddad", email: "layla@bigbrand.example", company: "Big Brand LLC", phone: "+971 50 123 4567",
  role: "brand", country: "AE", volume: "AED 80,000 a month", message: "We run campaigns every month across Dubai.\nCan we talk about a rate?", ...over,
});
const asInput = () => JSON.parse(JSON.stringify(defaultPricingPage())) as Record<string, unknown> & ReturnType<typeof defaultPricingPage>;

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  resetDealLimitForTests();
});

// ------------------------------------------------------------------ the page's content

test("the starting page is exactly today's pricing page, with the site's own Arabic", () => {
  const page = defaultPricingPage();
  const english = (value: { en: string }) => value.en;
  assert.deepEqual(
    { hero: [page.hero.title, page.hero.accent, page.hero.lead].map(english), cards: page.cards.map((row) => ({ id: row.id, featured: row.featured, link: row.buttonLink, texts: [row.audience, row.price, row.note, ...row.points, row.buttonText].map(english) })), faq: page.faq.map((row) => [row.question, row.answer].map(english)) },
    { hero: [BUILT_IN_PRICING.hero.title, BUILT_IN_PRICING.hero.accent, BUILT_IN_PRICING.hero.lead].map(english), cards: BUILT_IN_PRICING.cards.map((row) => ({ id: row.id, featured: row.featured, link: row.buttonLink, texts: [row.audience, row.price, row.note, ...row.points, row.buttonText].map(english) })), faq: BUILT_IN_PRICING.faq.map((row) => [row.question, row.answer].map(english)) },
  );
  assert.deepEqual(page.cards.map((row) => row.audience.en), ["Brands", "Agencies", "Screen owners"]);
  assert.equal(page.cards[0]!.buttonLink, "/create-account");
  assert.ok(page.cards.every((row) => row.visible));
  const texts = [page.hero.title, page.hero.accent, page.hero.lead, ...page.cards.flatMap((row) => [row.audience, row.price, row.note, ...row.points, row.buttonText]), ...page.faq.flatMap((row) => [row.question, row.answer])];
  for (const text of texts) assert.equal(text.ar, siteArabic[text.en], `Arabic for "${text.en}"`);
  // The site's built-in copy leaves Arabic to site-ar.json, so nothing changes until the team edits.
  assert.ok(BUILT_IN_PRICING.cards.every((row) => row.audience.ar === "" && row.points.every((point) => point.ar === "")));
});

test("the public page shows the starting content before the team saves anything", async () => {
  const answer = await call(null, "GET", "/public/pricing");
  assert.equal(answer.status, 200);
  assert.match(String(answer.headers.get("cache-control")), /max-age=60/);
  const body = answer.body as unknown as Awaited<ReturnType<typeof publicPricing>>;
  assert.deepEqual(body.cards.map((row) => row.audience.en), ["Brands", "Agencies", "Screen owners"]);
  assert.equal(body.hero.title.en, "Free to join.");
  assert.deepEqual(body.rates, { brandPercent: 5, ownerPercent: 15 });
});

test("button links must stay on this website", () => {
  for (const good of ["/create-account", "/create-account?as=agency", "/ar/pricing", "/contact#form"]) assert.equal(isInternalPath(good), true, good);
  for (const bad of ["//evil.example", "https://evil.example", "javascript:alert(1)", "create-account", "/\\evil.example", "/ space", "/a\tb", "", `/${"a".repeat(250)}`]) {
    assert.equal(isInternalPath(bad), false, bad);
    const input = asInput();
    input.cards[0]!.buttonLink = bad;
    if (bad === "") input.cards[0]!.buttonText = { en: "", ar: "" };
    if (bad === "") { assert.doesNotThrow(() => readPricingPage(input)); continue; }
    assert.throws(() => readPricingPage(input), (error: { status?: number; code?: string }) => error.status === 422 && error.code === "LINK_INVALID", bad);
  }
});

test("too-long text, too many cards or points, and a missing title are refused, never cut", () => {
  const long = asInput();
  long.cards[1]!.price.ar = "ا".repeat(61);
  assert.throws(() => readPricingPage(long), (error: { status?: number; code?: string; message?: string }) => error.status === 422 && error.code === "TEXT_TOO_LONG" && /Card 2 price \(Arabic\)/.test(error.message ?? ""));
  const answer = asInput();
  answer.faq[0]!.answer.en = "x".repeat(801);
  assert.throws(() => readPricingPage(answer), { code: "TEXT_TOO_LONG" });
  const cards = asInput();
  cards.cards = Array.from({ length: 7 }, () => ({ ...defaultPricingPage().cards[0]!, id: "x" }));
  assert.throws(() => readPricingPage(cards), { code: "TOO_MANY_CARDS" });
  const points = asInput();
  points.cards[0]!.points = Array.from({ length: 7 }, () => ({ en: "Point", ar: "" }));
  assert.throws(() => readPricingPage(points), { code: "TOO_MANY_POINTS" });
  const noTitle = asInput();
  noTitle.hero.title = { en: "  ", ar: "عنوان" };
  assert.throws(() => readPricingPage(noTitle), { code: "TEXT_REQUIRED" });
  const halfButton = asInput();
  halfButton.cards[0]!.buttonLink = "";
  assert.throws(() => readPricingPage(halfButton), { code: "BUTTON_INCOMPLETE" });
  const notText = asInput() as unknown as { cards: Array<{ audience: unknown }> };
  notText.cards[0]!.audience = { en: 42, ar: "" };
  assert.throws(() => readPricingPage(notText as unknown as Record<string, unknown>), { code: "TEXT_INVALID" });
});

test("only the ORKIVA team can read or save the pricing page", async () => {
  await assert.rejects(savePricingPage(brand, asInput()), { status: 403, code: "ROLE_FORBIDDEN" });
  for (const person of [brandPerson, ownerPerson, regulatorPerson]) {
    const token = tokenFor(person);
    assert.equal((await call(token, "GET", "/market/pricing-page")).status, 403, person.role);
    assert.equal((await call(token, "PUT", "/market/pricing-page", asInput())).status, 403, person.role);
  }
  assert.equal((await call(null, "GET", "/market/pricing-page")).status, 401);
  assert.equal(await recordStore().get("setting", "pricing-page"), null, "nothing was saved");
});

test("the team saves the page: order, hidden cards, Arabic and an audit entry", async () => {
  const token = tokenFor(teamPerson);
  const read = await call(token, "GET", "/market/pricing-page");
  assert.equal(read.status, 200);
  const input = asInput();
  input.cards[0]!.visible = false;
  input.cards[2]!.order = -1;
  input.cards[1]!.price = { en: "From AED 0", ar: "" };
  input.faq.push({ question: { en: "Can I get a custom deal?", ar: "هل يمكنني الحصول على عرض خاص؟" }, answer: { en: "Yes, ask below.", ar: "" } });
  const bad = await call(token, "PUT", "/market/pricing-page", { ...input, cards: [{ ...input.cards[0], buttonLink: "//evil.example" }] });
  assert.equal(bad.status, 422);
  assert.equal(bad.body["code"], "LINK_INVALID");
  const saved = await call(token, "PUT", "/market/pricing-page", input);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const page = await call(null, "GET", "/public/pricing");
  const cards = page.body["cards"] as Array<{ id: string; price: { en: string } }>;
  assert.deepEqual(cards.map((row) => row.id), ["owners", "agencies"], "the hidden card is left out, and the order holds");
  assert.equal(cards[1]!.price.en, "From AED 0");
  assert.equal((page.body["faq"] as unknown[]).length, 4);
  const logged = await governanceStore().listActions(10);
  assert.ok(logged.some((row) => row.action === "pricing_page.saved" && row.actorId === teamPerson.sub));
});

test("{brandPercent} and {ownerPercent} follow the standard commission rates", async () => {
  assert.equal(fillRates("Fee {brandPercent}%, owners {ownerPercent}%, {other}", { brandPercent: 4.5, ownerPercent: 12 }), "Fee 4.5%, owners 12%, {other}");
  const input = asInput();
  input.cards[0]!.points[1] = { en: "Service fee {brandPercent}%", ar: "رسوم خدمة {brandPercent}%" };
  input.cards[2]!.note = { en: "{ownerPercent}% per booking", ar: "" };
  await savePricingPage(team, input);
  let shown = await publicPricing();
  assert.equal(shown.cards[0]!.points[1]!.en, "Service fee 5%");
  assert.equal(shown.cards[2]!.note.en, "15% per booking");
  await setCommission(team, { brandPercent: 7.5, ownerPercent: 12 });
  shown = await publicPricing();
  assert.equal(shown.cards[0]!.points[1]!.en, "Service fee 7.5%");
  assert.equal(shown.cards[0]!.points[1]!.ar, "رسوم خدمة 7.5%");
  assert.equal(shown.cards[2]!.note.en, "12% per booking");
  assert.deepEqual(shown.rates, { brandPercent: 7.5, ownerPercent: 12 });
});

test("the public answer has no company deals, government shares or team names", async () => {
  await setCommission(team, { governmentPercent: { AE: 37.5, SA: 41.5 } });
  await setCommissionDeal(team, "org-secret-brand", { kind: "brand", percent: 1.25, name: "Secret Brand Co", note: "launch deal" });
  await savePricingPage(team, asInput());
  const answer = await call(null, "GET", "/public/pricing");
  const text = JSON.stringify({ ...answer.body, updatedAt: null });
  assert.deepEqual(Object.keys(answer.body["rates"] as object).sort(), ["brandPercent", "ownerPercent"]);
  for (const hidden of ["deals", "governmentPercent", "Secret Brand", "org-secret-brand", "1.25", "launch deal", "37.5", "41.5", "Team Member", "updatedBy", "visible"]) assert.ok(!text.includes(hidden), `leaked ${hidden}`);
});

// ------------------------------------------------------------------ custom deal requests

test("a deal request needs the security check", async () => {
  const missing = await call(null, "POST", "/public/deal-requests", dealForm());
  assert.equal(missing.status, 428);
  assert.equal(missing.body["code"], "HUMAN_CHECK_REQUIRED");
  const proof = humanCheck();
  const used = await call(null, "POST", "/public/deal-requests", { ...dealForm(), humanCheck: proof });
  assert.equal(used.status, 201);
  const again = await call(null, "POST", "/public/deal-requests", { ...dealForm(), humanCheck: proof });
  assert.equal(again.status, 428, "a solved check works once");
  const wrongForm = issueChallenge("signup");
  const other = await call(null, "POST", "/public/deal-requests", { ...dealForm(), humanCheck: { token: wrongForm.token, nonce: solve(wrongForm.salt, wrongForm.bits)! } });
  assert.equal(other.status, 428);
  assert.equal((await recordStore().list("deal_request")).length, 1);
});

test("a deal request is checked and stored as new", async () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ email: "not-an-email" }, "DEAL_EMAIL_INVALID"],
    [{ name: "A" }, "DEAL_NAME_REQUIRED"],
    [{ company: "" }, "DEAL_COMPANY_REQUIRED"],
    [{ role: "pirate" }, "DEAL_ROLE_REQUIRED"],
    [{ country: "FR" }, "DEAL_COUNTRY_REQUIRED"],
    [{ phone: "call me" }, "DEAL_PHONE_INVALID"],
    [{ message: "x".repeat(2001) }, "DEAL_TOO_LONG"],
  ];
  for (const [over, code] of cases) {
    const answer = await call(null, "POST", "/public/deal-requests", { ...dealForm(over), humanCheck: humanCheck() });
    assert.equal(answer.status, 422, code);
    assert.equal(answer.body["code"], code);
  }
  const ok = await call(null, "POST", "/public/deal-requests", { ...dealForm({ phone: "", volume: "", message: "x".repeat(2000), email: "Layla@BigBrand.example" }), humanCheck: humanCheck() });
  assert.equal(ok.status, 201);
  const stored = await recordStore().list<{ email: string; message: string; note: string }>("deal_request");
  assert.equal(stored.length, 1);
  assert.equal(stored[0]!.status, "new");
  assert.equal(stored[0]!.id, ok.body["reference"]);
  assert.equal(stored[0]!.data.email, "layla@bigbrand.example");
  assert.equal(stored[0]!.data.message.length, 2000);
  assert.equal(stored[0]!.data.note, "");
  // The hidden field only robots fill in: accepted, nothing kept.
  const robot = await call(null, "POST", "/public/deal-requests", { ...dealForm(), website: "http://spam.example", humanCheck: humanCheck() });
  assert.equal(robot.status, 202);
  assert.equal((await recordStore().list("deal_request")).length, 1);
});

test("one address can't flood the deal requests", async () => {
  process.env["ORKIVA_HUMAN_CHECK"] = "off";
  try {
    const answers = [];
    for (let i = 0; i < 11; i += 1) answers.push((await call(null, "POST", "/public/deal-requests", dealForm())).status);
    assert.deepEqual(answers.slice(0, 10), Array(10).fill(201));
    assert.equal(answers[10], 429);
  } finally { process.env["ORKIVA_HUMAN_CHECK"] = "on"; }
});

test("the team lists requests and moves them along with a note; others can't", async () => {
  const sent = await call(null, "POST", "/public/deal-requests", { ...dealForm(), humanCheck: humanCheck() });
  const id = String(sent.body["reference"]);
  for (const person of [brandPerson, ownerPerson, regulatorPerson]) {
    const token = tokenFor(person);
    assert.equal((await call(token, "GET", "/market/deal-requests")).status, 403, person.role);
    assert.equal((await call(token, "POST", `/market/deal-requests/${id}`, { status: "won" })).status, 403, person.role);
  }
  assert.equal((await call(null, "GET", "/market/deal-requests")).status, 401);
  const token = tokenFor(teamPerson);
  const list = await call(token, "GET", "/market/deal-requests");
  assert.equal(list.status, 200);
  assert.deepEqual((list.body["requests"] as Array<{ id: string }>).map((row) => row.id), [id]);
  const badStatus = await call(token, "POST", `/market/deal-requests/${id}`, { status: "maybe" });
  assert.equal(badStatus.status, 422);
  const tooLong = await call(token, "POST", `/market/deal-requests/${id}`, { note: "x".repeat(1001) });
  assert.equal(tooLong.status, 422);
  assert.equal((await call(token, "POST", "/market/deal-requests/00000000-0000-4000-8000-000000000000", { status: "won" })).status, 404);
  const moved = await call(token, "POST", `/market/deal-requests/${id}`, { status: "quoted", note: "Offered 3% for 12 months" });
  assert.equal(moved.status, 200);
  const row = moved.body["request"] as { status: string; data: { note: string; history: Array<{ status: string; by: string }> } };
  assert.equal(row.status, "quoted");
  assert.equal(row.data.note, "Offered 3% for 12 months");
  assert.deepEqual(row.data.history.map((step) => step.status), ["new", "quoted"]);
  assert.equal(row.data.history[1]!.by, "Team Member");
  const quoted = await call(token, "GET", "/market/deal-requests?status=quoted");
  assert.equal((quoted.body["requests"] as unknown[]).length, 1);
  const fresh = await call(token, "GET", "/market/deal-requests?status=new");
  assert.equal((fresh.body["requests"] as unknown[]).length, 0);
  const logged = await governanceStore().listActions(10);
  const entry = logged.find((action) => action.action === "deal_request.updated");
  assert.ok(entry);
  assert.equal(entry.subject, id);
  assert.deepEqual((entry.detail as { status: unknown }).status, { from: "new", to: "quoted" });
  assert.ok(!JSON.stringify(entry.detail).includes("Offered 3%"), "the note itself stays out of the audit log");
});
