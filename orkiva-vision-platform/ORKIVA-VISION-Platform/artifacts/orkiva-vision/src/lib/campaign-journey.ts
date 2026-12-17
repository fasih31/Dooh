import { apiUrl } from "./api-url";
import { getWorkspaceRequestHeaders } from "./workspace-context";

export type CampaignJourneyAction = "submit" | "approve" | "reject" | "reserve" | "activate" | "record_evidence" | "complete";
export type CampaignJourney = {
  campaign: { id: string; status: string };
  approvals: Array<{ id: string; type: string; status: string; createdAt: string; decidedAt?: string }>;
  bookings: Array<{ id: string; publisherOrganizationId: string; status: string; amount: number; activatedAt?: string }>;
  evidence: Array<{ id: string; type: string; provider: string; status: string; observedAt: string; payload: Record<string, unknown> }>;
  availableActions: CampaignJourneyAction[];
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(url), { ...init, headers: { "content-type": "application/json", ...getWorkspaceRequestHeaders(), ...(init?.method ? { "idempotency-key": crypto.randomUUID() } : {}) } });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? `Request failed with HTTP ${response.status}`);
  return body as T;
}

export const getCampaignJourney = (id: string) => request<CampaignJourney>(`/api/grid/campaigns/${encodeURIComponent(id)}/journey`);
export const runCampaignJourneyAction = (id: string, action: CampaignJourneyAction) => request<CampaignJourney>(`/api/grid/campaigns/${encodeURIComponent(id)}/actions`, { method: "POST", body: JSON.stringify({ action }) });
