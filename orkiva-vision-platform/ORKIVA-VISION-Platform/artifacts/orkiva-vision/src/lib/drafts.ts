/**
 * Work in progress kept in this browser, so a reload, a trip to another page or a new sign-in
 * doesn't lose what someone already picked and typed. Each draft belongs to one person (their
 * account id is in the key), lasts a week, and every draft is removed when they sign out.
 * Files are never kept, only choices and short text.
 */
const PREFIX = 'orkiva.draft.';
const WEEK = 7 * 86_400_000;

type Saved<T> = { savedAt: number; value: T };

const keyOf = (kind: string, owner: string) => `${PREFIX}${kind}.${owner}`;

export function loadDraft<T>(kind: string, owner: string | undefined): { value: T; savedAt: number } | null {
  if (!owner) return null;
  try {
    const raw = window.localStorage.getItem(keyOf(kind, owner));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved<T>;
    if (!saved || typeof saved.savedAt !== 'number' || Date.now() - saved.savedAt > WEEK) { window.localStorage.removeItem(keyOf(kind, owner)); return null; }
    return { value: saved.value, savedAt: saved.savedAt };
  } catch { return null; }
}

export function saveDraft<T>(kind: string, owner: string | undefined, value: T) {
  if (!owner) return;
  try { window.localStorage.setItem(keyOf(kind, owner), JSON.stringify({ savedAt: Date.now(), value } satisfies Saved<T>)); } catch { /* private mode or full */ }
}

export function clearDraft(kind: string, owner: string | undefined) {
  if (!owner) return;
  try { window.localStorage.removeItem(keyOf(kind, owner)); } catch { /* private mode */ }
}

/** On sign-out: no draft stays behind on a shared computer. */
export function clearAllDrafts() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) { const key = window.localStorage.key(i); if (key?.startsWith(PREFIX)) keys.push(key); }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch { /* private mode */ }
}
