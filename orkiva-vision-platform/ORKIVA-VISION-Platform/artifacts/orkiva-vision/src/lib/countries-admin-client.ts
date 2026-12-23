import { apiUrl } from './api-url';
import { getWorkspaceRequestHeaders } from './workspace-context';
import { loadCountries } from './countries';

/** The ORKIVA Super Admin's country onboarding (Admin settings, Countries): /api/market/admin/countries... */

export type CountryStatus = 'live' | 'pilot' | 'off';
export type EInvoiceScheme = 'zatca' | 'pint-ae' | 'none';
export type CountryApprovalMode = 'default' | 'government' | 'orkiva';
export type PaymentMethod = 'card' | 'bank_transfer' | 'mada' | 'apple_pay';

export type AdminCountryRow = {
  code: string; nameEn: string; nameAr: string; status: CountryStatus; currency: string; vatPercent: number;
  cities: number; activeCities: number; areas: number; einvoiceScheme: EInvoiceScheme; approvalMode: CountryApprovalMode; updatedAt: string;
};
export type AdminArea = { id: string; cityId: string; country: string; nameEn: string; nameAr: string; status: 'active' | 'off'; createdAt: string; updatedAt: string };
export type AdminCity = {
  id: string; country: string; nameEn: string; nameAr: string; status: 'active' | 'off'; latitude: number | null; longitude: number | null; radiusKm: number | null;
  otherNames: string[]; sort: number; areas: AdminArea[];
};
export type AdminCountry = {
  code: string; iso3: string; nameEn: string; nameAr: string; inTextEn: string; adjectiveEn: string; status: CountryStatus; currency: string; timeZone: string;
  weekendDays: number[]; vatRate: number; vatPercent: number; utcOffsetMinutes: number;
  taxAuthorityEn: string; taxAuthorityAr: string; taxIdLabelEn: string; taxIdLabelAr: string; taxIdPattern: string; taxIdHintEn: string; taxIdHintAr: string;
  einvoiceScheme: EInvoiceScheme; arabicInvoiceRequired: boolean; invoiceQrRequired: boolean; taxNoteEn: string; taxNoteAr: string;
  approvalMode: CountryApprovalMode; permitDocuments: Array<{ en: string; ar: string }>;
  brandFeePercent: number | null; ownerCommissionPercent: number | null; paymentMethods: PaymentMethod[];
  dataLocationNoteEn: string; dataLocationNoteAr: string;
  legalEntity: { nameEn: string; nameAr: string; licenceNumber: string; taxNumber: string; address: string };
  bounds: { lat: [number, number]; lng: [number, number] }; centre: { latitude: number; longitude: number; label: string };
  updatedAt: string; updatedBy: { name: string; at: string } | null;
};
export type CountryImpact = { openBookings: number; listedScreens: number; unpaidInvoices: number };
export type CountryChange = { id: string; action: string; by: string; at: string; detail: Record<string, unknown> };
export type AdminCountryView = { country: AdminCountry; cities: AdminCity[]; impact: CountryImpact; changes: CountryChange[]; paymentMethods: PaymentMethod[] };

/** A refusal from the server, with its code, and what a change reaches when it needs confirming. */
export class CountryError extends Error {
  constructor(message: string, readonly code: string, readonly status: number, readonly impact?: CountryImpact) { super(message); }
}

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(url), { method, headers: { 'content-type': 'application/json', ...getWorkspaceRequestHeaders() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch {
    throw new CountryError("Couldn't reach ORKIVA. Check your connection and try again.", 'NETWORK', 0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = response.status === 401 ? 'Your session has ended. Sign in again to carry on.' : data?.error ?? 'Something went wrong on our side. Try again in a moment.';
    throw new CountryError(message, data?.code ?? 'ERROR', response.status, data?.impact);
  }
  // The rest of the app reads countries through lib/countries: after a change, it reads them again.
  if (method !== 'GET') void loadCountries(true);
  return data as T;
}

export const listAdminCountries = () => call<{ countries: AdminCountryRow[]; paymentMethods: PaymentMethod[] }>('/api/market/admin/countries');
export const getAdminCountry = (code: string) => call<AdminCountryView>(`/api/market/admin/countries/${encodeURIComponent(code)}`);
export const addAdminCountry = (input: Record<string, unknown>) => call<AdminCountryView>('/api/market/admin/countries', 'POST', input);
export const updateAdminCountry = (code: string, input: Record<string, unknown>) => call<AdminCountryView>(`/api/market/admin/countries/${encodeURIComponent(code)}`, 'PATCH', input);
export const addAdminCity = (code: string, input: Record<string, unknown>) => call<AdminCountryView>(`/api/market/admin/countries/${encodeURIComponent(code)}/cities`, 'POST', input);
export const updateAdminCity = (id: string, input: Record<string, unknown>) => call<AdminCountryView>(`/api/market/admin/cities/${encodeURIComponent(id)}`, 'PATCH', input);
export const addAdminArea = (cityId: string, input: Record<string, unknown>) => call<AdminCountryView>(`/api/market/admin/cities/${encodeURIComponent(cityId)}/areas`, 'POST', input);
export const updateAdminArea = (id: string, input: Record<string, unknown>) => call<AdminCountryView>(`/api/market/admin/areas/${encodeURIComponent(id)}`, 'PATCH', input);
