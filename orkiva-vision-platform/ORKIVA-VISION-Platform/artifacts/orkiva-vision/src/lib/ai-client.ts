import { getWorkspaceRequestHeaders } from './workspace-context';
import { rememberPlacesIn } from './place-names';
import { apiUrl } from './api-url';

/** Client for the ORKIVA AI features (brief-to-plan, the Ad maker's words and readability, content check). */

export type AiTrace = { feature: string; mode: 'claude' | 'rules'; model: string | null; confidence: number; reason: string; generatedAt: string };

export type StructuredBrief = {
  objective: string; objectiveText: string; areas: string[]; venueTypes: string[]; audience: string;
  budgetAed: number; flightDays: number; startDate: string | null; languages: Array<'en' | 'ar'>;
  orientation: 'any' | 'landscape' | 'portrait'; unresolved: string[]; source: 'claude' | 'rules';
};
export type PlanLine = { screenId: string; screenName: string; location: string; screenNameAr?: string | null; locationAr?: string | null; category: string; allocationPercent: number; spendAed: number; cpm: number; impressions: number; playsPerDay: number; permitLeadDays: number; reasons: string[] };
export type PlanOption = { id: string; label: string; strategy: 'reach' | 'fit' | 'efficiency'; totalSpendAed: number; impressions: number; reachLow: number; reachHigh: number; averageCpm: number; permitLeadDays: number; earliestStart: string | null; lines: PlanLine[]; why: string[]; risks: string[] };
export type BriefPlanResponse = {
  requestId?: string; needs?: 'budget' | 'product'; message?: string; brief: StructuredBrief; plans: PlanOption[];
  screensConsidered?: number; screensExcluded?: number; inventorySource: 'marketplace' | 'reference'; approval?: string; ai: AiTrace;
};

export type CreativeVariant = { id: string; language: 'en' | 'ar'; headline: string; supportingText: string; callToAction: string; venueFit: string; rationale: string; words: number; contentFlags: Array<{ ruleId: string; title: string; severity: Severity; fix: string }> };
export type LegibilityCheck = { id: string; label: string; status: 'pass' | 'warn' | 'fail'; detail: string };
export type LegibilityResult = { screenId: string; screenName: string; score: number; checks: LegibilityCheck[]; assumptions: { viewingDistanceM: number; dwellSeconds: number; physicalHeightM: number } };

export type Severity = 'high' | 'medium' | 'low';
export type ContentFinding = { ruleId: string; title: string; severity: Severity; detail: string; fix: string; matched: string[]; source: 'rules' | 'claude' };
export type ContentCheckResponse = {
  verdict: 'clear' | 'needs_changes' | 'likely_refused'; summary: string; findings: ContentFinding[]; imageText: string | null;
  permitPack: { advertiser: string | null; items: string[]; submittedBy: string; rulePack: string }; rulePack: string; disclaimer: string; ai: AiTrace;
};

export type ImagePayload = { mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string };
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...getWorkspaceRequestHeaders(), ...(init?.headers as Record<string, string> | undefined) };
  if (init?.method && !['GET', 'HEAD', 'OPTIONS'].includes(init.method.toUpperCase()) && !headers['idempotency-key']) headers['idempotency-key'] = crypto.randomUUID();
  const response = await fetch(apiUrl(url), { ...init, headers });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? `Request failed with HTTP ${response.status}`);
  rememberPlacesIn(body);
  return body as T;
}

const post = <T>(url: string, body: unknown) => request<T>(url, { method: 'POST', body: JSON.stringify(body) });

export const getAiStatus = () => request<{ aiConfigured: boolean; model: string | null; inventorySource: string; screens: number; contentRulePack: string }>('/api/ai/status');
export const planFromBrief = (brief: string, budgetAed?: number) => post<BriefPlanResponse>('/api/ai/brief-plan', { brief, budgetAed });
export const draftCreativeVariants = (input: { product: string; offer?: string; tone?: string; audience?: string; languages: Array<'en' | 'ar'>; count?: number }) => post<{ variants: CreativeVariant[]; ai: AiTrace; note: string }>('/api/ai/creative/variants', input);
export const checkLegibility = (input: { headline: string; supportingText?: string; headlineSizePercent: number; textColour: string; backgroundColour: string; screenIds?: string[] }) => post<{ results: LegibilityResult[]; message: string | null; ai: AiTrace }>('/api/ai/creative/legibility', input);
export const checkContent = (input: { headline: string; body?: string; imageDescription?: string; advertiserCategory?: string; advertiser?: string; flightStart?: string; flightEnd?: string; screenCount?: number; image?: ImagePayload }) => post<ContentCheckResponse>('/api/ai/content-check', input);
/** Reads a chosen image file, scales it so its longer side is at most 1600 px, and returns it as JPEG base64. */
export async function fileToImagePayload(file: File, maxSide = 1600): Promise<ImagePayload> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot prepare the image');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { mediaType: 'image/jpeg', data: dataUrl.slice(dataUrl.indexOf(',') + 1) };
}

/** Zero keeps its currency, "AED 0", in the same whole units as every other amount (market-client aed). */
export const aed = (value: number) => (Math.round(value || 0) === 0 ? 'AED 0' : `AED ${Math.round(value).toLocaleString('en-AE')}`);
export const compact = (value: number) => new Intl.NumberFormat('en-AE', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
