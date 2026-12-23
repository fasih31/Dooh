import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import express from "express";
import { createSession, rememberIdentity, resolveRequestSession, type DemoIdentity, type SessionClaims } from "../../auth/session";
import customersRouter from "../../routes/customers";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { GovernanceError, registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../../marketplace/records";
import { decideSubmission, submitAd } from "../../marketplace/submissions";
import { listInvoices, markInvoicePaid, setListing } from "../../marketplace/commerce";
import { setCommissionDeal } from "../../marketplace/commission";
import { openTicket } from "../../marketplace/assistant";
import { finishSignup, resetAccountsForTests, startSignup } from "../../auth/accounts";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { setCrmStoreForTests } from "../store";
import { addCustomerNote, crmDashboard, customerProfile, customersCsv, isCurrentBooking, listCustomers, scopeOf, updateCustomer } from "../customers";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo.example", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
// Two screen owners. Each has an operator and a manager.
const marina = session({ sub: "usr-marina", name: "Omar", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media", profile: "Operator" });
const marinaBoss = session({ sub: "usr-marina-boss", name: "Hana", role: "Publisher Administrator", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media", profile: "Administrator" });
const desert = session({ sub: "usr-desert", name: "Dina", role: "Publisher Administrator", portal: "publisher", organizationId: "org-desert", organizationName: "Desert Screens", profile: "Administrator" });
// Two brands and an agency.
const northstar = session({ sub: "usr-northstar", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail", profile: "Owner" });
const harbor = session({ sub: "usr-harbor", name: "Rami", role: "Campaign Manager", portal: "advertiser", organizationId: "org-harbor", organizationName: "=Harbor Coffee", profile: "Owner" });
const atlas = session({ sub: "usr-atlas", name: "Noor", role: "Agency Administrator", portal: "agency", organizationId: "org-atlas", organizationName: "Atlas Media", profile: "Administrator" });
const team = session({ sub: "usr-admin", name: "Ava", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA", profile: "Administrator" });

const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-crm-test")]).toString("base64")}`;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();

useTestTransport(async () => undefined);

beforeEach(() => {
  resetAccountsForTests();
  clearMemoryOutboxForTests();
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  setCrmStoreForTests(null);
});

async function listedScreen(by: SessionClaims, area: string) {
  const { screen } = await registerScreen(by, { name: `Screen ${area}`, area, venue: "Mall", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(by, screen.id, { dailyAed: 500, slots: 4 });
  return screen.id;
}

/** Northstar books Marina's screen (approved and paid); Harbor books Desert's screen (waiting). */
async function market() {
  const marinaScreen = await listedScreen(marina, "Dubai Marina");
  const desertScreen = await listedScreen(desert, "Al Barsha");
  const sent = await submitAd(northstar, { title: "Winter sale", dataUrl: png, screens: [marinaScreen], validFrom: inDays(1), validTo: inDays(5) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const [invoice] = await listInvoices(northstar);
  await markInvoicePaid(team, invoice!.id, { reference: "TRF-1001" });
  await submitAd(harbor, { title: "Coffee week", dataUrl: png, screens: [desertScreen], validFrom: inDays(2), validTo: inDays(4) });
  return { marinaScreen, desertScreen, invoice: invoice! };
}

test("each signed-in person gets their own list, decided on the server", async () => {
  await market();
  assert.deepEqual(await scopeOf(team), { level: "team", listOwner: "org-orkiva" });
  assert.deepEqual(await scopeOf(marina), { level: "company", listOwner: "org-marina" });
  assert.deepEqual(await scopeOf(northstar), { level: "none", companyKind: "brand" });
  assert.deepEqual(await scopeOf(atlas), { level: "none", companyKind: "agency" });
  await assert.rejects(scopeOf(regulator), (error: unknown) => error instanceof GovernanceError && error.status === 403);
  // A screen owner's company owner signs in to workspace administration: still the owner's list.
  const marinaOwner = session({ sub: "usr-marina-owner", role: "Organization Owner", portal: "workspace-admin", organizationId: "org-marina", organizationName: "Marina Media", profile: "Owner" });
  assert.deepEqual(await scopeOf(marinaOwner), { level: "company", listOwner: "org-marina" });
  // Brands and agencies see why there is no list, and can't open one.
  assert.deepEqual(await crmDashboard(northstar), { level: "none", companyKind: "brand" });
  await assert.rejects(listCustomers(atlas, {}), /Agencies have no customer list yet/);
  await assert.rejects(customerProfile(northstar, "org-marina"), (error: unknown) => error instanceof GovernanceError && error.code === "NO_CUSTOMERS");
});

test("the ORKIVA team's list has every onboarded company, with filters, sorting and pages", async () => {
  await market();
  await setCommissionDeal(team, "org-marina", { kind: "owner", percent: 10, name: "Marina Media", note: "Launch deal" });
  await openTicket(harbor, { subject: "Invoice question", message: "Where is my invoice?" });
  const all = await listCustomers(team, {});
  const ids = all.rows.map((row) => row.id).sort();
  assert.deepEqual(ids, ["org-desert", "org-harbor", "org-marina", "org-northstar"], "the ORKIVA team itself is not a customer");
  const marinaRow = all.rows.find((row) => row.id === "org-marina")!;
  assert.equal(marinaRow.type, "owner");
  assert.equal(marinaRow.screens, 1);
  assert.equal(marinaRow.bookings, 1);
  assert.equal(marinaRow.currentBookings, 1, "a booking still to come counts as current");
  assert.deepEqual(marinaRow.countries, ["AE"]);
  const northstarRow = all.rows.find((row) => row.id === "org-northstar")!;
  assert.equal(northstarRow.type, "brand");
  assert.ok((northstarRow.value.AED ?? 0) > 0, "what the brand paid is its booking value");
  const harborRow = all.rows.find((row) => row.id === "org-harbor")!;
  assert.equal(harborRow.openTickets, 1);
  assert.ok(harborRow.attention.includes("support_open"));

  assert.deepEqual((await listCustomers(team, { type: "owner" })).rows.map((r) => r.id).sort(), ["org-desert", "org-marina"]);
  assert.deepEqual((await listCustomers(team, { q: "north" })).rows.map((r) => r.id), ["org-northstar"]);
  assert.equal((await listCustomers(team, { country: "SA" })).total, 0);
  assert.equal((await listCustomers(team, { attention: "support_open" })).rows[0]!.id, "org-harbor");
  const paged = await listCustomers(team, { sort: "name", dir: "desc", pageSize: "5", page: "1" });
  assert.equal(paged.rows[0]!.id, "org-northstar", "sorted by name, last first");
  assert.equal(paged.pages, 1);
  assert.deepEqual(paged.facets.types, ["owner", "brand", "agency", "government"]);

  const profile = await customerProfile(team, "org-marina");
  assert.equal(profile.deals?.ownPercent, 10, "the deal is read from the commission settings");
  assert.equal(profile.deals?.note, "Launch deal");
  assert.equal(profile.bookings.length, 1);
  assert.equal(profile.bookings[0]!.payment, "paid");
  assert.ok(profile.onboarding?.find((step) => step.id === "listed")?.done);
  assert.equal((await customerProfile(team, "org-harbor")).support?.[0]?.subject, "Invoice question");

  const dashboard = await crmDashboard(team);
  assert.equal(dashboard.level, "team");
  if (dashboard.level !== "team") return;
  assert.equal(dashboard.totals.customers, 4);
  assert.equal(dashboard.totals.openTickets, 1);
  assert.deepEqual(dashboard.byType, { owner: 2, brand: 2 });
  assert.ok((dashboard.value.AED ?? 0) > 0);
  assert.ok(dashboard.recent.some((item) => item.kind === "booking" && item.label === "Winter sale"));
});

test("a screen owner sees only the brands that booked its own screens", async () => {
  await market();
  const mine = await listCustomers(marina, {});
  assert.deepEqual(mine.rows.map((row) => row.id), ["org-northstar"]);
  assert.equal(mine.rows[0]!.name, "Northstar Retail");
  assert.ok((mine.rows[0]!.value.AED ?? 0) > 0, "only Marina's own screen time");
  assert.equal(mine.rows[0]!.currentBookings, 1);
  assert.deepEqual((await listCustomers(desert, {})).rows.map((row) => row.id), ["org-harbor"]);
  // Someone else's customer, or a company that never booked: the same not-found answer.
  for (const id of ["org-harbor", "org-desert", "org-nobody"]) {
    await assert.rejects(customerProfile(marina, id), (error: unknown) => error instanceof GovernanceError && error.code === "CUSTOMER_NOT_FOUND");
    await assert.rejects(addCustomerNote(marina, id, { body: "Trying to peek" }), (error: unknown) => error instanceof GovernanceError && error.status === 404);
    await assert.rejects(updateCustomer(marinaBoss, id, { stage: "key" }), (error: unknown) => error instanceof GovernanceError && error.status === 404);
  }
  const profile = await customerProfile(marina, "org-northstar");
  assert.equal(profile.contacts, null, "a brand's people stay private to the brand and ORKIVA");
  assert.equal(profile.deals, null);
  assert.equal(profile.support, null);
  assert.ok(profile.bookings.every((b) => b.screens === 1));
  const dashboard = await crmDashboard(marina);
  assert.equal(dashboard.level, "company");
  if (dashboard.level === "company") assert.equal(dashboard.totals.customers, 1);
});

test("notes, stages and tags stay inside the list they were written in", async () => {
  await market();
  // Northstar books a Desert screen too, so both owners have Northstar on their lists.
  const desertScreen = (await governanceStore().listScreens()).find((s) => s.ownerOrganizationId === "org-desert")!.id;
  await submitAd(northstar, { title: "Second", dataUrl: png, screens: [desertScreen], validFrom: inDays(6), validTo: inDays(8) });
  assert.ok((await listCustomers(desert, {})).rows.some((row) => row.id === "org-northstar"));

  const written = await addCustomerNote(marina, "org-northstar", { body: "Wants the same slot every Ramadan" });
  assert.equal(written.note.by, "Omar");
  await assert.rejects(addCustomerNote(marina, "org-northstar", { body: " " }), /Write a note first/);
  assert.equal((await customerProfile(marina, "org-northstar")).notes.length, 1);
  assert.equal((await customerProfile(desert, "org-northstar")).notes.length, 0, "Desert never sees Marina's notes");
  assert.equal((await customerProfile(team, "org-northstar")).notes.length, 0, "nor does the ORKIVA team");

  // Stage and tags: managers only, and only the stages of this list.
  await assert.rejects(updateCustomer(marina, "org-northstar", { stage: "key" }), (error: unknown) => error instanceof GovernanceError && error.code === "CRM_MANAGERS_ONLY");
  await assert.rejects(updateCustomer(marinaBoss, "org-northstar", { stage: "onboarding" }), /Pick one of the stages/);
  await assert.rejects(updateCustomer(marinaBoss, "org-northstar", { tags: "vip" }), /as a list/);
  const updated = await updateCustomer(marinaBoss, "org-northstar", { stage: "key", tags: ["Ramadan", "ramadan", " VIP ", ""] });
  assert.equal(updated.customer.stage, "key");
  assert.equal(updated.customer.stageSet, true);
  assert.deepEqual(updated.customer.tags, ["Ramadan", "VIP"]);
  assert.deepEqual((await listCustomers(marina, { tag: "vip" })).rows.map((r) => r.id), ["org-northstar"]);
  assert.equal((await listCustomers(desert, { tag: "vip" })).total, 0, "tags are per list");
  assert.notEqual((await listCustomers(desert, {})).rows.find((r) => r.id === "org-northstar")!.stage, "key");
  const timeline = (await customerProfile(marina, "org-northstar")).activity.map((item) => item.kind);
  assert.ok(timeline.includes("stage") && timeline.includes("tags") && timeline.includes("note") && timeline.includes("booking"));
  // Clearing the stage goes back to the worked-out one.
  assert.equal((await updateCustomer(marinaBoss, "org-northstar", { stage: null })).customer.stageSet, false);

  // The team's own list keeps its own stages; every change is in the activity record, without the note's words.
  await updateCustomer(team, "org-marina", { stage: "at_risk" });
  const actions = await governanceStore().listActions(50);
  assert.ok(actions.some((a) => a.action === "crm.note_added" && a.subject === "org-northstar"));
  assert.ok(actions.some((a) => a.action === "crm.stage_changed" && a.subject === "org-marina"));
  assert.ok(!JSON.stringify(actions).includes("same slot every Ramadan"), "the note's words are not copied into the activity record");
});

test("the CSV export has every matching row and can't run formulas", async () => {
  await market();
  const csv = await customersCsv(team, { type: "brand" });
  const lines = csv.trim().split("\n");
  assert.equal(lines.length, 3, "header and the two brands");
  assert.ok(lines[0]!.startsWith("id,name,type,status,countries,stage,tags"));
  assert.ok(lines.some((line) => line.includes("'=Harbor Coffee")), "a name starting with = is made safe");
  const own = await customersCsv(marina, {});
  assert.equal(own.trim().split("\n").length, 2);
  assert.ok(!own.includes("org-harbor"), "only Marina's own customers");
  await assert.rejects(customersCsv(northstar, {}), /no customer list/);
});

test("companies that signed up are on the team's list with their type and people, even before they book", async () => {
  const phrase = "blue-lantern-harbour-42";
  const signUp = async (email: string, accountType: "advertiser" | "agency" | "publisher", company: string) => {
    await startSignup({ name: "Sara Khan", email, company, accountType, password: phrase, acceptTerms: true });
    const mail = [...memoryOutboxForTests()].reverse().find((m) => m.to === email && m.text.includes("/auth/verify-email"));
    const token = mail!.text.match(/\/auth\/verify-email#token=([A-Za-z0-9_-]+)/)![1]!;
    return finishSignup({ token, password: phrase });
  };
  const agency = await signUp("sara@agency.example", "agency", "Blue Agency");
  const owner = await signUp("lee@screens.example", "publisher", "Lee Screens");
  const rows = (await listCustomers(team, {})).rows;
  const agencyRow = rows.find((row) => row.id === agency.session.organizationId)!;
  assert.equal(agencyRow.type, "agency");
  assert.equal(agencyRow.people, 1);
  assert.equal(agencyRow.check, "missing");
  assert.equal(agencyRow.stage, "new", "just signed up, nothing else done yet");
  assert.equal(rows.find((row) => row.id === owner.session.organizationId)!.type, "owner");
  assert.deepEqual((await customerProfile(team, agency.session.organizationId)).contacts, [{ name: "Sara Khan", email: "sara@agency.example", roles: ["Agency Administrator", "Organization Owner"] }]);
  assert.deepEqual(await scopeOf(agency.session), { level: "none", companyKind: "agency" });
});

test("the list keeps the page size and the page asked for within bounds", async () => {
  await market();
  const first = await listCustomers(team, { sort: "name", pageSize: "2", page: "1" });
  assert.equal(first.pageSize, 5, "never fewer than 5 rows a page");
  const last = await listCustomers(team, { page: "999" });
  assert.equal(last.page, last.pages, "a page past the end shows the last one");
  const big = await listCustomers(team, { pageSize: "10000" });
  assert.equal(big.pageSize, 100, "never more than 100 rows a page");
  // Unknown sorts and filters fall back instead of failing.
  assert.equal((await listCustomers(team, { sort: "password", dir: "sideways" })).total, 4);
});

// ------------------------------------------------------------------ the addresses (routes/customers.ts)

const person = (sub: string, role: string, portal: DemoIdentity["portal"], organizationId: string, organizationName: string): DemoIdentity => ({
  sub, email: `${sub}@demo.example`, name: sub, initials: "X", password: "", role, portal, organizationId, organizationName, homePath: "/",
});
function tokenFor(identity: DemoIdentity): string {
  rememberIdentity(identity);
  return createSession(identity).token;
}

const app = express();
app.use(express.json());
app.use("/api", resolveRequestSession, customersRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
async function call(token: string | null, method: "GET" | "POST" | "PUT", path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = response.headers.get("content-type") ?? "";
  return { status: response.status, type, disposition: response.headers.get("content-disposition") ?? "", body: type.includes("json") ? await response.json() as Record<string, unknown> : await response.text() };
}

test("the addresses need a session and pick the list from it, never from the request", async () => {
  await market();
  assert.equal((await call(null, "GET", "/crm/dashboard")).status, 401);
  assert.equal((await call(null, "GET", "/crm/customers")).status, 401);

  const marinaToken = tokenFor(person("usr-route-marina", "Publisher Operations User", "publisher", "org-marina", "Marina Media"));
  // Asking for another company's list in the address changes nothing.
  for (const query of ["", "?organizationId=org-desert", "?listOwner=org-desert&level=team", "?owner=org-orkiva"]) {
    const answer = await call(marinaToken, "GET", `/crm/customers${query}`);
    assert.equal(answer.status, 200, query);
    assert.deepEqual((answer.body as { rows: Array<{ id: string }> }).rows.map((row) => row.id), ["org-northstar"], query);
  }
  // Another owner's customer, or a company that is not a customer at all: not found, nothing about it.
  const peek = await call(marinaToken, "GET", "/crm/customers/org-harbor");
  assert.equal(peek.status, 404);
  assert.ok(!JSON.stringify(peek.body).includes("Harbor"));
  assert.equal((await call(marinaToken, "POST", "/crm/customers/org-harbor/notes", { body: "peek" })).status, 404);

  // Notes: anyone on the list. Stage and tags: managers only.
  const note = await call(marinaToken, "POST", "/crm/customers/org-northstar/notes", { body: "Asked about Ramadan slots" });
  assert.equal(note.status, 201);
  const stage = await call(marinaToken, "PUT", "/crm/customers/org-northstar", { stage: "key" });
  assert.equal(stage.status, 403);
  assert.equal((stage.body as { code: string }).code, "CRM_MANAGERS_ONLY");
  const bossToken = tokenFor(person("usr-route-marina-boss", "Publisher Administrator", "publisher", "org-marina", "Marina Media"));
  const saved = await call(bossToken, "PUT", "/crm/customers/org-northstar", { stage: "key", tags: ["VIP"] });
  assert.equal(saved.status, 200);
  assert.equal((saved.body as { customer: { stage: string } }).customer.stage, "key");
  // Northstar never booked Desert's screens here, so Desert can't open it, even by its address.
  const desertToken = tokenFor(person("usr-route-desert", "Publisher Administrator", "publisher", "org-desert", "Desert Screens"));
  assert.equal((await call(desertToken, "GET", "/crm/customers/org-northstar")).status, 404, "Northstar never booked Desert's screens");

  // Brands are told they have no list; government offices can't open customer management.
  const brandToken = tokenFor(person("usr-route-northstar", "Campaign Manager", "advertiser", "org-northstar", "Northstar Retail"));
  assert.deepEqual((await call(brandToken, "GET", "/crm/dashboard")).body, { level: "none", companyKind: "brand" });
  const brandList = await call(brandToken, "GET", "/crm/customers");
  assert.equal(brandList.status, 403);
  assert.equal((brandList.body as { code: string }).code, "NO_CUSTOMERS");
  const regulatorToken = tokenFor(person("usr-route-regulator", "Regulator", "compliance", "org-demo-authority", "Demo Advertising Authority"));
  assert.equal((await call(regulatorToken, "GET", "/crm/dashboard")).status, 403);
});

test("the team downloads its whole list as a CSV file", async () => {
  await market();
  const teamToken = tokenFor(person("usr-route-team", "ORKIVA Platform Administrator", "admin", "org-orkiva", "ORKIVA"));
  const answer = await call(teamToken, "GET", "/crm/customers?format=csv&type=owner");
  assert.equal(answer.status, 200);
  assert.ok(answer.type.startsWith("text/csv"));
  assert.match(answer.disposition, /^attachment; filename="customers-\d{4}-\d{2}-\d{2}\.csv"$/);
  const lines = String(answer.body).trim().split("\n");
  assert.equal(lines.length, 3, "header and the two screen owners");
  const dashboard = await call(teamToken, "GET", "/crm/dashboard");
  assert.equal((dashboard.body as { level: string }).level, "team");
  const profile = await call(teamToken, "GET", "/crm/customers/org-marina");
  assert.equal(profile.status, 200);
  assert.equal((profile.body as { customer: { id: string } }).customer.id, "org-marina");
});

test("a booking counts as current while it waits or runs, and not once it has ended or been released", () => {
  const now = new Date("2027-03-10T12:00:00Z");
  const row = (status: string, to: string) => ({ id: "b", status, data: { to } }) as unknown as Parameters<typeof isCurrentBooking>[0];
  assert.equal(isCurrentBooking(row("held", "2027-03-01T00:00:00Z"), now), true, "waiting for approval has not run yet");
  assert.equal(isCurrentBooking(row("confirmed", "2027-03-20T00:00:00Z"), now), true);
  assert.equal(isCurrentBooking(row("confirmed", "2027-03-09T00:00:00Z"), now), false, "its last day has passed");
  assert.equal(isCurrentBooking(row("released", "2027-03-20T00:00:00Z"), now), false);
});
