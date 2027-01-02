import test from "node:test";
import assert from "node:assert/strict";
import { templateLines } from "../ad-copy.ts";

const ARABIC = /[\u0621-\u064A]/;

test("lines come in the language asked for, and none is blank", () => {
  for (const [product, offer] of [["Winter coats", "30% off"], ["Harbor Coffee, new Marina branch", ""], ["قهوة مثلجة", "خصم ٢٠٪"], ["Northstar", "Free delivery"]] as const) {
    for (const languages of [["en"], ["ar"], ["en", "ar"]] as Array<Array<"en" | "ar">>) {
      const { lines } = templateLines(product, offer, languages, 4);
      assert.ok(lines.length >= 2, `${product} ${languages}`);
      for (const line of lines) assert.ok(line.headline.trim() && line.callToAction.trim(), `${product} ${languages}`);
      for (const line of lines) if (line.language === "ar") assert.match(line.headline, ARABIC);
      if (languages.length === 1 && languages[0] === "ar") assert.ok(lines.every((line) => line.language === "ar"));
    }
  }
  const both = templateLines("Winter coats", "", ["en", "ar"], 4).lines.map((line) => line.language);
  assert.deepEqual(both, ["en", "ar", "en", "ar"]);
});

test("English lines read naturally for things and for brands", () => {
  const heads = (product: string, offer = "") => templateLines(product, offer, ["en"], 6).lines.map((line) => line.headline);
  assert.deepEqual(heads("Winter coats", "30% off").slice(0, 3), ["Winter coats. 30% off", "Say hello to winter coats", "Winter coats, close to you"]);
  assert.ok(heads("Harbor Coffee, new Marina branch").includes("Time for Harbor Coffee"));
  assert.ok(heads("Northstar").includes("Say hello to Northstar"));
  for (const head of heads("Winter coats")) assert.doesNotMatch(head, /\bMeet\b/);
  // Short enough to read at a glance.
  for (const head of heads("The new winter collection of coats and scarves for everyone")) assert.ok(head.split(" ").length <= 9, head);
});

test("Arabic lines say the product and the offer in Arabic where that is known", () => {
  const { lines } = templateLines("Winter coats", "30% off", ["ar"], 3);
  assert.equal(lines[0]!.headline, "المعاطف الشتوية. خصم 30%");
  assert.equal(lines[1]!.headline, "اكتشفوا المعاطف الشتوية");
  const arabic = templateLines("قهوة مثلجة", "", ["en", "ar"], 4);
  assert.ok(arabic.lines.every((line) => line.language === "ar"), "no English line around an Arabic name");
  assert.match(arabic.note!, /in English to get English lines/);
  const unknown = templateLines("Northstar", "Gift with every visit", ["ar"], 3);
  assert.ok(unknown.lines.every((line) => !/Gift/.test(line.headline + line.supportingText)));
  assert.match(unknown.note!, /offer in Arabic/);
});

test("a line never ends on a small word, a brand keeps its capital, and an English description stays out of Arabic lines", () => {
  const heads = (product: string) => templateLines(product, "20% off kids shoes", ["en"], 6).lines.map((line) => line.headline);
  for (const product of ["Northstar family day at the mall", "Grand opening of our second showroom in the new business district of Dubai"]) {
    for (const head of heads(product)) assert.doesNotMatch(head, /\b(at|the|of|in|our|a)([.?,]|$)/i, head);
  }
  assert.ok(heads("Northstar family day at the mall").includes("Say hello to Northstar family day at the mall"));
  const arabic = templateLines("Northstar family day at the mall", "", ["en", "ar"], 6);
  assert.ok(arabic.lines.every((line) => line.language === "en"));
  assert.match(arabic.note ?? "", /in Arabic/);
});
