import { useEffect, useState } from "react";
import { onSessionChange } from "@/lib/session-cache";
import { useWorkspace } from "@/lib/workspace-context";

/**
 * How many things wait on this person, for the number on the bell. Nothing is asked of the server for it: a page that
 * has counted them anyway (the home page, the approvals queue) says so with useTellNeedsYou(n). The number is kept in
 * this tab for the person it was counted for, so a reload doesn't lose it. Until a page has counted, or once a count
 * is half an hour old, the bell shows no number.
 */
const KEPT = "orkiva-needs-you";
const FRESH_MS = 30 * 60_000;
let count: number | null = null;
const listeners = new Set<() => void>();
const tellAll = () => { for (const tell of listeners) tell(); };
onSessionChange(() => { count = null; tellAll(); });

const keep = (who: string, n: number) => { try { window.sessionStorage.setItem(KEPT, JSON.stringify({ who, n, at: Date.now() })); } catch { /* Private window: the number shows until the next reload. */ } };
const kept = (who: string): number | null => {
  try {
    const last = JSON.parse(window.sessionStorage.getItem(KEPT) ?? "null") as { who: string; n: number; at: number } | null;
    return last && who && last.who === who && Number.isInteger(last.n) && Date.now() - last.at < FRESH_MS ? last.n : null;
  } catch { return null; }
};
const useWho = () => { const { session } = useWorkspace(); return session?.sub ?? ""; };

export function useTellNeedsYou(n: number | null): void {
  const who = useWho();
  useEffect(() => { if (n === null || !who) return; count = n; keep(who, n); tellAll(); }, [n, who]);
}

export function useNeedsYouCount(): number | null {
  const who = useWho();
  const [, again] = useState(0);
  useEffect(() => { const tell = () => again((x) => x + 1); listeners.add(tell); return () => { listeners.delete(tell); }; }, []);
  return count ?? kept(who);
}
