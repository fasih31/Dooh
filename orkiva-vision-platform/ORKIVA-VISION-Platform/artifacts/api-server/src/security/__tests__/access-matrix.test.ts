// Access control across roles, companies and countries, through the real API (app.ts, every router).
// Each row names who may make the request; every other role must be refused (401, 403 or 404), and one
// allowed role then makes it to show the request itself was a valid one. All data here is synthetic.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createSession, rememberIdentity, type DemoIdentity, type SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit, setRegulatorCountryLookup } from "../../governance/service";
import { setRecordStoreForTests } from "../../marketplace/records";
import { decideSubmission, submitAd } from "../../marketplace/submissions";
import { listInvoices, markInvoicePaid, setListing } from "../../marketplace/commerce";
import { recordRegulator, regulatorCountries } from "../../marketplace/regulators";
import { openTicket } from "../../marketplace/assistant";
import { forgetApprovalAuthority } from "../../marketplace/approval-authority";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_HUMAN_CHECK"] = "off";
// Each request comes from its own made-up address, so the API-wide rate limit (per address) does not trip.
process.env["ORKIVA_TRUST_PROXY"] = "1";
let address = 0;
const nextAddress = () => `10.200.${Math.floor(++address / 250) % 250}.${(address % 250) + 1}`;

type Role = "anon" | "brandA" | "brandB" | "ownerA" | "ownerB" | "uae" | "ksa" | "support" | "finance" | "superAdmin";
const person = (sub: string, role: string, portal: DemoIdentity["portal"], organizationId: string, organizationName: string): DemoIdentity => ({
  sub, email: `${sub}@synthetic.example`, name: sub, initials: "X", password: "", role, portal, organizationId, organizationName, homePath: "/",
});
const people: Record<Exclude<Role, "anon">, DemoIdentity> = {
  brandA: person("usr-mx-brand-a", "Advertiser — Brand", "advertiser", "org-mx-brand-a", "Brand A"),
  brandB: person("usr-mx-brand-b", "Advertiser — Brand", "advertiser", "org-mx-brand-b", "Brand B"),
  ownerA: person("usr-mx-owner-a", "Publisher Administrator", "publisher", "org-mx-owner-a", "Screens A"),
  ownerB: person("usr-mx-owner-b", "Publisher Administrator", "publisher", "org-mx-owner-b", "Screens B"),
  uae: person("usr-mx-uae", "Regulator", "compliance", "org-gov-mx-uae", "UAE office"),
  ksa: person("usr-mx-ksa", "Regulator", "compliance", "org-gov-mx-ksa", "Saudi office"),
  support: person("usr-mx-support", "Support Agent", "operations", "org-orkiva", "ORKIVA"),
  finance: person("usr-mx-finance", "ORKIVA Finance Admin", "finance", "org-orkiva", "ORKIVA"),
  superAdmin: person("usr-mx-super", "Super Admin", "admin", "org-orkiva", "ORKIVA"),
};
const claims = (identity: DemoIdentity): SessionClaims => { rememberIdentity(identity); return createSession(identity).session; };
const tokens = {} as Record<Role, string | null>;
const ROLES = ["anon", ...Object.keys(people)] as Role[];

const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("synthetic-png")]).toString("base64")}`;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();
const ids = { screenAE: "", screenSA: "", subWaiting: "", subApproved: "", subB: "", creative: "", invoicePaid: "", ticketB: "" };

let base = "";
let close: () => void = () => {};

before(async () => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  forgetApprovalAuthority();
  setRegulatorCountryLookup(regulatorCountries);
  for (const [role, identity] of Object.entries(people)) tokens[role as Role] = (rememberIdentity(identity), createSession(identity).token);
  tokens.anon = null;
  await recordRegulator(people.uae.organizationId, people.uae.organizationName, ["AE"], "Admin");
  await recordRegulator(people.ksa.organizationId, people.ksa.organizationName, ["SA"], "Admin");

  const ownerA = claims(people.ownerA);
  const ae = await registerScreen(ownerA, { name: "Matrix AE", area: "Dubai Marina", venue: "Mall", country: "AE", permitRef: "P-AE", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  const sa = await registerScreen(ownerA, { name: "Matrix SA", area: "Riyadh Olaya", venue: "Mall", country: "SA", permitRef: "P-SA", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  ids.screenAE = ae.screen.id; ids.screenSA = sa.screen.id;
  await reviewPermit(claims(people.uae), ids.screenAE, { decision: "accept" });
  await reviewPermit(claims(people.ksa), ids.screenSA, { decision: "accept" });
  await setListing(ownerA, ids.screenAE, { dailyAed: 1000, slots: 4 });

  const brandA = claims(people.brandA);
  const waiting = await submitAd(brandA, { title: "Matrix waiting", dataUrl: png, screens: [ids.screenAE], validFrom: inDays(10), validTo: inDays(12) });
  ids.subWaiting = waiting.id;
  const approved = await submitAd(brandA, { title: "Matrix approved", dataUrl: png, screens: [ids.screenAE], validFrom: inDays(20), validTo: inDays(22) });
  ids.subApproved = approved.id;
  ids.creative = String((approved as unknown as { data: { creativeId: string } }).data.creativeId);
  await decideSubmission(claims(people.uae), approved.id, { decision: "approve" });
  const invoice = (await listInvoices(brandA)).find((row) => row.data.submissionId === approved.id)!;
  await markInvoicePaid(claims(people.finance), invoice.id, { reference: "SYN-BANK-1", method: "bank_transfer" });
  ids.invoicePaid = invoice.id;
  ids.subB = (await submitAd(claims(people.brandB), { title: "Matrix brand B", dataUrl: png, screens: [ids.screenAE], validFrom: inDays(30), validTo: inDays(31) })).id;
  ids.ticketB = (await openTicket(claims(people.brandB), { subject: "Brand B question", message: "A private question from brand B" })).id;

  const { default: app } = await import("../../app");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => close());

async function send(role: Role, method: string, path: string, body?: unknown, raw?: string) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": nextAddress() };
  if (tokens[role]) headers["authorization"] = `Bearer ${tokens[role]}`;
  const response = await fetch(`${base}${path}`, { method, headers, body: raw ?? (body === undefined ? (method === "GET" ? undefined : "{}") : JSON.stringify(body)) });
  const text = await response.text();
  return { status: response.status, text };
}

type Row = { method: string; path: () => string; body?: () => unknown; allow: Role[]; prove?: Role; why: string };
const rows: Row[] = [
  // A brand's ads, files and bills: never another brand, an owner or the other country's office.
  { why: "ad file", method: "GET", path: () => `/api/market/creatives/${ids.creative}/file`, allow: ["brandA", "uae", "support", "finance", "superAdmin"] },
  { why: "pacing of another brand's ad", method: "GET", path: () => `/api/market/submissions/${ids.subApproved}/pacing`, allow: ["brandA", "support", "finance", "superAdmin"] },
  { why: "scan results of another brand's ad", method: "GET", path: () => `/api/market/submissions/${ids.subApproved}/links`, allow: ["brandA", "support", "finance", "superAdmin"] },
  { why: "exposure log of another brand's ad", method: "GET", path: () => `/api/market/submissions/${ids.subApproved}/exposure`, allow: ["brandA", "support", "finance", "superAdmin"] },
  { why: "e-invoice of another brand", method: "GET", path: () => `/api/market/invoices/${ids.invoicePaid}/einvoice.xml`, allow: ["brandA", "support", "finance", "superAdmin"] },
  { why: "refund estimate of another brand's bill", method: "GET", path: () => `/api/market/invoices/${ids.invoicePaid}/refund-estimate`, allow: ["brandA", "support", "finance", "superAdmin"] },
  { why: "refund request on another brand's bill", method: "POST", path: () => `/api/market/invoices/${ids.invoicePaid}/refund-request`, body: () => ({ reason: "other", note: "Synthetic refund request note" }), allow: ["brandA"] },
  { why: "credit note by a non-finance role", method: "POST", path: () => `/api/market/invoices/${ids.invoicePaid}/credit-notes`, body: () => ({ amountAed: 1, reason: "Synthetic credit" }), allow: ["finance", "superAdmin"], prove: undefined },
  { why: "marking a bill paid", method: "POST", path: () => `/api/market/invoices/${ids.invoicePaid}/mark-paid`, body: () => ({ reference: "SYN-1" }), allow: ["finance", "superAdmin"], prove: undefined },
  { why: "cancelling another brand's ad", method: "POST", path: () => `/api/market/submissions/${ids.subB}/cancel`, allow: ["brandB", "finance", "superAdmin"], prove: "brandB" },
  { why: "repeating another brand's ad", method: "POST", path: () => `/api/market/submissions/${ids.subApproved}/repeat`, body: () => ({ validFrom: inDays(40), validTo: inDays(41) }), allow: ["brandA"], prove: undefined },
  // Country offices: a reviewer acts on its own countries only; nobody else decides.
  { why: "deciding an ad for another country", method: "POST", path: () => `/api/market/submissions/${ids.subWaiting}/decision`, body: () => ({ decision: "refuse", note: "Synthetic refusal reason for the brand" }), allow: ["uae"] },
  { why: "permit review in another country", method: "POST", path: () => `/api/governance/screens/${ids.screenSA}/permit-review`, body: () => ({ decision: "accept" }), allow: ["ksa"] },
  { why: "permit review in the UAE", method: "POST", path: () => `/api/governance/screens/${ids.screenAE}/permit-review`, body: () => ({ decision: "accept" }), allow: ["uae"] },
  { why: "government reports", method: "GET", path: () => "/api/market/reports", allow: ["uae", "ksa", "support", "finance", "superAdmin"] },
  // An owner's screens, prices and keys: never another owner or a brand.
  { why: "another owner's price", method: "PUT", path: () => `/api/market/listings/${ids.screenAE}`, body: () => ({ dailyAed: 900, slots: 4 }), allow: ["ownerA", "support", "finance", "superAdmin"], prove: "ownerA" },
  { why: "another owner's screen names", method: "PUT", path: () => `/api/market/screens/${ids.screenAE}/names`, body: () => ({ nameAr: "شاشة" }), allow: ["ownerA", "support", "finance", "superAdmin"], prove: "ownerA" },
  { why: "another owner's calendar", method: "GET", path: () => `/api/market/screens/${ids.screenAE}/calendar`, allow: ["ownerA", "support", "finance", "superAdmin"] },
  { why: "closing days on another owner's screen", method: "POST", path: () => `/api/market/screens/${ids.screenAE}/closed-days`, body: () => ({ from: inDays(200).slice(0, 10), to: inDays(201).slice(0, 10), reason: "Synthetic" }), allow: ["ownerA", "superAdmin"], prove: "ownerA" },
  { why: "a new player key for another owner's screen", method: "POST", path: () => `/api/governance/screens/${ids.screenAE}/player-key`, body: () => ({ password: "not-the-password" }), allow: ["ownerA", "superAdmin"], prove: undefined },
  { why: "another owner's permit", method: "POST", path: () => `/api/governance/screens/${ids.screenAE}/permit`, body: () => ({ permitRef: "P-NEW", permitExpiresOn: inDays(310).slice(0, 10) }), allow: ["ownerA", "uae"], prove: "ownerA" },
  { why: "payouts for non-owners", method: "POST", path: () => "/api/market/payouts", body: () => ({ amountAed: 1 }), allow: ["ownerA", "ownerB"], prove: undefined },
  { why: "an owner's bank account for payouts", method: "GET", path: () => "/api/market/payout-account", allow: ["ownerA", "ownerB"] },
  { why: "changing an owner's bank account", method: "PUT", path: () => "/api/market/payout-account", body: () => ({ accountName: "Synthetic Screens", bankName: "Synthetic Bank", iban: "AE070331234567890123456" }), allow: ["ownerA", "ownerB"], prove: undefined },
  { why: "the full bank account behind a payout", method: "GET", path: () => "/api/market/payouts/pay-synthetic/account", allow: ["finance", "superAdmin"], prove: undefined },
  { why: "deciding a payout", method: "POST", path: () => "/api/market/payouts/pay-synthetic/decision", body: () => ({ decision: "approve" }), allow: ["finance", "superAdmin"], prove: undefined },
  { why: "another company's support ticket", method: "GET", path: () => `/api/market/tickets/${ids.ticketB}`, allow: ["brandB", "support", "finance", "superAdmin"] },
  { why: "replying to another company's ticket", method: "POST", path: () => `/api/market/tickets/${ids.ticketB}/reply`, body: () => ({ message: "Synthetic reply text" }), allow: ["brandB", "support", "finance", "superAdmin"], prove: "brandB" },
  // ORKIVA team settings: who reviews, what is charged and which controls are on belong to administrators.
  { why: "which office reviews which country", method: "PUT", path: () => `/api/market/regulators/${people.ksa.organizationId}`, body: () => ({ countries: ["SA"] }), allow: ["superAdmin"] },
  { why: "commission rates", method: "PUT", path: () => "/api/market/commission", body: () => ({ brandPercent: 5 }), allow: ["finance", "superAdmin"] },
  { why: "a company's own commission rate", method: "PUT", path: () => `/api/market/commission/deals/${people.brandA.organizationId}`, body: () => ({ kind: "brand", percent: 2, name: "Brand A" }), allow: ["finance", "superAdmin"] },
  { why: "switching company checks off", method: "PUT", path: () => "/api/market/company-checks/settings", body: () => ({ ownersBeforePayout: true }), allow: ["superAdmin"] },
  { why: "a new partner API key", method: "POST", path: () => "/api/market/partners", body: () => ({ name: "Synthetic DSP", contactEmail: "ops@dsp.example" }), allow: ["superAdmin"] },
  { why: "who reviews ads", method: "PUT", path: () => "/api/market/approval-authority", body: () => ({ mode: "government" }), allow: ["superAdmin"] },
  { why: "country settings", method: "PATCH", path: () => "/api/market/admin/countries/AE", body: () => ({ vatPercent: 5 }), allow: ["superAdmin"], prove: undefined },
  { why: "every account", method: "GET", path: () => "/api/admin/accounts", allow: ["superAdmin"] },
  { why: "suspending an account", method: "POST", path: () => "/api/admin/accounts/suspend", body: () => ({ email: "nobody@synthetic.example" }), allow: ["superAdmin"], prove: undefined },
  { why: "suspending a company", method: "POST", path: () => "/api/admin/organizations/suspend", body: () => ({ organizationId: "org-nobody", suspended: true, reason: "Synthetic reason" }), allow: ["superAdmin"], prove: undefined },
  { why: "inviting a government reviewer", method: "POST", path: () => "/api/auth/invitations", body: () => ({ kind: "regulator", email: "new-reviewer@synthetic.example", name: "New Reviewer", organizationName: "Synthetic office" }), allow: ["superAdmin"] },
  { why: "the sign-in rule for everyone", method: "PUT", path: () => "/api/auth/signin-policy", body: () => ({ everyone: false }), allow: ["superAdmin"] },
  { why: "the security record", method: "GET", path: () => "/api/security/events", allow: ["superAdmin"] },
  { why: "the admin overview", method: "GET", path: () => "/api/market/admin", allow: ["support", "finance", "superAdmin"] },
  { why: "the e-invoice chain", method: "GET", path: () => "/api/market/einvoice/chain/AE", allow: ["support", "finance", "superAdmin"] },
  { why: "live readings that change what every screen plays", method: "POST", path: () => "/api/ai/signals", body: () => ({ signal: "rain", value: true }), allow: ["support", "superAdmin"] },
  { why: "taking a colleague out of a company", method: "POST", path: () => "/api/auth/team/remove", body: () => ({ id: "usr-mx-owner-a" }), allow: [], prove: undefined },
  { why: "AI rules for the whole product", method: "PUT", path: () => "/api/ai/guardrails/product", body: () => ({ values: {} }), allow: ["superAdmin"], prove: undefined },
];

for (const row of rows) {
  test(`only ${row.allow.join(", ") || "nobody"} may reach ${row.why} (${row.method})`, async () => {
    for (const role of ROLES.filter((r) => !row.allow.includes(r))) {
      const answer = await send(role, row.method, row.path(), row.body?.());
      assert.ok([401, 403, 404].includes(answer.status), `${role} ${row.method} ${row.path()} answered ${answer.status}: ${answer.text.slice(0, 160)}`);
      if (role === "anon") assert.equal(answer.status, 401, `signed out ${row.method} ${row.path()}`);
    }
    const prove = "prove" in row ? row.prove : row.allow[0];
    if (prove) {
      const answer = await send(prove, row.method, row.path(), row.body?.());
      assert.ok(answer.status >= 200 && answer.status < 300, `${prove} should be let through ${row.method} ${row.path()}: ${answer.status} ${answer.text.slice(0, 160)}`);
    }
  });
}

test("a screen's listing stays in the country that checked its permit", async () => {
  const moved = await send("ownerA", "PUT", `/api/market/listings/${ids.screenSA}`, { dailyAed: 500, country: "AE" });
  assert.equal(moved.status, 422, moved.text.slice(0, 160));
  assert.match(moved.text, /COUNTRY_FIXED/);
});

test("one person can ask for swap suggestions twenty times a minute, and nobody else is held up by it", async () => {
  const ask = (role: "brandA" | "brandB") => send(role, "POST", "/api/market/swaps", { screens: [ids.screenAE], validFrom: inDays(150), validTo: inDays(151) });
  const answers = await Promise.all(Array.from({ length: 25 }, () => ask("brandA")));
  assert.deepEqual([answers.filter((answer) => answer.status === 200).length, answers.filter((answer) => answer.status === 429).length], [20, 5]);
  assert.equal((await ask("brandB")).status, 200);
});

test("many wrong sign-ins sent at once can't get past the limit", async () => {
  const tries = await Promise.all(Array.from({ length: 40 }, () => send("anon", "POST", "/api/auth/login", { email: "burst@synthetic.example", password: "not the password" })));
  const checked = tries.filter((answer) => answer.status === 401).length;
  assert.ok(checked <= 6, `${checked} of 40 were checked`);
  assert.equal(tries.filter((answer) => answer.status === 429).length, 40 - checked);
});

// The web shows these team settings read-only to anyone the server would refuse; it reads the flag from the
// same read, so each flag must match the write rule above for every team role.
const flags = [
  { why: "which office reviews which country", read: "/api/market/regulators", flag: "canChange", allow: ["superAdmin"] },
  { why: "commission rates", read: "/api/market/commission", flag: "canChange", allow: ["finance", "superAdmin"] },
  { why: "switching company checks off", read: "/api/market/company-checks", flag: "canChangeSettings", allow: ["superAdmin"] },
  { why: "a new partner API key", read: "/api/market/partners", flag: "canCreate", allow: ["superAdmin"] },
] as const;
for (const row of flags) {
  test(`the ${row.flag} flag on ${row.read} matches who may change ${row.why}`, async () => {
    const writeRow = rows.find((r) => r.why === row.why)!;
    assert.deepEqual([...writeRow.allow].sort(), [...row.allow].sort(), "the flag and the write rule list the same roles");
    for (const role of ["support", "finance", "superAdmin"] as const) {
      const answer = await send(role, "GET", row.read);
      assert.equal(answer.status, 200, `${role} reads ${row.read}`);
      assert.equal(JSON.parse(answer.text)[row.flag], (row.allow as readonly string[]).includes(role), `${role} ${row.flag}`);
    }
  });
}

test("a stranger can't make the API read a large upload: the sign-in is checked before the body", async () => {
  // Bodies just over each limit: read first, they would be refused as too large (413); unread, as signed out (401).
  const over = (megabytes: number) => JSON.stringify({ title: "x", dataUrl: `data:image/png;base64,${"A".repeat(megabytes * 1024 * 1024 + 1024)}` });
  const big = over(12);
  for (const [path, body] of [["/api/market/submissions", big], ["/api/ai/content-check", over(24)], ["/api/governance/creatives", big], ["/api/market/listings/x/media", big]] as const) {
    const answer = await send("anon", "POST", path, undefined, body);
    assert.equal(answer.status, 401, `${path}: ${answer.text.slice(0, 120)}`);
    assert.match(answer.text, /AUTH_REQUIRED/);
  }
  const partner = await fetch(`${base}/api/partner/orders`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": nextAddress(), authorization: "Partner opk_ptn-none.secret" }, body: big });
  assert.equal(partner.status, 401);
  // Signed in, the same route still takes a body as before.
  assert.notEqual((await send("brandA", "POST", "/api/market/submissions", { title: "" })).status, 401);
});

test("mistakes in the request itself are answered as such, in JSON, without server detail", async () => {
  const unknown = await send("brandA", "GET", "/api/no-such-thing");
  assert.equal(unknown.status, 404);
  assert.deepEqual(JSON.parse(unknown.text), { error: "Not found", code: "NOT_FOUND" });
  const badAddress = await send("ownerA", "GET", "/api/market/screens/%E0%A4%A/calendar");
  assert.equal(badAddress.status, 400);
  assert.equal(JSON.parse(badAddress.text).code, "REQUEST_UNREADABLE");
  const badGzip = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": nextAddress(), "content-encoding": "gzip" }, body: "{}" });
  assert.equal(badGzip.status, 400);
  const text = await badGzip.text();
  assert.doesNotMatch(text, /incorrect header|stack|at \w+ \(/);
  const badJson = await send("anon", "POST", "/api/auth/login", undefined, "{bad");
  assert.equal(JSON.parse(badJson.text).code, "JSON_INVALID");
});

test("the contact form takes a few messages an hour from one address", async () => {
  const from = nextAddress();
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) {
    const response = await fetch(`${base}/api/public/contact`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": from }, body: JSON.stringify({ name: "Synthetic Person", email: "person@synthetic.example", organization: "Synthetic Org", message: `Synthetic message number ${i}` }) });
    statuses.push(response.status);
  }
  // No database here, so accepted messages answer 503; the eleventh and twelfth are refused before that.
  assert.deepEqual(statuses.slice(10), [429, 429]);
  assert.ok(statuses.slice(0, 10).every((status) => status !== 429));
});

test("signing out ends the session on the server, and a changed token is refused", async () => {
  const identity = person("usr-mx-signout", "Advertiser — Brand", "advertiser", "org-mx-signout", "Signout Co");
  rememberIdentity(identity);
  const first = createSession(identity).token;
  const second = createSession(identity).token;
  assert.equal((await fetch(`${base}/api/auth/session`, { headers: { authorization: `Bearer ${first}`, "x-forwarded-for": nextAddress() } })).status, 200);
  assert.equal((await fetch(`${base}/api/auth/logout`, { method: "POST", headers: { authorization: `Bearer ${first}`, "content-type": "application/json", "x-forwarded-for": nextAddress() }, body: "{}" })).status, 204);
  assert.equal((await fetch(`${base}/api/auth/session`, { headers: { authorization: `Bearer ${first}`, "x-forwarded-for": nextAddress() } })).status, 401);
  assert.equal((await fetch(`${base}/api/auth/session`, { headers: { authorization: `Bearer ${second}`, "x-forwarded-for": nextAddress() } })).status, 200);
  const [payload, signature] = second.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload!, "base64url").toString()), role: "Super Admin", organizationId: "org-orkiva" })).toString("base64url");
  assert.equal((await fetch(`${base}/api/auth/session`, { headers: { authorization: `Bearer ${forged}.${signature}`, "x-forwarded-for": nextAddress() } })).status, 401);
});

test("a long saved-account perspective id is accepted, and only an assigned one switches", async () => {
  const identity: DemoIdentity = {
    ...person("usr-mx-switch", "Advertiser — Brand", "advertiser", "org-mx-switch-with-a-long-company-identifier-0001", "Switch Co"),
    perspectives: [
      { id: `membership-${Buffer.from(JSON.stringify(["org-mx-switch-with-a-long-company-identifier-0001", "advertiser", "Advertiser — Brand"])).toString("base64url")}`, label: "Advertiser", role: "Advertiser — Brand", portal: "advertiser", homePath: "/app/advertiser", profile: "Administrator", organizationId: "org-mx-switch-with-a-long-company-identifier-0001", organizationName: "Switch Co" },
      { id: `membership-${Buffer.from(JSON.stringify(["org-mx-switch-with-a-long-company-identifier-0001", "workspace-admin", "Organization Owner"])).toString("base64url")}`, label: "Workspace administration", role: "Organization Owner", portal: "workspace-admin", homePath: "/app/workspace-admin", profile: "Owner", organizationId: "org-mx-switch-with-a-long-company-identifier-0001", organizationName: "Switch Co" },
    ],
  };
  rememberIdentity(identity);
  const token = createSession(identity).token;
  const target = identity.perspectives![1]!.id;
  assert.ok(target.length > 80 && target.includes("_") === /_/.test(target));
  const post = (id: string, bearer = token) => fetch(`${base}/api/auth/perspective`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", "x-forwarded-for": nextAddress() }, body: JSON.stringify({ perspectiveId: id }) });
  const foreign = `membership-${Buffer.from(JSON.stringify(["org-orkiva", "admin", "Super Admin"])).toString("base64url")}`;
  assert.equal((await post(foreign)).status, 403);
  const switched = await post(target);
  assert.equal(switched.status, 200);
  assert.equal(((await switched.json()) as { session: SessionClaims }).session.role, "Organization Owner");
});
