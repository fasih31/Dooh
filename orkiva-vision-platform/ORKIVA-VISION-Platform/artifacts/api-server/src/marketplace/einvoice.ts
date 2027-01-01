/**
 * Electronic invoices for Saudi Arabia and the UAE.
 *
 * Every invoice ORKIVA issues gets, at the moment it is issued:
 * - a UUID and a running counter per country (ZATCA's ICV), so numbers never repeat or skip;
 * - the hash of the previous invoice in that country, so the chain shows if one is removed or changed;
 * - the invoice as a UBL 2.1 XML file: ZATCA's format for Saudi Arabia, PINT AE for the UAE;
 * - for Saudi Arabia, the QR code ZATCA requires on every printed or shown invoice.
 *
 * Built to be aligned with ZATCA Phase 1 (generation) and the data ZATCA Phase 2 and the UAE's
 * Peppol-based system need. Signing the XML and sending it to ZATCA, or to a UAE accredited
 * service provider, needs credentials that only the business can get: see
 * integrations/einvoice-provider.ts. Until then each invoice is kept with status "not_sent".
 *
 * Until ORKIVA's own VAT number is set for a country, what it issues there is a plain bill, not a tax
 * invoice: it says so, carries no VAT number, address or QR, and counts in a series of its own
 * (AE-B-2027-000001). The made-up sample seller is used only in the demo build and in tests.
 */
import { createHash, randomUUID } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { submitEInvoice } from "../integrations/einvoice-provider";
import { COUNTRIES, countryOr, type Country } from "./countries";
import { countrySettings, taxIdMatches } from "./country-registry";
import { qrSvg } from "./links";
import { recordStore, type StoredRecord, withLock } from "./records";
import { spaceOf } from "./spaces";

/** ZATCA's starting "previous invoice hash": base64 of the hex SHA-256 of "0". */
export const FIRST_PREVIOUS_HASH = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==";

export type EInvoiceStamp = {
  /** The human invoice number, like SA-2026-000042. */
  number: string;
  uuid: string;
  /** Invoice counter for this country, starting at 1. */
  icv: number;
  previousHash: string;
  /** Base64 SHA-256 of this invoice's XML. */
  hash: string;
  /** "zatca" for Saudi Arabia, "pint-ae" for the UAE, "basic" elsewhere. */
  profile: "zatca" | "pint-ae" | "basic";
  /** Saudi invoices: simplified (to a buyer with no VAT number) or standard. */
  type: "simplified" | "standard";
  /** ZATCA QR, base64 TLV. Saudi invoices only. */
  qr?: string;
  /** True when the seller's VAT number is a sample, because none is set up yet. */
  sampleSeller: boolean;
  /** False on a plain bill, issued while ORKIVA's tax details weren't set up. Left out on tax documents. */
  taxDocument?: false;
  /** The seller's details as they were when issued, so later changes to settings don't change old invoices. */
  seller: Seller;
  /** Sending to the tax authority: not yet, because no provider is connected. */
  clearance: { status: "not_sent" | "sent" | "accepted" | "rejected"; at?: string; reference?: string };
};

export type Seller = { name: string; nameAr: string; vatNumber: string; street: string; city: string; postalCode: string; sample: boolean };

/** Sample VAT numbers, used only when the real one isn't set: 15 digits, starting and ending with 3 for ZATCA. */
const SAMPLE_VAT: Partial<Record<Country, string>> = { SA: "399999999900003", AE: "100000000000003" };
const SAMPLE_ADDRESS: Partial<Record<Country, { street: string; city: string; postalCode: string }>> = {
  SA: { street: "King Fahd Road", city: "Riyadh", postalCode: "12271" },
  AE: { street: "Sheikh Zayed Road", city: "Dubai", postalCode: "00000" },
};

/** The demo build and tests may show the sample seller. Everywhere else a made-up VAT number must never appear. */
export const sampleSellerAllowed = () => process.env["ORKIVA_REFERENCE_BUILD"] === "true" || process.env["NODE_ENV"] === "test";

/** Whether documents for this country are tax invoices: ORKIVA's VAT number is set, or this is the demo with its sample. */
export const issuesTaxInvoices = (country: Country) => !sellerFor(country).sample || sampleSellerAllowed();

/**
 * A stored e-invoice stamp as people may see it. One made with the sample seller before this rule existed
 * shows as a plain bill on the live site: no made-up VAT number, address or QR.
 */
export function shownStamp(stamp: EInvoiceStamp): EInvoiceStamp;
export function shownStamp(stamp: EInvoiceStamp | undefined): EInvoiceStamp | undefined;
export function shownStamp(stamp: EInvoiceStamp | undefined): EInvoiceStamp | undefined {
  if (!stamp || !stamp.sampleSeller || sampleSellerAllowed()) return stamp;
  const { qr: _qr, ...rest } = stamp;
  return { ...rest, taxDocument: false, seller: plainSeller(stamp.seller) };
}

const plainSeller = (seller: Seller): Seller => ({ ...seller, vatNumber: "", street: "", city: "", postalCode: "" });

/** ORKIVA's own details as the seller in a country, from settings, or samples until they are set. */
export function sellerFor(country: Country): Seller {
  const env = (name: string) => process.env[`${name}_${country}`]?.trim() || process.env[name]?.trim() || "";
  // The legal entity the Super Admin set for the country comes first, then the server's settings, then samples.
  const entity = countrySettings(country)?.legalEntity;
  const vatNumber = entity?.taxNumber || env("ORKIVA_VAT_NUMBER");
  const fallback = SAMPLE_ADDRESS[country] ?? { street: "", city: "", postalCode: "" };
  return {
    name: entity?.nameEn || env("ORKIVA_SELLER_NAME") || "Orkiva Vision",
    nameAr: entity?.nameAr || env("ORKIVA_SELLER_NAME_AR") || "أوركيفا فيجن",
    vatNumber: vatNumber || SAMPLE_VAT[country] || "",
    street: env("ORKIVA_SELLER_STREET") || fallback.street,
    city: env("ORKIVA_SELLER_CITY") || fallback.city,
    postalCode: env("ORKIVA_SELLER_POSTAL_CODE") || fallback.postalCode,
    sample: !vatNumber,
  };
}

/**
 * A valid VAT number, by the rule set for the country under Admin settings, Countries:
 * Saudi numbers are 15 digits starting and ending with 3; UAE TRNs are 15 digits.
 */
export function validVatNumber(country: Country, value: string) {
  if (!value) return false;
  return taxIdMatches(countrySettings(country), value);
}

// ------------------------------------------------------------------ ZATCA QR

function tlv(tag: number, value: string) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > 255) throw new Error(`QR field ${tag} is too long`);
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

/** ZATCA's QR: seller name, VAT number, time, total with VAT, VAT, as base64 tag-length-value. */
export function zatcaQr(input: { seller: string; vatNumber: string; timestamp: string; total: number; vat: number }) {
  return Buffer.concat([
    tlv(1, input.seller),
    tlv(2, input.vatNumber),
    tlv(3, input.timestamp),
    tlv(4, money(input.total)),
    tlv(5, money(input.vat)),
  ]).toString("base64");
}

/** Reads a ZATCA QR back into its fields, for checks and tests. */
export function readZatcaQr(base64: string): Record<number, string> {
  const bytes = Buffer.from(base64, "base64");
  const out: Record<number, string> = {};
  for (let at = 0; at < bytes.length;) {
    const tag = bytes[at]!;
    const length = bytes[at + 1]!;
    out[tag] = bytes.subarray(at + 2, at + 2 + length).toString("utf8");
    at += 2 + length;
  }
  return out;
}

// ------------------------------------------------------------------ the invoice as UBL XML

const money = (value: number) => (Math.round(value * 100) / 100).toFixed(2);
const xml = (value: unknown) => String(value ?? "").replace(/[&<>"']/gu, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/** A business buyer's address, as ZATCA asks for it on a standard tax invoice. */
export type BuyerAddress = { building?: string; street: string; district?: string; city: string; postalCode: string };

/** What a credit note adds: the invoice it corrects and why. */
export type CreditFor = { invoiceNumber: string; invoiceIssuedAt: string; reason: string; itemName: string };

/** What an invoice needs for its XML. Matches the stored invoice's fields. */
export type InvoiceForXml = {
  brandName: string; buyerVatNumber?: string;
  /** A business buyer's registered name and address, from their tax details. Only on invoices issued after they were saved. */
  buyerLegalName?: string; buyerAddress?: BuyerAddress;
  /** Set on a credit note: the invoice it gives money back on. */
  credit?: CreditFor;
  title: string; from: string; to: string;
  lines: Array<{ screenName: string; area: string; dailyAed: number; days: number; amountAed: number; format?: string; printAed?: number }>;
  subtotalAed: number; serviceFeeAed?: number; vatAed: number; totalAed: number;
  currency?: string; vatRate?: number; country?: Country; issuedAt: string; dueOn: string;
};

/**
 * UBL 2.1 invoice. Saudi invoices follow ZATCA's data dictionary (with the invoice counter and
 * previous hash ZATCA asks for); UAE invoices use the PINT AE profile. The parts that a signature
 * or a provider adds (UBLExtensions, Signature, the QR reference) are left out here, which is also
 * what ZATCA's invoice hash is computed over.
 */
export function buildInvoiceXml(invoice: InvoiceForXml, stamp: Omit<EInvoiceStamp, "hash" | "qr" | "clearance">, seller: Seller) {
  const country = countryOr(invoice.country);
  const currency = invoice.currency ?? COUNTRIES[country].currency;
  const ratePercent = money((invoice.vatRate ?? COUNTRIES[country].vatRate) * 100);
  const issued = new Date(invoice.issuedAt);
  const issueDate = issued.toISOString().slice(0, 10);
  const issueTime = issued.toISOString().slice(11, 19);
  const zatca = stamp.profile === "zatca";
  const credit = invoice.credit;
  // A credit note for the UAE uses UBL's own CreditNote document; ZATCA keeps the Invoice
  // document and marks it with type 381.
  const root = credit && !zatca ? "CreditNote" : "Invoice";
  const lineTag = credit && !zatca ? "CreditNoteLine" : "InvoiceLine";
  const quantityTag = credit && !zatca ? "CreditedQuantity" : "InvoicedQuantity";
  const amount = (value: number) => `currencyID="${xml(currency)}">${money(value)}`;
  const items = credit ? [
    { name: credit.itemName, quantity: 1, unit: "C62", price: invoice.subtotalAed, total: invoice.subtotalAed },
  ] : [
    // The price per day is what was charged for the booked hours, and a printed board's print and
    // put-up charge is its own line. The price is given for the whole run (BaseQuantity = days), so
    // quantity × price ÷ base quantity equals the line total exactly, with no rounding.
    ...invoice.lines.flatMap((line) => {
      const print = line.printAed ?? 0;
      const screen = Math.round((line.amountAed - print) * 100) / 100;
      return [
        { name: `${line.screenName}, ${line.area}`, quantity: line.days, unit: "DAY", price: screen, base: line.days, total: screen },
        ...(print > 0 ? [{ name: `Printing and putting up the poster, ${line.screenName}`, quantity: 1, unit: "C62", price: print, total: print }] : []),
      ];
    }),
    ...(invoice.serviceFeeAed ? [{ name: "ORKIVA service fee", quantity: 1, unit: "C62", price: invoice.serviceFeeAed, total: invoice.serviceFeeAed }] : []),
  ];
  const taxable = items.reduce((sum, item) => sum + item.total, 0);
  const lineXml = items.map((item, index) => `
  <cac:${lineTag}>
    <cbc:ID>${index + 1}</cbc:ID>
    <cbc:${quantityTag} unitCode="${item.unit}">${item.quantity}</cbc:${quantityTag}>
    <cbc:LineExtensionAmount ${amount(item.total)}</cbc:LineExtensionAmount>${zatca ? `
    <cac:TaxTotal>
      <cbc:TaxAmount ${amount(item.total * Number(ratePercent) / 100)}</cbc:TaxAmount>
      <cbc:RoundingAmount ${amount(item.total * (1 + Number(ratePercent) / 100))}</cbc:RoundingAmount>
    </cac:TaxTotal>` : ""}
    <cac:Item>
      <cbc:Name>${xml(item.name)}</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>${ratePercent}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount ${amount(item.price)}</cbc:PriceAmount>${"base" in item && item.base && item.base !== 1 ? `
      <cbc:BaseQuantity unitCode="${item.unit}">${item.base}</cbc:BaseQuantity>` : ""}
    </cac:Price>
  </cac:${lineTag}>`).join("");
  const billing = credit ? `
  <cac:BillingReference>
    <cac:InvoiceDocumentReference>
      <cbc:ID>${xml(credit.invoiceNumber)}</cbc:ID>
      <cbc:IssueDate>${xml(credit.invoiceIssuedAt.slice(0, 10))}</cbc:IssueDate>
    </cac:InvoiceDocumentReference>
  </cac:BillingReference>` : "";
  const header = zatca
    ? `<cbc:ProfileID>reporting:1.0</cbc:ProfileID>
  <cbc:ID>${xml(stamp.number)}</cbc:ID>
  <cbc:UUID>${stamp.uuid}</cbc:UUID>
  <cbc:IssueDate>${issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${issueTime}</cbc:IssueTime>
  <cbc:InvoiceTypeCode name="${stamp.type === "simplified" ? "0200000" : "0100000"}">${credit ? "381" : "388"}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>${xml(currency)}</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>${xml(currency)}</cbc:TaxCurrencyCode>${billing}
  <cac:AdditionalDocumentReference>
    <cbc:ID>ICV</cbc:ID>
    <cbc:UUID>${stamp.icv}</cbc:UUID>
  </cac:AdditionalDocumentReference>
  <cac:AdditionalDocumentReference>
    <cbc:ID>PIH</cbc:ID>
    <cac:Attachment>
      <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${stamp.previousHash}</cbc:EmbeddedDocumentBinaryObject>
    </cac:Attachment>
  </cac:AdditionalDocumentReference>`
    : `<cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
  <cbc:ID>${xml(stamp.number)}</cbc:ID>
  <cbc:UUID>${stamp.uuid}</cbc:UUID>
  <cbc:IssueDate>${issueDate}</cbc:IssueDate>
  <cbc:IssueTime>${issueTime}</cbc:IssueTime>${credit ? `
  <cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>` : `
  <cbc:DueDate>${xml(invoice.dueOn)}</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>`}
  <cbc:DocumentCurrencyCode>${xml(currency)}</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>${xml(currency)}</cbc:TaxCurrencyCode>
  <cbc:BuyerReference>${xml(invoice.title.slice(0, 120))}</cbc:BuyerReference>${billing}`;
  const party = (name: string, vat: string | undefined, address?: { building?: string; street: string; district?: string; city: string; postalCode: string }) => `
    <cac:Party>${address ? `
      <cac:PostalAddress>
        <cbc:StreetName>${xml(address.street)}</cbc:StreetName>${address.building ? `
        <cbc:BuildingNumber>${xml(address.building)}</cbc:BuildingNumber>` : ""}${address.district ? `
        <cbc:CitySubdivisionName>${xml(address.district)}</cbc:CitySubdivisionName>` : ""}
        <cbc:CityName>${xml(address.city)}</cbc:CityName>
        <cbc:PostalZone>${xml(address.postalCode)}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${country}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>` : ""}${vat ? `
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${xml(vat)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>` : ""}
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${xml(name)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  ${header}
  <cac:AccountingSupplierParty>${party(seller.name, seller.vatNumber, seller)}
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>${party(invoice.buyerLegalName ?? invoice.brandName, invoice.buyerVatNumber, invoice.buyerAddress)}
  </cac:AccountingCustomerParty>
  <cac:Delivery>
    <cbc:ActualDeliveryDate>${xml(invoice.from.slice(0, 10))}</cbc:ActualDeliveryDate>${zatca ? `
    <cbc:LatestDeliveryDate>${xml(invoice.to.slice(0, 10))}</cbc:LatestDeliveryDate>` : ""}
  </cac:Delivery>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>${zatca ? "10" : "30"}</cbc:PaymentMeansCode>${credit ? `
    <cbc:InstructionNote>${xml(credit.reason)}</cbc:InstructionNote>` : ""}
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount ${amount(invoice.vatAed)}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount ${amount(taxable)}</cbc:TaxableAmount>
      <cbc:TaxAmount ${amount(invoice.vatAed)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>${ratePercent}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount ${amount(taxable)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount ${amount(taxable)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount ${amount(invoice.totalAed)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount ${amount(invoice.totalAed)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lineXml}
</${root}>
`;
}

export const hashOf = (text: string) => createHash("sha256").update(text, "utf8").digest("base64");

// ------------------------------------------------------------------ issuing: number, counter and chain

/** Credit notes share the counter and hash chain with invoices, but have their own numbers (SA-CN-2026-000001). */
type Chain = { icv: number; lastHash: string; year: number; yearCount: number; creditYear?: number; creditCount?: number };
/** The e-invoice scheme the country is set to: ZATCA, PINT AE, or a normal invoice. Issued invoices keep the one they were made with. */
export const profileOf = (country: Country): EInvoiceStamp["profile"] => {
  const scheme = countrySettings(country)?.einvoiceScheme;
  return scheme === "zatca" ? "zatca" : scheme === "pint-ae" ? "pint-ae" : "basic";
};

/**
 * Gives a new invoice or credit note its number, counter, previous hash, XML hash and QR. Runs
 * inside a lock per country, so two documents issued at once can't take the same counter or break
 * the chain. A credit note is told apart by its `credit` field.
 */
export async function stampInvoice(invoice: StoredRecord<InvoiceForXml & { einvoice?: EInvoiceStamp }>): Promise<EInvoiceStamp> {
  const country = countryOr(invoice.data.country);
  return withLock(`einvoice:${country}`, async () => {
    const records = recordStore();
    // Plain bills have their own numbers and chain, so they never take a place among tax invoices.
    const tax = issuesTaxInvoices(country);
    const chainId = tax ? `einvoice-chain-${country}` : `bill-chain-${country}`;
    const prefix = tax ? country : `${country}-B`;
    const stored = await records.get<Chain>("setting", chainId);
    const year = new Date(invoice.data.issuedAt).getUTCFullYear();
    const chain: Chain = stored?.data ?? { icv: 0, lastHash: FIRST_PREVIOUS_HASH, year, yearCount: 0 };
    const isCredit = Boolean(invoice.data.credit);
    // Invoices and credit notes each count from 1 every year; the counter (ICV) never resets.
    const yearCount = isCredit ? chain.yearCount : chain.year === year ? chain.yearCount + 1 : 1;
    const creditCount = isCredit ? (chain.creditYear === year ? (chain.creditCount ?? 0) + 1 : 1) : chain.creditCount;
    const seller = tax ? sellerFor(country) : plainSeller(sellerFor(country));
    const profile = tax ? profileOf(country) : "basic";
    const base = {
      number: isCredit
        ? `${prefix}-CN-${year}-${String(creditCount).padStart(6, "0")}`
        : `${prefix}-${year}-${String(yearCount).padStart(6, "0")}`,
      uuid: randomUUID(),
      icv: chain.icv + 1,
      previousHash: chain.lastHash,
      profile,
      type: (invoice.data.buyerVatNumber ? "standard" : "simplified") as EInvoiceStamp["type"],
      sampleSeller: seller.sample,
      ...(tax ? {} : { taxDocument: false as const }),
      seller,
    };
    const hash = hashOf(buildInvoiceXml(invoice.data, base, seller));
    const stamp: EInvoiceStamp = {
      ...base, hash, clearance: { status: "not_sent" },
      ...(profile === "zatca" ? { qr: zatcaQr({ seller: seller.name, vatNumber: seller.vatNumber, timestamp: invoice.data.issuedAt.replace(/\.\d{3}Z$/u, "Z"), total: invoice.data.totalAed, vat: invoice.data.vatAed }) } : {}),
    };
    const at = new Date().toISOString();
    await records.put({
      kind: "setting", id: chainId, organizationId: "orkiva", status: "active",
      createdAt: stored?.createdAt ?? at, updatedAt: at,
      data: {
        icv: stamp.icv, lastHash: hash,
        // A credit note leaves the invoice numbers where they were.
        year: isCredit ? chain.year : year, yearCount,
        ...(isCredit ? { creditYear: year, creditCount } : chain.creditYear !== undefined ? { creditYear: chain.creditYear, creditCount: chain.creditCount } : {}),
      },
    });
    return stamp;
  });
}

// ------------------------------------------------------------------ reading them back

type Document = "invoice" | "credit_note";

async function ownInvoice(session: SessionClaims, id: string, kind: Document = "invoice") {
  const space = spaceOf(session);
  if (space !== "brands" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Invoices are for brands and the ORKIVA team");
  const found = await recordStore().get<InvoiceForXml & { einvoice?: EInvoiceStamp }>(kind, clean(id, 40));
  if (!found || (space === "brands" && found.organizationId !== session.organizationId)) {
    throw new GovernanceError(404, kind === "invoice" ? "INVOICE_NOT_FOUND" : "CREDIT_NOTE_NOT_FOUND", kind === "invoice" ? "That invoice was not found" : "That credit note was not found");
  }
  if (!found.data.einvoice) throw new GovernanceError(404, "EINVOICE_NOT_FOUND", "This invoice was issued before e-invoices were switched on");
  return { ...found, data: { ...found.data, einvoice: found.data.einvoice } };
}

/** The invoice's or credit note's XML, rebuilt from what was stored when it was issued, with its hash checked. */
export async function einvoiceXml(session: SessionClaims, id: string, kind: Document = "invoice") {
  const found = await ownInvoice(session, id, kind);
  const stamp = found.data.einvoice;
  if (shownStamp(stamp).taxDocument === false) throw new GovernanceError(409, "NOT_A_TAX_DOCUMENT", "This isn't a tax invoice, so there is no e-invoice file. ORKIVA's tax details aren't set up yet.");
  const text = buildInvoiceXml(found.data, stamp, stamp.seller);
  if (hashOf(text) !== stamp.hash) throw new GovernanceError(409, "EINVOICE_CHANGED", "This invoice no longer matches what was issued. The ORKIVA team has been told.");
  return { filename: `${stamp.number}.xml`, xml: text };
}

/** The ZATCA QR as an SVG picture, for the invoice page and the PDF. */
export async function einvoiceQrSvg(session: SessionClaims, id: string, kind: Document = "invoice") {
  const found = await ownInvoice(session, id, kind);
  if (!shownStamp(found.data.einvoice).qr) throw new GovernanceError(404, "EINVOICE_NO_QR", "Only Saudi invoices carry a ZATCA QR code");
  return qrSvg(found.data.einvoice.qr!);
}

/** Checks the whole chain for a country: counters in order and every hash linking to the one before. */
export async function verifyChain(session: SessionClaims, countryInput: unknown) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team can check the invoice chain");
  const country = countryOr(countryInput);
  const records = recordStore();
  // Invoices and credit notes share one counter and one chain per country.
  const all = [
    ...await records.list<InvoiceForXml & { einvoice?: EInvoiceStamp }>("invoice", { limit: "all" }),
    ...await records.list<InvoiceForXml & { einvoice?: EInvoiceStamp }>("credit_note", { limit: "all" }),
  ]
    .filter((row) => row.data.einvoice && countryOr(row.data.country) === country)
    .sort((a, b) => a.data.einvoice!.icv - b.data.einvoice!.icv);
  const problems: string[] = [];
  const check = (rows: typeof all) => {
    let previous = FIRST_PREVIOUS_HASH;
    rows.forEach((row, index) => {
      const stamp = row.data.einvoice!;
      if (stamp.icv !== index + 1) problems.push(`${stamp.number}: counter ${stamp.icv}, expected ${index + 1}`);
      if (stamp.previousHash !== previous) problems.push(`${stamp.number}: does not link to the invoice before it`);
      if (hashOf(buildInvoiceXml(row.data, stamp, stamp.seller)) !== stamp.hash) problems.push(`${stamp.number}: changed after it was issued`);
      previous = stamp.hash;
    });
  };
  // Plain bills, issued before ORKIVA's tax details were set, have a chain of their own.
  const bills = all.filter((row) => row.data.einvoice!.taxDocument === false);
  const taxed = all.filter((row) => row.data.einvoice!.taxDocument !== false);
  check(taxed);
  check(bills);
  const creditNotes = taxed.filter((row) => row.data.credit).length;
  return { country, invoices: taxed.length - creditNotes, creditNotes, bills: bills.length, ok: problems.length === 0, problems };
}

/** Sends an issued invoice to ZATCA or the UAE service provider. Off until a provider is connected. */
export async function sendEInvoice(session: SessionClaims, id: string, kind: Document = "invoice") {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team can send invoices to the tax authority");
  return withLock(`${kind}:${clean(id, 40)}`, async () => {
    const found = await ownInvoice(session, id, kind);
    const stamp = found.data.einvoice;
    if (stamp.clearance.status === "accepted") throw new GovernanceError(409, "EINVOICE_ALREADY_SENT", `This ${kind === "invoice" ? "invoice" : "credit note"} was already accepted`);
    if (stamp.sampleSeller) throw new GovernanceError(409, "EINVOICE_SELLER_MISSING", "Set ORKIVA's real VAT number for this country before sending invoices");
    const { xml: text } = await einvoiceXml(session, id, kind);
    let result;
    try {
      result = await submitEInvoice({ country: countryOr(found.data.country), number: stamp.number, uuid: stamp.uuid, hash: stamp.hash, type: stamp.type, xml: text });
    } catch (error) {
      if ((error as { code?: string }).code === "EINVOICE_PROVIDER_NOT_CONFIGURED") throw new GovernanceError(503, "EINVOICE_PROVIDER_NOT_CONFIGURED", "No e-invoicing provider is connected yet. The invoice is kept and can be sent later.");
      throw new GovernanceError(502, "EINVOICE_PROVIDER_FAILED", "The e-invoicing provider didn't answer. Nothing changed; try again shortly.");
    }
    const at = new Date().toISOString();
    const clearance: EInvoiceStamp["clearance"] = { status: result.status, at, reference: result.reference };
    await recordStore().put({ ...found, updatedAt: at, data: { ...found.data, einvoice: { ...stamp, clearance } } });
    await logAction(session, `einvoice.${result.status}`, found.id, { number: stamp.number, provider: result.provider });
    return { number: stamp.number, clearance, messages: result.messages };
  });
}
