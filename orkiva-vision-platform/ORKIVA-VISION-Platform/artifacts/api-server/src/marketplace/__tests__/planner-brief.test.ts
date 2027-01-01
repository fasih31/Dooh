import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { setListing } from "../commerce";
import { cityOfScreen, placesIn } from "../city-match";
import { planCampaign, readBriefWithRules } from "../planner";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-mall", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const brand = session({ sub: "usr-advertiser", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const expires = new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10);
const now = new Date("2026-12-12T09:00:00Z"); // a Saturday

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listed(name: string, area: string, pin?: [number, number], venue = "Mall") {
  const { screen } = await registerScreen(owner, { name, area, venue, permitRef: `P-${name}`, permitExpiresOn: expires }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 100, ...(pin ? { latitude: pin[0], longitude: pin[1] } : {}) });
  return screen;
}

test("the product is what is advertised, not where", () => {
  const product = (text: string) => readBriefWithRules(text, null, now).product;
  assert.equal(product("Gym launch in Dubai Marina"), "Gym launch");
  assert.equal(product("I have a new game for teens aged 12 to 17"), "A new game");
  assert.equal(product("Launch our iced coffee in Dubai for two weeks"), "Our iced coffee");
  assert.equal(product("perfume"), "Perfume");
  assert.equal(product("New burger meal for families in Dubai, budget 20,000 AED"), "New burger meal");
  assert.equal(product("We are opening a dental clinic near Yas Island"), "A dental clinic");
  assert.equal(product("حملة لعطر جديد في دبي بميزانية ٢٠ ألف درهم"), "عطر جديد");
  assert.equal(product("نريد الإعلان عن قهوة مثلجة للشباب في الرياض"), "قهوة مثلجة");
});

test("an Arabic brief is read like an English one", () => {
  const ask = readBriefWithRules("نريد الإعلان عن قهوة مثلجة للشباب من ١٨ إلى ٣٠ سنة في الرياض، الميزانية ٢٠ ألف ريال لمدة أسبوعين تبدأ الأسبوع القادم", null, now);
  assert.equal(ask.country, "SA");
  assert.deepEqual(ask.cities, ["Riyadh"]);
  assert.equal(ask.budget, 20_000);
  assert.equal(ask.days, 14);
  assert.equal(ask.startOn, "2026-12-14");
  assert.deepEqual([ask.ageMin, ask.ageMax], [18, 30]);
  const week = readBriefWithRules("إعلان عن عطر في دبي لمدة ٧ أيام بميزانية ١٥٬٠٠٠ درهم", null, now);
  assert.deepEqual([week.country, week.days, week.budget], ["AE", 7, 15_000]);
});

test("cities and areas come from the country setup, in both languages", () => {
  const cities = (text: string) => placesIn(text).cities.map((city) => city.name);
  assert.deepEqual(cities("Gym in Dubai Marina"), ["Dubai"]);
  assert.deepEqual(cities("عطر في أبو ظبي والشارقة"), ["Abu Dhabi", "Sharjah"]);
  assert.deepEqual(cities("Cafe in Al Khobar"), ["Al Khobar"]);
  assert.deepEqual(cities("Mecca and Jiddah"), ["Jeddah", "Makkah"]);
  assert.deepEqual(cities("A watch for the eye"), []);
  assert.equal(cityOfScreen({ country: "AE", area: "Dubai Marina" }), "ae-dubai");
  assert.equal(cityOfScreen({ country: "AE", area: "Al Nuaimiya", latitude: 25.39, longitude: 55.44 }), "ae-ajman");
  assert.equal(cityOfScreen({ country: "AE", area: "Somewhere new", latitude: 25.2, longitude: 55.27 }), "ae-dubai");
  assert.equal(cityOfScreen({ country: "AE", area: "Al Nahda", latitude: 25.3, longitude: 55.37 }), "ae-sharjah");
});

test("screens in the named city are used, whatever the screens are called, and the plan says when there are none", async () => {
  const marina = await listed("Atrium Screen", "JBR", [25.08, 55.13]);
  await listed("Dubai Street Screen", "Al Majaz", [25.33, 55.38]);
  const plan = await planCampaign(brand, { brief: "Perfume for shoppers in Dubai malls for 7 days" });
  assert.ok(plan.plans.length);
  for (const one of plan.plans) assert.deepEqual(one.screens.map((s) => s.id), [marina.id]);
  assert.ok(!plan.ask.notes.some((note) => /No screens in/.test(note)));

  const none = await planCampaign(brand, { brief: "Perfume for shoppers in Ajman malls for 7 days" });
  assert.ok(none.plans.length);
  assert.ok(none.ask.notes.some((note) => note === "No screens in Ajman are open for booking yet. The screens below are in other cities in the United Arab Emirates."), none.ask.notes.join(" | "));
});

test("one word is enough to plan from, and a banned product gets no plan", async () => {
  await listed("Atrium Screen", "JBR", [25.08, 55.13]);
  const plan = await planCampaign(brand, { brief: "perfume" });
  assert.ok(plan.plans.length);
  assert.ok(plan.ask.notes.some((note) => /Your brief is short/.test(note)));
  const vodka = await planCampaign(brand, { brief: "Vodka for tourists in Dubai" });
  assert.equal(vodka.plans.length, 0);
  assert.match(vodka.message!, /alcohol can't run on public screens in the United Arab Emirates/);
});
