import { getWorkspaceRequestHeaders } from './workspace-context';
import { apiUrl } from './api-url';

/** Client for screen governance: the regulator console and the screen player. */

export type ScreenView = {
  id: string; name: string; area: string; venue: string; ownerOrganizationId: string; ownerOrganizationName: string;
  permitRef: string | null; permitExpiresOn: string | null; registeredAt: string; registeredBy: string; lastSeenAt: string | null;
  lastReport: { playingTid: string | null; playerVersion: string | null; canVerify: boolean | null } | null;
  online: boolean; liveConnection: boolean; permitStatus: 'valid' | 'expired' | 'missing' | 'unchecked' | 'refused'; activeApprovals: number;
  permitReview?: 'pending' | 'accepted' | 'refused'; permitReviewNote?: string | null;
};
export type ApprovalClaims = {
  tid: string; kid: string; creativeId: string; creativeSha256: string; title: string; screens: string[]; validFrom: string; validTo: string;
  dailyHours?: { start: string; end: string }; permitRef?: string; campaignId?: string; issuedBy: { name: string; organization: string }; issuedAt: string;
  moment?: { action: 'show' | 'pause' | 'boost'; conditions: { signal: string; op: string; value: number | string | boolean }[]; description: string };
  liveLine?: { template: string; position: 'top' | 'bottom' };
  utcOffsetMinutes?: number;
};
export type ApprovalView = {
  tid: string; claims: ApprovalClaims; status: 'active' | 'pulled'; issuedBy: string; issuedAt: string;
  pulledBy: string | null; pulledAt: string | null; pullReason: string | null; tokenPreview: string;
};
export type Overview = {
  viewer: { role: string; organizationName: string; canApprove: boolean; seesAllScreens: boolean };
  signingKey: { alg: string; kid: string; temporary: boolean };
  screens: ScreenView[]; approvals: ApprovalView[];
};
export type LedgerEntry = {
  seq: number; prevHash: string; hash: string; screenId: string; tid: string | null; creativeSha256: string;
  playedAt: string; durationMs: number; outcome: 'played' | 'violation'; reason: string | null; recordedAt: string;
};
export type ChainCheck = { ok: true; checked: number; head: string } | { ok: false; checked: number; brokenAtSeq: number; problem: string };
export type CreativeSummary = { id: string; title: string; mime: string; sha256: string; organizationId: string; uploadedBy: string; uploadedAt: string };

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...getWorkspaceRequestHeaders(), ...(init?.headers as Record<string, string> | undefined) };
  const response = await fetch(apiUrl(url), { ...init, headers });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? `Request failed with HTTP ${response.status}`);
  return body as T;
}
const post = <T>(url: string, body: unknown) => request<T>(url, { method: 'POST', body: JSON.stringify(body) });

export const getOverview = () => request<Overview>('/api/governance/overview');
export const getLedger = (screenId?: string) => request<{ entries: LedgerEntry[] }>(`/api/governance/ledger${screenId ? `?screenId=${encodeURIComponent(screenId)}` : ''}`);
export const verifyLedger = () => post<ChainCheck>('/api/governance/ledger/verify', {});
export const listCreatives = () => request<{ creatives: CreativeSummary[] }>('/api/governance/creatives');
export const registerScreen = (input: { name: string; area: string; venue?: string; permitRef?: string; permitExpiresOn?: string; ownerOrganizationName?: string }) =>
  post<{ screen: ScreenView; deviceKey: string }>('/api/governance/screens', input);
export const updatePermit = (screenId: string, input: { permitRef: string; permitExpiresOn: string }) =>
  post<ScreenView>(`/api/governance/screens/${encodeURIComponent(screenId)}/permit`, input);
export const reviewPermit = (screenId: string, decision: 'accept' | 'refuse', note = '') =>
  post<ScreenView>(`/api/governance/screens/${encodeURIComponent(screenId)}/permit-review`, { decision, note });
export const uploadCreative = (input: { title: string; dataUrl: string }) => post<CreativeSummary>('/api/governance/creatives', input);
export const issueApproval = (input: { creativeId: string; screens: string[]; validFrom?: string; validTo: string; dailyHours?: { start: string; end: string }; permitRef?: string }) =>
  post<ApprovalView>('/api/governance/approvals', input);
export const pullApproval = (tid: string, reason: string) => post<{ approval: ApprovalView; screensNotifiedNow: number }>(`/api/governance/approvals/${encodeURIComponent(tid)}/pull`, { reason });

// ------------------------------------------------------------------ player (device key, no session)

export type ManifestItem = { tid: string; token: string; title: string; mediaPath: string; sha256: string };
export type Manifest = {
  screen: { id: string; name: string; area: string; permitStatus: string }; serverTime: string;
  signingKey: { alg: 'Ed25519'; kid: string; x: string }; items: ManifestItem[]; pulled: string[];
  /** Live emergency messages for this screen, each signed like an approval. */
  alerts?: Array<{ aid: string; token: string }>;
  /** Live values for approved live text, sent only when an ad here uses them. */
  live?: { temperature: number | null; time: string | null; iftarMinutes: number | null; score: string | null };
};

export function deviceFetch(deviceKey: string, path: string, init?: RequestInit) {
  return fetch(apiUrl(path), { ...init, headers: { authorization: `Device ${deviceKey}`, ...(init?.body ? { 'content-type': 'application/json' } : {}), ...(init?.headers as Record<string, string> | undefined) } });
}

export async function deviceJson<T>(deviceKey: string, path: string, init?: RequestInit): Promise<T> {
  const response = await deviceFetch(deviceKey, path, init);
  const body = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(body?.error ?? `HTTP ${response.status}`), { status: response.status });
  return body as T;
}
