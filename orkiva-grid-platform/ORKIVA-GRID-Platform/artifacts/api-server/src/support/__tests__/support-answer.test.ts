import { test } from "node:test";
import assert from "node:assert/strict";
import { answerQuestion, faqs, guides, isOwnPage } from "../../../../orkiva-grid/src/lib/support-answer";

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
