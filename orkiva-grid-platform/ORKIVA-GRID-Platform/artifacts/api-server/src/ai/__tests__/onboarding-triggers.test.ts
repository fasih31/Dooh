import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestFloorPrice, packageUnsoldSlots, passportCompleteness } from "../pricing.ts";
import { parseRuleWithPatterns, evaluateRule, validateRule, describeRule } from "../triggers-engine.ts";
import { screens } from "./fixtures.ts";

test("floor price comes from comparable screens in the same area", () => {
  const suggestion = suggestFloorPrice({ category: "Retail / Indoor", location: "Dubai Marina", footfall: 15000 }, screens);
  assert.ok(suggestion.suggestedCpm > 0);
  assert.ok(suggestion.rangeLow <= suggestion.suggestedCpm && suggestion.suggestedCpm <= suggestion.rangeHigh);
  assert.ok(suggestion.comparables.length >= 1);
  assert.ok(!suggestion.comparables.some((comparable) => comparable.id === "s7"), "unverified screens are not comparables");
});

test("no comparables means no suggested price", () => {
  assert.equal(suggestFloorPrice({ category: "Retail", location: "X", footfall: 100 }, []).suggestedCpm, 0);
});

test("unsold slot packages are cheaper than the floor", () => {
  const packages = packageUnsoldSlots(30, "Office / Indoor");
  assert.equal(packages.length, 3);
  assert.ok(packages.every((pack) => pack.cpm < 30));
  assert.ok(packages.some((pack) => pack.id === "weekend"));
});

test("passport completeness lists what is missing", () => {
  const result = passportCompleteness({ name: "A", venue: "B", location: "C", category: "Retail", orientation: "Portrait", resolution: "1080 × 1920", photos: [] });
  assert.ok(result.missing.includes("photos"));
  assert.ok(result.missing.includes("footfall"));
  assert.ok(result.percent < 100);
});

test("plain words become a heat and time rule", () => {
  const { rule } = parseRuleWithPatterns("Show the iced coffee ad above 38°C after 2 pm");
  assert.ok(rule);
  assert.equal(rule.action, "show");
  assert.equal(rule.creativeName, "iced coffee");
  assert.deepEqual(rule.conditions, [
    { signal: "temperature_c", op: ">", value: 38 },
    { signal: "local_time", op: ">=", value: "14:00" },
  ]);
  const hot = evaluateRule(rule, { temperature_c: 41, local_time: "15:30", observedAt: "", sources: {} });
  assert.equal(hot.fires, true);
  const cool = evaluateRule(rule, { temperature_c: 35, local_time: "15:30", observedAt: "", sources: {} });
  assert.equal(cool.fires, false);
  assert.match(describeRule(rule), /iced coffee/);
});

test("iftar, prayer, match and traffic phrasings", () => {
  assert.deepEqual(parseRuleWithPatterns("Run the dates ad after iftar").rule?.conditions, [{ signal: "after_iftar", op: "==", value: true }]);
  assert.equal(parseRuleWithPatterns("Pause all ads during prayer times").rule?.action, "pause");
  assert.deepEqual(parseRuleWithPatterns("Boost the jersey ad when Al Ain wins").rule?.conditions, [{ signal: "match_result", op: "==", value: "win:al ain" }]);
  assert.deepEqual(parseRuleWithPatterns("Show the delivery ad when traffic is heavy").rule?.conditions, [{ signal: "traffic_level", op: ">=", value: 3 }]);
  assert.equal(parseRuleWithPatterns("make it nice").rule, null);
});

test("between two times keeps the same am or pm", () => {
  const rule = parseRuleWithPatterns("Show the lunch ad between 12 and 3 pm").rule;
  assert.deepEqual(rule?.conditions, [{ signal: "local_time", op: ">=", value: "12:00" }, { signal: "local_time", op: "<", value: "15:00" }]);
});

test("a missing reading never fires a rule", () => {
  const rule = parseRuleWithPatterns("Show the umbrella ad when it rains").rule!;
  assert.equal(evaluateRule(rule, { observedAt: "", sources: {} }).fires, false);
});

test("validation rejects unknown signals and wrong types", () => {
  assert.equal(validateRule({ action: "show", conditions: [{ signal: "mood", op: "==", value: "happy" }] }).ok, false);
  assert.equal(validateRule({ action: "show", conditions: [{ signal: "temperature_c", op: ">", value: "hot" }] }).ok, false);
  assert.equal(validateRule({ action: "launch", conditions: [{ signal: "rain", op: "==", value: true }] }).ok, false);
  assert.equal(validateRule({ action: "show", conditions: [{ signal: "local_time", op: ">=", value: "25:00" }] }).ok, false);
});

test("rule descriptions read as plain sentences", () => {
  const parsed = parseRuleWithPatterns("Show the iced coffee ad when it is above 38 degrees between 12pm and 4pm");
  assert.ok(parsed.rule);
  assert.equal(describeRule(parsed.rule), 'Show the "iced coffee" ad when it\'s above 38°C and it\'s between 12:00 and 16:00 (UAE time).');
});

test("a screen owner's notes fill the passport without AI", async () => {
  const { readPassportNotes } = await import("../passport-notes.ts");
  const found = readPassportNotes("55 inch portrait screen at a cafe entrance in Dubai Marina, open 7am to 11pm, about 2,500 people a day, full HD", (text) => (/marina/i.test(text) ? ["Dubai Marina"] : []));
  assert.equal(found.orientation, "Portrait");
  assert.equal(found.operatingHours, "07:00–23:00");
  assert.equal(found.location, "Dubai Marina");
  assert.equal(found.footfall, 2500);
  assert.equal(found.resolution, "1080x1920");
  assert.equal(found.category, "Food & Beverage / Indoor");
  assert.ok(found.heightM! > found.widthM!);
});

test("a rule that says only 'the ad' names no ad", () => {
  assert.equal(parseRuleWithPatterns("Show the ad when it is raining").rule?.creativeName, null);
  assert.equal(parseRuleWithPatterns("Pause our ad during prayer times").rule?.creativeName, null);
  assert.equal(parseRuleWithPatterns("Play our new menu ad more often after iftar").rule?.creativeName, "new menu");
  assert.equal(parseRuleWithPatterns("Run the dates ad after iftar").rule?.creativeName, "dates");
  const checked = validateRule({ name: "x", text: "x", action: "show", creativeName: " the ", conditions: [{ signal: "rain", op: "==", value: true }], cooldownMinutes: 30 });
  assert.ok(checked.ok && checked.rule.creativeName === null);
  const described = describeRule(parseRuleWithPatterns("Show the ad when it is raining").rule!);
  assert.ok(!/"the"/.test(described), described);
});
