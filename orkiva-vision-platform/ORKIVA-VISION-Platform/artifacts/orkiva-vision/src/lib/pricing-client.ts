import { apiUrl } from './api-url';
import { getWorkspaceRequestHeaders } from './workspace-context';
import type { PricingPageContent, PricingRates } from './pricing-content';

/** The ORKIVA team's side of the pricing page and the custom deal requests (/api/market/pricing-page, /api/market/deal-requests). */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(url), { ...init, headers: { 'content-type': 'application/json', ...getWorkspaceRequestHeaders() } });
  } catch {
    throw new Error("Couldn't reach ORKIVA. Check your connection and try again.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) throw new Error('Your session has ended. Sign in again to carry on.');
    throw new Error(body?.error ?? `The request failed (HTTP ${response.status}).`);
  }
  return body as T;
}

export type PricingLimits = {
  cards: number; points: number; faq: number; audience: number; price: number; note: number; point: number; buttonText: number; buttonLink: number;
  heroTitle: number; heroAccent: number; heroLead: number; question: number; answer: number;
};
export type PricingForTeam = { page: PricingPageContent; defaults: PricingPageContent; rates: PricingRates; placeholders: string[]; limits: PricingLimits; /** False for team members who can look but not save. */ canEdit?: boolean };

export const loadPricingPage = () => call<PricingForTeam>('/api/market/pricing-page');
export const savePricingPage = (page: Omit<PricingPageContent, 'updatedBy'>) => call<PricingForTeam>('/api/market/pricing-page', { method: 'PUT', body: JSON.stringify(page) });

export type DealStatus = 'new' | 'contacted' | 'quoted' | 'won' | 'lost';
export const DEAL_STATUSES: DealStatus[] = ['new', 'contacted', 'quoted', 'won', 'lost'];
export type DealRequestRow = {
  id: string; status: DealStatus; createdAt: string; updatedAt: string;
  data: {
    name: string; email: string; company: string; phone: string; role: 'brand' | 'agency' | 'owner' | 'government' | 'other';
    country: string; volume: string; message: string; note: string; history: Array<{ status: DealStatus; by: string; at: string }>;
  };
};

export const listDealRequests = () => call<{ requests: DealRequestRow[] }>('/api/market/deal-requests').then((answer) => answer.requests);
export const updateDealRequest = (id: string, input: { status?: DealStatus; note?: string }) =>
  call<{ request: DealRequestRow }>(`/api/market/deal-requests/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(input) }).then((answer) => answer.request);
