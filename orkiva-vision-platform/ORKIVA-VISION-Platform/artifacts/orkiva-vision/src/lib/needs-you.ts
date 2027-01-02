import { useEffect, useState } from "react";
import { onSessionChange } from "@/lib/session-cache";

/**
 * How many things wait on this person, for the number on the bell. Nothing is asked of the server for it: a page that
 * has counted them anyway (the home page, the approvals queue) says so with useTellNeedsYou(n). Until one has, or
 * after a change of account, the bell shows no number.
 */
let count: number | null = null;
const listeners = new Set<(n: number | null) => void>();
const set = (n: number | null) => { if (n === count) return; count = n; for (const tell of listeners) tell(n); };
onSessionChange(() => set(null));

export function useTellNeedsYou(n: number | null): void {
  useEffect(() => { if (n !== null) set(n); }, [n]);
}

export function useNeedsYouCount(): number | null {
  const [value, setValue] = useState(count);
  useEffect(() => { setValue(count); listeners.add(setValue); return () => { listeners.delete(setValue); }; }, []);
  return value;
}
