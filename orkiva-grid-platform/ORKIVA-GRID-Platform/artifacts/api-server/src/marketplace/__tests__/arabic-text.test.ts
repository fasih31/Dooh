import { test } from "node:test";
import assert from "node:assert/strict";
import { checkArabicText, hasArabic } from "../arabic-text";
import { checkLegibility } from "../../ai/legibility";

const ids = (text: string) => checkArabicText(text).map((issue) => issue.id);

test("good Arabic passes the Arabic text check", () => {
  assert.deepEqual(ids("Summer Sale 50% تخفيضات الصيف حتى ٥٠٪"), []);
  assert.deepEqual(ids("أهلا وسهلا بكم في مول المارينا"), []);
  assert.deepEqual(ids("English only, no Arabic"), []);
});

test("pre-joined Arabic letters from a design tool are caught", () => {
  // "سلام" pasted in presentation forms
  const shaped = "ﺳﻼﻡ";
  assert.ok(hasArabic(shaped));
  assert.ok(ids(`Sale ${shaped}`).includes("arabic-shaped"));
});

test("Arabic written backwards is caught", () => {
  // "مدرسة" and "مكتبة" reversed start with ة
  assert.ok(ids("ةسردم ةبتكم").includes("arabic-reversed"));
  assert.ok(!ids("مدرسة مكتبة").includes("arabic-reversed"));
});

test("letters standing apart, and mixed words, are caught", () => {
  assert.ok(ids("ع ر ض خاص").includes("arabic-split"));
  assert.ok(!ids("قهوة و شاي").includes("arabic-split"));
  assert.ok(ids("عرضSale اليوم").includes("arabic-mixed"));
});

test("a much shorter Arabic line gets a tip", () => {
  const issue = checkArabicText("Visit our new store at Marina Mall this weekend for big savings عرض").find((item) => item.id === "arabic-short");
  assert.equal(issue?.level, "tip");
});

test("Arabic needs more size than Latin text on the legibility check", () => {
  const screen = { id: "s", name: "S", category: "mall", resolution: "1080x1920", orientation: "portrait" };
  const base = { textColour: "#FFFFFF", backgroundColour: "#000000", screen };
  // 6 m away needs about 50 mm Latin, about 57 mm Arabic. 4.8% of 1.6 m at 0.7 is about 54 mm.
  const latin = checkLegibility({ ...base, headline: "Big Sale", headlineSizePercent: 4.8 });
  const arabic = checkLegibility({ ...base, headline: "تخفيضات كبيرة", headlineSizePercent: 4.8 });
  assert.equal(latin.checks.find((c) => c.id === "text-size")?.status, "pass");
  assert.equal(arabic.checks.find((c) => c.id === "arabic")?.status, "warn");
  const broken = checkLegibility({ ...base, headline: "ةسردم", headlineSizePercent: 10 });
  assert.equal(broken.checks.find((c) => c.id === "arabic-shape")?.status, "fail");
});
