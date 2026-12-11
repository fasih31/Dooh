import { getWorkspaceRequestHeaders } from './workspace-context';
import { apiUrl } from './api-url';

/** Client for the simple marketplace API (/api/market/...). */

export type Space = 'brands' | 'owners' | 'government' | 'team';
export type AiTrace = { feature: string; mode: 'claude' | 'rules'; model: string | null; confidence: number; reason: string; generatedAt: string };

/** Mirrors the server: the regulator, then ORKIVA staff, then screen owners; everyone else is a brand. */
const OWNER_ROLES = new Set(['Publisher / Media Owner', 'Venue Owner / Partner', 'Publisher Operations User', 'Publisher Administrator', 'Publisher Operations', 'Publisher Finance User']);
export function spaceOf(session: { role: string; organizationId: string }): Space {
  if (session.role === 'Regulator') return 'government';
  if (session.organizationId.startsWith('org-orkiva')) return 'team';
  if (OWNER_ROLES.has(session.role)) return 'owners';
  return 'brands';
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...getWorkspaceRequestHeaders(), ...(init?.headers as Record<string, string> | undefined) };
  const response = await fetch(apiUrl(url), { ...init, headers });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? `Request failed with HTTP ${response.status}`);
  return body as T;
}
const post = <T>(url: string, body: unknown) => request<T>(url, { method: 'POST', body: JSON.stringify(body) });

export type Stored<T> = { kind: string; id: string; organizationId: string; status: string; data: T; createdAt: string; updatedAt: string };

export type Finding = { ruleId: string; title: string; severity: string; detail: string; fix: string; matched: string[]; source: 'rules' | 'claude' };
export type Submission = {
  title: string; creativeId: string; mime: string; sha256: string; screens: string[]; validFrom: string; validTo: string;
  dailyHours?: { start: string; end: string }; copy: string;
  check: { verdict: 'clear' | 'needs_changes' | 'likely_refused'; summary: string; findings: Finding[]; imageText: string | null; ai: AiTrace };
  submittedBy: { id: string; name: string; organization: string };
  decision?: { by: string; name: string; at: string; note: string; tid?: string };
};
export type BookableScreen = { id: string; name: string; area: string; venue: string; owner: string };

export const bookableScreens = () => request<{ screens: BookableScreen[] }>('/api/market/screens');
export const listSubmissions = (status?: string) => request<{ submissions: Array<Stored<Submission>> }>(`/api/market/submissions${status ? `?status=${status}` : ''}`);
export const sendAd = (input: { title: string; copy: string; dataUrl: string; screens: string[]; validFrom: string; validTo: string; dailyHours?: { start: string; end: string } }) =>
  post<Stored<Submission>>('/api/market/submissions', input);
export const decide = (id: string, decision: 'approve' | 'refuse', note: string) => post<Stored<Submission>>(`/api/market/submissions/${encodeURIComponent(id)}/decision`, { decision, note });
export const creativeFileUrl = (id: string) => `/api/market/creatives/${encodeURIComponent(id)}/file`;
export async function creativeBlobUrl(id: string): Promise<string> {
  const response = await fetch(apiUrl(creativeFileUrl(id)), { headers: getWorkspaceRequestHeaders() });
  if (!response.ok) throw new Error('The file could not be loaded');
  return URL.createObjectURL(await response.blob());
}

export type AlertClaims = {
  aid: string; kind: 'alert'; severity: 'emergency' | 'warning' | 'information'; headline: string; message: string; messageAr?: string;
  areas: string[]; screens: string[]; validFrom: string; validTo: string; issuedBy: { name: string; organization: string }; issuedAt: string;
};
export type AlertRecord = { token: string; claims: AlertClaims; endedBy?: { name: string; at: string }; reachedNow?: number };
export const listAlerts = () => request<{ alerts: Array<Stored<AlertRecord>> }>('/api/market/alerts');
export const sendAlert = (input: { headline: string; message: string; messageAr?: string; severity: string; minutes: number; areas: string[] }) => post<Stored<AlertRecord>>('/api/market/alerts', input);
export const endAlert = (id: string) => post<Stored<AlertRecord>>(`/api/market/alerts/${encodeURIComponent(id)}/end`, {});

export type Written = { summary: string; tips: string[]; ai: AiTrace };
export type AreaRow = {
  area: string; screens: number; online: number; permits: { valid: number; expiringSoon: number; expired: number; missing: number };
  approvalsIssued: number; approvalsPulled: number; plays: number; violations: number; playHours: number; alerts: number;
};
export type GovernmentReport = Written & {
  period: { from: string; to: string; days: number };
  totals: { screens: number; online: number; permitsValid: number; permitsExpiringSoon: number; permitsExpired: number; permitsMissing: number; approvalsIssued: number; approvalsPulled: number; plays: number; violations: number; playHours: number; alerts: number };
  areas: AreaRow[]; fees: { perApprovalAed: number; totalAed: number } | null;
};
export const governmentReport = (days: number) => request<GovernmentReport>(`/api/market/reports?days=${days}`);

export type AdResult = {
  tid: string; title: string; state: 'running' | 'scheduled' | 'finished' | 'pulled'; validFrom: string; validTo: string;
  screensBooked: number; screensPlayed: number; plays: number; hours: number; lastPlayedAt: string | null; pullReason: string | null;
  topScreens: Array<{ screenId: string; name: string; area: string; plays: number; hours: number }>;
};
export type BrandResults = Written & { period: { from: string; to: string; days: number }; totals: { ads: number; running: number; plays: number; hours: number }; ads: AdResult[] };
export const brandResults = (days: number) => request<BrandResults>(`/api/market/results?days=${days}`);

export type HealthRow = { id: string; name: string; area: string; owner: string; state: 'good' | 'attention' | 'problem'; reasons: Array<{ code: string; level: string; text: string; fix: string }>; lastSeenAt: string | null; playsThisWeek: number };
export type Health = Written & { counts: { good: number; attention: number; problem: number }; screens: HealthRow[] };
export const screenHealth = () => request<Health>('/api/market/health');

export type HourPrice = { hour: number; busy: number; cpm: number; band: 'peak' | 'normal' | 'quiet' };
export type Pricing = {
  venueType: string; floor: { suggestedCpm: number; rangeLow: number; rangeHigh: number; adjustments: string[]; basis: string; comparables: Array<{ id: string; name: string; location: string; cpm: number; footfall: number }> };
  weekday: HourPrice[]; weekend: HourPrice[]; adjustPercent: { peak: number; normal: number; quiet: number }; explanation: string; note: string; ai: AiTrace;
};
export const hourlyPricing = (input: { category: string; location: string; footfall: number; resolution?: string }) => post<Pricing>('/api/market/pricing', input);

export type AskAnswer = { space: Space; answer: string; actions: Array<{ id: string; label: string; path: string }>; ai: AiTrace };
export const askOrkiva = (question: string) => post<AskAnswer>('/api/market/ask', { question });

export type HelpArticle = { id: string; question: string; answer: string };
export type SupportAnswer = { answer: string; answered: boolean; articles: HelpArticle[]; ai: AiTrace };
export type Ticket = { subject: string; space: Space; organizationName: string; createdBy: { id: string; name: string }; messages: Array<{ from: 'customer' | 'team'; name: string; at: string; text: string }> };
export const helpArticles = () => request<{ articles: HelpArticle[] }>('/api/market/help');
export const askSupport = (question: string) => post<SupportAnswer>('/api/market/support/ask', { question });
export const listTickets = (status?: string) => request<{ tickets: Array<Stored<Ticket>> }>(`/api/market/tickets${status ? `?status=${status}` : ''}`);
export const openTicket = (subject: string, message: string) => post<Stored<Ticket>>('/api/market/tickets', { subject, message });
export const replyTicket = (id: string, message: string, close = false) => post<Stored<Ticket>>(`/api/market/tickets/${encodeURIComponent(id)}/reply`, { message, close });

export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dubai', dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const aiLabel = (ai: AiTrace) => (ai.mode === 'claude' ? 'Written with AI' : 'Rules only (no AI key on the server)');
