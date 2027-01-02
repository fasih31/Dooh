import { apiUrl } from '@/lib/api-url';
import { getStoredSessionToken, type SessionIdentity } from '@/lib/workspace-context';
import { needsHumanCheck, takeHumanCheck, type HumanCheckPurpose } from '@/lib/human-check';

export type AccountType = 'advertiser' | 'agency' | 'publisher';
export type Issued = { token: string; session: SessionIdentity };
/** Staff and anyone who must use a one-time code get this instead of a session after a reset or an invitation. */
export type CodeStep = { code: 'CODE_REQUIRED'; challenge: string; method?: 'app' | 'email' };
export type AccountFailure = Error & { code?: string; status?: number };

async function call<T>(path: string, body: unknown, withSession = false, humanCheck?: HumanCheckPurpose): Promise<T> {
  if (!humanCheck) return send<T>(path, body, withSession);
  const first = { ...(body as object), humanCheck: await takeHumanCheck(humanCheck) };
  try {
    return await send<T>(path, first, withSession);
  } catch (error) {
    // A check started long ago may have run out; solve a new one once.
    if (!needsHumanCheck((error as AccountFailure).code)) throw error;
    return send<T>(path, { ...(body as object), humanCheck: await takeHumanCheck(humanCheck) }, withSession);
  }
}

async function send<T>(path: string, body: unknown, withSession = false): Promise<T> {
  let response: Response;
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    const token = withSession ? getStoredSessionToken() : null;
    if (token) headers.authorization = `Bearer ${token}`;
    response = await fetch(apiUrl(path), { method: 'POST', headers, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Couldn't reach ORKIVA. Check your connection and try again."), { code: 'NETWORK' });
  }
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const message = typeof data.error === 'string' ? data.error
      : response.status === 429 ? 'Too many tries. Wait a few minutes and try again.'
      : response.status >= 500 ? 'Something went wrong on our side. Try again in a minute.'
      : 'That could not be completed.';
    throw Object.assign(new Error(message), { code: typeof data.code === 'string' ? data.code : undefined, status: response.status });
  }
  return data as T;
}

/** What sign-in offers here, and whether ORKIVA can send email now. */
export async function authOptions(): Promise<{ email?: { configured?: boolean } }> {
  const response = await fetch(apiUrl('/api/auth/options'));
  if (!response.ok) throw new Error('That could not be completed.');
  return await response.json() as { email?: { configured?: boolean } };
}

export const signUp = (input: { name: string; email: string; company: string; accountType: AccountType; password: string; acceptTerms: boolean; marketingEmails: boolean }) =>
  call<{ ok: true; message: string }>('/api/auth/signup', input, false, 'signup');
export const resendConfirmation = (email: string) => call<{ ok: true; message: string }>('/api/auth/signup/resend', { email }, false, 'resend');
export const confirmSignUp = (token: string, password: string) => call<Issued>('/api/auth/signup/confirm', { token, password });
export const forgotPassword = (email: string) => call<{ ok: true; message: string }>('/api/auth/password/forgot', { email }, false, 'forgot');
export const resetPassword = (token: string, password: string) => call<Issued | CodeStep>('/api/auth/password/reset', { token, password });
export const acceptInvite = (token: string, password: string, acceptTerms: boolean) => call<Issued | CodeStep>('/api/auth/invitations/accept', { token, password, acceptTerms });
export const invitePerson = (input: { email: string; name: string; kind: 'regulator' | 'team' | 'colleague'; organizationName?: string; /** An office already here. */ organizationId?: string; countries?: string[] }) =>
  call<{ email: string; kind: string; /** False when email isn't set up: link is then the one-time link to pass on. */ emailSent?: boolean; link?: string }>('/api/auth/invitations', input, true);

/** Where to land after an account is created: owners add screens, brands pick screens. */
export type TeamMember = { id: string; name: string; email: string; role: 'Owner' | 'Member'; status: 'active' | 'invited' };
export async function listTeam(): Promise<TeamMember[]> {
  const token = getStoredSessionToken();
  const response = await fetch(apiUrl('/api/auth/team'), { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const data = await response.json().catch(() => ({})) as { members?: TeamMember[]; error?: string };
  if (!response.ok) throw new Error(data.error ?? 'Your team could not be loaded.');
  return data.members ?? [];
}

/** The owner takes a colleague out of the company: signed out at once. */
export const removeTeamMember = (id: string) => call<{ removed: { id: string; name: string } }>('/api/auth/team/remove', { id }, true);

export function landingFor(session: SessionIdentity): string {
  if (session.portal === 'publisher') return '/listings';
  if (session.portal === 'advertiser' || session.portal === 'agency') {
    // A screen picked on the public site before signing up goes straight into booking.
    let picked = '';
    // Words typed into the planner on the public site wait on the home page's planner box, so they aren't lost.
    let asked = '';
    try { picked = window.localStorage.getItem('orkiva.screen') ?? ''; asked = window.localStorage.getItem('orkiva.ask') ?? ''; } catch { /* storage blocked */ }
    return picked ? '/send-ad' : asked.trim() ? session.homePath : '/market-map';
  }
  return session.homePath;
}

/** Reads the one-time token from the link's #token= and removes it from the address bar. */
export function takeTokenFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
  if (token) window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
  return token;
}

// ------------------------------------------------------------------ privacy and security

export type PrivacySettings = {
  signinCode: boolean; signinCodeChosen: boolean; signinCodeRequiredByRole: boolean;
  termsVersion: string | null; termsAcceptedAt: string | null; deletionRequestedAt: string | null; currentTermsVersion: string;
  /** The day a deletion request runs by itself (ORKIVA can run it sooner). */
  deletionDueAt?: string | null;
  marketingEmails: boolean; marketingEmailsAt: string | null;
  /** False for an account that signs in only with Microsoft or UAE PASS. */
  hasPassword?: boolean;
  /** Sign-in with an authenticator app. available is false where the server can't turn it on yet. */
  authenticatorApp?: { enabled: boolean; enabledAt: string | null; recoveryCodesLeft: number; available: boolean };
};
async function read<T>(path: string): Promise<T> {
  const token = getStoredSessionToken();
  const response = await fetch(apiUrl(path), { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? 'This could not be loaded.');
  return data;
}
export const getPrivacy = () => read<{ settings: PrivacySettings | null; /** One of the demo's sample people, who has no password. */ sample?: boolean; sessionMinutes: { idle: number; longest: number } }>('/api/auth/privacy');
export const setSignInCodes = (enabled: boolean, password: string) =>
  call<{ settings: PrivacySettings }>('/api/auth/privacy/signin-code', { enabled, password }, true);
export const acceptCurrentTerms = () => call<{ settings: PrivacySettings }>('/api/auth/privacy/accept-terms', {}, true);
export const setMarketingEmails = (enabled: boolean) => call<{ settings: PrivacySettings }>('/api/auth/privacy/marketing', { enabled }, true);
export const signOutOtherDevices = () => call<{ signedOut: number }>('/api/auth/sessions/sign-out-others', {}, true);
export const requestDeletion = (password: string) => call<{ requestedAt: string; dueAt: string }>('/api/auth/privacy/delete', { password }, true);
export const changePassword = (currentPassword: string, newPassword: string) => call<{ changed: boolean; signedOut: number }>('/api/auth/privacy/password', { currentPassword, newPassword }, true);

/** Authenticator app: start setup (password again), confirm with a code, turn off, or make new recovery codes. */
export const startAuthenticatorSetup = (password: string) => call<{ key: string; uri: string }>('/api/auth/privacy/totp/setup', { password }, true);
export const confirmAuthenticatorSetup = (code: string) =>
  call<{ recoveryCodes: string[]; settings: PrivacySettings }>('/api/auth/privacy/totp/confirm', { code }, true);
export const turnOffAuthenticator = (input: { password: string; code?: string; recoveryCode?: string }) =>
  call<{ settings: PrivacySettings }>('/api/auth/privacy/totp/disable', input, true);
export const renewRecoveryCodes = (input: { password: string; code: string }) =>
  call<{ recoveryCodes: string[]; settings: PrivacySettings }>('/api/auth/privacy/totp/recovery-codes', input, true);

// ------------------------------------------------------------------ accounts (ORKIVA Super Admin)

export type AccountStatus = 'active' | 'invited' | 'suspended';
export type AccountRow = {
  id: string; name: string; email: string; status: AccountStatus; emailVerified: boolean; authenticatorApp: boolean;
  organizations: Array<{ id: string; name: string; portal: string; role: string; suspended?: boolean }>;
  /** The person's whole company is suspended, so nobody in it can sign in. Missing on an older server. */
  organizationSuspended?: boolean;
};
/** Every account, 50 a page, for a Super Admin. Search by name, email or company. */
export const listAccounts = (query: { q?: string; status?: AccountStatus | ''; page?: number }) => {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.status) params.set('status', query.status);
  if (query.page && query.page > 1) params.set('page', String(query.page));
  const search = params.toString();
  return read<{ accounts: AccountRow[]; total: number; page: number; pages: number }>(`/api/admin/accounts${search ? `?${search}` : ''}`);
};
/** Suspends an account (it is signed out everywhere at once) or lifts the suspension. Super Admin only. */
export const setAccountSuspended = (accountId: string, suspended: boolean) =>
  call<{ account: { id: string; email: string; status: AccountStatus } }>(suspended ? '/api/admin/accounts/suspend' : '/api/admin/accounts/reactivate', { accountId }, true);
/**
 * Suspends a whole company (everyone in it is signed out at once) or lifts it. Super Admin only.
 * Answers false where the server doesn't have this yet, so the page can leave the action out.
 */
export const setOrganizationSuspended = (organizationId: string, suspended: boolean, reason: string) =>
  call<unknown>('/api/admin/organizations/suspend', { organizationId, suspended, reason }, true)
    .then(() => true, (error: AccountFailure) => { if (error.status === 404 && (!error.code || error.code === 'NOT_FOUND')) return false; throw error; });
/** Deletion requests, for a Super Admin: account numbers and dates only. */
export type DeletionRequestRow = { accountId: string; requestedAt: string; dueAt: string; approvedAt: string | null; completedAt: string | null; status: 'waiting' | 'approved' | 'completed' };
export const listDeletionRequests = () => read<{ requests: DeletionRequestRow[] }>('/api/admin/deletion-requests');
/** Approves a deletion request and carries it out at once. Super Admin only. */
export const runDeletionRequest = (accountId: string) =>
  call<{ request: { accountId: string; status: 'completed'; completedAt: string } }>('/api/admin/deletion-requests/run', { accountId }, true);
/** Saves everything ORKIVA keeps about this account as a JSON file on this device. */
export async function downloadMyData(): Promise<void> {
  const data = await read<unknown>('/api/auth/my-data');
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: 'orkiva-my-data.json' });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export type SecurityEvent = { id: number; at: string; event: string; actorId: string | null; organizationId: string | null; source: string | null; detail: Record<string, string | number | boolean> };
export const getSecurityEvents = () => read<{ events: SecurityEvent[] }>('/api/security/events?limit=50');

/** Email settings, for the ORKIVA team: what the server has set and what waits in the outbox. Never the user name or password. */
export type EmailStatus = {
  configured: boolean;
  queued: number;
  sent: number;
  failed: number;
  testAddresses: number;
  host: string | null;
  port: number;
  from: string | null;
  lastError: string | null;
  lastSentAt: string | null;
};
export type EmailTestAnswer = { ok: true; message: string } | { ok: false; error: string; hint: string };

export async function emailStatus(): Promise<EmailStatus> {
  let response: Response;
  try {
    const token = getStoredSessionToken();
    response = await fetch(apiUrl('/api/admin/email'), { headers: token ? { authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new Error("Couldn't reach ORKIVA. Check your connection and try again.");
  }
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong on our side. Try again in a minute.');
  return data as unknown as EmailStatus;
}
/** Sends a test email to the signed-in person's own address. The server takes no other address. */
export const sendTestEmail = () => call<EmailTestAnswer>('/api/admin/email/test', {}, true);
