import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api-url";

/**
 * New accounts are confirmed by email, so while the server can't send email nobody can join.
 * null until the server has said; asked once for the whole visit. The last answer is kept in this browser, so
 * buttons start with the right words and don't change under someone's finger when the answer arrives.
 */
const KEY = "orkiva-signup";
let answer: boolean | null = null;
function lastAnswer(): boolean | null {
  if (answer !== null) return answer;
  try { const kept = window.localStorage.getItem(KEY); return kept === "open" ? true : kept === "closed" ? false : null; } catch { return null; }
}
let asked: Promise<boolean | null> | null = null;
const ask = () => (asked ??= fetch(apiUrl("/api/auth/options")).then((r) => (r.ok ? r.json() : null))
  .then((options: { email?: { configured?: boolean } } | null) => (options ? options.email?.configured !== false : null))
  .catch(() => null)
  .then((open) => {
    if (open === null) { asked = null; return lastAnswer(); }
    answer = open;
    try { window.localStorage.setItem(KEY, open ? "open" : "closed"); } catch { /* private mode: for this visit only */ }
    return open;
  }));

/** True when people can join, false when they can't yet, null while it isn't known. */
export function useSignupOpen(): { open: boolean | null; known: boolean } {
  const [state, setState] = useState<{ open: boolean | null; known: boolean }>(() => { const open = lastAnswer(); return { open, known: open !== null }; });
  useEffect(() => {
    let on = true;
    void ask().then((open) => { if (on) setState({ open, known: true }); });
    return () => { on = false; };
  }, []);
  return state;
}

/** On a first visit a button waits this long for the answer, out of sight in its own place, then settles. */
const SETTLE_MS = 1_200;

/**
 * For a button: whether it may promise an account. Settled once and then left alone while it is on the page.
 * `waiting` is true for a moment on a first visit; the button keeps its place but isn't shown.
 */
export function useJoinOpen(): { open: boolean; waiting: boolean } {
  const { open } = useSignupOpen();
  const [settled, setSettled] = useState<boolean | null>(open);
  useEffect(() => {
    if (settled !== null) return;
    if (open !== null) { setSettled(open); return; }
    // No answer in time (the server may be waking up): the create account page says itself when accounts are closed.
    const timer = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [open, settled]);
  return { open: settled ?? open ?? true, waiting: settled === null && open === null };
}
