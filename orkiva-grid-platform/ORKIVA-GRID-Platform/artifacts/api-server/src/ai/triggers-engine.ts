/**
 * Gulf moment triggers: rules that switch an ad on, up or off when something
 * happens in the city (heat, prayer times, iftar, a match result, traffic, an
 * event). Buyers write the rule in plain words; it is turned into the
 * structured form below, checked by validateRule, and evaluated here with no
 * model involved, so a screen never changes on a guess.
 */

export const SIGNALS = {
  temperature_c: { kind: "number", label: "Temperature (°C)" },
  humidity_percent: { kind: "number", label: "Humidity (%)" },
  rain: { kind: "boolean", label: "Raining" },
  local_time: { kind: "time", label: "Local time (Gulf Standard Time)" },
  weekday: { kind: "text", label: "Day of the week" },
  is_ramadan: { kind: "boolean", label: "Ramadan" },
  after_iftar: { kind: "boolean", label: "After iftar (sunset) during Ramadan" },
  minutes_to_iftar: { kind: "number", label: "Minutes until iftar" },
  prayer_window: { kind: "boolean", label: "Within a prayer time window" },
  match_result: { kind: "text", label: "Latest match result, as win:team, loss:team or draw:team" },
  traffic_level: { kind: "number", label: "Traffic level (1 light to 4 severe)" },
  event_active: { kind: "text", label: "Event happening now" },
} as const;

export type SignalName = keyof typeof SIGNALS;

/** How each signal reads in "No current reading for …", in plain words. */
const READING_NAMES: Record<SignalName, string> = {
  temperature_c: "the temperature",
  humidity_percent: "humidity",
  rain: "rain",
  local_time: "the local time",
  weekday: "the day of the week",
  is_ramadan: "Ramadan",
  after_iftar: "iftar",
  minutes_to_iftar: "the minutes until iftar",
  prayer_window: "prayer times",
  match_result: "the latest match result",
  traffic_level: "traffic",
  event_active: "events happening now",
};

const DAY_NAMES: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const EVENT_NAMES: Record<string, string> = { gitex: "GITEX", dsf: "Dubai Shopping Festival", f1: "Formula 1" };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
/** "a", "a or b", "a, b or c". */
const orList = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`);
/** Weekday codes such as "sat,sun" as plain day names. */
function dayNames(value: string): string {
  return orList(value.split(",").map((part) => part.trim()).filter(Boolean).map((part) => DAY_NAMES[part.slice(0, 3).toLowerCase()] ?? part));
}
/** Event values are stored in lower case; show them with capitals. */
function eventName(value: string): string {
  return EVENT_NAMES[value] ?? value.split(" ").map((word) => (word ? word[0]!.toUpperCase() + word.slice(1) : word)).join(" ");
}
export type Operator = ">" | ">=" | "<" | "<=" | "==" | "!=" | "includes";
export type Condition = { signal: SignalName; op: Operator; value: number | string | boolean };
export type TriggerAction = "show" | "boost" | "pause";

export type TriggerRuleDraft = {
  name: string;
  text: string;
  action: TriggerAction;
  creativeName: string | null;
  conditions: Condition[];
  /** Minutes to wait before the same rule can fire again on a screen. */
  cooldownMinutes: number;
};

export type SignalSnapshot = Partial<Record<SignalName, number | string | boolean | string[]>> & { observedAt: string; sources: Record<string, string> };

const NUMERIC_OPS: Operator[] = [">", ">=", "<", "<=", "==", "!="];
const TEXT_OPS: Operator[] = ["==", "!=", "includes"];
const BOOLEAN_OPS: Operator[] = ["==", "!="];

export function timeToMinutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * The ad's name as written in a rule, without a leading word like "the" or "our".
 * "Show the ad when…" names no ad, so it gives null rather than the name "the".
 */
const ARTICLE = /^(?:the|our|my|a|an|this|that|your)$/i;
function adName(raw: string): string | null {
  const name = raw.trim().replace(/^(?:the|our|my|a|an|this|that|your)\s+/i, "").trim();
  if (!name || ARTICLE.test(name)) return null;
  return name.slice(0, 80);
}

export function validateRule(rule: unknown): { ok: true; rule: TriggerRuleDraft } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!rule || typeof rule !== "object") return { ok: false, errors: ["Rule must be an object."] };
  const candidate = rule as Record<string, unknown>;
  const action = candidate.action;
  if (action !== "show" && action !== "boost" && action !== "pause") errors.push("Action must be Show, Play more often or Pause.");
  const conditions = Array.isArray(candidate.conditions) ? candidate.conditions : [];
  if (!conditions.length) errors.push("A rule needs at least one condition.");
  if (conditions.length > 6) errors.push("A rule can have at most six conditions.");
  const clean: Condition[] = [];
  for (const raw of conditions) {
    const condition = raw as Record<string, unknown>;
    const signal = condition?.signal as SignalName;
    const op = condition?.op as Operator;
    const value = condition?.value;
    const definition = SIGNALS[signal];
    if (!definition) { errors.push(`Unknown signal: ${String(signal)}.`); continue; }
    if (definition.kind === "number") {
      if (!NUMERIC_OPS.includes(op) || typeof value !== "number" || !Number.isFinite(value)) { errors.push(`${definition.label} needs a number comparison.`); continue; }
    } else if (definition.kind === "time") {
      if (!NUMERIC_OPS.includes(op) || typeof value !== "string" || timeToMinutes(value) === null) { errors.push(`${definition.label} needs a time such as 14:00.`); continue; }
    } else if (definition.kind === "boolean") {
      if (!BOOLEAN_OPS.includes(op) || typeof value !== "boolean") { errors.push(`${definition.label} needs yes or no.`); continue; }
    } else if (!TEXT_OPS.includes(op) || typeof value !== "string" || !value.trim() || value.length > 80) { errors.push(`${definition.label} needs a short text value.`); continue; }
    clean.push({ signal, op, value: typeof value === "string" ? value.trim().toLowerCase() : (value as number | boolean) });
  }
  const cooldown = typeof candidate.cooldownMinutes === "number" && Number.isFinite(candidate.cooldownMinutes) ? Math.max(0, Math.min(1440, Math.round(candidate.cooldownMinutes))) : 30;
  const text = typeof candidate.text === "string" ? candidate.text.slice(0, 400) : "";
  const name = typeof candidate.name === "string" && candidate.name.trim() ? candidate.name.trim().slice(0, 80) : text.slice(0, 60) || "Moment rule";
  const creativeName = typeof candidate.creativeName === "string" ? adName(candidate.creativeName) : null;
  if (errors.length) return { ok: false, errors };
  return { ok: true, rule: { name, text, action: action as TriggerAction, creativeName, conditions: clean, cooldownMinutes: cooldown } };
}

function toTime(hour: string, minute: string | undefined, meridiem: string | undefined): string {
  let hours = Number(hour) % 24;
  const lower = meridiem?.toLowerCase();
  if (lower === "pm" && hours < 12) hours += 12;
  if (lower === "am" && hours === 12) hours = 0;
  return `${String(hours).padStart(2, "0")}:${minute ?? "00"}`;
}

/** Plain-words parser used when no model key is set, and for the common phrasings. */
export function parseRuleWithPatterns(text: string): { rule: TriggerRuleDraft | null; unmatched: string[] } {
  const conditions: Condition[] = [];
  const lower = text.toLowerCase();
  const unmatched: string[] = [];

  const hot = lower.match(/(?:above|over|more than|higher than|exceeds?|>)\s*(-?\d{1,2})\s*(?:°|degrees?|deg)?\s*c?\b/);
  const cold = lower.match(/(?:below|under|less than|lower than|<)\s*(-?\d{1,2})\s*(?:°|degrees?|deg)\s*c?\b/);
  if (hot) conditions.push({ signal: "temperature_c", op: ">", value: Number(hot[1]) });
  if (cold) conditions.push({ signal: "temperature_c", op: "<", value: Number(cold[1]) });

  const between = lower.match(/between\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+and\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (between) {
    const endMeridiem = between[6] ?? between[3];
    conditions.push({ signal: "local_time", op: ">=", value: toTime(between[1], between[2], between[3] ?? endMeridiem) });
    conditions.push({ signal: "local_time", op: "<", value: toTime(between[4], between[5], endMeridiem) });
  } else {
    const after = lower.match(/after\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|after\s+(\d{1,2}):(\d{2})/);
    if (after) conditions.push({ signal: "local_time", op: ">=", value: after[1] ? toTime(after[1], after[2], after[3]) : toTime(after[4], after[5], undefined) });
    const before = lower.match(/before\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|before\s+(\d{1,2}):(\d{2})/);
    if (before) conditions.push({ signal: "local_time", op: "<", value: before[1] ? toTime(before[1], before[2], before[3]) : toTime(before[4], before[5], undefined) });
  }

  if (/before iftar|until iftar|hour before iftar/.test(lower)) {
    conditions.push({ signal: "is_ramadan", op: "==", value: true });
    conditions.push({ signal: "minutes_to_iftar", op: "<=", value: 60 });
    conditions.push({ signal: "minutes_to_iftar", op: ">=", value: 0 });
  } else if (/iftar|after sunset|maghrib|إفطار|افطار/.test(lower)) {
    conditions.push({ signal: "after_iftar", op: "==", value: true });
  } else if (/ramadan|رمضان/.test(lower)) {
    conditions.push({ signal: "is_ramadan", op: "==", value: true });
  }
  if (/prayer|adhan|azan|صلاة|أذان/.test(lower)) conditions.push({ signal: "prayer_window", op: "==", value: true });
  if (/\brain(s|ing|y)?\b|مطر/.test(lower)) conditions.push({ signal: "rain", op: "==", value: true });
  if (/\bhumid\b|humidity/.test(lower)) conditions.push({ signal: "humidity_percent", op: ">", value: 70 });
  if (/traffic|jam|congestion|زحمة/.test(lower)) conditions.push({ signal: "traffic_level", op: ">=", value: /severe|gridlock/.test(lower) ? 4 : 3 });
  const weekend = /\bweekends?\b/.test(lower);
  if (weekend) conditions.push({ signal: "weekday", op: "includes", value: "sat,sun" });
  const day = lower.match(/\bon (mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?)\b/);
  if (day && !weekend) conditions.push({ signal: "weekday", op: "==", value: day[1].slice(0, 3) });
  const match = text.match(/when\s+(.+?)\s+(wins?|loses?|draws?)\b/i);
  if (match) {
    const outcome = /win/i.test(match[2]) ? "win" : /lose/i.test(match[2]) ? "loss" : "draw";
    conditions.push({ signal: "match_result", op: "==", value: `${outcome}:${match[1].replace(/^the\s+/i, "").trim().toLowerCase()}` });
  }
  const event = text.match(/during\s+(gitex|dubai shopping festival|dsf|dubai summer surprises|expo|formula 1|f1|new year'?s eve|eid(?: al[- ]\w+)?|national day)/i);
  if (event) conditions.push({ signal: "event_active", op: "==", value: event[1].toLowerCase() });

  const action: TriggerAction = /\b(pause|stop|hide|don'?t show|do not show)\b/i.test(text) ? "pause" : /\b(boost|more often|increase|double)\b/i.test(text) ? "boost" : "show";
  const creative = text.match(/(?:show|play|run|boost|pause|stop)\s+(.+?)\s+(?:ad|creative|video|spot)\b/i);
  if (!conditions.length) {
    unmatched.push(text);
    return { rule: null, unmatched };
  }
  const validated = validateRule({ name: ruleName(text), text, action, creativeName: creative ? creative[1] : null, conditions, cooldownMinutes: 30 });
  return validated.ok ? { rule: validated.rule, unmatched } : { rule: null, unmatched: [text, ...validated.errors] };
}

function compare(actual: number, op: Operator, expected: number): boolean {
  switch (op) {
    case ">": return actual > expected;
    case ">=": return actual >= expected;
    case "<": return actual < expected;
    case "<=": return actual <= expected;
    case "==": return actual === expected;
    case "!=": return actual !== expected;
    default: return false;
  }
}

export type ConditionResult = { condition: Condition; actual: unknown; met: boolean; reason: string };

export function evaluateRule(rule: TriggerRuleDraft, signals: SignalSnapshot): { fires: boolean; results: ConditionResult[] } {
  const results = rule.conditions.map((condition): ConditionResult => {
    const actual = signals[condition.signal];
    if (actual === undefined || actual === null) return { condition, actual: null, met: false, reason: `No current reading for ${READING_NAMES[condition.signal]}.` };
    const kind = SIGNALS[condition.signal].kind;
    let met = false;
    if (kind === "number" && typeof actual === "number" && typeof condition.value === "number") met = compare(actual, condition.op, condition.value);
    else if (kind === "time" && typeof actual === "string" && typeof condition.value === "string") {
      const a = timeToMinutes(actual);
      const b = timeToMinutes(condition.value);
      met = a !== null && b !== null && compare(a, condition.op, b);
    } else if (kind === "boolean") met = condition.op === "==" ? actual === condition.value : actual !== condition.value;
    else {
      const values = (Array.isArray(actual) ? actual : String(actual).split(",")).map((value) => String(value).trim().toLowerCase());
      const expected = String(condition.value).split(",").map((value) => value.trim().toLowerCase());
      if (condition.op === "includes") met = expected.some((value) => values.includes(value));
      else if (condition.op === "==") met = expected.every((value) => values.includes(value));
      else met = !expected.some((value) => values.includes(value));
    }
    return { condition, actual, met, reason: met ? "Met" : "Not met" };
  });
  return { fires: results.length > 0 && results.every((result) => result.met), results };
}

function describeCondition(condition: Condition): string {
  const { signal, op, value } = condition;
  const yes = value === true;
  const words: Record<Operator, string> = { ">": "above ", ">=": "at least ", "<": "below ", "<=": "at most ", "==": "", "!=": "not ", includes: "" };
  const is = op === "!=" ? "isn't" : "is";
  switch (signal) {
    case "temperature_c": return op === "!=" ? `it isn't ${value}°C` : `it's ${words[op]}${value}°C`;
    case "humidity_percent": return op === "!=" ? `humidity isn't ${value}%` : `humidity is ${words[op]}${value}%`;
    case "rain": return yes === (op !== "!=") ? "it's raining" : "it isn't raining";
    case "is_ramadan": return yes === (op !== "!=") ? "it's Ramadan" : "it isn't Ramadan";
    case "after_iftar": return yes === (op !== "!=") ? "it's after iftar" : "it's before iftar";
    case "prayer_window": return yes === (op !== "!=") ? "it's prayer time" : "it isn't prayer time";
    case "minutes_to_iftar": {
      const minutes = `${value} ${plural(Number(value), "minute", "minutes")}`;
      if (op === "<=") return `iftar is within ${minutes}`;
      if (op === "<") return `iftar is less than ${minutes} away`;
      if (op === ">=") return `iftar is at least ${minutes} away`;
      if (op === ">") return `iftar is more than ${minutes} away`;
      return `iftar ${is} ${minutes} away`;
    }
    case "traffic_level":
      if (op === ">=") return `traffic is level ${value} or heavier (1 light to 4 severe)`;
      if (op === "<=") return `traffic is level ${value} or lighter (1 light to 4 severe)`;
      if (op === ">") return `traffic is heavier than level ${value} (1 light to 4 severe)`;
      if (op === "<") return `traffic is lighter than level ${value} (1 light to 4 severe)`;
      return `traffic ${is} level ${value} (1 light to 4 severe)`;
    case "weekday": return op === "!=" ? `it isn't ${dayNames(String(value))}` : `it's ${dayNames(String(value))}`;
    case "match_result": {
      const [result, team] = String(value).split(":");
      const outcome = result === "win" ? "wins" : result === "loss" ? "loses" : "draws";
      return `${team ? team.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "the team"} ${outcome}`;
    }
    case "event_active": return `${eventName(String(value))} ${op === "!=" ? "isn't" : "is"} on`;
    default: return `${READING_NAMES[signal]} ${is} ${op === "!=" ? "" : words[op]}${String(value)}`;
  }
}

/** A lower bound of zero minutes to iftar only says iftar hasn't passed; "within N minutes" already says that. */
function redundant(condition: Condition, all: Condition[]): boolean {
  if (condition.signal !== "minutes_to_iftar" || typeof condition.value !== "number") return false;
  const lowerBoundAtMostZero = (condition.op === ">=" && condition.value <= 0) || (condition.op === ">" && condition.value < 0);
  return lowerBoundAtMostZero && all.some((other) => other.signal === "minutes_to_iftar" && (other.op === "<" || other.op === "<="));
}

function ruleName(text: string): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= 60) return clean;
  const cut = clean.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 30 ? cut.lastIndexOf(" ") : 60)}…`;
}

export function describeRule(rule: TriggerRuleDraft): string {
  const times = rule.conditions.filter((condition) => condition.signal === "local_time");
  const from = times.find((condition) => condition.op === ">=" || condition.op === ">");
  const until = times.find((condition) => condition.op === "<" || condition.op === "<=");
  const parts = rule.conditions.filter((condition) => condition !== from && condition !== until && !redundant(condition, rule.conditions)).map(describeCondition);
  if (from && until) parts.push(`it's between ${from.value} and ${until.value}`);
  else if (from) parts.push(`it's after ${from.value}`);
  else if (until) parts.push(`it's before ${until.value}`);
  // The phrase parser can pick up a bare article ("Show the ad" gives "the") as the ad's name; don't show that as a name.
  const named = rule.creativeName && !/^(the|our|my|a|an|this)$/i.test(rule.creativeName.trim()) ? rule.creativeName : null;
  const ad = named ? `the "${named}" ad` : "the ad";
  const what = rule.action === "pause" ? `Pause ${ad}` : rule.action === "boost" ? `Play ${ad} more often` : `Show ${ad}`;
  // Only clock times need the time zone.
  return `${what} when ${parts.join(" and ")}${times.length ? " (UAE time)" : ""}.`;
}
