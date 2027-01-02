import { getWorkspaceRequestHeaders } from './workspace-context';
import { rememberPlacesIn } from './place-names';
import { apiUrl } from './api-url';

/** Client for screen governance: the regulator console and the screen player. */

export type ScreenView = {
  nameAr?: string | null; areaAr?: string | null; venueAr?: string | null;
  id: string; name: string; area: string; venue: string; ownerOrganizationId: string; ownerOrganizationName: string;
  permitRef: string | null; permitExpiresOn: string | null; registeredAt: string; registeredBy: string; lastSeenAt: string | null;
  lastReport: { playingTid: string | null; playerVersion: string | null; canVerify: boolean | null } | null;
  online: boolean; liveConnection: boolean; permitStatus: 'valid' | 'expired' | 'missing' | 'unchecked' | 'refused'; activeApprovals: number;
  permitReview?: 'pending' | 'accepted' | 'refused'; permitReviewNote?: string | null;
  country?: CountryCode; permitFile?: PermitFileInfo | null;
};
/** AE, SA, QA, or a country onboarded later under Admin settings, Countries. */
export type CountryCode = string;
export type PermitFileInfo = { name: string; mime: string; size: number; uploadedAt: string };
/** A permit document picked in a form, read as a data URL so it travels with the request. */
export type PermitUpload = { name: string; dataUrl: string };
export type PermitCheck = { id: string; ok: boolean | null; title: string; detail: string };
export type PermitToCheck = {
  nameAr?: string | null; areaAr?: string | null; venueAr?: string | null;
  id: string; name: string; area: string; venue: string; ownerOrganizationName: string; country: CountryCode; countryName: string;
  permitRef: string | null; permitExpiresOn: string | null; registeredAt: string; file: PermitFileInfo | null; checks: PermitCheck[]; flagged: number;
  /** A renewal of a permit that was accepted before; the screen stays bookable up to acceptedUntil. */
  renewal?: boolean; acceptedUntil?: string | null;
};
export type ApprovalClaims = {
  tid: string; kid: string; creativeId: string; creativeSha256: string; title: string; screens: string[]; validFrom: string; validTo: string;
  dailyHours?: { start: string; end: string }; permitRef?: string; campaignId?: string; issuedBy: { name: string; organization: string }; issuedAt: string;
  moment?: { action: 'show' | 'pause' | 'boost'; conditions: { signal: string; op: string; value: number | string | boolean }[]; description: string };
  liveLine?: { template: string; position: 'top' | 'bottom' };
  utcOffsetMinutes?: number;
  /** The same ad resized for screens of another shape; each screen plays only its own file. */
  versions?: { creativeId: string; sha256: string; screens: string[] }[];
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
  rememberPlacesIn(body);
  return body as T;
}
const post = <T>(url: string, body: unknown) => request<T>(url, { method: 'POST', body: JSON.stringify(body) });

export const getOverview = () => request<Overview>('/api/governance/overview');
/** The reviewer's four counts for today, for its own countries. orkivaCountries: the office's countries ORKIVA Verification reviews. */
export type ReviewerToday = { countries: string[]; orkivaCountries: string[]; adsWaiting: number; permitsWaiting: number; screensWithAlerts: number; playsWithoutApproval: number; since: string };
export const getToday = () => request<ReviewerToday>('/api/governance/today');
/** One line of the audit record, as the server lets this person read it. */
export type ActivityEntry = { id: string; at: string; action: string; who: string; about: string | null };
export const getActivity = () => request<{ scope: 'team' | 'country' | 'company'; actions: ActivityEntry[] }>('/api/governance/actions');
export const getLedger = (screenId?: string) => request<{ entries: LedgerEntry[] }>(`/api/governance/ledger${screenId ? `?screenId=${encodeURIComponent(screenId)}` : ''}`);
export const verifyLedger = () => post<ChainCheck>('/api/governance/ledger/verify', {});
export const listCreatives = () => request<{ creatives: CreativeSummary[] }>('/api/governance/creatives');
export const registerScreen = (input: { name: string; area: string; venue?: string; nameAr?: string; areaAr?: string; venueAr?: string; country?: CountryCode; permitRef?: string; permitExpiresOn?: string; permitFile?: PermitUpload; ownerOrganizationName?: string }) =>
  post<{ screen: ScreenView; deviceKey: string }>('/api/governance/screens', input);
/** A new player key for one screen. The old key stops working at once; the new one is answered this once. */
export const replacePlayerKey = (screenId: string, password: string) =>
  post<{ screenId: string; deviceKey: string; replacedAt: string }>(`/api/governance/screens/${encodeURIComponent(screenId)}/player-key`, { password });
export const updatePermit = (screenId: string, input: { permitRef: string; permitExpiresOn: string; permitFile?: PermitUpload }) =>
  post<ScreenView>(`/api/governance/screens/${encodeURIComponent(screenId)}/permit`, input);
export const reviewPermit = (screenId: string, decision: 'accept' | 'refuse', note = '') =>
  post<ScreenView>(`/api/governance/screens/${encodeURIComponent(screenId)}/permit-review`, { decision, note });
/** Reads the number and expiry out of a permit PDF on the platform, so the form can fill itself. Nothing is saved. */
export const readPermit = (permitFile: PermitUpload) => post<{ permitRef: string | null; expiresOn: string | null; readable: boolean; note: string }>('/api/governance/permit-read', { permitFile });
export const getPermitsToCheck = () => request<{ permits: PermitToCheck[] }>('/api/governance/permits');
/** The permit document as a local link, fetched with the reviewer's session so it never needs a public address. */
export async function openPermitFile(screenId: string): Promise<{ url: string; mime: string }> {
  const response = await fetch(apiUrl(`/api/governance/screens/${encodeURIComponent(screenId)}/permit-file`), { headers: getWorkspaceRequestHeaders() });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? 'The permit file could not be opened');
  const blob = await response.blob();
  return { url: URL.createObjectURL(blob), mime: blob.type };
}
/** Reads a picked file for upload, refusing anything that isn't a PDF or photo under 8 MB. */
export function readPermitUpload(file: File): Promise<PermitUpload> {
  if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return Promise.reject(new Error('Attach the permit as a PDF or a photo'));
  if (file.size > 8 * 1024 * 1024) return Promise.reject(new Error('The permit file must be under 8 MB'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, dataUrl: String(reader.result) });
    reader.onerror = () => reject(new Error('The file could not be read'));
    reader.readAsDataURL(file);
  });
}
export const uploadCreative = (input: { title: string; dataUrl: string }) => post<CreativeSummary>('/api/governance/creatives', input);
export const issueApproval = (input: { creativeId: string; screens: string[]; validFrom?: string; validTo: string; dailyHours?: { start: string; end: string }; permitRef?: string }) =>
  post<ApprovalView>('/api/governance/approvals', input);
export const pullApproval = (tid: string, reason: string) => post<{ approval: ApprovalView; screensNotifiedNow: number }>(`/api/governance/approvals/${encodeURIComponent(tid)}/pull`, { reason });

// ------------------------------------------------------------------ player (device key, no session)

export type ManifestItem = { tid: string; token: string; title: string; mediaPath: string; sha256: string; qr?: { link: string; rows: string[] } };
export type PublishedKey = { alg: 'Ed25519'; kid: string; x: string; current: boolean; endorsements?: Array<{ by: string; signature: string }> };
export type Manifest = {
  screen: { id: string; name: string; area: string; permitStatus: string }; serverTime: string;
  signingKey: { alg: 'Ed25519'; kid: string; x: string };
  /** Only during a planned change of key: every key approvals may be checked with, each with what vouches for it. */
  signingKeys?: PublishedKey[]; items: ManifestItem[]; pulled: string[];
  /** Approved ads that can't play yet: not paid for, or paused by the brand. Counts only. */
  waiting?: { unpaid: number; paused: number; moment?: number };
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
