import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { COUNTRIES, COUNTRY_ADJECTIVE, COUNTRY_IN_TEXT, type Country } from "./countries";
import { issuesTaxInvoices, validVatNumber, type BuyerAddress } from "./einvoice";
import { countrySettings } from "./country-registry";
import { recordStore, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";

/**
 * A business brand's tax details: its registered name, and for each country
 * where it is registered for VAT, its VAT number and registered address.
 *
 * Invoices issued after these are saved carry them, which turns a Saudi
 * invoice into a standard tax invoice (one the buyer can claim the VAT back
 * on) and puts the buyer's tax number on a UAE invoice. An invoice already
 * issued never changes: ask the ORKIVA team for a credit note and a new
 * invoice instead.
 */

/** Countries with VAT, where a buyer's VAT number goes on the invoice. Qatar has no VAT today. Follows the country settings. */
export const vatCountries = (): Country[] => (Object.keys(COUNTRIES) as Country[]).filter((country) => COUNTRIES[country]!.vatRate > 0);

export type TaxRegistration = { vatNumber: string; address: BuyerAddress };
export type TaxDetails = {
  legalName: string;
  registrations: Partial<Record<Country, TaxRegistration>>;
  updatedBy?: { name: string; at: string };
};

const settingId = (organizationId: string) => `tax-details:${organizationId}`;
const empty = (): TaxDetails => ({ legalName: "", registrations: {} });

export async function taxDetailsOf(organizationId: string): Promise<TaxDetails> {
  const found = await recordStore().get<TaxDetails>("setting", settingId(organizationId));
  return { ...empty(), ...(found?.data ?? {}) };
}

/** What goes on a new invoice for this brand in this country, or nothing when it isn't registered there. */
export async function buyerFieldsFor(organizationId: string, country: Country): Promise<{ buyerVatNumber: string; buyerLegalName: string; buyerAddress: BuyerAddress } | Record<string, never>> {
  const details = await taxDetailsOf(organizationId);
  const registration = details.registrations[country];
  if (!registration || !details.legalName || !validVatNumber(country, registration.vatNumber)) return {};
  return { buyerVatNumber: registration.vatNumber, buyerLegalName: details.legalName, buyerAddress: registration.address };
}

function brandsOnly(session: SessionClaims) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only brands give their tax details");
}

const formats = () => vatCountries().map((country) => ({
  country,
  name: COUNTRIES[country]!.name,
  /** False until ORKIVA's own VAT number is set there: its bills aren't tax invoices yet. */
  taxInvoices: issuesTaxInvoices(country),
  vatNumber: country === "SA" ? "15 digits, starting and ending with 3" : country === "AE" ? "15 digits (your TRN)" : countrySettings(country)?.taxIdHintEn || "As on your VAT certificate",
  address: country === "SA" ? "Building number (4 digits), street, district, city and postal code (5 digits)" : "Street, city and postal code or PO box",
}));

export async function myTaxDetails(session: SessionClaims) {
  brandsOnly(session);
  return { details: await taxDetailsOf(session.organizationId), countries: formats() };
}

function readRegistration(country: Country, input: unknown): TaxRegistration | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object") throw new GovernanceError(422, "TAX_DETAILS_INVALID", "Give the VAT number and address");
  const row = input as Record<string, unknown>;
  const vatNumber = clean(row.vatNumber, 30).replace(/[\s-]/gu, "");
  const raw = (row.address && typeof row.address === "object" ? row.address : {}) as Record<string, unknown>;
  // An empty row means the brand isn't registered there.
  if (!vatNumber && !Object.values(raw).some((value) => clean(value, 120))) return null;
  const name = COUNTRY_IN_TEXT[country];
  if (!validVatNumber(country, vatNumber)) {
    const hint = countrySettings(country)?.taxIdHintEn;
    throw new GovernanceError(422, "VAT_NUMBER_INVALID", country === "SA"
      ? "A Saudi VAT number is 15 digits, starting and ending with 3"
      : country === "AE" ? `A ${COUNTRY_ADJECTIVE[country]} VAT number (TRN) is 15 digits` : `That VAT number doesn't match the rule for ${COUNTRY_IN_TEXT[country]}${hint ? `: ${hint}` : ""}`);
  }
  const address: BuyerAddress = {
    street: clean(raw.street, 120),
    city: clean(raw.city, 60),
    postalCode: clean(raw.postalCode, 12),
    ...(clean(raw.building, 10) ? { building: clean(raw.building, 10) } : {}),
    ...(clean(raw.district, 60) ? { district: clean(raw.district, 60) } : {}),
  };
  if (address.street.length < 2 || address.city.length < 2) throw new GovernanceError(422, "ADDRESS_INVALID", `Give the street and city of your registered address in ${name}`);
  if (country === "SA") {
    // ZATCA asks for the national address on a standard tax invoice.
    if (!/^\d{4}$/u.test(address.building ?? "")) throw new GovernanceError(422, "ADDRESS_INVALID", "A Saudi national address has a 4-digit building number");
    if (!address.district || address.district.length < 2) throw new GovernanceError(422, "ADDRESS_INVALID", "Give the district of your Saudi address");
    if (!/^\d{5}$/u.test(address.postalCode)) throw new GovernanceError(422, "ADDRESS_INVALID", "A Saudi postal code is 5 digits");
  } else if (!address.postalCode) {
    throw new GovernanceError(422, "ADDRESS_INVALID", `Give the postal code or PO box of your address in ${name}`);
  }
  return { vatNumber, address };
}

export async function setMyTaxDetails(session: SessionClaims, input: Record<string, unknown>) {
  brandsOnly(session);
  const legalName = clean(input.legalName, 120).replace(/\s+/gu, " ");
  const given = (input.registrations && typeof input.registrations === "object" ? input.registrations : {}) as Record<string, unknown>;
  const registrations: TaxDetails["registrations"] = {};
  for (const country of vatCountries()) {
    const registration = readRegistration(country, given[country]);
    if (registration) registrations[country] = registration;
  }
  if (Object.keys(registrations).length > 0 && legalName.length < 2) {
    throw new GovernanceError(422, "LEGAL_NAME_REQUIRED", "Give your company's registered name, as it is on your VAT certificate");
  }
  const at = new Date().toISOString();
  const details: TaxDetails = { legalName, registrations, updatedBy: { name: session.name, at } };
  const id = settingId(session.organizationId);
  const existing = await recordStore().get<TaxDetails>("setting", id);
  const record: StoredRecord<TaxDetails> = { kind: "setting", id, organizationId: session.organizationId, status: "active", createdAt: existing?.createdAt ?? at, updatedAt: at, data: details };
  await recordStore().put(record);
  // The VAT numbers themselves stay out of the activity log.
  await logAction(session, "tax-details.set", id, { countries: Object.keys(registrations) });
  return { details, countries: formats() };
}
