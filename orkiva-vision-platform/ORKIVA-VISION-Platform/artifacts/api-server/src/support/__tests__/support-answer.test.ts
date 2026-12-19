import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuestion, chatLines, chatTranscript, faqs, faqsFor, guides, guidesFor, isOwnPage, searchHelp, sectionQuestions, videoOf, wantsPerson } from "../../../../orkiva-vision/src/lib/support-answer";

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

// The website's public folder, found by walking up from this file: the test also runs bundled into a temporary folder.
function websitePublic(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const sibling = path.join(dir, "orkiva-vision", "public");
    if (existsSync(sibling)) return sibling;
    const up = path.dirname(dir);
    if (up === dir) throw new Error("orkiva-vision/public not found");
    dir = up;
  }
}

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

test("every flow in every guide has steps, a page to go to and 2 to 4 questions, in English and Arabic", () => {
  for (const lang of ["en", "ar"] as const) {
    for (const guide of guidesFor(lang)) {
      for (const section of guide.sections) {
        const where = `${lang} ${guide.id}#${section.id}`;
        assert.ok(section.steps.length >= 2, `${where} has steps`);
        const questions = sectionQuestions(guide, section, lang);
        assert.ok(questions.length >= 2 && questions.length <= 4, `${where} has ${questions.length} questions`);
        assert.ok(questions.every((q) => q.q.trim() && q.a.trim()), where);
        for (const link of section.links ?? []) assert.equal(isOwnPage(link.href), true, `${where} ${link.href}`);
        if (section.video) {
          const video = videoOf(section);
          assert.ok(video, `${where}: a video must be a file in public/help-videos`);
          assert.ok(existsSync(path.join(websitePublic(), video!.src)), `${where}: ${video!.src} exists`);
        }
      }
    }
  }
  const en = guidesFor("en");
  const ar = guidesFor("ar");
  const shape = (list: typeof en) => list.map((g) => g.sections.map((s) => [s.id, s.steps.length, s.tips?.length ?? 0, s.faqs?.length ?? 0, (s.links ?? []).map((l) => l.href)]));
  assert.deepEqual(shape(ar), shape(en), "the Arabic guides have the same steps, tips, questions and links");
});

test("the flows each kind of user asks about are covered", () => {
  const sections = new Set(guides.flatMap((guide) => guide.sections.map((section) => `${guide.id}#${section.id}`)));
  for (const flow of [
    "help-and-account#sign-up", "help-and-account#sign-in", "help-and-account#reset-password", "help-and-account#company-check",
    "brands#find", "brands#plan", "brands#book", "brands#ad-file", "brands#approval", "brands#my-ads", "brands#pay", "brands#results",
    "agencies#clients", "screen-owners#add", "screen-owners#permit", "screen-owners#price", "screen-owners#player", "screen-owners#print-jobs",
    "screen-owners#payout", "government#live", "government#ads", "orkiva-team#support", "orkiva-team#company-checks", "help-and-account#screen-not-playing",
  ]) assert.ok(sections.has(flow), flow);
});

test("questions under a guide section are answered by the assistant and found by the search", () => {
  const cases: Array<[string, string, "en" | "ar"]> = [
    ["what file types can I upload", "/guides/brands#ad-file", "en"],
    ["can I see screens before I sign up", "/guides/brands#find", "en"],
    ["how do I block competitor ads on my screens", "/guides/screen-owners#brand-safety", "en"],
    ["how do I verify my company", "/guides/help-and-account#company-check", "en"],
    ["I lost my player key", "/guides/screen-owners#player", "en"],
    ["ما الملفات التي يمكنني رفعها", "/guides/brands#ad-file", "ar"],
    ["فقدت مفتاح المشغل", "/guides/screen-owners#player", "ar"],
  ];
  for (const [question, href, lang] of cases) assert.equal(answerQuestion(question, lang).link?.href, href, question);
  assert.ok(searchHelp("player key").some((hit) => hit.href === "/guides/screen-owners#player"));
});

test("asking for a person is spotted in English and Arabic, and ordinary questions aren't", () => {
  for (const text of ["can I talk to a human?", "I want to speak with someone", "customer service please", "أريد التحدث مع موظف", "تحدّث مع شخص"]) assert.equal(wantsPerson(text), true, text);
  for (const text of ["how do I book screens", "who approves the ads", "how much does it cost", "كيف أحجز الشاشات"]) assert.equal(wantsPerson(text), false, text);
});

test("the chat sent to a person keeps the newest messages and fits the contact form", () => {
  const turns = Array.from({ length: 10 }, (_, index) => ({ question: `question ${index}`, answer: answerQuestion("how do I pay") }));
  const lines = chatLines(turns);
  assert.equal(lines.length, 20);
  assert.deepEqual(lines.slice(-2).map((line) => line.from), ["person", "assistant"]);
  assert.equal(lines.at(-2)!.text, "question 9");
  const text = chatTranscript(lines, "en", 600);
  assert.ok(text.length <= 600);
  assert.match(text, /^My chat with the help assistant:/);
  assert.match(text, /earlier messages left out/);
  assert.match(text, /question 9/);
  assert.match(chatTranscript(lines.slice(0, 2), "ar"), /^محادثتي مع مساعد المساعدة:/);
});

test("a guide video is shown only from this website's help-videos folder", () => {
  assert.equal(videoOf({}), null);
  assert.deepEqual(videoOf({ video: { src: "/help-videos/brands-book.mp4", poster: "/help-videos/brands-book.jpg", durationSec: 74.6 } }), { src: "/help-videos/brands-book.mp4", poster: "/help-videos/brands-book.jpg", durationSec: 75 });
  assert.deepEqual(videoOf({ video: { src: "/help-videos/a.webm", poster: "https://evil.example/x.jpg" } }), { src: "/help-videos/a.webm" });
  assert.equal(videoOf({ video: { src: "https://evil.example/video.mp4" } }), null);
  assert.equal(videoOf({ video: { src: "/help-videos/../secret.mp4" } }), null);
});
