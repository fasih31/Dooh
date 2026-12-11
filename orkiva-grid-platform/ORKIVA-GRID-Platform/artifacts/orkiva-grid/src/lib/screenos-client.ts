import { getWorkspaceRequestHeaders } from './workspace-context';
import { apiUrl } from './api-url';

export type Deal = { id: string; name: string; type: string; advertiser: string; publisher: string; amount: number; mediaCost: number; platformFee: number; dataFees: number; status: string; inventory: number; approvalRequired: boolean; evidenceScope: string };
export type Order = { id: string; dealId: string; state: string; amount: number; currency: string; reservationExpires: string; payment: string; activation: string };
export type PublisherAsset = { id: string; name: string; network: string; occupancy: number; revenue: number; status: string; passport: number; availability: string; floor: number };
export type EdgeNode = { id: string; asset: string; cms: string; status: string; heartbeat: string; uptime: number; cache: number; firmware: string; nextAction: string };
export type EvidenceLevel = { level: number; name: string; value: string; provider: string; freshness: string; confidence: number; status: string; methodology: string };
export type CommerceJourney = { id: string; name: string; entry: string; interactions: number; landing: number; conversions: number; revenue: number; status: string; privacy: string };
export type Policy = { id: string; name: string; mode: string; limit: string; approval: string; enabled: boolean; risk: string; lastChange: string };
export type AuditEvent = { id: string; time: string; actor: string; action: string; result: string; authority: string; reversible: boolean };
export type CreativeRecord = { id: string; campaign: string; name: string; locale: string; format: string; aiPrecheck: string; aiScore: number; advertiserApproval: string; publisherApproval: string; compliance: string; checksum: string };
export type ApprovalTask = { id: string; kind: string; subjectId: string; subject: string; requiredRole: string; assignee: string; status: string; due: string; reason: string };
export type Booking = { id: string; orderId: string; dealId: string; publisher: string; status: string; slots: number; creativeId: string; activation: string; evidence: string; start: string; end: string };
export type Settlement = { id: string; bookingId: string; publisher: string; gross: number; platformFee: number; measurementFee: number; net: number; evidenceStatus: string; status: string; due: string };
export type OrganizationProfile = { id: string; companyName: string; accountType: string; market: string; industry: string; currency: string; timezone: string; language: string; aiAutonomy: string; approvalPolicy: string; verificationStatus: string; onboardingStatus: string; teamInvites: number };
export type PrivacyRequest = { id: string; type: string; scope: string; detail: string; requester: string; status: string; createdAt: string; due: string; execution: string };
export type AITermsAcceptance = { version: string; status: string; acceptedAt: string; acceptedBy: string; execution: string };
export type ReportSchedule = { id: string; name: string; reportType: string; cadence: string; recipients: string; status: string; nextRun: string; delivery: string };
export type TeamMember = { id: string; name: string; email: string; role: string; roles: string[]; profile: string; organization: string; status: string; lastActive: string };
export type AccessProfile = { id: string; name: string; description: string; roles: readonly string[]; risk: string; safeguards: readonly string[] };
export type IntegrationRecord = { id: string; name: string; category: string; status: string; detail: string; owner: string; boundary: string };
export type SupportTicket = { id: string; category: string; subject: string; detail: string; requester: string; priority: string; status: string; createdAt: string; owner: string };
export type GovernedAIPlan = { requestId: string; generatedAt: string; policy: { version: string; mode: string; confidenceFloor: number; dataUse: string; toolAuthority: string[] }; strategy: { name: string; narrative: string; confidence: number; projectedReach: number; frequency: number; inventory: Array<{ id: string; name: string; allocation: number; daypart: string; evidence: string }> }; dataSources: Array<{ source: string; freshness: string; use: string }>; assumptions: string[]; risks: string[]; alternatives: Array<{ name: string; impact: string; tradeoff: string }>; controls: string[]; execution: string };
export type PlannerBrief = { objective: string; market: string; budget: number; audience: string; flight: string };
export type WorkspacePreferences = { workspaceName: string; primaryMarket: string; requireVerifiedEvidence: boolean; confidence: 'conservative' | 'balanced' | 'exploratory'; notifications: { campaignHealth: boolean; evidenceBundles: boolean; weeklyDigest: boolean } };

export type ScreenOSState = {
  generatedAt: string;
  organization: OrganizationProfile;
  platform: { region: string; markets: string[]; connectedAssets: number; activeDeals: number; liveEdgeNodes: number; evidenceCoverage: number };
  deals: Deal[];
  orders: Order[];
  publisher: { projectedRevenue: number; occupancy: number; fillRate: number; payoutDue: number; assets: PublisherAsset[]; opportunities: Array<{ id: string; title: string; impact: string; confidence: number; boundary: string }> };
  edge: { healthy: number; attention: number; offlineSafe: number; commandsPending: number; nodes: EdgeNode[] };
  measure: { evidenceCoverage: number; unresolved: number; ladder: EvidenceLevel[] };
  commerce: { interactions: number; conversions: number; attributedRevenue: number; journeys: CommerceJourney[] };
  transactions: {
    creatives: CreativeRecord[];
    approvals: ApprovalTask[];
    bookings: Booking[];
    settlements: Settlement[];
    checkout: { mediaCost: number; platformFee: number; measurementFees: number; paymentFees: number; tax: number; total: number; currency: string; paymentMode: string };
  };
  trust: {
    minimalUse: Array<{ id: string; commitment: string; state: string; detail: string }>;
    security: Array<{ id: string; control: string; state: string; detail: string }>;
    dataInventory: Array<{ source: string; purpose: string; identity: string; retention: string; sharing: string }>;
    requests: PrivacyRequest[];
    aiTerms: AITermsAcceptance;
  };
  reports: {
    templates: Array<{ id: string; name: string; scope: string; formats: string[] }>;
    schedules: ReportSchedule[];
  };
  workspace: { members: TeamMember[]; accessProfiles: AccessProfile[]; securitySummary: { session: string; authorization: string; mutation: string; productionBoundary: string }; integrations: IntegrationRecord[] };
  support: { tickets: SupportTicket[]; queue: { approvals: number; edgeIncidents: number; privacyRequests: number; financeHolds: number } };
  control: { autonomy: string; killSwitch: string; policies: Policy[]; audit: AuditEvent[] };
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...getWorkspaceRequestHeaders(), ...(init?.headers as Record<string, string> | undefined) };
  if (init?.method && !['GET', 'HEAD', 'OPTIONS'].includes(init.method.toUpperCase()) && !headers['idempotency-key']) headers['idempotency-key'] = crypto.randomUUID();
  const response = await fetch(apiUrl(url), { ...init, headers });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? `Request failed with HTTP ${response.status}`);
  return body as T;
}

export const getScreenOS = () => request<ScreenOSState>('/api/screenos');
export const approveDeal = (id: string) => request(`/api/screenos/deals/${id}/approve`, { method: 'POST', body: '{}' });
export const diagnoseEdge = (id: string) => request(`/api/screenos/edge/${id}/diagnose`, { method: 'POST', body: '{}' });
export const togglePolicy = (id: string) => request(`/api/screenos/policies/${id}/toggle`, { method: 'POST', body: '{}' });
export const runCreativePrecheck = (id: string) => request(`/api/screenos/creatives/${id}/precheck`, { method: 'POST', body: '{}' });
export const createCreativeVariant = (data: { campaign: string; name: string; prompt: string; locale: string; format: string }) => request<CreativeRecord & { generation: string; promptStored: boolean }>('/api/screenos/creatives', { method: 'POST', body: JSON.stringify(data) });
export const decideApproval = (id: string, decision: 'Approved' | 'Rejected', reason?: string) => request(`/api/screenos/approvals/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
export const checkoutOrder = (id: string) => request(`/api/screenos/orders/${id}/checkout`, { method: 'POST', body: '{}' });
export const activateBooking = (id: string) => request(`/api/screenos/bookings/${id}/activate`, { method: 'POST', body: '{}' });
export const releaseSettlement = (id: string) => request(`/api/screenos/settlements/${id}/release`, { method: 'POST', body: '{}' });
export const saveOnboarding = (data: Partial<OrganizationProfile> & { complete?: boolean }) => request<OrganizationProfile>('/api/screenos/onboarding', { method: 'POST', body: JSON.stringify(data) });
export const createPublisherAsset = (data: { name: string; network: string; location: string; venue: string; category: string; orientation: string; resolution: string; operatingHours: string; restrictions: string; floor: number }) => request<PublisherAsset & { location: string }>('/api/screenos/publisher/assets', { method: 'POST', body: JSON.stringify(data) });
export const publishPublisherAsset = (id: string) => request<PublisherAsset>(`/api/screenos/publisher/assets/${id}/publish`, { method: 'POST', body: '{}' });
export const submitPrivacyRequest = (data: { type: string; scope: string; detail: string }) => request<PrivacyRequest>('/api/screenos/trust/requests', { method: 'POST', body: JSON.stringify(data) });
export const acceptAITerms = (version: string) => request<AITermsAcceptance>('/api/screenos/trust/ai-terms/accept', { method: 'POST', body: JSON.stringify({ accepted: true, version }) });
export const createReportSchedule = (data: { name: string; reportType: string; cadence: string; recipients: string }) => request<ReportSchedule>('/api/screenos/reports/schedules', { method: 'POST', body: JSON.stringify(data) });
export const inviteWorkspaceMember = (data: { email: string; role: string; profileId?: string }) => request<TeamMember & { delivery: string }>('/api/screenos/workspace/invites', { method: 'POST', body: JSON.stringify(data) });
export const assignAccessProfile = (id: string, profileId: string) => request<TeamMember & { warnings: string[]; enforcement: string }>(`/api/screenos/workspace/members/${id}/access`, { method: 'POST', body: JSON.stringify({ profileId }) });
export const createSupportTicket = (data: { category: string; subject: string; detail: string; priority: string }) => request<SupportTicket>('/api/screenos/support/tickets', { method: 'POST', body: JSON.stringify(data) });
export const resolveSupportTicket = (id: string, resolution: string) => request<SupportTicket>(`/api/screenos/support/tickets/${id}/resolve`, { method: 'POST', body: JSON.stringify({ resolution }) });
export const generateGovernedAIPlan = (data: { objective: string; market: string; budget: number; audience: string; flight: string }) => request<GovernedAIPlan>('/api/screenos/ai/plan', { method: 'POST', body: JSON.stringify(data) });
export const savePlannerDraft = (data: PlannerBrief) => request<{ id: string; status: string }>('/api/screenos/ai/plans', { method: 'POST', body: JSON.stringify(data) });
export const approvePlannerPlan = (id: string, optionId?: string) => request<{ id: string; status: string }>(`/api/screenos/ai/plans/${encodeURIComponent(id)}/approve`, { method: 'POST', body: JSON.stringify(optionId ? { optionId } : {}) });
export const getWorkspacePreferences = () => request<{ preferences: WorkspacePreferences; persistence: string }>('/api/screenos/preferences');
export const updateWorkspacePreferences = (data: WorkspacePreferences) => request<{ preferences: WorkspacePreferences; updatedAt: string }>('/api/screenos/preferences', { method: 'PUT', body: JSON.stringify(data) });
