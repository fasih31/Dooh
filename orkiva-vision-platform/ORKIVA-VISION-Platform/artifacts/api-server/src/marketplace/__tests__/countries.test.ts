import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, governanceStore, setGovernanceStoreForTests } from "../../governance/store";
import { GovernanceError, registerScreen, reviewPermit, setRegulatorCountryLookup } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { recordRegulator, regulatorCountries, reviewCountriesFor } from "../regulators";
import { confirmBooking, quoteFor, setListing } from "../commerce";
import { canReview, forgetApprovalAuthority, regulatorDisabled, setApprovalAuthority, approvalModeFor } from "../approval-authority";
import { profileOf, validVatNumber } from "../einvoice";
import { COUNTRIES, currencyOf, isCountry, vatOf, utcOffsetMinutesOf } from "../countries";
import { citiesIn } from "../country-registry";
import {
  addArea, addCity, addCountry, countryAdmin, listCountriesAdmin, publicCountries, resetCountriesForTests, updateArea, updateCity, updateCountry,
} from "../country-settings";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const uaeReviewer = session({});
const saudiReviewer = session({ sub: "usr-gcam", organizationId: "org-gcam", organizationName: "Saudi reviewer" });
const owner = session({ sub: "usr-publisher", name: "Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const superAdmin = session({ sub: "usr-super", name: "Maya", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const teamAdmin = session({ sub: "usr-admin", name: "Admin", role: "ORKIVA Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();
const code = (expected: string) => (error: unknown) => error instanceof GovernanceError && error.code === expected;

const oman = {
  code: "OM", iso3: "OMN", nameEn: "Oman", nameAr: "عُمان", status: "pilot", currency: "OMR", timeZone: "Asia/Muscat", vatPercent: 5,
  centre: { latitude: 23.588, longitude: 58.3829, label: "Muscat" }, bounds: { south: 16.6, north: 26.4, west: 52, east: 59.9 },
};

beforeEach(async () => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  forgetApprovalAuthority();
  await resetCountriesForTests();
  setRegulatorCountryLookup(regulatorCountries);
  await recordRegulator(saudiReviewer.organizationId, saudiReviewer.organizationName, ["SA"], "Admin");
  await recordRegulator(uaeReviewer.organizationId, uaeReviewer.organizationName, ["AE"], "Admin");
});

async function listedScreen(country: "AE" | "SA" | "QA", area: string, place: [number, number]) {
  const { screen } = await registerScreen(owner, { name: `Screen ${area}`, area, venue: "Mall", permitRef: `P-${area}`, permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(uaeReviewer, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 1000, country, latitude: place[0], longitude: place[1] });
  return screen;
}

test("the UAE, Saudi Arabia and Qatar start with today's currency and VAT, and Qatar has no VAT", async () => {
  assert.deepEqual(["AE", "SA", "QA"].map((c) => [currencyOf(c), vatOf(c)]), [["AED", 0.05], ["SAR", 0.15], ["QAR", 0]]);
  assert.deepEqual([utcOffsetMinutesOf("AE"), utcOffsetMinutesOf("SA"), utcOffsetMinutesOf("QA")], [240, 180, 180]);
  const list = publicCountries();
  assert.deepEqual(list.map((c) => c.code), ["AE", "SA", "QA"]);
  assert.ok(list[0]!.cities.some((city) => city.nameEn === "Dubai" && city.nameAr === "دبي" && city.areas.some((a) => a.nameEn === "Dubai Marina")));
  assert.ok(list[2]!.cities.some((city) => city.nameEn === "Doha"));
  const qatar = (await countryAdmin(superAdmin, "QA")).country;
  assert.equal(qatar.vatPercent, 0);
  assert.equal(qatar.einvoiceScheme, "none");
  assert.match(qatar.taxNoteEn, /tax adviser/);
  // Nothing about ORKIVA's own company is made up: the legal entity starts empty.
  assert.deepEqual(qatar.legalEntity, { nameEn: "", nameAr: "", licenceNumber: "", taxNumber: "", address: "" });
});

test("only an ORKIVA Super Admin sees and changes countries", async () => {
  await assert.rejects(listCountriesAdmin(teamAdmin), code("ROLE_FORBIDDEN"));
  await assert.rejects(listCountriesAdmin(brand), code("ROLE_FORBIDDEN"));
  await assert.rejects(addCountry(teamAdmin, oman), code("ROLE_FORBIDDEN"));
  await assert.rejects(updateCountry(owner, "AE", { nameEn: "Elsewhere" }), code("ROLE_FORBIDDEN"));
  await assert.rejects(addCity(teamAdmin, "AE", { nameEn: "Hatta", nameAr: "حتا" }), code("ROLE_FORBIDDEN"));
  assert.equal((await listCountriesAdmin(superAdmin)).countries.length, 3);
});

test("a new country is checked field by field, then follows its own currency, VAT and time zone", async () => {
  await assert.rejects(addCountry(superAdmin, { ...oman, code: "OMN" }), code("COUNTRY_CODE_INVALID"));
  await assert.rejects(addCountry(superAdmin, { ...oman, code: "AE" }), code("COUNTRY_EXISTS"));
  await assert.rejects(addCountry(superAdmin, { ...oman, nameAr: "Oman" }), code("NAME_AR_REQUIRED"));
  await assert.rejects(addCountry(superAdmin, { ...oman, currency: "RIAL" }), code("CURRENCY_INVALID"));
  await assert.rejects(addCountry(superAdmin, { ...oman, timeZone: "Muscat" }), code("TIME_ZONE_INVALID"));
  await assert.rejects(addCountry(superAdmin, { ...oman, vatPercent: 80 }), code("VAT_INVALID"));
  await assert.rejects(addCountry(superAdmin, { ...oman, taxIdPattern: "([" }), code("TAX_ID_RULE_INVALID"));
  const added = await addCountry(superAdmin, { ...oman, taxIdPattern: "^OM\\d{10}$", taxIdHintEn: "OM and 10 digits" });
  assert.equal(added.country.status, "pilot");
  assert.ok(isCountry("OM"));
  assert.deepEqual([COUNTRIES.OM!.currency, vatOf("OM"), utcOffsetMinutesOf("OM")], ["OMR", 0.05, 240]);
  assert.equal(validVatNumber("OM", "OM1234567890"), true);
  assert.equal(validVatNumber("OM", "1234567890"), false);
  // A pilot country isn't offered to the public, and owners can't put screens there yet.
  assert.ok(!publicCountries().some((c) => c.code === "OM"));
  assert.ok(publicCountries(true).some((c) => c.code === "OM"));
  const { screen } = await registerScreen(owner, { name: "Muscat screen", area: "Qurum", venue: "Mall", permitRef: "P-OM", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(uaeReviewer, screen.id, { decision: "accept" });
  await assert.rejects(setListing(owner, screen.id, { dailyAed: 300, country: "OM", latitude: 23.6, longitude: 58.4 }), code("COUNTRY_CLOSED"));
  await updateCountry(superAdmin, "OM", { status: "live" });
  const listed = await setListing(owner, screen.id, { dailyAed: 300, country: "OM", latitude: 23.6, longitude: 58.4 });
  assert.equal(listed.data.country, "OM");
  const quote = await quoteFor(brand, { screens: [screen.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.deepEqual([quote.country, quote.currency, quote.vatRate], ["OM", "OMR", 0.05]);
  // Every change is in the audit record.
  const actions = (await governanceStore().listActions(50)).map((a) => a.action);
  assert.ok(actions.includes("country.added") && actions.includes("country.changed"));
});

test("changing VAT asks to confirm, and open bookings and their invoices keep the old rate", async () => {
  const riyadh = await listedScreen("SA", "Riyadh Olaya", [24.69, 46.68]);
  const quote = await quoteFor(brand, { screens: [riyadh.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.equal(quote.vatRate, 0.15);
  // A booking held at today's rate, as submitAd would leave it.
  const at = new Date().toISOString();
  await recordStore().put({
    kind: "booking", id: "bk-sa-1", organizationId: brand.organizationId, status: "held", createdAt: at, updatedAt: at,
    data: { submissionId: null, title: "Spring", brandName: "Northstar Retail", from: quote.from, to: quote.to, days: quote.days, dayShare: 1, lines: quote.lines, subtotalAed: quote.subtotalAed, brandFeeRate: quote.brandFeeRate, country: "SA", currency: "SAR", vatRate: 0.15 },
  });

  await assert.rejects(updateCountry(superAdmin, "SA", { vatPercent: 20 }), (error: unknown) => {
    assert.ok(error instanceof GovernanceError && error.code === "CONFIRM_NEEDED");
    assert.equal((error as GovernanceError & { impact: { openBookings: number } }).impact.openBookings, 1);
    assert.match(error.message, /keep their old rate/);
    return true;
  });
  assert.equal(vatOf("SA"), 0.15, "nothing changes until confirmed");
  await updateCountry(superAdmin, "SA", { vatPercent: 20, confirm: true });
  assert.equal(vatOf("SA"), 0.2);

  const fresh = await quoteFor(brand, { screens: [riyadh.id], validFrom: inDays(5), validTo: inDays(7) });
  assert.equal(fresh.vatRate, 0.2, "new quotes use the new rate");
  const invoice = await confirmBooking(superAdmin, "bk-sa-1");
  assert.equal(invoice!.data.vatRate, 0.15, "the booking's invoice keeps the rate it was booked at");
  assert.equal(invoice!.data.vatAed, Math.round((quote.subtotalAed + quote.serviceFeeAed) * 0.15 * 100) / 100);
  const change = (await governanceStore().listActions(20)).find((a) => a.action === "country.changed")!;
  assert.deepEqual((change.detail as { changes: { vatRate: unknown } }).changes.vatRate, { from: 0.15, to: 0.2 });
});

test("switching a country off asks to confirm, then stops new bookings and hides it from the public list", async () => {
  const doha = await listedScreen("QA", "Doha West Bay", [25.32, 51.53]);
  await assert.rejects(updateCountry(superAdmin, "QA", { status: "off" }), code("CONFIRM_NEEDED"));
  await updateCountry(superAdmin, "QA", { status: "off", confirm: true });
  assert.ok(!publicCountries().some((c) => c.code === "QA"));
  await assert.rejects(quoteFor(brand, { screens: [doha.id], validFrom: inDays(2), validTo: inDays(4) }), code("COUNTRY_CLOSED"));
  assert.ok(isCountry("QA"), "old Qatari records stay readable");
});

test("each country can name its own reviewer; government reviewers of an ORKIVA Verification country are refused", async () => {
  assert.equal(await approvalModeFor("SA"), "government");
  await updateCountry(superAdmin, "SA", { approvalMode: "orkiva" });
  assert.equal(await approvalModeFor("SA"), "orkiva");
  assert.equal(await approvalModeFor("AE"), "government", "the UAE still follows the platform switch");
  assert.equal(await regulatorDisabled(saudiReviewer), true);
  assert.equal(await regulatorDisabled(uaeReviewer), false);
  assert.equal(await canReview(saudiReviewer, "SA"), false);
  assert.equal(await canReview(teamAdmin, "SA"), true);
  assert.equal(await canReview(teamAdmin, "AE"), false);
  assert.deepEqual(await reviewCountriesFor(teamAdmin), ["SA"]);
  assert.deepEqual(await reviewCountriesFor(uaeReviewer), ["AE"]);

  // The platform-wide switch is still the default for countries that follow it.
  await updateCountry(superAdmin, "SA", { approvalMode: "default" });
  await setApprovalAuthority(superAdmin, { mode: "orkiva" });
  assert.equal(await regulatorDisabled(saudiReviewer), true);
  assert.equal(await regulatorDisabled(uaeReviewer), true);
  // A country can keep government review while the rest move to ORKIVA Verification.
  await updateCountry(superAdmin, "AE", { approvalMode: "government" });
  assert.equal(await regulatorDisabled(uaeReviewer), false);
  assert.deepEqual(await reviewCountriesFor(uaeReviewer), ["AE"]);
  assert.deepEqual((await reviewCountriesFor(teamAdmin)).sort(), ["QA", "SA"]);
});

test("the e-invoice follows the country's scheme: ZATCA, PINT AE, or a normal invoice for Qatar", async () => {
  assert.deepEqual([profileOf("SA"), profileOf("AE"), profileOf("QA")], ["zatca", "pint-ae", "basic"]);
  assert.equal(validVatNumber("SA", "300000000000003"), true);
  assert.equal(validVatNumber("SA", "100000000000003"), false);
  assert.equal(validVatNumber("AE", "100000000000003"), true);
  assert.equal(validVatNumber("QA", "5123456789"), true);
  await updateCountry(superAdmin, "AE", { einvoiceScheme: "none" });
  assert.equal(profileOf("AE"), "basic");
  await assert.rejects(updateCountry(superAdmin, "AE", { einvoiceScheme: "xml" }), code("SCHEME_INVALID"));
  // The legal entity's tax number must match the country's rule.
  await assert.rejects(updateCountry(superAdmin, "SA", { legalEntity: { nameEn: "", nameAr: "", licenceNumber: "", taxNumber: "12345", address: "" } }), code("TAX_ID_INVALID"));
});

test("cities and areas are added with Arabic names, renamed and switched off", async () => {
  await assert.rejects(addCity(superAdmin, "AE", { nameEn: "Hatta", nameAr: "Hatta" }), code("CITY_NAME_AR_REQUIRED"));
  await assert.rejects(addCity(superAdmin, "AE", { nameEn: "dubai", nameAr: "دبي" }), code("CITY_EXISTS"));
  const view = await addCity(superAdmin, "AE", { nameEn: "Hatta", nameAr: "حتا", latitude: 24.8, longitude: 56.12, radiusKm: 15 });
  const hatta = view.cities.find((c) => c.nameEn === "Hatta")!;
  assert.equal(hatta.status, "active");
  await assert.rejects(addArea(superAdmin, hatta.id, { nameEn: "Hatta Dam", nameAr: "" }), code("AREA_NAME_AR_REQUIRED"));
  const withArea = await addArea(superAdmin, hatta.id, { nameEn: "Hatta Dam", nameAr: "سد حتا" });
  const area = withArea.cities.find((c) => c.id === hatta.id)!.areas[0]!;
  await updateArea(superAdmin, area.id, { nameEn: "Hatta Dam Lake" });
  await updateCity(superAdmin, hatta.id, { status: "off" });
  assert.ok(!citiesIn("AE").some((c) => c.id === hatta.id), "a city switched off isn't offered");
  assert.ok(citiesIn("AE", true).some((c) => c.id === hatta.id && c.status === "off"), "but the Super Admin still sees it");
  assert.ok(!publicCountries()[0]!.cities.some((c) => c.id === hatta.id));
  const actions = (await governanceStore().listActions(50)).map((a) => a.action);
  for (const action of ["country.city_added", "country.area_added", "country.area_changed", "country.city_changed"]) assert.ok(actions.includes(action), action);
});

test("per-country fees apply to new quotes, and owners' own deals still win", async () => {
  const dubai = await listedScreen("AE", "Dubai Marina", [25.08, 55.14]);
  const before = await quoteFor(brand, { screens: [dubai.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.equal(before.brandFeeRate, 0.05);
  await updateCountry(superAdmin, "AE", { brandFeePercent: 7, ownerCommissionPercent: 12 });
  const after = await quoteFor(brand, { screens: [dubai.id], validFrom: inDays(2), validTo: inDays(4) });
  assert.equal(after.brandFeeRate, 0.07);
  assert.equal(after.lines[0]!.ownerFeeRate, 0.12);
  await updateCountry(superAdmin, "AE", { brandFeePercent: "" });
  assert.equal((await quoteFor(brand, { screens: [dubai.id], validFrom: inDays(2), validTo: inDays(4) })).brandFeeRate, 0.05, "empty goes back to the platform rate");
});
