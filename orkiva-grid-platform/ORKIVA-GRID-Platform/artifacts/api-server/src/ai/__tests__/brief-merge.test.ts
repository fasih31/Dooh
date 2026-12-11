import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeBrief, type ModelBrief } from "../brief-merge.ts";
import { parseBriefWithRules } from "../brief-parser.ts";
import { screens } from "./fixtures.ts";

const locations = [...new Set(screens.map((screen) => screen.location))];
const today = new Date("2026-12-11T08:00:00Z");

function modelBrief(overrides: Partial<ModelBrief> = {}): ModelBrief {
  return { objective: "store_visits", areas: [], venueTypes: [], audience: "young families", budgetAed: null, flightDays: null, startDate: null, languages: ["en", "ar"], orientation: "any", unresolved: [], ...overrides };
}

test("the budget the brief states beats the model's figure", () => {
  const text = "Drive visits to our cafes, AED 40,000 for two weeks";
  const rules = parseBriefWithRules(text, locations);
  const merged = mergeBrief({ budgetAed: 40000, flightDays: 14, startDate: null }, rules, modelBrief({ budgetAed: 400000, flightDays: 30 }), locations, today);
  assert.equal(merged.budgetAed, 40000);
  assert.equal(merged.flightDays, 14);
  assert.equal(merged.source, "claude");
});

test("the model fills a budget the parser missed, within bounds", () => {
  const rules = parseBriefWithRules("forty thousand dirhams for a launch", locations);
  const merged = mergeBrief({ budgetAed: null, flightDays: null, startDate: null }, rules, modelBrief({ budgetAed: 40000 }), locations, today);
  assert.equal(merged.budgetAed, 40000);
  const tooBig = mergeBrief({ budgetAed: null, flightDays: null, startDate: null }, rules, modelBrief({ budgetAed: 90_000_000 }), locations, today);
  assert.equal(tooBig.budgetAed, 0);
  assert.ok(tooBig.unresolved.includes("budget"));
});

test("areas the model invents are dropped; known ones are kept", () => {
  const rules = parseBriefWithRules("awareness, AED 20,000", locations);
  const known = locations[0]!;
  const merged = mergeBrief({ budgetAed: 20000, flightDays: null, startDate: null }, rules, modelBrief({ areas: [known.toUpperCase(), "Atlantis Underwater"] }), locations, today);
  assert.deepEqual(merged.areas, [known]);
});

test("a start date in the past from the model is ignored", () => {
  const rules = parseBriefWithRules("awareness, AED 20,000", locations);
  const merged = mergeBrief({ budgetAed: 20000, flightDays: null, startDate: null }, rules, modelBrief({ startDate: "2025-01-01" }), locations, today);
  assert.equal(merged.startDate, null);
  const future = mergeBrief({ budgetAed: 20000, flightDays: null, startDate: null }, rules, modelBrief({ startDate: "2027-01-10" }), locations, today);
  assert.equal(future.startDate, "2027-01-10");
});

test("with no model answer the rules brief is returned unchanged", () => {
  const rules = parseBriefWithRules("awareness, AED 20,000", locations);
  assert.equal(mergeBrief({ budgetAed: 20000, flightDays: null, startDate: null }, rules, null, locations, today), rules);
});
