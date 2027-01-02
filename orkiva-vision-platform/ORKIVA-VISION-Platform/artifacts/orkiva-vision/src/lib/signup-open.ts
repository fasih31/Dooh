import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api-url";

/**
 * New accounts are confirmed by email, so while the server can't send email nobody can join.
 * null until the server has said; asked once for the whole visit.
 */
let asked: Promise<boolean | null> | null = null;
const ask = () => (asked ??= fetch(apiUrl("/api/auth/options")).then((r) => (r.ok ? r.json() : null))
  .then((options: { email?: { configured?: boolean } } | null) => (options ? options.email?.configured !== false : null))
  .catch(() => null)
  .then((open) => { if (open === null) asked = null; return open; }));

/** True when people can join, false when they can't yet, null while it isn't known. */
export function useSignupOpen(): { open: boolean | null; known: boolean } {
  const [state, setState] = useState<{ open: boolean | null; known: boolean }>({ open: null, known: false });
  useEffect(() => {
    let on = true;
    void ask().then((open) => { if (on) setState({ open, known: true }); });
    return () => { on = false; };
  }, []);
  return state;
}
