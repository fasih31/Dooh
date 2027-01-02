import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { listBookings, listInvoices, payInvoice, setListing } from "../commerce";
import { decideSubmission, submitAd } from "../submissions";
import { ACTIONS, askOrkiva, HELP, looksLikeBrief } from "../assistant";

/** Ask ORKIVA answers what people really ask, in English and Arabic, from their own account and nobody else's. */

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-publisher", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-smb", role: "Advertiser — Individual / SMB", portal: "advertiser", organizationId: "org-harbor-coffee", organizationName: "Harbor Coffee" });
const team = session({ sub: "usr-admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function screen(name: string, area: string, dailyAed: number, venue = "Mall") {
  const made = await registerScreen(owner, { name, area, venue, permitRef: "DM-1", permitExpiresOn: inDays(200).slice(0, 10) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed, slots: 6 });
  return made.screen;
}
const send = (who: SessionClaims, title: string, id: string) => submitAd(who, { title, dataUrl: png, screens: [id], validFrom: inDays(1), validTo: inDays(8) });
const ask = async (who: SessionClaims, question: string) => (await askOrkiva(who, question));

test("a brand hears about its own ads, bills and refusals, and never another brand's", async () => {
  const s = await screen("Walk", "Dubai Marina", 400);
  const sale = await send(brand, "Winter sale", s.id);
  await decideSubmission(regulator, sale.id, { decision: "approve" });
  const bad = await send(brand, "Loud ad", s.id);
  await decideSubmission(regulator, bad.id, { decision: "refuse", note: "The price is missing" });
  await send(otherBrand, "Morning coffee", s.id);

  const ads = await ask(brand, "Which of my ads are playing now?");
  assert.match(ads.answer, /^None of your ads is playing right now\./);
  assert.match(ads.answer, /Winter sale: approved, starts once the bill is paid/);
  assert.doesNotMatch(ads.answer, /Morning coffee/);
  assert.equal(ads.actions[0]!.path, "/billing");

  const due = (await listInvoices(brand))[0]!;
  for (const question of ["how do i pay my bill", "What do I need to pay? any bills", "ما الفواتير التي عليّ؟"]) {
    const bill = await ask(brand, question);
    assert.ok(bill.answer.includes("Winter sale"), question);
    assert.ok(bill.answer.includes(due.data.totalAed.toLocaleString("en-US")), `${question} gives the exact amount: ${bill.answer}`);
    assert.equal(bill.actions[0]!.path, "/billing");
  }
  assert.match((await ask(otherBrand, "what bills do I have")).answer, /no bills to pay/);

  const why = await ask(brand, "Why was my ad refused?");
  assert.match(why.answer, /Loud ad .*The price is missing/);
  assert.match((await ask(brand, "لماذا رُفض إعلاني؟")).answer, /Loud ad \(مرفوض/);

  await payInvoice(brand, due.id);
  assert.match((await ask(brand, "ما إعلاناتي المعروضة الآن؟")).answer, /Winter sale: تمت الموافقة ويبدأ لاحقاً/);
  assert.match((await ask(brand, "can I cancel my booking and get a refund?")).answer, /0 not paid yet, 1 paid/);
});

test("prices for a place and a length are the booking's own price, in both languages", async () => {
  await screen("Walk", "Dubai Marina", 400);
  await screen("Tower", "Dubai Marina", 900);
  await screen("Creek", "Dubai Deira", 100);
  const en = await ask(brand, "How much does it cost to advertise in Dubai Marina for a week?");
  assert.match(en.answer, /^2 screens in Dubai Marina: AED 400 to AED 900 a day/);
  // 400 x 7 = 2,800, and the fee and VAT on top: never a price without them.
  assert.match(en.answer, /For 7 days, the lowest is Walk at AED 3,[\d.]+, with the ORKIVA fee and VAT included\./);
  const ar = await ask(brand, "كم تكلفة الإعلان في دبي مارينا لمدة أسبوع؟");
  assert.match(ar.answer, /عدد الشاشات في .*: 2، والسعر من 400 درهم إلى 900 درهم/);
  assert.match((await ask(brand, "cheapest screens in Dubai")).answer, /I found 3 screens in Dubai\. The lowest prices:\n• Creek/);
  assert.match((await ask(brand, "screens in Dubai under 500 aed")).answer, /2 screens in Dubai fit under AED 500 a day/);
  assert.match((await ask(brand, "screens near schools in Dubai?")).answer, /no screens in Dubai near schools/);
});

test("an owner hears about earnings and screens, in both languages", async () => {
  const s = await screen("Walk", "Dubai Marina", 400);
  const ad = await send(brand, "Winter sale", s.id);
  await decideSubmission(regulator, ad.id, { decision: "approve" });
  assert.match((await ask(owner, "How much did I earn this month?")).answer, /haven't earned anything yet/);
  await payInvoice(brand, (await listInvoices(brand))[0]!.id);
  assert.match((await ask(owner, "How much did I earn this month?")).answer, /From bookings paid this month: AED 2,380 \(1 booking\)/);
  assert.match((await ask(owner, "كم كسبت هذا الشهر؟")).answer, /من الحجوزات المدفوعة هذا الشهر: 2,380 درهم/);
  assert.match((await ask(owner, "which screens are offline?")).answer, /1 of 1 screens is not connected\.\n• Walk: This screen has never connected/);
  assert.match((await ask(owner, "ما شاشاتي غير المتصلة؟")).answer, /الشاشات غير المتصلة: 1 من 1/);
  assert.match((await ask(owner, "what price should I charge for Walk?")).answer, /Walk: your price is AED 400 a day/);
  const key = await ask(owner, "كيف أربط شاشتي؟");
  assert.ok(key.found && key.translate, "a how-to question gets a help article");
});

test("everyday questions about money, permits, pausing and changes are answered, in both languages", async () => {
  const found = async (who: SessionClaims, question: string) => { const reply = await askOrkiva(who, question); assert.ok(reply.found, question); return reply.answer; };
  assert.match(await found(owner, "متى يصل المال إلى حسابي البنكي؟"), /payout|bank/i);
  await screen("Walk", "Dubai Marina", 400);
  assert.match(await found(owner, "Are my permits in order?"), /1 of 1 screens have a permit in order/);
  assert.match(await found(owner, "How do I pause a screen?"), /Stop taking new bookings/);
  assert.match(await found(brand, "Can I change my ad after sending it?"), /send it again/);
  assert.match(await found(regulator, "Which permits are expired?"), /Expired: \d/);
  assert.match(await found(team, "Who has not paid?"), /paid/);
});

test("an approved booking shows as unpaid to the brand and the owner until the bill is paid", async () => {
  const s = await screen("Walk", "Dubai Marina", 400);
  const ad = await send(brand, "Winter sale", s.id);
  await decideSubmission(regulator, ad.id, { decision: "approve" });
  const unpaid = async (who: SessionClaims) => (await listBookings(who)).map((row) => Boolean((row as { unpaid?: boolean }).unpaid));
  assert.deepEqual([await unpaid(brand), await unpaid(owner)], [[true], [true]]);
  await payInvoice(brand, (await listInvoices(brand))[0]!.id);
  assert.deepEqual([await unpaid(brand), await unpaid(owner)], [[false], [false]]);
});

test("a reviewer and the team hear what waits, what was refused and what was booked", async () => {
  const s = await screen("Walk", "Dubai Marina", 400);
  const first = await send(brand, "Loud ad", s.id);
  await send(otherBrand, "Morning coffee", s.id);
  for (const who of [regulator, team]) {
    assert.match((await ask(who, "How many ads are waiting for approval?")).answer, /^2 ads are waiting for review/);
    assert.match((await ask(who, "ما الإعلانات بانتظار الموافقة؟")).answer, /^الإعلانات بانتظار المراجعة: 2/);
  }
  await decideSubmission(regulator, first.id, { decision: "refuse", note: "Too loud" });
  assert.match((await ask(regulator, "show me ads refused this week")).answer, /^1 ad was refused in the last 7 days\.\n• Loud ad .*Too loud/);
  assert.match((await ask(team, "how many bookings today?")).answer, /^1 booking was made today\./);
  assert.match((await ask(team, "كم عدد الشاشات النشطة؟")).answer, /الشاشات المتصلة الآن: 0 من 1/);
  assert.equal((await ask(regulator, "how do I stop an ad immediately?")).actions[0]!.path, "/app/regulator");
  assert.match((await ask(team, "Open support tickets")).answer, /No support request is waiting/);
});

test("greetings get ideas, unknown questions say so, and a brief goes to the planner", async () => {
  for (const hello of ["hello", "مرحبا", "what can you do?"]) assert.match((await ask(brand, hello)).answer, /\n• /);
  const lost = await ask(brand, "can you sponsor my football team");
  assert.equal(lost.found, false, "so the website can look in its guides first");
  const plan = await ask(brand, "5 screens in Dubai Marina for two weeks, AED 40,000");
  assert.match(plan.actions[0]!.path, /^\/send-ad\?ask=5%20screens/);
  assert.equal(looksLikeBrief("How much does it cost to advertise for 2 weeks?"), false, "a question is answered, not planned");
  assert.ok(looksLikeBrief("أريد 5 شاشات في الرياض لمدة أسبوعين بميزانية 20000 ريال"));
});

test("buttons never lead to a page that was removed, and no answer names an old page or a supplier", () => {
  const gone = ["/planner", "/moments", "/app/ai-control", "/app/creative", "/screenos", "/operations", "/reports", "/finance", "/campaigns/new", "/onboarding"];
  for (const action of Object.values(ACTIONS).flat()) assert.ok(!gone.some((path) => action.path === path || action.path.startsWith(`${path}/`)), action.path);
  for (const article of HELP) assert.doesNotMatch(`${article.question} ${article.answer} ${article.words.join(" ")}`, /Plan with AI|AI pricing|Prices and slots|Open Send an ad|[Cc]laude/, article.id);
});
