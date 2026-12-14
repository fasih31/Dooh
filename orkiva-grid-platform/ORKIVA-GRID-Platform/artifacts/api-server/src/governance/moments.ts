import { describeRule, evaluateRule, parseRuleWithPatterns, validateRule, type Condition, type SignalSnapshot } from "../ai/triggers-engine";
import { currentSignals, type SignalPlace } from "../ai/signals";
import { GovernanceError } from "./service";

/**
 * Two things a brand can add to an ad, both approved by the regulator and
 * signed into the approval so a screen can't be told otherwise:
 *
 * - A moment rule: show the ad only when a condition holds (hot weather, after
 *   iftar, a match win), pause it while one holds, or play it twice as often.
 *   The server checks the live signals each time a screen asks for its list.
 * - A live line: short text drawn over the ad with values filled in on the
 *   screen, such as "{temperature} in Dubai today" or "Sale ends in
 *   {countdown:2026-12-31T23:59}". The regulator approves the wording; only the
 *   values change.
 */

export type MomentAction = "show" | "pause" | "boost";
export type MomentRule = { action: MomentAction; conditions: Condition[]; description: string };
export type LiveLine = { template: string; position: "top" | "bottom" };

/** Values a live line can use. Countdown and days_to carry their own target, written into the approved text. */
export const LIVE_TOKENS = ["temperature", "time", "iftar", "score", "countdown", "days_to"] as const;
const TOKEN = /\{([a-z_]+)(?::([0-9T:\-]{10,16}))?\}/g;

export function readMoment(input: unknown): MomentRule | undefined {
  if (input === undefined || input === null || input === "") return undefined;
  const raw = input as Record<string, unknown>;
  const action = raw.action === "pause" || raw.action === "boost" ? raw.action : "show";
  let candidate: unknown = raw;
  if (typeof raw.text === "string" && !Array.isArray(raw.conditions)) {
    const parsed = parseRuleWithPatterns(raw.text.slice(0, 300));
    if (!parsed.rule) throw new GovernanceError(422, "MOMENT_NOT_UNDERSTOOD", "ORKIVA couldn't read that moment. Try something like \"when it's above 35°C\", \"after iftar\" or \"between 18:00 and 22:00\".");
    candidate = { ...parsed.rule, action, text: raw.text };
  } else candidate = { ...raw, action };
  const checked = validateRule(candidate);
  if (!checked.ok) throw new GovernanceError(422, "MOMENT_INVALID", checked.errors.join(" "));
  const description = describeRule({ ...checked.rule, creativeName: null });
  return { action: checked.rule.action as MomentAction, conditions: checked.rule.conditions, description };
}

export function readLiveLine(input: unknown): LiveLine | undefined {
  if (input === undefined || input === null || input === "") return undefined;
  const raw = (typeof input === "string" ? { template: input } : input) as Record<string, unknown>;
  const template = typeof raw.template === "string" ? raw.template.replace(/\s+/g, " ").trim() : "";
  if (!template) return undefined;
  if (template.length > 90) throw new GovernanceError(422, "LIVE_LINE_TOO_LONG", "Keep the live text to 90 characters");
  if (/[<>]/.test(template)) throw new GovernanceError(422, "LIVE_LINE_INVALID", "The live text can't contain < or >");
  let tokens = 0;
  for (const match of template.matchAll(TOKEN)) {
    tokens += 1;
    const [, name, target] = match;
    if (!LIVE_TOKENS.includes(name as (typeof LIVE_TOKENS)[number])) throw new GovernanceError(422, "LIVE_TOKEN_UNKNOWN", `{${name}} isn't a live value. Use ${LIVE_TOKENS.slice(0, -1).map((t) => `{${t}}`).join(", ")} or {${LIVE_TOKENS[LIVE_TOKENS.length - 1]}}.`);
    if ((name === "countdown" || name === "days_to") && (!target || Number.isNaN(Date.parse(name === "days_to" ? `${target.slice(0, 10)}T00:00:00+04:00` : `${target}+04:00`))))
      throw new GovernanceError(422, "LIVE_TOKEN_TARGET", `{${name}} needs a date, like {${name}:2026-12-31${name === "countdown" ? "T23:59" : ""}}`);
  }
  if (template.replace(TOKEN, "").includes("{") || template.replace(TOKEN, "").includes("}")) throw new GovernanceError(422, "LIVE_LINE_INVALID", "Write live values like {temperature}, with nothing else in braces");
  if (!tokens) throw new GovernanceError(422, "LIVE_LINE_NO_VALUE", "Live text needs at least one live value, like {temperature} or {countdown:2026-12-31T23:59}. Put fixed words in the ad itself.");
  return { template, position: raw.position === "top" ? "top" : "bottom" };
}

/** The live values a screen fills in: kept short and plain, so they can't carry anything else. */
export type LiveValues = { temperature: number | null; time: string | null; iftarMinutes: number | null; score: string | null };

export function liveValues(signals: SignalSnapshot): LiveValues {
  const temperature = typeof signals.temperature_c === "number" ? Math.round(signals.temperature_c) : null;
  const time = typeof signals.local_time === "string" ? signals.local_time.slice(0, 5) : null;
  const iftarMinutes = typeof signals.minutes_to_iftar === "number" && signals.minutes_to_iftar >= 0 ? Math.round(signals.minutes_to_iftar) : null;
  const score = typeof signals.match_result === "string" ? signals.match_result.replace(/[^\p{L}\p{N} :.-]/gu, "").slice(0, 40) : null;
  return { temperature, time, iftarMinutes, score };
}

/** How many times the ad goes in the screen's list right now: 0 (hidden), 1, or 2 (boosted). */
export function momentWeight(rule: MomentRule | undefined, signals: SignalSnapshot | null): number {
  if (!rule) return 1;
  if (!signals) return rule.action === "show" ? 0 : 1;
  const fires = evaluateRule({ name: "", text: "", action: rule.action, creativeName: null, conditions: rule.conditions, cooldownMinutes: 0 }, signals).fires;
  if (rule.action === "show") return fires ? 1 : 0;
  if (rule.action === "pause") return fires ? 0 : 1;
  return fires ? 2 : 1;
}

/** Readings for a screen, taken only when an ad on it needs them. `place` is where the screen is; Dubai when unknown. */
export async function signalsIfNeeded(needed: boolean, place?: () => Promise<SignalPlace | null>): Promise<SignalSnapshot | null> {
  if (!needed) return null;
  try { return await currentSignals(new Date(), (await place?.().catch(() => null)) ?? undefined); } catch { return null; }
}
