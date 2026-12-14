import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { awaitingPayment, registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { clearMemoryOutboxForTests, memoryOutboxForTests } from "../../email/mailer";
import { recordStore, setRecordStoreForTests } from "../records";
import { cancelSubmission, decideSubmission, listSubmissions, repeatAd, submitAd, type Submission } from "../submissions";
import { listBookings, setListing, type Booking } from "../commerce";
import { setMyRules } from "../brand-safety";
import * as rules from "../workflow-rules";
import {
  applyWaivers, createWorkflow, decideSignoff, deleteWorkflow, mySignoffs, runWorkflowSweep, setPeopleLookupForTests, setWorkflowEnabled,
  setWorkflowFaultsForTests, updateWorkflow, workflowRuns, workflowsView,
} from "../workflows";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo.example", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-owner", name: "Omar", email: "omar@screens.example", role: "Publisher Operations User", portal: "publisher", organizationId: "org-screens", organizationName: "Gulf Screens", profile: "Owner" });
// The brand: Mara sends ads, Lina and Sami are managers, Fay is in finance.
const mara = session({ sub: "usr-mara", name: "Mara", email: "mara@brand.example", role: "Campaign Manager", portal: "advertiser", organizationId: "org-brand", organizationName: "Desert Cafe", profile: "Operator" });
const lina = session({ sub: "usr-lina", name: "Lina", email: "lina@brand.example", role: "Organization Owner", portal: "workspace-admin", organizationId: "org-brand", organizationName: "Desert Cafe", profile: "Owner" });
const sami = session({ sub: "usr-sami", name: "Sami", email: "sami@brand.example", role: "Campaign Manager", portal: "advertiser", organizationId: "org-brand", organizationName: "Desert Cafe", profile: "Administrator" });
const fay = session({ sub: "usr-fay", name: "Fay", email: "fay@brand.example", role: "Finance / Billing User", portal: "finance", organizationId: "org-brand", organizationName: "Desert Cafe", profile: "Specialist" });
const otherBrand = session({ sub: "usr-other", name: "Oz", email: "oz@other.example", role: "Organization Owner", portal: "advertiser", organizationId: "org-other", organizationName: "Other Brand", profile: "Owner" });
const team = session({ sub: "usr-ava", name: "Ava", email: "ava@orkiva.example", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA", profile: "Administrator" });
const teamTwo = session({ sub: "usr-ben", name: "Ben", email: "ben@orkiva.example", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA", profile: "Administrator" });

const person = (s: SessionClaims) => ({ id: s.sub, name: s.name, email: s.email, roles: [s.role], manager: s.profile === "Owner" || s.profile === "Administrator" });
const PEOPLE: Record<string, Array<ReturnType<typeof person>>> = {
  "org-brand": [mara, lina, sami, fay].map(person),
  "org-other": [otherBrand].map(person),
  "org-orkiva": [team, teamTwo].map(person),
  "org-screens": [owner].map(person),
};

const DAY = 86_400_000;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();
const dayIn = (days: number) => uaeToday(new Date(startedAt + days * DAY));

function png(tag = "picture") {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(1920, 16); head.writeUInt32BE(1080, 20);
  return `data:image/png;base64,${Buffer.concat([head, Buffer.from(tag)]).toString("base64")}`;
}

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  setWorkflowFaultsForTests({});
  setPeopleLookupForTests(async (organizationId) => PEOPLE[organizationId] ?? []);
  clearMemoryOutboxForTests();
});

async function listed(name: string, dailyAed = 500) {
  const made = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: dayIn(300) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed });
  return made.screen.id;
}
const send = (who: SessionClaims, screen: string, title = "Winter sale", days = 4) =>
  submitAd(who, { title, copy: "Half price", dataUrl: png(title), screens: [screen], validFrom: inDays(1), validTo: inDays(1 + days) });
const booking = async (sub: { data: Submission }) => (await recordStore().get<Booking>("booking", sub.data.bookingId!))!;
const signOff = { kind: "require_approval", steps: [{ kind: "managers" }] };

// ------------------------------------------------------------------ the pure engine

test("conditions compare amounts across the pegged Gulf currencies and treat unknown facts as not matched", () => {
  const over = { kind: "amount_over", amount: 50_000, currency: "AED" } as const;
  assert.equal(rules.checkCondition(over, { amount: 50_001, currency: "AED" }).matched, true);
  assert.equal(rules.checkCondition(over, { amount: 49_000, currency: "AED" }).matched, false);
  // AED 50,000 is about SAR 51,055: a Saudi booking of SAR 51,000 is under, SAR 51,100 is over.
  assert.equal(rules.checkCondition(over, { amount: 51_000, currency: "SAR" }).matched, false);
  assert.equal(rules.checkCondition(over, { amount: 51_100, currency: "SAR" }).matched, true);
  assert.deepEqual(rules.checkCondition(over, {}), { kind: "amount_over", matched: false, unknown: true });
  assert.equal(rules.checkCondition({ kind: "brand_trusted", approved: 3 }, { approvedWithUs: 3 }).matched, true);
  assert.equal(rules.checkCondition({ kind: "brand_new", approved: 1 }, { approvedWithUs: 0 }).matched, true);
  assert.equal(rules.checkCondition({ kind: "ai_clear" }, { aiVerdict: "needs_changes" }).matched, false);
  assert.equal(rules.checkCondition({ kind: "area_is", areas: ["dubai marina"] }, { screens: [{ id: "s", area: "Dubai Marina" }] }).matched, true);
  assert.equal(rules.checkCondition({ kind: "ends_within", days: 3 }, { endsAt: inDays(2) }).matched, true);
  assert.equal(rules.checkCondition({ kind: "ends_within", days: 3 }, { endsAt: inDays(-1) }).matched, false);
  assert.equal(rules.checkConditions([over, { kind: "country_is", countries: ["SA"] }], { amount: 60_000, currency: "AED", country: "AE" }).matched, false);
  assert.equal(rules.checkConditions([], {}).matched, true);
});

const ctx = (space: rules.WorkflowSpace, people = PEOPLE["org-brand"]!): rules.CheckContext => ({ space, people, ownScreens: ["scr-1"], topics: ["alcohol", "gambling"], countries: ["AE", "SA", "QA"] });

test("a workflow can't skip a locked step, and stays inside the limits", () => {
  const base = { name: "Big ads", trigger: "ad_sent", conditions: [], actions: [signOff] };
  assert.ok(rules.readWorkflow(base, ctx("brands")));
  const refuse = (input: unknown, code: string, space: rules.WorkflowSpace = "brands") =>
    assert.throws(() => rules.readWorkflow(input, ctx(space)), (error: unknown) => (error as rules.WorkflowInputError).code === code);
  refuse({ ...base, actions: [{ kind: "skip_payment" }] }, "LOCKED_STEP");
  refuse({ ...base, actions: [{ kind: "bypass_review" }] }, "LOCKED_STEP");
  refuse({ ...base, skip_regulator: true }, "LOCKED_STEP");
  refuse({ ...base, actions: [{ kind: "approve_ad" }] }, "LOCKED_STEP");
  // Owners auto-accept only on their own side; brands can't, and nobody approves for the regulator.
  refuse({ ...base, trigger: "ad_sent", actions: [{ kind: "auto_approve" }] }, "ACTION_INVALID");
  refuse({ ...base, trigger: "ad_for_my_screens", actions: [signOff] }, "ACTION_INVALID", "owners");
  refuse({ ...base, trigger: "company_check_sent" }, "TRIGGER_INVALID");
  refuse({ ...base, name: "x".repeat(81) }, "NAME_TOO_LONG");
  refuse({ ...base, name: "Big <b>ads</b>" }, "NAME_INVALID");
  refuse({ ...base, conditions: Array.from({ length: 6 }, () => ({ kind: "ai_clear" })) }, "CONDITIONS_TOO_MANY");
  refuse({ ...base, actions: [signOff, { kind: "notify", to: [{ kind: "managers" }] }, { kind: "notify", to: [{ kind: "everyone" }] }, { kind: "notify", to: [{ kind: "everyone" }] }] }, "ACTIONS_TOO_MANY");
  refuse({ ...base, actions: [{ kind: "require_approval", steps: [{ kind: "managers" }, { kind: "managers" }, { kind: "managers" }] }] }, "STEPS_INVALID");
  refuse({ ...base, actions: [{ kind: "require_approval", steps: [{ kind: "member", memberId: "usr-lina" }, { kind: "member", memberId: "usr-lina" }] }] }, "STEPS_SAME_PERSON");
  // People from another company can never be named.
  refuse({ ...base, actions: [{ kind: "require_approval", steps: [{ kind: "member", memberId: "usr-other" }] }] }, "PERSON_NOT_IN_COMPANY");
  refuse({ ...base, actions: [{ kind: "notify", to: [{ kind: "role", role: "Regulator" }] }] }, "ROLE_NOT_IN_COMPANY");
  refuse({ ...base, trigger: "ad_for_my_screens", conditions: [{ kind: "screen_is", screens: ["scr-not-mine"] }], actions: [{ kind: "auto_approve" }] }, "SCREEN_INVALID", "owners");
  const clean = rules.readWorkflow({ ...base, extra: "dropped", enabled: true }, ctx("brands"));
  assert.equal("extra" in clean, false);
  assert.equal(clean.enabled, true);
});

test("every template is valid for its own side", () => {
  for (const space of rules.WORKFLOW_SPACES) {
    const list = rules.templatesFor(space);
    assert.ok(list.length >= 3 && list.length <= 5, `${space} has 3 to 5 templates`);
    for (const template of list) {
      const read = rules.readWorkflow({ name: template.name, trigger: template.trigger, conditions: template.conditions, actions: template.actions }, ctx(space));
      assert.equal(read.enabled, false, "templates are added switched off");
      assert.ok(!/[—–]|certified/i.test(`${template.name} ${template.description}`), "plain words, no dashes");
    }
  }
});

test("owners' auto rule never lifts kids protections", () => {
  const check = {
    blockedScreens: [{ id: "a", name: "A", owner: "O", reasons: ["r"] }, { id: "b", name: "B", owner: "O", reasons: ["r"] }],
    findings: [
      { id: "owner-words-org", level: "blocked" as const, from: "owner" as const, title: "t", detail: "d", screens: [{ id: "a", name: "A" }, { id: "b", name: "B" }] },
      { id: "kids-alcohol", level: "blocked" as const, from: "owner" as const, title: "t", detail: "d", screens: [{ id: "b", name: "B" }] },
    ],
    media: null, summary: "",
  };
  const after = applyWaivers(check, [{ screenId: "a", ownerOrganizationId: "o", workflowId: "w" }, { screenId: "b", ownerOrganizationId: "o", workflowId: "w" }]);
  assert.deepEqual(after.blockedScreens.map((s) => s.id), ["b"]);
  assert.ok(after.findings.some((f) => f.id === "owner-allowed" && f.screens.length === 1 && f.screens[0]!.id === "a"));
  assert.ok(after.findings.some((f) => f.id === "kids-alcohol"));
});

// ------------------------------------------------------------------ the flow

test("a brand's sign-off holds the ad away from the regulator and owners until signed", async () => {
  const screen = await listed("Lift Lobby");
  await assert.rejects(createWorkflow(mara, { name: "Managers sign", trigger: "ad_sent", actions: [signOff] }), /Only managers/);
  const wf = await createWorkflow(lina, { name: "Managers sign", trigger: "ad_sent", actions: [signOff], enabled: true });
  assert.equal(wf.enabled, true);

  const ad = await send(mara, screen);
  assert.equal(ad.status, "signoff");
  assert.ok(Date.parse(ad.data.signoff!.expiresAt) - Date.now() <= rules.SIGNOFF_HOURS * 3_600_000 + 1_000);
  assert.equal((await booking(ad)).status, "held");

  // Nobody outside the brand sees it yet.
  assert.equal((await listSubmissions(regulator)).some((row) => row.id === ad.id), false);
  await assert.rejects(decideSubmission(regulator, ad.id, { decision: "approve" }), /not found/);
  assert.equal((await listBookings(owner)).some((row) => row.id === ad.data.bookingId), false);
  await assert.rejects(repeatAd(mara, ad.id, { validFrom: inDays(10), validTo: inDays(12) }), /sign-off/);
  const own = (await listSubmissions(mara)).find((row) => row.id === ad.id)!;
  assert.equal(own.data.signoff!.gates[0]!.workflowName, "Managers sign");

  // Mara sent it, so she can't sign it; Lina can.
  const forMara = await mySignoffs(mara);
  assert.equal(forMara.mine.length, 0);
  assert.equal(forMara.others[0]!.reason, "sent_it");
  const step = (await mySignoffs(lina)).mine[0]!;
  await assert.rejects(decideSignoff(mara, step.id, { decision: "approve" }), /someone else/);
  await assert.rejects(decideSignoff(fay, step.id, { decision: "approve" }), /for someone else/);
  await assert.rejects(decideSignoff(otherBrand, step.id, { decision: "approve" }), /not found/);
  const done = await decideSignoff(lina, step.id, { decision: "approve" });
  assert.equal(done.submission.status, "waiting");

  const now = (await recordStore().get<Submission>("submission", ad.id))!;
  assert.equal(now.data.signoff!.state, "cleared");
  assert.ok(now.data.reviewFrom);
  assert.equal((await listSubmissions(regulator)).some((row) => row.id === ad.id), true);
  assert.equal((await listBookings(owner)).some((row) => row.id === ad.data.bookingId), true);
  const approved = await decideSubmission(regulator, ad.id, { decision: "approve" });
  assert.equal(approved.status, "approved");

  const runs = await workflowRuns(lina);
  const run = runs.runs.find((r) => r.workflowId === wf.id)!;
  assert.equal(run.outcome, "approved");
  assert.equal(run.signedOff![0]!.name, "Lina");
});

test("two steps go in order, to two different people", async () => {
  const screen = await listed("Atrium");
  await createWorkflow(lina, { name: "Manager then finance", trigger: "ad_sent", actions: [{ kind: "require_approval", steps: [{ kind: "managers" }, { kind: "managers" }] }], enabled: true });
  const ad = await send(mara, screen);
  const step = (await mySignoffs(lina)).mine[0]!;
  assert.equal(step.stepCount, 2);
  await decideSignoff(lina, step.id, { decision: "approve" });
  await assert.rejects(decideSignoff(lina, step.id, { decision: "approve" }), /signed the step before/);
  assert.equal((await recordStore().get<Submission>("submission", ad.id))!.status, "signoff");
  const second = await decideSignoff(sami, step.id, { decision: "approve" });
  assert.equal(second.submission.status, "waiting");
});

test("a decline sends the ad back with a note and releases the held screens", async () => {
  const screen = await listed("Food Court");
  await createWorkflow(lina, { name: "Managers sign", trigger: "ad_sent", actions: [signOff], enabled: true });
  const ad = await send(mara, screen);
  const step = (await mySignoffs(lina)).mine[0]!;
  await assert.rejects(decideSignoff(lina, step.id, { decision: "decline" }), /Say why/);
  await decideSignoff(lina, step.id, { decision: "decline", note: "Use the new logo" });
  const after = (await recordStore().get<Submission>("submission", ad.id))!;
  assert.equal(after.status, "cancelled");
  assert.equal(after.data.signoff!.state, "declined");
  assert.equal(after.data.signoff!.endedNote, "Use the new logo");
  assert.equal((await booking(ad)).status, "released");
  assert.ok(memoryOutboxForTests().some((email) => email.to === "mara@brand.example" && /Not sent on/.test(email.subject)));
  await assert.rejects(decideSignoff(sami, step.id, { decision: "approve" }), /already finished/);
});

test("a sign-off that runs out cancels the ad and releases the screens; cancelling closes the steps", async () => {
  const screen = await listed("Parking");
  await createWorkflow(lina, { name: "Managers sign", trigger: "ad_sent", actions: [signOff], enabled: true });
  const ad = await send(mara, screen);
  const swept = await runWorkflowSweep(new Date(Date.now() + (rules.SIGNOFF_HOURS + 1) * 3_600_000));
  assert.equal(swept.expired, 1);
  const after = (await recordStore().get<Submission>("submission", ad.id))!;
  assert.equal(after.status, "cancelled");
  assert.equal(after.data.signoff!.state, "expired");
  assert.equal((await booking(ad)).status, "released");

  const second = await send(mara, screen, "Spring sale");
  await cancelSubmission(mara, second.id);
  assert.equal((await booking(second)).status, "released");
  assert.equal((await mySignoffs(lina)).mine.length, 0);
});

test("the ORKIVA team's second approver comes before the regulator, and payment still comes before the ad plays", async () => {
  const screen = await listed("Tower Screen", 20_000);
  await assert.rejects(createWorkflow(mara, { template: "team-second-approver" }), /Only managers/);
  const wf = await createWorkflow(team, { template: "team-second-approver" });
  assert.equal(wf.enabled, false);
  await setWorkflowEnabled(team, wf.id, true);

  const small = await send(mara, (await listed("Small", 100)), "Small ad", 2);
  assert.equal(small.status, "waiting", "under AED 50,000 goes straight to review");

  const big = await send(mara, screen, "Big ad", 3);
  assert.ok(big.data.price!.totalAed > 50_000);
  assert.equal(big.status, "signoff");
  assert.equal(big.data.signoff!.gates[0]!.side, "team");
  // The brand sees a team check, with no team names.
  const forBrand = (await listSubmissions(mara)).find((row) => row.id === big.id)!;
  assert.equal(forBrand.data.signoff!.gates[0]!.workflowName, undefined);
  assert.equal((await listSubmissions(regulator)).some((row) => row.id === big.id), false);

  const step = (await mySignoffs(teamTwo)).mine[0]!;
  assert.equal(step.brandName, "Desert Cafe");
  await decideSignoff(teamTwo, step.id, { decision: "approve" });
  const approved = await decideSubmission(regulator, big.id, { decision: "approve" });
  assert.ok(approved.data.invoiceId, "an invoice is issued");
  const approval = (await governanceStore().listApprovals()).find((row) => row.claims.permitRef === big.id)!;
  assert.equal(await awaitingPayment(approval), true, "the ad doesn't play until it is paid");
});

test("companies only see and change their own workflows, runs and sign-offs; alerts email only their own people", async () => {
  const screen = await listed("Lobby");
  const wf = await createWorkflow(lina, { name: "Tell everyone", trigger: "ad_sent", actions: [{ kind: "notify", to: [{ kind: "everyone" }], email: true }], enabled: true });
  await createWorkflow(otherBrand, { name: "Other", trigger: "ad_refused", actions: [{ kind: "notify", to: [{ kind: "everyone" }] }], enabled: true });
  await assert.rejects(updateWorkflow(otherBrand, wf.id, { name: "Mine now", trigger: "ad_sent", actions: [signOff] }), /not found/);
  await assert.rejects(deleteWorkflow(otherBrand, wf.id), /not found/);
  await assert.rejects(setWorkflowEnabled(otherBrand, wf.id, false), /not found/);
  await assert.rejects(workflowsView(regulator), /brands, screen owners and the ORKIVA team/);
  assert.equal((await workflowsView(otherBrand)).workflows.length, 1);
  assert.deepEqual((await workflowsView(lina)).workflows.map((w) => w.id), [wf.id]);

  clearMemoryOutboxForTests();
  const ad = await send(mara, screen);
  assert.equal(ad.status, "waiting");
  const alerts = memoryOutboxForTests().filter((email) => /Tell everyone/.test(email.subject));
  assert.deepEqual(alerts.map((e) => e.to).sort(), ["fay@brand.example", "lina@brand.example", "mara@brand.example", "sami@brand.example"]);
  assert.equal((await workflowRuns(otherBrand)).runs.length, 0);
  const mine = await workflowRuns(fay);
  assert.equal(mine.runs.length, 1);
  assert.equal(mine.notices.length, 1);
  assert.equal("toIds" in mine.runs[0]!.actions[0]!, false);

  // Editing checks the version, so two managers can't overwrite each other.
  await updateWorkflow(lina, wf.id, { name: "Tell everyone now", trigger: "ad_sent", actions: [{ kind: "notify", to: [{ kind: "managers" }] }], version: 1 });
  await assert.rejects(updateWorkflow(sami, wf.id, { name: "Old", trigger: "ad_sent", actions: [{ kind: "notify", to: [{ kind: "managers" }] }], version: 1 }), /changed this workflow/);
  await deleteWorkflow(lina, wf.id);
  assert.equal((await workflowsView(lina)).workflows.length, 0);
});

test("a company has at most 20 workflows", async () => {
  for (let i = 0; i < rules.LIMITS.workflows; i++) await createWorkflow(lina, { template: "brand-refused-alert" });
  await assert.rejects(createWorkflow(lina, { template: "brand-refused-alert" }), /at most 20/);
});

test("broken alerts never stop an ad, but a sign-off that can't be checked keeps the ad waiting", async () => {
  const screen = await listed("Gate");
  await createWorkflow(lina, { name: "Tell managers", trigger: "ad_sent", actions: [{ kind: "notify", to: [{ kind: "managers" }] }], enabled: true });
  setWorkflowFaultsForTests({ notify: true });
  const first = await send(mara, screen, "One");
  assert.equal(first.status, "waiting");
  assert.equal((await workflowRuns(lina)).runs[0]!.outcome, "error");

  setWorkflowFaultsForTests({ conditions: true });
  const second = await send(mara, screen, "Two");
  assert.equal(second.status, "waiting", "an alert whose conditions fail is skipped");

  await createWorkflow(lina, { name: "Managers sign", trigger: "ad_sent", conditions: [{ kind: "amount_over", amount: 999_999, currency: "AED" }], actions: [signOff], enabled: true });
  const third = await send(mara, screen, "Three");
  assert.equal(third.status, "signoff", "a sign-off fails closed");
  assert.equal(third.data.signoff!.gates[0]!.problem, "check_failed");

  setWorkflowFaultsForTests({ steps: true, conditions: false });
  await createWorkflow(lina, { name: "Always sign", trigger: "ad_sent", actions: [signOff], enabled: true });
  const fourth = await send(mara, screen, "Four");
  assert.equal(fourth.status, "signoff");
  assert.equal(fourth.data.signoff!.problem, "setup_failed");

  setWorkflowFaultsForTests({ list: true });
  await assert.rejects(send(mara, screen, "Five"), /couldn't be checked/);
  setWorkflowFaultsForTests({});
  const held = (await recordStore().list<Booking>("booking", { statuses: ["held"] })).filter((row) => row.data.title === "Five");
  assert.equal(held.length, 0, "nothing is held when the ad isn't sent");
});

test("approvals, refusals and payments still work when alert workflows fail", async () => {
  const screen = await listed("Corner");
  await createWorkflow(lina, { name: "Refused", trigger: "ad_refused", actions: [{ kind: "notify", to: [{ kind: "everyone" }] }], enabled: true });
  await createWorkflow(owner, { template: "owner-refused-alert" }).then((wf) => setWorkflowEnabled(owner, wf.id, true));
  const ad = await send(mara, screen);
  setWorkflowFaultsForTests({ notify: true });
  const refused = await decideSubmission(regulator, ad.id, { decision: "refuse", note: "Wrong licence" });
  assert.equal(refused.status, "refused");
  assert.equal((await booking(ad)).status, "released");
  setWorkflowFaultsForTests({});
  const ownerRuns = await workflowRuns(owner);
  assert.equal(ownerRuns.runs[0]!.trigger, "ad_refused");
  assert.equal(JSON.stringify(ownerRuns).includes("Wrong licence"), false, "owners don't get the regulator's note");
});

test("an owner's workflow lets a trusted brand past the owner's own rules once the ad check is clear", async () => {
  const screen = await listed("Arcade");
  await setMyRules(owner, { words: ["Desert"] });
  await assert.rejects(send(mara, screen, "Desert deals"), /doesn't accept/);
  const wf = await createWorkflow(owner, { name: "Accept clear ads", trigger: "ad_for_my_screens", conditions: [{ kind: "ai_clear" }], actions: [{ kind: "auto_approve" }], enabled: true });
  // Without Arabic the ad check isn't clear, so the owner's own rules still apply.
  await assert.rejects(submitAd(mara, { title: "Desert deals", copy: "Half price", dataUrl: png("dd"), screens: [screen], validFrom: inDays(1), validTo: inDays(4) }), /doesn't accept/);
  const ad = await submitAd(mara, { title: "Desert deals", copy: "عروض الصحراء", dataUrl: png("dd2"), screens: [screen], validFrom: inDays(1), validTo: inDays(4) });
  assert.equal(ad.data.check.verdict, "clear");
  assert.equal(ad.status, "waiting", "the regulator still reviews it");
  assert.ok(ad.data.check.fit!.some((f) => f.id === "owner-allowed"));
  const run = (await workflowRuns(owner)).runs.find((r) => r.workflowId === wf.id)!;
  assert.equal(run.actions[0]!.outcome, "done");
  // The brand doesn't see which owner workflow did it.
  assert.equal(JSON.stringify(await listSubmissions(mara)).includes(wf.id), false);
  assert.equal((await listSubmissions(regulator)).some((row) => row.id === ad.id), true);
});

test("an owner's workflow for one screen never lets the ad past the rules on another screen", async () => {
  const named = await listed("Gallery");
  const other = await listed("Gate");
  await setMyRules(owner, { words: ["Desert"] });
  await createWorkflow(owner, { name: "Accept on the gallery only", trigger: "ad_for_my_screens", conditions: [{ kind: "screen_is", screens: [named] }, { kind: "ai_clear" }], actions: [{ kind: "auto_approve" }], enabled: true });
  const ad = { title: "Desert deals", copy: "عروض الصحراء", validFrom: inDays(1), validTo: inDays(4) };
  // Adding the named screen does not free the other one.
  await assert.rejects(submitAd(mara, { ...ad, dataUrl: png("both"), screens: [named, other] }), /doesn't accept/);
  const one = await submitAd(mara, { ...ad, dataUrl: png("one"), screens: [named] });
  assert.equal(one.status, "waiting");
});

test("other companies' workflows can never push the ORKIVA team's sign-off out of view", async () => {
  const screen = await listed("Skyline", 20_000);
  const wf = await createWorkflow(team, { template: "team-second-approver" });
  await setWorkflowEnabled(team, wf.id, true);
  const later = new Date(Date.now() + 60_000).toISOString();
  for (let i = 0; i < 2_100; i += 1) {
    await recordStore().put({ kind: "workflow", id: `wf-noise-${i}`, organizationId: `org-noise-${i % 50}`, status: "on", createdAt: later, updatedAt: later,
      data: { space: "brands", name: "Noise", trigger: "ad_sent", conditions: [], actions: [{ kind: "notify", to: { kind: "everyone" }, email: false }], enabled: true } });
  }
  const big = await send(mara, screen, "Big ad", 3);
  assert.equal(big.status, "signoff", "the team's second approver still applies");
  assert.equal(big.data.signoff!.gates.some((g) => g.side === "team"), true);
});
