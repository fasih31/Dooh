import { onSessionChange, sessionTurn } from "@/lib/session-cache";

/** How long an answer may be shown again while the page asks for a fresh one. */
const KEEP_MS = 30_000;
const kept = new Map<string, { at: number; data: unknown }>();
// Nothing loaded for one person, role or company is ever shown to the next.
onSessionChange(() => kept.clear());

/** The last answer under this name, when it is fresh enough to show until the new one arrives. */
export function keptAnswer<T>(name: string): T | null {
  const found = name ? kept.get(name) : undefined;
  if (!found) return null;
  if (Date.now() - found.at > KEEP_MS) { kept.delete(name); return null; }
  return found.data as T;
}

/** `asked` is sessionTurn() from when the question was sent: an answer that belongs to an earlier session is not kept. */
export function keepAnswer(name: string, data: unknown, asked: number): void {
  if (!name || asked !== sessionTurn()) return;
  const now = Date.now();
  for (const [other, { at }] of kept) if (now - at > KEEP_MS) kept.delete(other);
  kept.set(name, { at: now, data });
}
