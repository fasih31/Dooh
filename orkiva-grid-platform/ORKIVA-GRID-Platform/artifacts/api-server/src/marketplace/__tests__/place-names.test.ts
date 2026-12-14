import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { listScreensFor, registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { listListings, marketMap, publicMarketScreens, quoteBooking, setListing, setScreenNames, withLineArabic, type BookingLine } from "../commerce";
import { bookableScreens } from "../submissions";
import { bulkScreens } from "../bulk-screens";
import { arabicOf, builtInAreaArabic, matchesPlace, readArabicName, searchable } from "../place-names";
import { matchAreas } from "../../ai/brief-parser";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const otherOwner = session({ sub: "usr-other", name: "Other Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-other", organizationName: "Other Screens" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

const expiry = () => uaeToday(new Date(Date.now() + 300 * 86_400_000));

async function listedScreen(extra: Record<string, unknown> = {}, area = "Dubai Marina", name = "Marina Walk") {
  const made = await registerScreen(owner, { name, area, venue: "Mall", permitRef: "P-1", permitExpiresOn: expiry(), ...extra }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed: 500, slots: 4 });
  return made.screen.id;
}

test("Arabic names must have Arabic letters, fit 120 characters and have no < > or control characters", () => {
  assert.equal(readArabicName("  ممشى   المرسى ", "nameAr"), "ممشى المرسى");
  assert.equal(readArabicName("", "nameAr"), null);
  assert.equal(readArabicName("   ", "areaAr"), null);
  assert.equal(readArabicName(undefined, "nameAr"), undefined);
  assert.throws(() => readArabicName("Marina Walk", "nameAr"), { code: "NAME_AR_NOT_ARABIC", message: "The Arabic name needs Arabic letters. Leave it empty if there isn't one." });
  assert.throws(() => readArabicName("12345", "areaAr"), { code: "AREA_AR_NOT_ARABIC" });
  assert.throws(() => readArabicName("م".repeat(121), "venueAr"), { code: "VENUE_AR_TOO_LONG", message: "The Arabic address or venue can be up to 120 characters" });
  assert.equal(readArabicName("م".repeat(120), "venueAr"), "م".repeat(120));
  assert.throws(() => readArabicName("<b>ممشى</b>", "nameAr"), { code: "NAME_AR_CHARACTERS" });
  assert.throws(() => readArabicName("ممشى > المرسى", "nameAr"), { code: "NAME_AR_CHARACTERS" });
  assert.throws(() => readArabicName("ممشى\u0000المرسى", "nameAr"), { code: "NAME_AR_CHARACTERS" });
  assert.throws(() => readArabicName("ممشى‮المرسى", "nameAr"), { code: "NAME_AR_CHARACTERS" });
  assert.throws(() => readArabicName(42, "nameAr"), { code: "NAME_AR_INVALID" });
});

test("a bad Arabic name stops the screen from being registered or listed", async () => {
  await assert.rejects(registerScreen(owner, { name: "Marina Walk", area: "Dubai Marina", nameAr: "Marina Walk" }, false), { status: 422, code: "NAME_AR_NOT_ARABIC" });
  const id = await listedScreen();
  await assert.rejects(setListing(owner, id, { dailyAed: 900, areaAr: "<script>" }), { status: 422, code: "AREA_AR_CHARACTERS" });
  const [row] = await listListings(owner);
  assert.equal(row!.listing!.dailyAed, 500, "nothing was saved");
});

test("an owner sets Arabic names when registering, changes them, and clears them", async () => {
  const id = await listedScreen({ nameAr: "ممشى المرسى", venueAr: "مارينا مول" });
  let [row] = await listListings(owner);
  assert.equal(row!.nameAr, "ممشى المرسى");
  assert.equal(row!.venueAr, "مارينا مول");
  assert.deepEqual(row!.ownArabic, { nameAr: "ممشى المرسى", areaAr: null, venueAr: "مارينا مول" });

  const changed = await setScreenNames(owner, id, { nameAr: "ممشى مرسى دبي", areaAr: "المرسى" });
  assert.equal(changed.nameAr, "ممشى مرسى دبي");
  assert.equal(changed.areaAr, "المرسى", "the owner's own area wins over the built-in one");
  assert.equal(changed.venueAr, "مارينا مول", "a field not sent is kept");

  await setListing(owner, id, { venueAr: "", addressAr: "مارينا مول، شارع الشيخ زايد" });
  [row] = await listListings(owner);
  assert.equal(row!.ownArabic.venueAr, null);
  assert.equal(row!.venueAr, "مركز تسوق", "a cleared venue falls back to the built-in venue type");
  assert.equal(row!.listing!.details!.addressAr, "مارينا مول، شارع الشيخ زايد");

  const cleared = await setScreenNames(owner, id, { nameAr: "", areaAr: "" });
  assert.equal(cleared.nameAr, null);
  assert.equal(cleared.areaAr, "مرسى دبي", "with no own area, the built-in Arabic shows");
  assert.deepEqual(cleared.ownArabic, { nameAr: null, areaAr: null, venueAr: null });

  const [view] = await listScreensFor(owner, false);
  assert.equal(view!.areaAr, "مرسى دبي");
  assert.deepEqual(view!.ownArabic, { nameAr: null, areaAr: null, venueAr: null });
});

test("another owner or a brand can't change a screen's Arabic names", async () => {
  const id = await listedScreen({ nameAr: "ممشى المرسى" });
  await assert.rejects(setScreenNames(otherOwner, id, { nameAr: "اسم آخر" }), { status: 404, code: "SCREEN_NOT_FOUND" });
  await assert.rejects(setScreenNames(brand, id, { nameAr: "اسم آخر" }), { status: 404, code: "SCREEN_NOT_FOUND" });
  await assert.rejects(setListing(otherOwner, id, { dailyAed: 600, nameAr: "اسم آخر" }), { code: "SCREEN_NOT_FOUND" });
  const [row] = await listListings(owner);
  assert.equal(row!.nameAr, "ممشى المرسى");
});

test("browse, the map and the public website return the Arabic name and the built-in area", async () => {
  await listedScreen({ nameAr: "ممشى المرسى" });
  const [bookable] = await bookableScreens();
  assert.equal(bookable!.nameAr, "ممشى المرسى");
  assert.equal(bookable!.areaAr, "مرسى دبي");
  assert.equal(bookable!.venueAr, "مركز تسوق");
  const [card] = await publicMarketScreens();
  assert.equal(card!.nameAr, "ممشى المرسى");
  assert.equal(card!.locationAr, "مرسى دبي");
  const { screens } = await marketMap(brand);
  assert.equal(screens[0]!.nameAr, "ممشى المرسى");
  assert.equal(screens[0]!.areaAr, "مرسى دبي");
});

test("a search in Arabic finds a screen by its Arabic name, area or venue", async () => {
  await listedScreen({ nameAr: "ممشى المرسى" });
  await listedScreen({}, "Riyadh Al Malqa", "Al Noor School Road");
  assert.deepEqual((await bookableScreens("ممشى")).map((s) => s.name), ["Marina Walk"]);
  assert.deepEqual((await bookableScreens("مرسى دبي")).map((s) => s.name), ["Marina Walk"], "the built-in area");
  assert.deepEqual((await bookableScreens("الرياض")).map((s) => s.name), ["Al Noor School Road"]);
  assert.deepEqual((await bookableScreens("ألملقا")).map((s) => s.name), ["Al Noor School Road"], "letter variants match");
  assert.deepEqual((await bookableScreens("marina")).map((s) => s.name), ["Marina Walk"], "English still works");
  assert.equal((await bookableScreens()).length, 2);
  assert.equal((await bookableScreens("جدة")).length, 0);
  assert.equal(matchesPlace("مرسى", { name: "x", area: "Dubai Marina" }), true);
  assert.equal(searchable("مُرْسَى"), searchable("مرسى"));
});

test("built-in Arabic covers areas, cities and a city with an area", () => {
  assert.equal(builtInAreaArabic("Dubai Marina"), "مرسى دبي");
  assert.equal(builtInAreaArabic("downtown dubai"), "وسط مدينة دبي");
  assert.equal(builtInAreaArabic("Abu Dhabi Yas Island"), "جزيرة ياس، أبوظبي");
  assert.equal(builtInAreaArabic("Riyadh Al Malqa"), "الملقا، الرياض");
  assert.equal(builtInAreaArabic("Al Nahda Sharjah"), "النهدة، الشارقة");
  assert.equal(builtInAreaArabic("Dubai Deira"), "ديرة، دبي");
  assert.equal(builtInAreaArabic("Doha"), "الدوحة");
  assert.equal(builtInAreaArabic("Somewhere New"), null);
  assert.deepEqual(arabicOf({ area: "JLT", venue: "Roadside", areaAr: "أبراج البحيرات" }), { nameAr: null, areaAr: "أبراج البحيرات", venueAr: "على الطريق" });
  assert.deepEqual(matchAreas("50 screens in مرسى دبي for two weeks", ["Dubai Marina", "JLT"]), ["Dubai Marina"]);
});

test("booking lines keep the Arabic name; older lines take the screen's Arabic now", async () => {
  const id = await listedScreen({ nameAr: "ممشى المرسى" });
  const quote = await quoteBooking([id], new Date(Date.now() + 86_400_000), new Date(Date.now() + 3 * 86_400_000));
  assert.equal(quote.lines[0]!.screenNameAr, "ممشى المرسى");
  assert.equal(quote.lines[0]!.areaAr, "مرسى دبي");
  const old: BookingLine = { screenId: id, screenName: "Marina Walk", area: "Dubai Marina", ownerOrganizationId: "org-marina", ownerName: "Marina Mall", dailyAed: 500, days: 2, amountAed: 1000 };
  const gone: BookingLine = { ...old, screenId: "scr-gone000000", area: "Business Bay" };
  const [row] = await withLineArabic([{ data: { lines: [old, gone] } }]);
  assert.equal(row!.data.lines[0]!.screenNameAr, "ممشى المرسى");
  assert.equal(row!.data.lines[1]!.screenNameAr, null, "a screen that is gone stays in English");
  assert.equal(row!.data.lines[1]!.areaAr, "الخليج التجاري");
});

test("a bulk upload reads Arabic columns, and refuses a row without Arabic letters", async () => {
  const header = "name,area,venue,arabic name,arabic area,price per day";
  const good = await bulkScreens(owner, { dryRun: false, csv: `${header}\nKids Zone,Deira,Mall,منطقة الأطفال,,600\n` });
  assert.equal(good.ready, true, JSON.stringify(good.rows));
  const [row] = await listListings(owner);
  assert.equal(row!.nameAr, "منطقة الأطفال");
  assert.equal(row!.areaAr, "ديرة");
  const bad = await bulkScreens(owner, { dryRun: true, csv: `${header}\nRoof Screen,Deira,Mall,Roof Screen,,600\n` });
  assert.equal(bad.ready, false);
  assert.match(bad.rows[0]!.problems.join(" "), /needs Arabic letters/);
});
