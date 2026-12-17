import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLegibility, contrastRatio } from "../legibility.ts";
import { runContentRules, verdictFor, mergeFindings, permitPack, overlapsRamadan } from "../content-rules.ts";

test("contrast ratio matches WCAG reference values", () => {
  assert.equal(contrastRatio("#000000", "#FFFFFF"), 21);
  assert.equal(contrastRatio("#777", "#fff"), 4.48);
  assert.equal(contrastRatio("nope", "#fff"), null);
});

test("small text far away fails the size check", () => {
  const result = checkLegibility({ headline: "Iced coffee is back", headlineSizePercent: 3, textColour: "#ffffff", backgroundColour: "#000000", screen: { id: "a", name: "Road", category: "Retail / Outdoor", resolution: "1920 × 1080", orientation: "Landscape" } });
  assert.equal(result.checks.find((check) => check.id === "text-size")?.status, "fail");
});

test("a short, large, high-contrast headline passes", () => {
  const result = checkLegibility({ headline: "Iced coffee is back", headlineSizePercent: 14, textColour: "#ffffff", backgroundColour: "#0a2540", screen: { id: "a", name: "Mall", category: "Retail / Indoor", resolution: "1080 × 1920", orientation: "Portrait" } });
  assert.ok(result.checks.every((check) => check.status === "pass"), JSON.stringify(result.checks));
  assert.equal(result.score, 100);
});

test("too many words for a moving audience is flagged", () => {
  const result = checkLegibility({ headline: "Our brand new summer collection has arrived in every store across the city today", headlineSizePercent: 10, textColour: "#fff", backgroundColour: "#000", screen: { id: "a", name: "Road", category: "Retail / Outdoor", resolution: "1920 × 1080", orientation: "Landscape" } });
  assert.notEqual(result.checks.find((check) => check.id === "word-count")?.status, "pass");
});

test("content rules catch high-risk words in English and Arabic", () => {
  const findings = runContentRules({ headline: "Happy hour cocktails at the beach", body: "شيشة" });
  const ids = findings.map((finding) => finding.ruleId);
  assert.ok(ids.includes("alcohol"));
  assert.ok(ids.includes("tobacco"));
  assert.equal(verdictFor(findings).verdict, "likely_refused");
});

test("clean bilingual copy is clear", () => {
  const findings = runContentRules({ headline: "Fresh coffee, made for the heat", body: "قهوة باردة" });
  assert.equal(verdictFor(findings).verdict, "clear");
});

test("superlatives and health claims need evidence", () => {
  const findings = runContentRules({ headline: "The best clinic in Dubai, 100% guaranteed" });
  const ids = findings.map((finding) => finding.ruleId);
  assert.ok(ids.includes("superlatives"));
  assert.ok(ids.includes("health-claims"));
  const pack = permitPack(findings, { screenCount: 3 });
  assert.ok(pack.items.some((item) => /health authority/i.test(item)));
});

test("food during Ramadan gets a scheduling note", () => {
  assert.ok(overlapsRamadan("2027-02-20", "2027-02-28"));
  const findings = runContentRules({ headline: "Burger meal deal", body: "وجبة", flightStart: "2027-02-20", flightEnd: "2027-02-28" });
  assert.ok(findings.some((finding) => finding.ruleId === "ramadan-daytime"));
});

test("model findings merge with rule findings, keeping the higher severity", () => {
  const merged = mergeFindings(
    [{ ruleId: "superlatives", title: "Unproven claim", severity: "medium", detail: "", fix: "", matched: ["best"], source: "rules" }],
    [{ ruleId: "superlatives", title: "Unproven claim", severity: "high", detail: "", fix: "", matched: ["No. 1"], source: "claude" }, { ruleId: "imagery", title: "Image", severity: "low", detail: "", fix: "", matched: [], source: "claude" }],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].severity, "high");
  assert.deepEqual(merged[0].matched.sort(), ["No. 1", "best"].sort());
});
