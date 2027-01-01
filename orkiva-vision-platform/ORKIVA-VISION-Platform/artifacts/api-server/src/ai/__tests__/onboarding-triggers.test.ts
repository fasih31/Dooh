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
  assert.equal(describeRule(parsed.rule), 'Show the "iced coffee" ad when it\'s above 38°C and it\'s between 12:00 and 16:00 (the screen\'s local time).');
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

const read = (text: string) => parseRuleWithPatterns(text).rule?.conditions;
const at = (time: string) => ({ local_time: time, observedAt: "", sources: {} });
const hours = (from: string, to: string) => [{ signal: "local_time", op: ">=", value: from }, { signal: "local_time", op: "<", value: to }];

test("hours that run past midnight play on both sides of it", () => {
  const rule = parseRuleWithPatterns("between 22:00 and 04:00").rule!;
  for (const [time, plays] of [["21:59", false], ["22:00", true], ["23:30", true], ["00:00", true], ["03:59", true], ["04:00", false], ["12:00", false]] as const) assert.equal(evaluateRule(rule, at(time)).fires, plays, time);
  // Other conditions still have to hold.
  const hot = parseRuleWithPatterns("above 35 degrees between 22:00 and 04:00").rule!;
  assert.equal(evaluateRule(hot, { ...at("23:00"), temperature_c: 30 }).fires, false);
  assert.equal(evaluateRule(hot, { ...at("02:00"), temperature_c: 37 }).fires, true);
  const day = parseRuleWithPatterns("between 10:00 and 12:00").rule!;
  assert.equal(evaluateRule(day, at("13:00")).fires, false);
});

test("everyday ways to say a temperature, hours and days", () => {
  for (const text of ["hotter than 38 degrees", "above 38°C", "over 38 degrees", "فوق 38 درجة", "أعلى من ٣٨ درجة", "الحرارة أكثر من 38"]) assert.deepEqual(read(text), [{ signal: "temperature_c", op: ">", value: 38 }], text);
  assert.deepEqual(read("38 degrees or more"), [{ signal: "temperature_c", op: ">=", value: 38 }]);
  assert.deepEqual(read("colder than 18 degrees"), [{ signal: "temperature_c", op: "<", value: 18 }]);
  for (const text of ["in the evening", "evenings", "في المساء"]) assert.deepEqual(read(text), hours("17:00", "22:00"), text);
  for (const text of ["between 6 and 10 pm", "from 6pm to 10pm", "6pm-10pm", "18:00 to 22:00", "بين 6 و10 مساءً", "من ٦ مساءً إلى ١٠ مساءً", "من الساعة 6 مساءً حتى 10 مساءً", "بين ٦ و ١٠ مساءً"]) assert.deepEqual(read(text), hours("18:00", "22:00"), text);
  assert.deepEqual(read("between 9 and 5 pm"), hours("09:00", "17:00"));
  assert.deepEqual(read("من 9 صباحا إلى 5 مساء"), hours("09:00", "17:00"));
  assert.deepEqual(read("from 10pm to 2am"), hours("22:00", "02:00"));
  assert.deepEqual(read("between 20 and 24 degrees"), undefined);
  assert.deepEqual(read("on Fridays"), [{ signal: "weekday", op: "==", value: "fri" }]);
  assert.deepEqual(read("on Friday and Saturday"), [{ signal: "weekday", op: "includes", value: "fri,sat" }]);
  assert.deepEqual(read("يوم الجمعة"), [{ signal: "weekday", op: "==", value: "fri" }]);
  for (const text of ["on weekends", "at the weekend", "في نهاية الأسبوع"]) assert.deepEqual(read(text), [{ signal: "is_weekend", op: "==", value: true }], text);
  assert.deepEqual(read("on weekdays"), [{ signal: "is_weekend", op: "==", value: false }]);
});

test("iftar, prayer and humidity keep their meaning", () => {
  const before = [{ signal: "is_ramadan", op: "==", value: true }, { signal: "minutes_to_iftar", op: "<=", value: 60 }, { signal: "minutes_to_iftar", op: ">=", value: 0 }];
  for (const text of ["in the hour before iftar", "قبل الإفطار", "60 minutes before iftar"]) assert.deepEqual(read(text), before, text);
  assert.deepEqual(read("بعد الإفطار"), [{ signal: "after_iftar", op: "==", value: true }]);
  assert.deepEqual(read("after sunset"), [{ signal: "after_sunset", op: "==", value: true }]);
  assert.deepEqual(read("when it is humid"), [{ signal: "humidity_percent", op: ">", value: 70 }]);
  assert.deepEqual(read("humidity above 80%"), [{ signal: "humidity_percent", op: ">", value: 80 }]);
  assert.deepEqual(read("during prayer times"), [{ signal: "prayer_window", op: "==", value: true }]);
  assert.deepEqual(read("except during prayer times"), [{ signal: "prayer_window", op: "==", value: false }]);
  assert.deepEqual(read("أوقات الصلاة"), [{ signal: "prayer_window", op: "==", value: true }]);
});

test("a rule read back from its own description means the same", () => {
  for (const text of ["in the hour before iftar", "when it is humid", "on weekends", "on weekdays", "after iftar", "after sunset", "between 22:00 and 04:00", "above 38 degrees", "38 degrees or more", "on Friday and Saturday", "during prayer times", "except during prayer times", "when it rains", "when traffic is heavy", "after 6pm", "before 9am", "in the evening", "hotter than 38 degrees in the evening on weekends"]) {
    const rule = parseRuleWithPatterns(text).rule!;
    const again = parseRuleWithPatterns(describeRule(rule)).rule;
    const sorted = (list: typeof rule.conditions | undefined) => [...(list ?? [])].map((c) => JSON.stringify(c)).sort();
    assert.deepEqual(sorted(again?.conditions), sorted(rule.conditions), `${text} -> ${describeRule(rule)}`);
  }
});
