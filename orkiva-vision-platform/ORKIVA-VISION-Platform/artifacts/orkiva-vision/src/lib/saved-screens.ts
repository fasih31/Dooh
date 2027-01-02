import { useSyncExternalStore } from 'react';

/** Screens a person marked to come back to. Kept in this browser only, never sent anywhere. */
const KEY = 'orkiva.saved-screens';
const MOST = 200;
let now: string[] | null = null;
const listeners = new Set<() => void>();

function read(): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string' && /^[\w-]{1,80}$/.test(id)).slice(0, MOST) : [];
  } catch { return []; }
}
const current = (): string[] => (now ??= read());
const tell = () => listeners.forEach((listen) => listen());

export function toggleSaved(id: string): void {
  const list = current();
  now = list.includes(id) ? list.filter((other) => other !== id) : [id, ...list].slice(0, MOST);
  try { if (now.length) window.localStorage.setItem(KEY, JSON.stringify(now)); else window.localStorage.removeItem(KEY); } catch { /* private mode: kept until the page closes */ }
  tell();
}

function listen(listener: () => void): () => void {
  // Another tab of the same browser changed the list.
  const other = (event: StorageEvent) => { if (event.key === KEY || event.key === null) { now = read(); tell(); } };
  listeners.add(listener);
  window.addEventListener('storage', other);
  return () => { listeners.delete(listener); window.removeEventListener('storage', other); };
}

/** The saved screens' ids, newest first. */
export const useSavedScreens = (): string[] => useSyncExternalStore(listen, current, () => []);
