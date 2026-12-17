import { apiUrl } from '@/lib/api-url';
import { solve } from '@/lib/human-check-solver';

/**
 * ORKIVA's own human check for public forms (sign-up, password reset, contact,
 * support). The browser fetches a challenge from the ORKIVA API and solves it in
 * the background, usually in well under a second. No outside service is used.
 */
export type HumanCheckPurpose = 'signup' | 'resend' | 'forgot' | 'contact' | 'login' | 'support';
export type HumanCheckProof = { token: string; nonce: string };

const pending = new Map<HumanCheckPurpose, Promise<HumanCheckProof>>();

function runSolver(salt: string, bits: number): Promise<string> {
  if (typeof Worker === 'undefined') {
    const nonce = solve(salt, bits);
    return nonce ? Promise.resolve(nonce) : Promise.reject(new Error('The security check could not finish.'));
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./human-check.worker.ts', import.meta.url), { type: 'module' });
    const stop = window.setTimeout(() => { worker.terminate(); reject(new Error('The security check took too long. Try again.')); }, 60_000);
    worker.onmessage = (event: MessageEvent<{ nonce: string | null }>) => {
      window.clearTimeout(stop);
      worker.terminate();
      if (event.data.nonce) resolve(event.data.nonce);
      else reject(new Error('The security check could not finish. Reload the page and try again.'));
    };
    worker.onerror = () => {
      window.clearTimeout(stop);
      worker.terminate();
      // Some browsers block workers; solve on the page instead.
      const nonce = solve(salt, bits);
      if (nonce) resolve(nonce); else reject(new Error('The security check could not finish.'));
    };
    worker.postMessage({ salt, bits });
  });
}

async function fresh(purpose: HumanCheckPurpose): Promise<HumanCheckProof> {
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/public/human-check?purpose=${purpose}`));
  } catch {
    throw new Error("Couldn't reach ORKIVA. Check your connection and try again.");
  }
  if (!response.ok) throw new Error('The security check is not available right now. Try again in a minute.');
  const challenge = await response.json() as { token: string; salt: string; bits: number; expiresAt: string };
  const nonce = await runSolver(challenge.salt, challenge.bits);
  return { token: challenge.token, nonce };
}

/** Starts solving early, for example when a form opens, so the answer is ready when it is sent. */
export function primeHumanCheck(purpose: HumanCheckPurpose): void {
  if (pending.has(purpose)) return;
  const work = fresh(purpose);
  work.catch(() => pending.delete(purpose));
  pending.set(purpose, work);
}

/** A solved check for one request. Each one works once, so the next is started straight away. */
export async function takeHumanCheck(purpose: HumanCheckPurpose): Promise<HumanCheckProof> {
  primeHumanCheck(purpose);
  const work = pending.get(purpose)!;
  pending.delete(purpose);
  try {
    return await work;
  } catch {
    return fresh(purpose);
  }
}

/** True for the API's answer that asks for a (new) human check. */
export function needsHumanCheck(code: unknown): boolean {
  return code === 'HUMAN_CHECK_REQUIRED' || code === 'HUMAN_CHECK_EXPIRED' || code === 'HUMAN_CHECK_FAILED';
}
