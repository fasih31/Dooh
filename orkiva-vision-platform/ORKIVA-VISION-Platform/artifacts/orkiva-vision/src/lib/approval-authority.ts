import { useEffect, useState } from 'react';
import { apiUrl } from './api-url';
import { getWorkspaceRequestHeaders, useWorkspace } from './workspace-context';
import { spaceOf } from './market-client';

/**
 * Who reviews ads, permits and emergency messages: the government's reviewers,
 * or ORKIVA Verification while ORKIVA has switched government review off.
 * Read once from the public endpoint and shared by every page that names the reviewer.
 */

export type ApprovalMode = 'government' | 'orkiva';
export type ApprovalAuthority = { mode: ApprovalMode; reviewerName: string; governmentReview: boolean };
export type ApprovalAuthorityAdmin = ApprovalAuthority & { canChange: boolean; updatedBy?: { name: string; at: string } | null };

const GOVERNMENT: ApprovalAuthority = { mode: 'government', reviewerName: 'Government reviewer', governmentReview: true };

let current: ApprovalAuthority = GOVERNMENT;
let loading: Promise<ApprovalAuthority> | null = null;
const listeners = new Set<(value: ApprovalAuthority) => void>();

function publish(value: ApprovalAuthority) {
  current = value;
  for (const listener of listeners) listener(value);
}

const readMode = (value: unknown): ApprovalMode => (value === 'orkiva' ? 'orkiva' : 'government');

/** The last mode read, for code that can't wait (menus). Government until read. */
export function currentApprovalMode(): ApprovalMode {
  return current.mode;
}

/**
 * A sentence written for the government reviewer, in the words that are true now: while ORKIVA reviews,
 * it names ORKIVA Verification. Both versions have their Arabic, so call it inside t().
 */
export function reviewerWords(text: string, mode: ApprovalMode = current.mode): string {
  return mode === 'orkiva' ? text.replace(/[Tt]he government reviewer/g, 'ORKIVA Verification') : text;
}

/** Reads the mode once per page load; call again with fresh to read it after a change. */
export function loadApprovalAuthority(fresh = false): Promise<ApprovalAuthority> {
  if (loading && !fresh) return loading;
  loading = fetch(apiUrl('/api/public/approval-authority'), { headers: { accept: 'application/json' } })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: Partial<ApprovalAuthority> | null) => {
      const mode = readMode(body?.mode);
      const value: ApprovalAuthority = { mode, reviewerName: mode === 'orkiva' ? 'ORKIVA Verification' : 'Government reviewer', governmentReview: mode === 'government' };
      publish(value);
      return value;
    })
    .catch(() => { loading = null; return current; });
  return loading;
}

/** The current mode, updated when it loads or a Super Admin changes it. */
export function useApprovalAuthority(): ApprovalAuthority {
  const [value, setValue] = useState<ApprovalAuthority>(current);
  useEffect(() => {
    listeners.add(setValue);
    void loadApprovalAuthority();
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}

/**
 * Whether the signed-in person may approve, refuse, check permits and send emergency messages here.
 * Mirrors the server (which decides): the government reviewer with government review on; ORKIVA's
 * administrators and compliance staff with ORKIVA Verification on. Anyone else sees a read-only page.
 */
export function useReviewRights(): { mode: ApprovalMode; canAct: boolean; team: boolean } {
  const { mode } = useApprovalAuthority();
  const { session } = useWorkspace();
  const space = session ? spaceOf(session) : 'brands';
  const team = space === 'team';
  const canAct = mode === 'orkiva' ? team && (session?.portal === 'admin' || session?.portal === 'compliance') : space === 'government';
  return { mode, canAct, team };
}

/** The reviewer's name, in English (pass it through t() to show it). */
export function reviewerLabel(mode: ApprovalMode): string {
  return mode === 'orkiva' ? 'ORKIVA Verification' : 'Government reviewer';
}

async function call<T>(method: 'GET' | 'PUT', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl('/api/market/approval-authority'), {
      method,
      headers: { 'content-type': 'application/json', ...getWorkspaceRequestHeaders() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error("Couldn't reach ORKIVA. Check your connection and try again.");
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof json?.error === 'string' ? json.error : `The request failed (HTTP ${response.status}).`);
  return json as T;
}

/** For the ORKIVA team: the mode, whether this person may change it, and who changed it last. */
export const getApprovalAuthority = () => call<ApprovalAuthorityAdmin>('GET');

/** Super Admin only. Everyone's pages follow the new mode. */
export async function changeApprovalAuthority(mode: ApprovalMode): Promise<ApprovalAuthorityAdmin> {
  const next = await call<ApprovalAuthorityAdmin>('PUT', { mode });
  publish({ mode: next.mode, reviewerName: reviewerLabel(next.mode), governmentReview: next.mode === 'government' });
  return next;
}
