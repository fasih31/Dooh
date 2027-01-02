import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen } from "../../governance/service";
import { acceptPermit } from "./support/permits";
import { setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { listInvoices, payInvoice, setListing } from "../commerce";
import { recordRegulator } from "../regulators";
import { pauseScreen } from "../pacing";
import { einvoiceXml, readZatcaQr, verifyChain } from "../einvoice";
import { myTaxDetails, setMyTaxDetails } from "../tax-details";
import { issueCreditNote, listCreditNotes } from "../credit-notes";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const saudiRegulator = session({ sub: "usr-gcam", organizationId: "org-gov-gcam", organizationName: "GCAM" });
const owner = session({ sub: "usr-publisher", name: "Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-smb", role: "Campaign Manager", portal: "advertiser", organizationId: "org-harbor", organizationName: "Harbor Coffee" });
const team = session({ sub: "usr-admin", name: "Admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const png = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png-bytes-for-test")]).toString("base64")}`;
const startedAt = Date.now();
const DAY = 86_400_000;
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();

const SAUDI = { vatNumber: "310122393500003", address: { building: "7235", street: "King Fahd Road", district: "Al Olaya", city: "Riyadh", postalCode: "12271" } };
const UAE = { vatNumber: "100123456700003", address: { street: "Sheikh Zayed Road", city: "Dubai", postalCode: "PO Box 1234" } };

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listedScreen(area: string, dailyAed: number, place?: { country: "SA"; latitude: number; longitude: number }) {
  const { screen } = await registerScreen(owner, { name: `Screen ${area}`, area, venue: "Mall", country: place?.country ?? "AE", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await acceptPermit(screen.id);
  await setListing(owner, screen.id, { dailyAed, ...(place ?? {}) });
  return screen;
}

/** An approved ad on these screens: running from an hour ago for ten days, or starting later. */
async function approvedAd(screens: string[], by = regulator, from = new Date(startedAt - 3_600_000).toISOString(), to = inDays(10)) {
  const sent = await submitAd(brand, { title: "Winter launch", dataUrl: png, screens, validFrom: from, validTo: to });
  await decideSubmission(by, sent.id, { decision: "approve" });
  const invoice = (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id)!;
  return { id: sent.id, invoice };
}

test("only brands give tax details, and each number and address is checked for its country", async () => {
  await assert.rejects(myTaxDetails(owner), /Only brands/);
  await assert.rejects(setMyTaxDetails(team, { legalName: "X" }), /Only brands/);
  const empty = await myTaxDetails(brand);
  assert.deepEqual(empty.details.registrations, {});
  assert.deepEqual(empty.countries.map((row) => row.country), ["AE", "SA"], "Qatar has no VAT");

  await assert.rejects(setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { SA: { ...SAUDI, vatNumber: "110122393500003" } } }), /starting and ending with 3/);
  await assert.rejects(setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { AE: { ...UAE, vatNumber: "1234" } } }), /TRN\) is 15 digits/);
  await assert.rejects(setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { SA: { ...SAUDI, address: { ...SAUDI.address, building: "72" } } } }), /4-digit building/);
  await assert.rejects(setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { SA: { ...SAUDI, address: { ...SAUDI.address, district: "" } } } }), /district/);
  await assert.rejects(setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { SA: { ...SAUDI, address: { ...SAUDI.address, postalCode: "1227" } } } }), /5 digits/);
  await assert.rejects(setMyTaxDetails(brand, { legalName: "", registrations: { AE: UAE } }), /registered name/);

  const saved = await setMyTaxDetails(brand, { legalName: "  Northstar   Retail LLC ", registrations: { AE: { ...UAE, vatNumber: "100 1234 5670 0003" }, SA: { vatNumber: "", address: {} } } });
  assert.equal(saved.details.legalName, "Northstar Retail LLC");
  assert.deepEqual(Object.keys(saved.details.registrations), ["AE"], "an empty country row means not registered there");
  assert.equal(saved.details.registrations.AE!.vatNumber, "100123456700003");
  assert.deepEqual((await myTaxDetails(otherBrand)).details.registrations, {}, "each brand sees only its own");
});

test("a brand's VAT number and address go on invoices issued after they are saved, and old ones stay as issued", async () => {
  const screen = await listedScreen("Dubai Marina", 1000);
  const before = await approvedAd([screen.id], regulator, inDays(2));
  assert.equal(before.invoice.data.buyerVatNumber, undefined);

  await setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { AE: UAE } });
  const after = await approvedAd([screen.id], regulator, inDays(4));
  assert.equal(after.invoice.data.buyerVatNumber, UAE.vatNumber);
  assert.equal(after.invoice.data.buyerLegalName, "Northstar Retail LLC");
  const file = await einvoiceXml(brand, after.invoice.id);
  assert.match(file.xml, /<cac:AccountingCustomerParty>[\s\S]*<cbc:StreetName>Sheikh Zayed Road<\/cbc:StreetName>[\s\S]*<cbc:CompanyID>100123456700003<\/cbc:CompanyID>[\s\S]*<cbc:RegistrationName>Northstar Retail LLC<\/cbc:RegistrationName>/);

  // The earlier invoice still rebuilds to the hash it was issued with.
  const old = await einvoiceXml(brand, before.invoice.id);
  assert.doesNotMatch(old.xml, /100123456700003/);
  assert.equal((await verifyChain(team, "AE")).ok, true);
});

test("a Saudi business buyer gets a standard tax invoice with its national address", async () => {
  await recordRegulator(saudiRegulator.organizationId, saudiRegulator.organizationName, ["SA"], "Admin");
  const riyadh = await listedScreen("Riyadh Olaya", 1000, { country: "SA", latitude: 24.69, longitude: 46.68 });
  await setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { SA: SAUDI } });
  const { invoice } = await approvedAd([riyadh.id], saudiRegulator, inDays(2));
  assert.equal(invoice.data.einvoice!.type, "standard");
  const file = await einvoiceXml(brand, invoice.id);
  assert.match(file.xml, /<cbc:InvoiceTypeCode name="0100000">388</);
  assert.match(file.xml, /<cbc:BuildingNumber>7235<\/cbc:BuildingNumber>\s*<cbc:CitySubdivisionName>Al Olaya<\/cbc:CitySubdivisionName>/);
  assert.match(file.xml, /<cbc:CompanyID>310122393500003<\/cbc:CompanyID>/);
});

test("the team credits a paused screen with a credit note that takes the next place in the chain", async () => {
  const a = await listedScreen("Dubai Marina", 1000);
  const b = await listedScreen("Deira", 500);
  await setMyTaxDetails(brand, { legalName: "Northstar Retail LLC", registrations: { AE: UAE } });
  const ad = await approvedAd([a.id, b.id]);
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { totalAed: 10, reason: "Goodwill" }), /only for a paid invoice/);
  await payInvoice(brand, ad.invoice.id);
  const paused = await pauseScreen(brand, ad.id, b.id, { reason: "Screen was off" }, { at: new Date(startedAt + 3 * DAY) });

  await assert.rejects(issueCreditNote(brand, ad.invoice.id, { screenId: b.id }), /Only the ORKIVA team/);
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { screenId: a.id }), /wasn't paused/);
  const note = await issueCreditNote(team, ad.invoice.id, { screenId: b.id });
  assert.equal(note.data.totalAed, paused.refundAed);
  assert.equal(Math.round((note.data.subtotalAed + note.data.vatAed) * 100) / 100, paused.refundAed);
  assert.equal(note.data.vatAed, Math.round((paused.refundAed - paused.refundAed / 1.05) * 100) / 100);
  assert.match(note.data.einvoice!.number, /^AE-CN-\d{4}-000001$/);
  assert.equal(note.data.einvoice!.icv, 2);
  assert.equal(note.data.einvoice!.previousHash, ad.invoice.data.einvoice!.hash);
  assert.equal(note.data.buyerVatNumber, UAE.vatNumber, "the same buyer as the invoice");
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { screenId: b.id }), /already issued/);

  const file = await einvoiceXml(brand, note.id, "credit_note");
  assert.match(file.xml, /^<\?xml[^>]*>\s*<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"/);
  assert.match(file.xml, /<cbc:CreditNoteTypeCode>381<\/cbc:CreditNoteTypeCode>/);
  assert.match(file.xml, new RegExp(`<cac:BillingReference>\\s*<cac:InvoiceDocumentReference>\\s*<cbc:ID>${ad.invoice.data.einvoice!.number}</cbc:ID>`));
  assert.match(file.xml, /<cac:CreditNoteLine>[\s\S]*<cbc:CreditedQuantity unitCode="C62">1<\/cbc:CreditedQuantity>/);
  assert.match(file.xml, /<cbc:InstructionNote>Screen Deira paused on/);
  assert.doesNotMatch(file.xml, /DueDate/);

  // A later invoice keeps its own numbers: credit notes don't use them up.
  const next = await approvedAd([a.id], regulator, inDays(11), inDays(13));
  assert.match(next.invoice.data.einvoice!.number, /^AE-\d{4}-000002$/);
  assert.equal(next.invoice.data.einvoice!.icv, 3);
  assert.deepEqual(await verifyChain(team, "AE"), { country: "AE", invoices: 2, creditNotes: 1, bills: 0, ok: true, problems: [] });

  const [updated] = (await listInvoices(team)).filter((row) => row.id === ad.invoice.id);
  assert.deepEqual(updated!.data.credits!.map((row) => [row.number, row.totalAed, row.screenId]), [[note.data.einvoice!.number, paused.refundAed, b.id]]);
  assert.deepEqual((await listCreditNotes(brand)).map((row) => row.id), [note.id]);
  assert.deepEqual(await listCreditNotes(otherBrand), []);
  await assert.rejects(einvoiceXml(otherBrand, note.id, "credit_note"), /credit note was not found/);
  await assert.rejects(listCreditNotes(owner), /brands and the ORKIVA team/);
});

test("any other credit needs a reason and can't give back more than was paid", async () => {
  const screen = await listedScreen("Dubai Marina", 1000);
  const ad = await approvedAd([screen.id]);
  await payInvoice(brand, ad.invoice.id);
  const total = ad.invoice.data.totalAed;
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { totalAed: 100 }), /Say why/);
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { totalAed: 0, reason: "Goodwill" }), /above zero/);
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { totalAed: total + 1, reason: "Goodwill" }), /At most/);
  const first = await issueCreditNote(team, ad.invoice.id, { totalAed: 105, reason: "Screen was dim on day one" });
  assert.deepEqual([first.data.subtotalAed, first.data.vatAed, first.data.totalAed], [100, 5, 105]);
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { totalAed: total - 104, reason: "More" }), /At most/);
  const rest = await issueCreditNote(team, ad.invoice.id, { totalAed: total - 105, reason: "Ad stopped by the team" });
  assert.match(rest.data.einvoice!.number, /-000002$/);
  await assert.rejects(issueCreditNote(team, ad.invoice.id, { totalAed: 1, reason: "More" }), /At most 0.00/);
});

test("a Saudi credit note stays a ZATCA invoice document with type 381 and its own QR", async () => {
  await recordRegulator(saudiRegulator.organizationId, saudiRegulator.organizationName, ["SA"], "Admin");
  const riyadh = await listedScreen("Riyadh Olaya", 1000, { country: "SA", latitude: 24.69, longitude: 46.68 });
  const { invoice } = await approvedAd([riyadh.id], saudiRegulator, inDays(2));
  await payInvoice(brand, invoice.id);
  const note = await issueCreditNote(team, invoice.id, { totalAed: 1150, reason: "Wrong artwork shown" });
  assert.deepEqual([note.data.subtotalAed, note.data.vatAed, note.data.currency], [1000, 150, "SAR"]);
  const qr = readZatcaQr(note.data.einvoice!.qr!);
  assert.deepEqual([qr[4], qr[5]], ["1150.00", "150.00"]);
  const file = await einvoiceXml(brand, note.id, "credit_note");
  assert.match(file.xml, /<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"/);
  assert.match(file.xml, /<cbc:InvoiceTypeCode name="0200000">381</);
  assert.match(file.xml, /<cac:BillingReference>[\s\S]*<\/cac:BillingReference>\s*<cac:AdditionalDocumentReference>\s*<cbc:ID>ICV/);
  assert.match(file.xml, /<cac:InvoiceLine>/);
  assert.equal((await verifyChain(team, "SA")).ok, true);
});


test("support staff cannot issue a credit note; only designated finance/admin may reach invoice validation", async () => {
  const support = session({sub:"synthetic-support", role:"Support Agent", portal:"operations", organizationId:"org-orkiva", organizationName:"ORKIVA"});
  const finance = session({sub:"synthetic-finance", role:"ORKIVA Finance Admin", portal:"finance", organizationId:"org-orkiva", organizationName:"ORKIVA"});
  const missing = "synthetic-credit-note-probe";
  const input = {totalAed:1, reason:"No financial write"};
  await assert.rejects(issueCreditNote(support,missing,input), (error: {code?:string}) => error.code === "ROLE_FORBIDDEN");
  await assert.rejects(issueCreditNote(finance,missing,input), (error: {code?:string}) => error.code === "INVOICE_NOT_FOUND");
});
