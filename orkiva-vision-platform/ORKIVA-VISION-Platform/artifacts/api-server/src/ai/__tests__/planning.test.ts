import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAudience, parseBriefWithRules, parseBudgetAed, parseFlightDays, parseStartDate } from "../brief-parser.ts";
import { buildPlans, toPercentages, addWorkingDays, isBookable } from "../optimizer.ts";
import { screens } from "./fixtures.ts";

const locations = [...new Set(screens.map((screen) => screen.location))];

test("reads budgets written in different ways", () => {
  assert.equal(parseBudgetAed("Budget AED 50,000 for two weeks"), 50000);
  assert.equal(parseBudgetAed("we have 75k dirhams"), 75000);
  assert.equal(parseBudgetAed("Budget 2000,00 AED for 2 weeks"), 2000);
  assert.equal(parseBudgetAed("AED 15000,5 for the launch"), 15000.5);
  assert.equal(parseBudgetAed("Budget AED 1,250,000"), 1250000);
  assert.equal(parseBudgetAed("ميزانية 40 ألف درهم"), 40000);
  assert.equal(parseBudgetAed("run for 14 days on 3 screens"), null);
  assert.equal(parseBudgetAed("AED 1.5m for the launch"), 1500000);
  assert.equal(parseBudgetAed("2 million dirhams"), 2000000);
});

test("does not read durations, dates or counts as a budget", () => {
  assert.equal(parseBudgetAed("Run a brand campaign for 2 months"), null);
  assert.equal(parseBudgetAed("Start on 2027-02-01 for three weeks"), null);
  assert.equal(parseBudgetAed("Start 01/02/2027, 600 screens, 2,500 people a day"), null);
  assert.equal(parseBudgetAed("Launch in 2027 with AED 30,000"), 30000);
  assert.equal(parseBudgetAed("2 months from 2027-02-01, budget 30k"), 30000);
  const brief = parseBriefWithRules("Run a brand campaign for 2 months", locations, 30000);
  assert.equal(brief.budgetAed, 30000);
});

test("reads flight length", () => {
  assert.equal(parseFlightDays("for 3 weeks"), 21);
  assert.equal(parseFlightDays("10 days"), 10);
  assert.equal(parseFlightDays("all of Ramadan"), 30);
});

test("parses a brief into areas, venues and objective", () => {
  const brief = parseBriefWithRules("Drive store visits to our new Marina cafe, target shoppers and gym-goers, AED 40,000 for 2 weeks, English and Arabic", locations);
  assert.equal(brief.objective, "store_visits");
  assert.deepEqual(brief.areas, ["Dubai Marina"]);
  assert.ok(brief.venueTypes.includes("Retail"));
  assert.ok(brief.venueTypes.includes("Fitness"));
  assert.equal(brief.budgetAed, 40000);
  assert.equal(brief.flightDays, 14);
  assert.deepEqual(brief.languages, ["en", "ar"]);
});

test("never plans on offline or unverified screens", () => {
  assert.equal(isBookable(screens[5]), false);
  assert.equal(isBookable(screens[6]), false);
  const brief = parseBriefWithRules("Awareness in Dubai Marina, AED 30,000, 2 weeks", locations);
  const { plans } = buildPlans(brief, screens, new Date("2026-12-14T00:00:00Z"));
  for (const plan of plans) for (const line of plan.lines) assert.ok(!["s6", "s7"].includes(line.screenId));
});

test("plans spend no more than the budget and percentages add to 100", () => {
  const brief = parseBriefWithRules("Store visits for shoppers in Dubai Marina, AED 20,000, 14 days", locations);
  const { plans } = buildPlans(brief, screens, new Date("2026-12-14T00:00:00Z"));
  assert.ok(plans.length >= 1);
  for (const plan of plans) {
    assert.ok(plan.totalSpendAed <= 20000 + 0.01, `${plan.label} spends ${plan.totalSpendAed}`);
    assert.equal(plan.lines.reduce((sum, line) => sum + line.allocationPercent, 0), 100);
    assert.ok(plan.reachLow <= plan.reachHigh);
    assert.ok(plan.lines.every((line) => line.impressions > 0 && line.playsPerDay > 0));
  }
  const fit = plans.find((plan) => plan.strategy === "fit");
  assert.ok(fit, "fit plan exists");
  assert.ok(fit.lines.every((line) => line.location === "Dubai Marina"));
});

test("flags budgets larger than available capacity", () => {
  const brief = parseBriefWithRules("Awareness, AED 5,000,000, 3 days", locations);
  const { plans } = buildPlans(brief, screens, new Date("2026-12-14T00:00:00Z"));
  assert.ok(plans[0].risks.some((risk) => risk.includes("fits on bookable screens")));
});

test("same input gives the same plans", () => {
  const brief = parseBriefWithRules("Launch for professionals in Business Bay, AED 15,000, 7 days", locations);
  const now = new Date("2026-12-14T00:00:00Z");
  assert.deepEqual(buildPlans(brief, screens, now), buildPlans(brief, screens, now));
});

test("percentages always total 100", () => {
  assert.deepEqual(toPercentages([1, 1, 1]), [34, 33, 33]);
  assert.equal(toPercentages([0.2, 7.9, 3.3, 11]).reduce((a, b) => a + b, 0), 100);
});

test("working days skip the UAE weekend", () => {
  // Friday 2026-12-11 plus one working day is Monday 2026-12-14.
  assert.equal(addWorkingDays(new Date("2026-12-11T00:00:00Z"), 1).toISOString().slice(0, 10), "2026-12-14");
});

test("relative start dates are read in UAE time", () => {
  // Friday 11 Dec 2026, 21:00 UTC is already Saturday 12 Dec in Dubai.
  const now = new Date("2026-12-11T21:00:00Z");
  assert.equal(parseStartDate("start next Sunday", now), "2026-12-13");
  assert.equal(parseStartDate("going live tomorrow", now), "2026-12-13");
  assert.equal(parseStartDate("from 3 Jan", now), "2027-01-03");
  assert.equal(parseStartDate("no date here", now), null);
});

test("the audience keeps people and drops money, dates and durations", () => {
  assert.equal(cleanAudience("two weeks from next Sunday, young professionals, AED 60,000"), "young professionals");
  const brief = parseBriefWithRules("Launch our iced coffee in Dubai Marina for two weeks, targeting young professionals, AED 60,000", ["Dubai Marina"]);
  assert.equal(brief.audience, "young professionals");
});

test("reads Arabic numbers, budgets and lengths", () => {
  for (const [text, amount] of [["ميزانية ٢٠٬٠٠٠ درهم", 20000], ["الميزانية ٢٠ ألف ريال", 20000], ["خمسة آلاف درهم", 5000], ["٥ آلاف ريال", 5000], ["عشرين ألف درهم", 20000], ["ألف درهم", 1000], ["ألفين ريال", 2000], ["بميزانية 15000 ريال لمدة أسبوعين", 15000], ["مليون درهم", 1000000], ["لمدة ٧ أيام", null]] as const) assert.equal(parseBudgetAed(text), amount, text);
  for (const [text, days] of [["لمدة أسبوع", 7], ["أسبوعين", 14], ["لأسبوعين", 14], ["شهر", 30], ["شهرين", 60], ["يومين", 2], ["٧ أيام", 7], ["لمدة 3 أسابيع", 21], ["ثلاثة أسابيع", 21], ["١٠ أيام", 10], ["for two weeks", 14], ["a 10-day run", 10], ["three months", 90], ["في الأسبوع القادم", null]] as const) assert.equal(parseFlightDays(text), days, text);
});

test("next week starts on Monday, in English and Arabic", () => {
  // 12 December 2026 is a Saturday, 14 December a Monday.
  const saturday = new Date("2026-12-12T09:00:00Z");
  const monday = new Date("2026-12-14T09:00:00Z");
  const sunday = new Date("2026-12-13T09:00:00Z");
  for (const text of ["starting next week", "الأسبوع القادم", "الأسبوع المقبل"]) {
    assert.equal(parseStartDate(text, saturday), "2026-12-14", text);
    assert.equal(parseStartDate(text, sunday), "2026-12-14", text);
    assert.equal(parseStartDate(text, monday), "2026-12-21", text);
  }
  assert.equal(parseStartDate("من يوم الأحد", saturday), "2026-12-13");
  assert.equal(parseStartDate("يبدأ ١٥ يناير", saturday), "2027-01-15");
  assert.equal(parseStartDate("غداً", saturday), "2026-12-13");
  assert.equal(parseStartDate("next month", saturday), "2027-01-01");
  assert.equal(parseStartDate("100 مشاهدة في اليوم", saturday), null);
});
