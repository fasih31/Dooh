import { apiUrl } from './api-url';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { HumanCheckProof } from '@/lib/human-check';
import { clearAllDrafts } from '@/lib/drafts';
import { queryClient } from '@/lib/session-cache';
import { keepDevicePreferences } from '@/lib/device-preferences';
import { carrySiteLanguageIntoApp } from '@/lib/site-lang';

export const WORKSPACE_ROLES = [
  'Organization Owner',
  'Advertiser — Individual / SMB',
  'Advertiser — Brand',
  'Advertiser — Enterprise',
  'Agency User',
  'Agency Manager',
  'Agency Administrator',
  'Client Approver',
  'Publisher / Media Owner',
  'Publisher Operations User',
  'Publisher Finance User',
  'Publisher Administrator',
  'Venue Owner / Partner',
  'Creative / Designer',
  'Campaign Manager',
  'Finance / Billing User',
  'Compliance Reviewer',
  'Operations / NOC User',
  'Support Agent',
  'Internal ORKIVA Admin',
  'ORKIVA Finance Admin',
  'ORKIVA Compliance Admin',
  'ORKIVA AI Administrator',
  'ORKIVA Platform Administrator',
  'Super Admin',
  'API / Integration User',
  'Edge Device / Service Account',
] as const;

export type WorkspaceRole = typeof WORKSPACE_ROLES[number] | 'Campaign Manager' | 'Publisher Operations' | 'Publisher Finance' | 'Operations / NOC' | 'AI Administrator' | 'ORKIVA Admin' | 'Organization Owner';
export type PortalId = 'advertiser' | 'agency' | 'publisher' | 'creative' | 'approver' | 'finance' | 'operations' | 'compliance' | 'ai-admin' | 'workspace-admin' | 'admin';

export type PerspectiveAssignment = {
  id: string;
  label: string;
  role: WorkspaceRole;
  portal: PortalId;
  homePath: string;
  profile: 'Owner' | 'Administrator' | 'Operator' | 'Specialist' | 'Reviewer' | 'Viewer';
  organizationId: string;
  organizationName: string;
};

export type SessionIdentity = {
  sub: string;
  email: string;
  name: string;
  initials: string;
  role: WorkspaceRole;
  portal: PortalId;
  organizationId: string;
  organizationName: string;
  homePath: string;
  activePerspectiveId: string;
  profile: PerspectiveAssignment['profile'];
  perspectives: PerspectiveAssignment[];
  sessionId: string;
  authTime: number;
  issuedAt: number;
  exp: number;
};

const TOKEN_KEY = 'orkiva-session-token';

export function getStoredSessionToken(): string | null {
  return typeof window === 'undefined' ? null : window.sessionStorage.getItem(TOKEN_KEY);
}

function storeSessionToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.sessionStorage.setItem(TOKEN_KEY, token);
  else window.sessionStorage.removeItem(TOKEN_KEY);
}

type WorkspaceContextValue = {
  /** 'unreachable': there is a saved session, but the server never answered. The person stays signed in and can try again. */
  status: 'loading' | 'anonymous' | 'authenticated' | 'unreachable';
  session: SessionIdentity | null;
  role: WorkspaceRole;
  portal: PortalId | null;
  identity: { name: string; initials: string; organization: string; email: string };
  organizationId: string;
  login: (email: string, password: string) => Promise<SessionIdentity>;
  /** Second step for ORKIVA staff and reviewers: the 6-digit code from their email. */
  /** The second step of a sign-in: an emailed or authenticator app code, or (kind 'recovery') a recovery code. */
  loginWithCode: (challenge: string, code: string, kind?: 'code' | 'recovery') => Promise<SessionIdentity>;
  register: (input: { name: string; email: string; company: string; accountType: 'advertiser' | 'agency' | 'publisher' }) => Promise<SessionIdentity>;
  /** Ends the session. True when the page is already on its way to UAE PASS to sign out there too. */
  logout: () => Promise<boolean>;
  /**
   * Leaves a session that is about to end, or has ended, and goes to sign-in and back to this page. Unlike signing
   * out, it keeps the drafts in this browser: each belongs to one account, so only the same person gets them back.
   */
  signInAgain: () => void;
  /** Start using a session the server just issued, for example after confirming an email. */
  adoptSession: (data: { token: string; session: SessionIdentity }) => SessionIdentity;
  switchPerspective: (perspectiveId: string) => Promise<SessionIdentity>;
  refreshSession: () => Promise<void>;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function effectiveWorkspaceRole(role?: WorkspaceRole): WorkspaceRole {
  if (!role) return 'Campaign Manager';
  if (role.startsWith('Advertiser —') || role === 'Agency User' || role === 'Agency Manager' || role === 'Agency Administrator') return 'Campaign Manager';
  if (role === 'Publisher Operations User' || role === 'Publisher Administrator' || role === 'Publisher / Media Owner' || role === 'Venue Owner / Partner') return 'Publisher Operations';
  if (role === 'Publisher Finance User' || role === 'Finance / Billing User' || role === 'ORKIVA Finance Admin') return 'Publisher Finance';
  if (role === 'Operations / NOC User' || role === 'Support Agent') return 'Operations / NOC';
  if (role === 'ORKIVA AI Administrator') return 'AI Administrator';
  if (role === 'ORKIVA Compliance Admin') return 'Compliance Reviewer';
  if (role === 'ORKIVA Platform Administrator' || role === 'Internal ORKIVA Admin' || role === 'Super Admin') return 'ORKIVA Admin';
  return role;
}

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const error = new Error(typeof data.error === 'string' ? data.error : 'The request could not be completed') as Error & { code?: string; status?: number };
    error.code = typeof data.code === 'string' ? data.code : undefined;
    error.status = response.status;
    throw error;
  }
  return data;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionIdentity | null>(null);
  const [status, setStatus] = useState<WorkspaceContextValue['status']>(() => (getStoredSessionToken() ? 'loading' : 'anonymous'));

  const refreshSession = useCallback(async () => {
    const token = getStoredSessionToken();
    if (!token) {
      queryClient.clear();
      setSession(null);
      setStatus('anonymous');
      return;
    }
    // Only a refused session signs the person out. A busy or briefly unreachable API
    // (too many requests, a server error, no network) is tried again a few times first.
    for (let attempt = 0; ; attempt += 1) {
      try {
        const data = await readJson(await fetch(apiUrl('/api/auth/session'), { headers: { authorization: `Bearer ${token}` } }));
        queryClient.clear();
        setSession(data.session as SessionIdentity);
        setStatus('authenticated');
        return;
      } catch (error) {
        const status = (error as { status?: number }).status;
        const refused = status === 401 || status === 403;
        // No answer at all was already tried for over a minute (lib/wake-retry), so only a busy server is asked again here.
        if (!refused && status !== undefined && attempt < 3) {
          await new Promise((resolve) => window.setTimeout(resolve, 1500 * (attempt + 1)));
          continue;
        }
        if (!refused) { setStatus('unreachable'); return; }
        storeSessionToken(null);
        queryClient.clear();
        setSession(null);
        setStatus('anonymous');
        return;
      }
    }
  }, []);

  useEffect(() => { void refreshSession(); }, [refreshSession]);

  const login = useCallback(async (email: string, password: string) => {
    const attempt = (humanCheck?: HumanCheckProof) => fetch(apiUrl('/api/auth/login'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, ...(humanCheck ? { humanCheck } : {}) }),
    });
    // A sleeping server is woken by a harmless request first, which is safe to repeat; a sign-in is sent only once.
    await fetch(apiUrl('/api/healthz'), { cache: 'no-store' }).catch(() => undefined);
    let response: Response;
    try { response = await attempt(); } catch { throw new Error("We couldn't reach ORKIVA. Check your connection and try again."); }
    // After a few wrong passwords the API also asks for the human check.
    if (response.status === 428) response = await attempt(await (await import('@/lib/human-check')).takeHumanCheck('login'));
    const data = await readJson(response);
    if (data.code === 'CODE_REQUIRED') {
      const error = new Error(typeof data.message === 'string' ? data.message : 'We emailed you a sign-in code') as Error & { code?: string; challenge?: string; method?: 'app' | 'email' };
      error.code = 'CODE_REQUIRED';
      error.challenge = String(data.challenge ?? '');
      error.method = data.method === 'app' ? 'app' : 'email';
      throw error;
    }
    await carrySiteLanguageIntoApp();
    const nextSession = data.session as SessionIdentity;
    storeSessionToken(String(data.token));
    queryClient.clear();
    setSession(nextSession);
    setStatus('authenticated');
    return nextSession;
  }, []);

  const loginWithCode = useCallback(async (challenge: string, code: string, kind: 'code' | 'recovery' = 'code') => {
    const data = await readJson(await fetch(apiUrl('/api/auth/login/code'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(kind === 'recovery' ? { challenge, recoveryCode: code } : { challenge, code }),
    }));
    await carrySiteLanguageIntoApp();
    const nextSession = data.session as SessionIdentity;
    storeSessionToken(String(data.token));
    queryClient.clear();
    setSession(nextSession);
    setStatus('authenticated');
    return nextSession;
  }, []);

  const register = useCallback(async (input: { name: string; email: string; company: string; accountType: 'advertiser' | 'agency' | 'publisher' }) => {
    const data = await readJson(await fetch(apiUrl('/api/auth/register'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    }));
    await carrySiteLanguageIntoApp();
    const nextSession = data.session as SessionIdentity;
    storeSessionToken(String(data.token));
    queryClient.clear();
    setSession(nextSession);
    setStatus('authenticated');
    return nextSession;
  }, []);

  const adoptSession = useCallback((data: { token: string; session: SessionIdentity }) => {
    storeSessionToken(String(data.token));
    queryClient.clear();
    setSession(data.session);
    setStatus('authenticated');
    return data.session;
  }, []);

  const logout = useCallback(async () => {
    const token = getStoredSessionToken();
    storeSessionToken(null);
    clearAllDrafts();
    queryClient.clear();
    setSession(null);
    setStatus('anonymous');
    const viaUaePass = typeof window !== 'undefined' && window.sessionStorage.getItem('orkiva-signed-in-via') === 'uaepass';
    if (viaUaePass) window.sessionStorage.removeItem('orkiva-signed-in-via');
    // The server has the browser clear everything stored for ORKIVA. The language, colours and motion picked on
    // this device say nothing about the account, so they are put back: an Arabic reader stays in Arabic.
    const restorePreferences = keepDevicePreferences();
    if (token) await fetch(apiUrl('/api/auth/logout'), { method: 'POST', headers: { authorization: `Bearer ${token}` } }).catch(() => undefined);
    restorePreferences();
    // UAE PASS asks every service to end its session too when a person signs out.
    if (viaUaePass) window.location.assign(apiUrl('/api/auth/uaepass/logout'));
    return viaUaePass;
  }, []);

  const signInAgain = useCallback(() => {
    storeSessionToken(null);
    queryClient.clear();
    setSession(null);
    setStatus('anonymous');
  }, []);

  const switchPerspective = useCallback(async (perspectiveId: string) => {
    const token = getStoredSessionToken();
    if (!token) throw new Error('Your session is no longer available');
    const data = await readJson(await fetch(apiUrl('/api/auth/perspective'), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ perspectiveId }),
    }));
    const nextSession = data.session as SessionIdentity;
    storeSessionToken(String(data.token));
    queryClient.clear();
    setSession(nextSession);
    setStatus('authenticated');
    return nextSession;
  }, []);

  const value = useMemo<WorkspaceContextValue>(() => ({
    status,
    session,
    role: effectiveWorkspaceRole(session?.role),
    portal: session?.portal ?? null,
    identity: {
      name: session?.name ?? 'Guest',
      initials: session?.initials ?? 'GU',
      organization: session?.organizationName ?? 'Public',
      email: session?.email ?? '',
    },
    organizationId: session?.organizationId ?? '',
    login,
    register,
    logout,
    signInAgain,
    adoptSession,
    loginWithCode,
    switchPerspective,
    refreshSession,
  }), [status, session, login, loginWithCode, register, logout, signInAgain, adoptSession, switchPerspective, refreshSession]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return value;
}

export function getWorkspaceRequestHeaders(): Record<string, string> {
  const token = getStoredSessionToken();
  return token ? { authorization: `Bearer ${token}` } : {};
}
