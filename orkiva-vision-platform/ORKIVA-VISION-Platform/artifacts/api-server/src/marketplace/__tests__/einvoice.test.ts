import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { recordStore, setRecordStoreForTests, type StoredRecord } from "../records";
import {
  buildInvoiceXml, einvoiceQrSvg, einvoiceXml, FIRST_PREVIOUS_HASH, hashOf, readZatcaQr, sendEInvoice, sellerFor, stampInvoice, validVatNumber, verifyChain, zatcaQr,
  type EInvoiceStamp, type InvoiceForXml,
} from "../einvoice";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Campaign Manager", portal: "advertiser",
  organizationId: "org-northstar", organizationName: "Northstar Retail", homePath: "/app",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const brand = session({});
const otherBrand = session({ organizationId: "org-harbor" });
const team = session({ sub: "usr-admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva" });

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  delete process.env["EINVOICE_PROVIDER_URL"];
  delete process.env["EINVOICE_PROVIDER_API_KEY"];
});

let count = 0;
async function issue(country: "SA" | "AE", over: Partial<InvoiceForXml> = {}) {
  count += 1;
  const at = new Date().toISOString();
  const row: StoredRecord<InvoiceForXml & { einvoice?: EInvoiceStamp }> = {
    kind: "invoice", id: `inv-test-${count}`, organizationId: brand.organizationId, status: "due", createdAt: at, updatedAt: at,
    data: {
      brandName: "Northstar Retail", title: "Winter <sale> & more", from: "2026-12-20", to: "2026-12-22",
      lines: [{ screenName: "Riyadh Park Atrium", area: "Riyadh", dailyAed: 1000, days: 2, amountAed: 2000 }],
      subtotalAed: 2000, serviceFeeAed: 100, vatAed: country === "SA" ? 315 : 105, totalAed: country === "SA" ? 2415 : 2205,
      currency: country === "SA" ? "SAR" : "AED", vatRate: country === "SA" ? 0.15 : 0.05, country, issuedAt: at, dueOn: "2026-12-19", ...over,
    },
  };
  row.data.einvoice = await stampInvoice(row);
  await recordStore().put(row);
  return row;
}

test("the ZATCA QR is tag-length-value in base64, and reads back to the same five fields", () => {
  const qr = zatcaQr({ seller: "شركة أوركيفا", vatNumber: "310122393500003", timestamp: "2026-12-13T12:00:00Z", total: 1150, vat: 150 });
  assert.deepEqual(readZatcaQr(qr), { 1: "شركة أوركيفا", 2: "310122393500003", 3: "2026-12-13T12:00:00Z", 4: "1150.00", 5: "150.00" });
  // Arabic names are counted in bytes, not letters.
  assert.equal(Buffer.from(qr, "base64")[1], Buffer.byteLength("شركة أوركيفا"));
});

test("VAT numbers: Saudi ones start and end with 3, UAE ones are 15 digits", () => {
  assert.equal(validVatNumber("SA", "310122393500003"), true);
  assert.equal(validVatNumber("SA", "110122393500003"), false);
  assert.equal(validVatNumber("AE", "100123456700003"), true);
  assert.equal(validVatNumber("AE", "1001234567"), false);
  assert.equal(sellerFor("SA").sample, true);
  process.env["ORKIVA_VAT_NUMBER_SA"] = "310122393500003";
  try { assert.deepEqual([sellerFor("SA").vatNumber, sellerFor("SA").sample], ["310122393500003", false]); } finally { delete process.env["ORKIVA_VAT_NUMBER_SA"]; }
});

test("each country numbers its invoices in order, and each one carries the hash of the one before", async () => {
  const a = await issue("SA");
  const b = await issue("SA");
  const uae = await issue("AE");
  const [sa1, sa2, ae1] = [a.data.einvoice!, b.data.einvoice!, uae.data.einvoice!];
  assert.deepEqual([sa1.icv, sa2.icv, ae1.icv], [1, 2, 1]);
  assert.match(sa1.number, /^SA-\d{4}-000001$/);
  assert.match(sa2.number, /^SA-\d{4}-000002$/);
  assert.equal(sa1.previousHash, FIRST_PREVIOUS_HASH);
  assert.equal(sa2.previousHash, sa1.hash);
  assert.equal(ae1.previousHash, FIRST_PREVIOUS_HASH);
  assert.notEqual(sa1.uuid, sa2.uuid);
  assert.equal(ae1.qr, undefined, "UAE invoices go through a provider, with no ZATCA QR");
  assert.equal(sa1.clearance.status, "not_sent");
  assert.deepEqual(await verifyChain(team, "SA"), { country: "SA", invoices: 2, creditNotes: 0, bills: 0, ok: true, problems: [] });
});

test("invoices issued at the same moment still get different counters", async () => {
  const rows = await Promise.all([issue("SA"), issue("SA"), issue("SA"), issue("SA")]);
  assert.deepEqual(rows.map((row) => row.data.einvoice!.icv).sort(), [1, 2, 3, 4]);
  assert.equal((await verifyChain(team, "SA")).ok, true);
});

test("the XML is UBL 2.1 with the counter, previous hash, totals and escaped text, and hashes to the stored hash", async () => {
  const row = await issue("SA");
  const file = await einvoiceXml(brand, row.id);
  const stamp = row.data.einvoice!;
  assert.equal(file.filename, `${stamp.number}.xml`);
  assert.equal(hashOf(file.xml), stamp.hash);
  assert.match(file.xml, /<cbc:ID>ICV<\/cbc:ID>\s*<cbc:UUID>1<\/cbc:UUID>/);
  assert.match(file.xml, new RegExp(`mimeCode="text/plain">${FIRST_PREVIOUS_HASH.replace(/[+/=]/g, "\\$&")}<`));
  assert.match(file.xml, /<cbc:TaxInclusiveAmount currencyID="SAR">2415.00</);
  assert.match(file.xml, /<cbc:TaxExclusiveAmount currencyID="SAR">2100.00</);
  assert.match(file.xml, /ORKIVA service fee/);
  assert.doesNotMatch(file.xml, /<sale>/);
  // Every opening tag has its closing tag.
  const opened = [...file.xml.matchAll(/<((?:cac|cbc):\w+)[\s>]/g)].length;
  const closed = [...file.xml.matchAll(/<\/((?:cac|cbc):\w+)>/g)].length;
  assert.equal(opened, closed);

  const uae = await einvoiceXml(brand, (await issue("AE")).id);
  assert.match(uae.xml, /urn:peppol:pint:billing-1@ae-1/);
  assert.match(uae.xml, /<cbc:InvoiceTypeCode>380</);
});

test("a buyer with a VAT number gets a standard tax invoice", async () => {
  const row = await issue("SA", { buyerVatNumber: "300000000000003" });
  assert.equal(row.data.einvoice!.type, "standard");
  assert.match((await einvoiceXml(brand, row.id)).xml, /name="0100000"/);
});

test("changing an issued invoice shows up: the file is refused and the chain check names it", async () => {
  await issue("SA");
  const row = await issue("SA");
  await issue("SA");
  await recordStore().put({ ...row, data: { ...row.data, totalAed: 99 } });
  await assert.rejects(einvoiceXml(brand, row.id), /no longer matches/);
  const check = await verifyChain(team, "SA");
  assert.equal(check.ok, false);
  assert.ok(check.problems.some((line) => line.includes(row.data.einvoice!.number) && line.includes("changed")));
});

test("only the brand that was billed, or the team, can read an invoice; only the team checks the chain and sends", async () => {
  const row = await issue("SA");
  await assert.rejects(einvoiceXml(otherBrand, row.id), /not found/);
  await einvoiceXml(team, row.id);
  assert.match(await einvoiceQrSvg(brand, row.id), /^<svg /);
  await assert.rejects(einvoiceQrSvg(brand, (await issue("AE")).id), /Only Saudi invoices/);
  await assert.rejects(verifyChain(brand, "SA"), /Only the ORKIVA team/);
  await assert.rejects(sendEInvoice(brand, row.id), /Only the ORKIVA team/);
});

test("sending waits for ORKIVA's real VAT number and a connected provider, and changes nothing until then", async () => {
  const sample = await issue("SA");
  await assert.rejects(sendEInvoice(team, sample.id), /real VAT number/);
  process.env["ORKIVA_VAT_NUMBER_SA"] = "310122393500003";
  try {
    const row = await issue("SA");
    await assert.rejects(sendEInvoice(team, row.id), /No e-invoicing provider/);
    const after = await recordStore().get<InvoiceForXml & { einvoice?: EInvoiceStamp }>("invoice", row.id);
    assert.equal(after!.data.einvoice!.clearance.status, "not_sent");
    // The seller details are kept with the invoice, so a later change to settings doesn't break old ones.
    delete process.env["ORKIVA_VAT_NUMBER_SA"];
    assert.equal(hashOf((await einvoiceXml(brand, row.id)).xml), row.data.einvoice!.hash);
    assert.equal(readZatcaQr(row.data.einvoice!.qr!)[2], "310122393500003");
  } finally {
    delete process.env["ORKIVA_VAT_NUMBER_SA"];
  }
});

test("XML for a known invoice is stable, so the hash is reproducible", () => {
  const data: InvoiceForXml = {
    brandName: "B", title: "T", from: "2026-01-01", to: "2026-01-02", lines: [{ screenName: "S", area: "A", dailyAed: 100, days: 1, amountAed: 100 }],
    subtotalAed: 100, vatAed: 15, totalAed: 115, currency: "SAR", vatRate: 0.15, country: "SA", issuedAt: "2026-01-01T10:00:00.000Z", dueOn: "2026-01-01",
  };
  const stamp = { number: "SA-2026-000001", uuid: "00000000-0000-4000-8000-000000000000", icv: 1, previousHash: FIRST_PREVIOUS_HASH, profile: "zatca" as const, type: "simplified" as const, sampleSeller: true, seller: sellerFor("SA") };
  assert.equal(hashOf(buildInvoiceXml(data, stamp, stamp.seller)), hashOf(buildInvoiceXml(data, stamp, stamp.seller)));
  assert.match(buildInvoiceXml(data, stamp, stamp.seller), /<cbc:IssueTime>10:00:00</);
});

test("each line's quantity, price and total agree, for part-day bookings and printed boards with a print charge", () => {
  const data: InvoiceForXml = {
    brandName: "B", title: "T", from: "2026-01-01", to: "2026-01-11",
    lines: [
      { screenName: "Part day", area: "A", dailyAed: 1000, days: 10, amountAed: 2916.67 },
      { screenName: "Board", area: "B", dailyAed: 500, days: 7, amountAed: 4700, format: "printed", printAed: 1200 },
    ],
    subtotalAed: 7616.67, vatAed: 1142.5, totalAed: 8759.17, currency: "SAR", vatRate: 0.15, country: "SA", issuedAt: "2026-01-01T10:00:00.000Z", dueOn: "2026-01-01",
  };
  const stamp = { number: "SA-2026-000001", uuid: "00000000-0000-4000-8000-000000000000", icv: 1, previousHash: FIRST_PREVIOUS_HASH, profile: "zatca" as const, type: "simplified" as const, sampleSeller: true, seller: sellerFor("SA") };
  const xml = buildInvoiceXml(data, stamp, stamp.seller);
  const lines = [...xml.matchAll(/<cac:InvoiceLine>([\s\S]*?)<\/cac:InvoiceLine>/g)].map((m) => m[1]!);
  assert.equal(lines.length, 3);
  let sum = 0;
  for (const line of lines) {
    const quantity = Number(/<cbc:InvoicedQuantity[^>]*>([^<]+)</.exec(line)![1]);
    const total = Number(/<cbc:LineExtensionAmount[^>]*>([^<]+)</.exec(line)![1]);
    const price = Number(/<cbc:PriceAmount[^>]*>([^<]+)</.exec(line)![1]);
    const base = Number(/<cbc:BaseQuantity[^>]*>([^<]+)</.exec(line)?.[1] ?? 1);
    assert.equal(Math.round((quantity * price) / base * 100) / 100, total);
    sum += total;
  }
  assert.equal(Math.round(sum * 100) / 100, 7616.67);
  assert.match(lines[0]!, /<cbc:PriceAmount currencyID="SAR">2916.67<\/cbc:PriceAmount>\s*<cbc:BaseQuantity unitCode="DAY">10</);
  assert.match(lines[1]!, /<cbc:LineExtensionAmount currencyID="SAR">3500.00</);
  assert.match(lines[2]!, /<cbc:LineExtensionAmount currencyID="SAR">1200.00</);
  assert.match(lines[2]!, /Printing and putting up the poster, Board/);
});
