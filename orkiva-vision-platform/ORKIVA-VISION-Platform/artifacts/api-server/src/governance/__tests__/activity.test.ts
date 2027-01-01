import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { resetAccountsForTests } from "../../auth/accounts";
import { resetCountriesForTests } from "../../marketplace/country-settings";
import { setRegulatorCountryLookup } from "../../governance/service";
import { recordRegulator, regulatorCountries } from "../../marketplace/regulators";
import { recordStore, setRecordStoreForTests } from "../../marketplace/records";
import { isCompanyOwner, spaceOf } from "../../marketplace/spaces";
import { activityFor } from "../activity";
import { GovernanceError, logAction, registerScreen, reviewPermit } from "../service";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../store";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-regulator", email: "x@example.test", name: "Khalid", initials: "K", role: "Regulator", portal: "compliance",
  organizationId: "org-uae-office", organizationName: "UAE office", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const uae = session({});
const saudi = session({ sub: "usr-sa", name: "Faisal", organizationId: "org-sa-office", organizationName: "Saudi office" });
const owner = session({ sub: "usr-owner", name: "Omar", role: "Publisher Administrator", portal: "publisher", profile: "Administrator", organizationId: "org-screens", organizationName: "Marina Screens" });
const worker = session({ ...owner, sub: "usr-worker", name: "Huda", role: "Publisher Operations User", profile: "Operator" });
const brand = session({ sub: "usr-brand", name: "Mara", role: "Advertiser — Brand", portal: "advertiser", profile: "Administrator", organizationId: "org-brand", organizationName: "Harbor Coffee" });
const team = session({ sub: "usr-team", name: "Maya", role: "Super Admin", portal: "admin", profile: "Administrator", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const refused = (error: unknown) => error instanceof GovernanceError && error.status === 403;
const actionsOf = async (who: SessionClaims) => (await activityFor(who)).actions.map((a) => `${a.action}:${a.about ?? ""}`);

beforeEach(async () => {
  resetAccountsForTests();
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  await resetCountriesForTests();
  setRegulatorCountryLookup(regulatorCountries);
  await recordRegulator(uae.organizationId, uae.organizationName, ["AE"], "Admin");
  await recordRegulator(saudi.organizationId, saudi.organizationName, ["SA"], "Admin");
});

async function screenIn(country: "AE" | "SA", name: string) {
  const { screen } = await registerScreen(owner, { name, area: name, country, permitRef: `P-${name}`, permitExpiresOn: new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10) }, false);
  await reviewPermit(country === "AE" ? uae : saudi, screen.id, { decision: "accept" });
  return screen;
}
async function ad(id: string, country: "AE" | "SA", title: string) {
  const at = new Date().toISOString();
  await recordStore().put({ kind: "submission", id, organizationId: brand.organizationId, status: "waiting", data: { country, title }, createdAt: at, updatedAt: at });
  await logAction(brand, "submission.sent", id, { screens: 1 });
}

test("the record is real: nothing happened, nothing shown", async () => {
  for (const who of [team, uae, owner, brand]) assert.deepEqual((await activityFor(who)).actions, []);
});

test("the team sees everything, an office only its own countries, and both by the ad's and screen's name", async () => {
  await screenIn("AE", "Dubai Mall");
  await screenIn("SA", "Riyadh Park");
  await ad("sub-ae", "AE", "Summer sale");
  await ad("sub-sa", "SA", "Riyadh season");
  await logAction(team, "crm.note_added", "org-brand", {});
  const all = await activityFor(team);
  assert.equal(all.scope, "team");
  assert.ok(all.actions.some((a) => a.action === "crm.note_added"));
  assert.ok(all.actions.some((a) => a.action === "submission.sent" && a.about === "Riyadh season" && a.who === "Mara (Harbor Coffee)"));
  const mine = await actionsOf(uae);
  assert.ok(mine.includes("submission.sent:Summer sale") && mine.includes("screen.permit_accepted:Dubai Mall"));
  assert.ok(mine.every((line) => !line.includes("Riyadh") && !line.startsWith("crm.")), "another country's record never shows");
});

test("a company sees its own people and what others did to its things, never another company or an internal note", async () => {
  const screen = await screenIn("AE", "Dubai Mall");
  await ad("sub-ae", "AE", "Summer sale");
  await logAction(uae, "submission.approved", "sub-ae", { note: null });
  await logAction(team, "crm.note_added", brand.organizationId, {});
  await logAction(team, "support.updated", "sub-ae", { owner: "someone" });

  const brands = await activityFor(brand);
  assert.equal(brands.scope, "company");
  assert.deepEqual(brands.actions.map((a) => [a.action, a.who, a.about]), [["submission.approved", "UAE office", "Summer sale"], ["submission.sent", "Mara", "Summer sale"]],
    "someone outside the company is named by their organization only");
  const owners = await activityFor(owner);
  assert.deepEqual(owners.actions.map((a) => [a.action, a.who, a.about]), [["screen.permit_accepted", "UAE office", "Dubai Mall"], ["screen.registered", "Omar", "Dubai Mall"]]);
  assert.ok(screen.id);
  // A company that takes another company's name gets nothing of it: the organization is matched by its id.
  const namesake = session({ ...brand, sub: "usr-copy", organizationId: "org-copy" });
  assert.deepEqual((await activityFor(namesake)).actions, []);
  // People who don't run the company are refused.
  await assert.rejects(activityFor(worker), refused);
});

test("a sign-off that was never asked for isn't shown as one that happened", async () => {
  await ad("sub-ae", "AE", "Summer sale");
  await logAction(brand, "workflow.signoff.started", "sub-ae", { gates: 0 });
  assert.equal((await activityFor(brand)).actions.some((a) => a.action === "workflow.signoff.started"), false);
  await logAction(brand, "workflow.signoff.started", "sub-ae", { gates: 1, waits: true });
  assert.equal((await activityFor(brand)).actions.filter((a) => a.action === "workflow.signoff.started").length, 1);
});

test("an entry keeps its organization without showing it in the detail", async () => {
  await logAction(brand, "submission.sent", "sub-1", { screens: 2 });
  const [entry] = await governanceStore().listActions(1);
  assert.equal(entry!.actorOrganizationId, brand.organizationId);
  assert.deepEqual(entry!.detail, { screens: 2 });
});

test("a screen owner keeps the screen owner's space in its administration role, and a brand stays a brand", () => {
  const admin = (of: SessionClaims): SessionClaims => {
    const perspective = (role: string, portal: SessionClaims["portal"]) => ({ id: role, label: role, role, portal, homePath: "/", profile: "Owner" as const, organizationId: of.organizationId, organizationName: of.organizationName });
    return { ...of, role: "Organization Owner", portal: "workspace-admin", perspectives: [perspective(of.role, of.portal), perspective("Organization Owner", "workspace-admin")] };
  };
  assert.equal(spaceOf(admin(owner)), "owners");
  assert.equal(spaceOf(admin(brand)), "brands");
  assert.equal(isCompanyOwner({ ...admin(owner), role: "Publisher Administrator" }), true);
  // Owning screens in another company doesn't turn this one into a screen owner.
  const other = admin(brand);
  other.perspectives.push({ ...other.perspectives[0]!, id: "other", role: "Publisher Administrator", organizationId: "org-screens" });
  assert.equal(spaceOf(other), "brands");
});
