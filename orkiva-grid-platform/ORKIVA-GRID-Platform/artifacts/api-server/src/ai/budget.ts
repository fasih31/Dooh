import type { SessionClaims } from "../auth/session";

/** A small per-person budget on model calls, on top of the API-wide rate limit. */
const AI_CALLS_PER_WINDOW = Number(process.env["ORKIVA_AI_CALLS_PER_10_MIN"] ?? 40);
const aiCalls = new Map<string, number[]>();
export function aiBudgetLeft(session: SessionClaims, now = Date.now()): boolean {
  const recent = (aiCalls.get(session.sub) ?? []).filter((time) => now - time < 10 * 60_000);
  if (recent.length >= AI_CALLS_PER_WINDOW) { aiCalls.set(session.sub, recent); return false; }
  recent.push(now);
  aiCalls.set(session.sub, recent);
  return true;
}

