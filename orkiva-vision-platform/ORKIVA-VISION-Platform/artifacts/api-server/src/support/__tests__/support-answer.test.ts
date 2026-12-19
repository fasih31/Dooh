import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuestion, faqs, faqsFor, guides, guidesFor, isOwnPage, searchHelp } from "../../../../orkiva-vision/src/lib/support-answer";

const cases: Array<[string, string]> = [
  ["how much does it cost?", "/pricing"],
  ["I forgot my password", "/auth/forgot-password"],
  ["how do I cancel my booking", "/guides/brands#cancel"],
  ["can I book screens in Riyadh in SAR", "/guides/brands#book"],
  ["what permit do I need for my screen", "/guides/screen-owners#permit"],
  ["when do I get my payout", "/guides/screen-owners#payout"],
  ["how do I talk to a human", "/contact"],
  ["who approves the ads", "/guides/brands#approval"],
  ["does my ad need arabic", "/guides/brands#book"],
  ["how do I send an emergency message", "/guides/government#emergency"],
  ["how do I pay for my booking", "/guides/brands#pay"],
  ["when is the invoice due", "/guides/brands#pay"],
  ["how do I list my billboard", "/guides/screen-owners#add"],
  ["how do I set the price of my screen", "/guides/screen-owners#price"],
  ["can I see where my ad played", "/guides/brands#results"],
  ["is my data safe", "/security"],
  ["do you use chatgpt on my data", "/security"],
  ["how do I add my team", "/guides/brands#team"],
  ["can I advertise to teenagers", "/guides/brands#plan"],
  ["my screen is offline", "/guides/screen-owners#player"],
  ["how do agencies book for clients", "/guides/agencies#clients"],
  ["how do I advertise", "/guides/brands#book"],
];

test("common questions get the right page", () => {
  for (const [question, href] of cases) {
    const answer = answerQuestion(question);
    assert.equal(answer.found, true, question);
    assert.equal(answer.link?.href, href, question);
  }
});

test("questions outside the guides go to a person, with no invented answer", () => {
  for (const question of ["what is the weather in Paris", "write me a poem about the ocean", ""]) {
    const answer = answerQuestion(question);
    assert.equal(answer.found, false, question);
    assert.match(answer.text, /couldn't find that/);
  }
});

test("every link the assistant can show is a page on this website", () => {
  const links = [...faqs.map((faq) => faq.link), ...guides.flatMap((guide) => [guide.path, ...guide.sections.map((s) => `${guide.path}#${s.id}`)])];
  for (const link of links) assert.equal(isOwnPage(link), true, link);
  assert.equal(isOwnPage("https://example.com"), false);
  assert.equal(isOwnPage("//evil.example"), false);
  assert.equal(isOwnPage("javascript:alert(1)"), false);
});

const arabicCases: Array<[string, string]> = [
  ["كم التكلفة؟", "/pricing"],
  ["نسيت كلمة المرور", "/auth/forgot-password"],
  ["كيف ألغي الحجز", "/guides/brands#cancel"],
  ["كيف أحجز الشاشات", "/guides/brands#book"],
  ["ما التصريح الذي أحتاجه لشاشتي", "/guides/screen-owners#permit"],
  ["متى أستلم مستحقاتي", "/guides/screen-owners#payout"],
  ["أريد التحدث مع شخص", "/contact"],
  ["من يوافق على الإعلانات", "/guides/brands#approval"],
  ["هل بياناتي آمنة", "/security"],
  ["كيف أدرج شاشتي", "/guides/screen-owners#add"],
];

test("the Arabic website's assistant answers Arabic questions from the Arabic guides", () => {
  const misses: string[] = [];
  for (const [question, href] of arabicCases) {
    const answer = answerQuestion(question, "ar");
    if (!answer.found || !answer.link?.href.startsWith(href.split("#")[0]!)) misses.push(`${question} -> ${answer.link?.href ?? "none"}`);
  }
  assert.deepEqual(misses, []);
  const unknown = answerQuestion("اكتب لي قصيدة عن البحر", "ar");
  assert.equal(unknown.found, false);
  assert.match(unknown.text, /لم أجد/);
});

test("the Arabic guides match the English ones: same pages, sections and links", () => {
  const en = guidesFor("en");
  const ar = guidesFor("ar");
  assert.deepEqual(ar.map((g) => [g.id, g.path, g.sections.map((s) => s.id)]), en.map((g) => [g.id, g.path, g.sections.map((s) => s.id)]));
  assert.deepEqual(faqsFor("ar").map((f) => [f.id, f.link]), faqsFor("en").map((f) => [f.id, f.link]));
  for (const guide of ar) assert.match(guide.title, /[؀-ۿ]/, guide.id);
});

test("troubleshooting, account and support questions reach the help and account guide", () => {
  const cases: Array<[string, string, "en" | "ar"]> = [
    ["my payment failed", "/guides/help-and-account#payment-failed", "en"],
    ["I can't log in", "/guides/help-and-account#cant-sign-in", "en"],
    ["how do I delete my account", "/guides/help-and-account#privacy", "en"],
    ["where is my ticket", "/guides/help-and-account#get-help", "en"],
    ["screen not playing", "/guides/help-and-account#screen-not-playing", "en"],
    ["فشل الدفع", "/guides/help-and-account#payment-failed", "ar"],
    ["رُفض إعلاني", "/guides/help-and-account#ad-refused", "ar"],
    ["لا أستطيع تسجيل الدخول", "/guides/help-and-account#cant-sign-in", "ar"],
  ];
  for (const [question, href, lang] of cases) assert.equal(answerQuestion(question, lang).link?.href, href, question);
});

test("the guides search lists several matches, best first, and only this website's pages", () => {
  const hits = searchHelp("refund invoice");
  assert.ok(hits.length >= 2);
  assert.ok(hits.every((hit) => isOwnPage(hit.href) && hit.label && hit.text));
  assert.equal(new Set(hits.map((hit) => hit.href)).size, hits.length, "no page twice");
  assert.deepEqual(searchHelp(""), []);
  assert.deepEqual(searchHelp("the and of"), []);
  assert.ok(searchHelp("الفواتير", "ar").length > 0);
});
