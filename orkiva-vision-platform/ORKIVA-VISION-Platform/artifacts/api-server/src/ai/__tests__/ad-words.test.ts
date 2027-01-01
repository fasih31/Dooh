import test from "node:test";
import assert from "node:assert/strict";
import { bannedWords, CONTENT_RULES, needsAdPermit, runContentRules, shownSummary, verdictFor } from "../content-rules.ts";
import { findWords } from "../ad-words.ts";

/** Rule ids found, leaving out the note about Arabic. */
const ids = (headline: string, country = "AE") => runContentRules({ headline, country }).map((f) => f.ruleId).filter((id) => id !== "arabic-missing");

const BANNED: Array<[string, string[]]> = [
  ["alcohol", ["Cold beers tonight", "Red wine from Italy", "Vodka and whisky", "Whiskies of Scotland", "Champagne brunch", "Gin and tonic night", "Spiced rum", "مشروبات كحولية", "فودكا وويسكي", "الويسكي الأصلي", "بيرة باردة", "والبيرة", "النبيذ الأحمر", "خمور", "نبيذ"]],
  ["tobacco", ["New vape flavours", "E-cigarettes in store", "e cigarette", "Shisha lounge", "Cuban cigars", "فيب جديد", "فيب", "سجائر إلكترونية", "السجائر الإلكترونية", "سيجارة إلكترونية", "شيشة", "الشيشة", "أرجيلة", "تَبْغ فاخر"]],
  ["gambling", ["Play casino online", "Sports betting", "Lottery draw this Friday", "Online poker", "كازينو", "الكازينو الأول", "للكازينو", "مراهنات رياضية", "يانصيب", "القمار"]],
  ["weapons", ["Rifles and ammo", "Hunting rifle sale", "Gun shop", "Handguns", "أسلحة نارية", "مسدسات", "ذخيرة", "بنادق صيد"]],
  ["drugs", ["Cannabis store", "CBD oil", "Buy weed", "Cocaine", "مخدرات", "ماريجوانا", "كوكايين"]],
  ["adult", ["Porn videos", "Sex toys", "Strip club", "محتوى إباحي", "أفلام إباحية"]],
  ["pork", ["Pork belly", "Crispy bacon", "Ham and cheese", "لحم خنزير", "لحم الخنزير"]],
];

test("words clearly for something that can't run are stopped, in English and Arabic", () => {
  for (const [id, texts] of BANNED) for (const text of texts) {
    const finding = runContentRules({ headline: text, country: "AE" }).find((f) => f.ruleId === id);
    assert.equal(finding?.banned, true, `${id}: ${text}`);
    assert.ok(bannedWords(text, "SA"), text);
  }
});

test("harmless words that look like them are left alone", () => {
  const harmless = [
    "A bar of soap", "Wine-red dress", "A wine red sofa", "A shot of espresso", "Fruit cocktail", "Cocktail dress", "Alcohol-free perfume", "Ginger beer recipe", "Wadi Rum tours", "Champagne gold phone", "Apple cider vinegar",
    "Guinness World Records", "Lotto sportswear", "Glue gun", "Massage gun", "Top Gun in cinemas", "Forks and knives", "No smoking please", "Smoking hot deals in town", "Alphabet blocks", "Time slots open", "Your best bet", "Hamburger", "Hampshire", "West Ham United", "Beef bacon", "Turkey ham",
    "Black Opium", "Nude lipstick", "Section and sector", "Sweet treats", "Trick or treats", "Shampoo", "Skin and hair", "Virgin Megastore", "Grape juice", "Vapour steam iron", "Essex", "Kabul", "Weed killer", "Seaweed",
    "سيارة كبيرة", "مدينة كبيرة", "وسكن مريح", "عباية نبيذية", "هام جدا", "معجون أسنان", "حشيش صناعي", "خالي من الكحول", "قهوة باردة", "شارع الشيخ زايد", "رخام طبيعي", "نخيل", "تبغي توصيل", "خميرة", "خمار", "بيت كبير", "فيلم عائلي", "يا نصيبي", "معرض السيارات",
  ];
  const banned = new Set(CONTENT_RULES.filter((rule) => rule.banned).map((rule) => rule.id));
  for (const text of harmless) assert.deepEqual(ids(text).filter((id) => banned.has(id) || ["modesty", "politics-religion", "national-symbols", "health-claims"].includes(id)), [], text);
});

test("words that could mean a banned thing, or warn against it, go to the reviewer and stop nothing", () => {
  for (const [id, text] of [["alcohol", "Rum and raisin ice cream"], ["alcohol", "Non-alcoholic beer"], ["alcohol", "بيرة شعير"], ["tobacco", "Quit smoking today"], ["tobacco", "الإقلاع عن التدخين"], ["drugs", "لا للمخدرات"], ["drugs", "Say no to drugs"], ["weapons", "Water guns for kids"], ["pork", "Pepperoni pizza"], ["gambling", "كسب رهان المستقبل"]] as const) {
    assert.equal(bannedWords(text, "AE"), null, text);
    const finding = runContentRules({ headline: text, country: "AE" }).find((f) => f.ruleId === id);
    assert.ok(finding && !finding.banned, text);
    assert.match(finding.title, /^Might be about/);
  }
});

test("softer topics are flagged for the reviewer, never stopped", () => {
  const soft: Array<[string, string[]]> = [
    ["modesty", ["Lingerie sale", "New bikinis", "لانجري", "بيكيني جديد", "ملابس داخلية", "الملابس الداخلية"]],
    ["politics-religion", ["Church donation", "Vote for change", "تبرع للكنيسة", "انتخابات", "حزب"]],
    ["medicine", ["Medicine for diabetes", "Antibiotics delivered", "Ozempic here", "دواء السكري", "أدوية", "مضاد حيوي"]],
    ["weight-loss", ["Lose weight fast", "Lose 10 kg", "Slimming tea", "حبوب تنحيف", "دواء تنحيف", "إنقاص الوزن", "التخسيس"]],
    ["health-claims", ["Cures diabetes", "Dental clinic", "عيادة أسنان", "علاج الصداع"]],
    ["crypto", ["Buy bitcoin", "عملات رقمية"]],
    ["financial", ["Personal loans", "12% returns", "قرض شخصي", "استثمار"]],
    ["real-estate", ["Off-plan apartments", "Luxury villas", "شقق للبيع", "عقارات"]],
    ["competitions", ["Win a car", "Raffle draw", "اربح سيارة", "مسابقة"]],
    ["promotions", ["30% off", "Winter sale", "خصم 30%", "تخفيضات"]],
    ["charity", ["Donate now", "Charity run", "تبرعوا الآن", "زكاة"]],
  ];
  for (const [id, texts] of soft) for (const text of texts) {
    assert.ok(ids(text).includes(id), `${id}: ${text} gave ${ids(text).join(", ")}`);
    assert.equal(bannedWords(text, "AE"), null, text);
  }
});

test("the stop names the topic, the words and the way out", () => {
  const stop = bannedWords("Ice cold vodka", "SA")!;
  assert.match(stop.message, /about alcohol \("vodka"\)/);
  assert.match(stop.message, /public screens in Saudi Arabia/);
  assert.match(stop.message, /change the words and try again, or ask support/);
  assert.deepEqual(stop.nouns, ["alcohol"]);
});

test("the words shown are the ones written, vowels and all", () => {
  const list = CONTENT_RULES.find((rule) => rule.id === "gambling")!.words;
  assert.deepEqual(findWords(list, "زوروا الكَازِينُو اليوم").clear, ["الكَازِينُو"]);
});

test("the check follows the screens' country", () => {
  const permit = (country: string) => runContentRules({ headline: "شقق للبيع", country }).find((f) => f.ruleId === "real-estate")!.detail;
  assert.match(permit("SA"), /Real Estate General Authority/);
  assert.match(permit("AE"), /emirate's real estate regulator/);
  assert.match(runContentRules({ headline: "Winter coats", country: "SA" }).find((f) => f.ruleId === "arabic-missing")!.detail, /Saudi Arabia/);
  // Pork stops in the UAE, Saudi Arabia and Qatar; somewhere else it goes to the reviewer.
  assert.ok(bannedWords("Pork ribs", "QA"));
  assert.equal(bannedWords("Pork ribs", "GB"), null);
  assert.ok(ids("Pork ribs", "GB").includes("pork"));
});

test("topics that need an ad permit ask for one, and the result says it only read the words", () => {
  assert.equal(needsAdPermit(runContentRules({ headline: "Dental clinic" })), true);
  assert.equal(needsAdPermit(runContentRules({ headline: "Winter coats" })), false);
  for (const text of ["قهوة", "Dental clinic", "Lingerie"]) assert.match(verdictFor(runContentRules({ headline: text })).summary, /basic automatic check of the words; the reviewer checks the picture/);
  assert.match(shownSummary("No common issues found. A person still reviews it."), /basic automatic check/);
});
