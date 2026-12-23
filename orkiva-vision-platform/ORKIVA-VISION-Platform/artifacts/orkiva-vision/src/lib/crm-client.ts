import { getWorkspaceRequestHeaders } from './workspace-context';
import { apiUrl } from './api-url';

/**
 * Client for customer management (/api/crm/...). The server decides which
 * list a person sees from their session: the ORKIVA team's list of
 * onboarded companies, or a screen owner's brands. Nothing sent from here
 * can widen it.
 */

export type CustomerType = 'owner' | 'brand' | 'agency' | 'government';
export type Level = 'team' | 'company';
export type AttentionReason = 'inactive' | 'onboarding_stuck' | 'verification_waiting' | 'verification_refused' | 'verification_expired' | 'unpaid' | 'support_open';
export type CheckStatus = 'missing' | 'waiting' | 'verified' | 'refused' | 'expired';

export type CustomerRow = {
  id: string; name: string; type: CustomerType; status: string; countries: string[];
  createdAt: string | null; lastActivityAt: string | null; stage: string; stageSet: boolean; tags: string[];
  people: number | null; screens: number; bookings: number;
  /** Bookings running now or still to come; ended ones are left out. Older servers don't send it. */
  currentBookings?: number;
  value: Record<string, number>; overdue: number;
  openTickets: number; check: CheckStatus | null; attention: AttentionReason[];
};

export type ActivityKind = 'joined' | 'booking' | 'paid' | 'ticket' | 'check_sent' | 'check_decided' | 'screen' | 'note' | 'stage' | 'tags';
export type ActivityItem = { at: string; kind: ActivityKind; customerId: string; name: string; label?: string; by?: string; status?: string };

export type Dashboard =
  | { level: 'none'; companyKind: 'brand' | 'agency' }
  | {
    level: Level;
    totals: { customers: number; newThisMonth: number; needingAttention: number; bookings: number; openTickets: number; overdue: number };
    byType: Record<string, number>; byStatus: Record<string, number>; byStage: Record<string, number>; byCountry: Record<string, number>; byAttention: Record<string, number>;
    value: Record<string, number>;
    attention: Array<{ id: string; name: string; type: CustomerType; reasons: AttentionReason[] }>;
    recent: ActivityItem[];
    stages: string[];
  };

export type CustomerList = {
  level: Level; rows: CustomerRow[]; total: number; page: number; pages: number; pageSize: number;
  facets: { types: CustomerType[]; statuses: string[]; stages: string[]; countries: string[]; tags: string[] };
};

export type CustomerNote = { id: string; kind: 'note' | 'stage' | 'tags'; body: string; by: string; at: string };
export type CustomerProfile = {
  level: Level;
  customer: CustomerRow;
  onboarding: Array<{ id: string; done: boolean; at: string | null }> | null;
  stages: string[];
  canEdit: { notes: boolean; profile: boolean };
  contacts: Array<{ name: string; email: string; roles: string[] }> | null;
  deals: { kind: 'owner' | 'brand'; standardPercent: number; ownPercent: number | null; note: string | null; setBy: string | null; setAt: string | null } | null;
  bookings: Array<{ id: string; title: string; status: string; from: string; to: string; createdAt: string; currency: string; amount: number; screens: number; payment: string | null }>;
  support: Array<{ id: string; subject: string; status: string; createdAt: string; updatedAt: string }> | null;
  screens: Array<{ id: string; name: string; area: string; country: string; permit: string }> | null;
  notes: CustomerNote[];
  activity: ActivityItem[];
};

export type ListFilters = { q?: string; type?: string; status?: string; country?: string; stage?: string; tag?: string; attention?: string; sort?: string; dir?: 'asc' | 'desc'; page?: number; pageSize?: number };

function friendlyError(status: number, message?: string): string {
  if (status === 401) return 'Your session has ended. Sign in again to carry on.';
  if (status === 429) return 'Too many requests in a short time. Wait a minute and try again.';
  if (status >= 500 && (!message || message === 'The request could not be completed')) return 'Something went wrong on our side. Try again in a moment.';
  return message ?? `The request failed (HTTP ${status}).`;
}

async function call(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(apiUrl(url), { ...init, headers: { 'content-type': 'application/json', ...getWorkspaceRequestHeaders(), ...(init?.headers as Record<string, string> | undefined) } });
  } catch {
    throw new Error("Couldn't reach ORKIVA. Check your connection and try again.");
  }
  if (!response.ok) throw new Error(friendlyError(response.status, (await response.json().catch(() => null))?.error));
  return response;
}
const json = async <T>(url: string, init?: RequestInit) => (await (await call(url, init)).json()) as T;

const queryOf = (filters: ListFilters) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '' && value !== null) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : '';
};

export const crmDashboard = () => json<Dashboard>('/api/crm/dashboard');
export const listCustomers = (filters: ListFilters) => json<CustomerList>(`/api/crm/customers${queryOf(filters)}`);
export const customerProfile = (id: string) => json<CustomerProfile>(`/api/crm/customers/${encodeURIComponent(id)}`);
export const addCustomerNote = (id: string, body: string) =>
  json<{ note: CustomerNote }>(`/api/crm/customers/${encodeURIComponent(id)}/notes`, { method: 'POST', body: JSON.stringify({ body }) });
export const updateCustomer = (id: string, input: { stage?: string | null; tags?: string[] }) =>
  json<{ customer: CustomerRow }>(`/api/crm/customers/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(input) });

/** Downloads every customer matching the filters as a CSV file. */
export async function downloadCustomersCsv(filters: ListFilters) {
  const { page: _page, pageSize: _size, ...rest } = filters;
  const response = await call(`/api/crm/customers${queryOf({ ...rest, format: 'csv' } as ListFilters)}`, { headers: { accept: 'text/csv' } });
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
