import { plainText } from "./plain-text";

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
  local_time: { kind: "time", label: "Local time at the screen" },
  weekday: { kind: "text", label: "Day of the week" },
  is_weekend: { kind: "boolean", label: "Weekend (the country's own weekend days)" },
  is_ramadan: { kind: "boolean", label: "Ramadan" },
  after_sunset: { kind: "boolean", label: "After sunset" },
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
  is_weekend: "the weekend",
  is_ramadan: "Ramadan",
  after_sunset: "sunset",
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

/** Arabic and spoken times of day as am and pm, and noon and midnight as clock times. Runs on plain text. */
function clockWords(text: string): string {
  const night = (hour: string) => (Number(hour) % 12 < 5 || hour === "12" ? "am" : "pm");
  return text
    .replace(/\b([ap])\.m\.?/g, "$1m")
    .replace(/(\d)\s*o'?clock/g, "$1")
    .replace(/(?<![\p{L}\d])(?:midnight|منتصف الليل)(?![\p{L}])/gu, "00:00")
    .replace(/(?<![\p{L}\d])(?:noon|midday)(?![\p{L}])/gu, "12:00")
    .replace(/(\d{1,2})(:\d{2})?\s*(?:at night|ليلا|بالليل)(?![\p{L}])/gu, (_whole, hour: string, minutes = "") => `${hour}${minutes} ${night(hour)}`)
    .replace(/(\d)\s*(?:in the morning|صباحا|الصبح|فجرا|ص)(?![\p{L}])/gu, "$1 am")
    .replace(/(\d)\s*(?:in the (?:evening|afternoon)|مساء|المساء|عصرا|ظهرا|م)(?![\p{L}])/gu, "$1 pm")
    .replace(/الساعه\s+(?=\d)/gu, "");
}

const TIME = "(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?(?![\\p{L}\\d:%°])(?!\\s*(?:°|%|degrees?|deg\\b|درج|minutes?|mins?|دقي|days?|ايام|يوم))";
/** "between 6 and 10 pm", "from 6pm to 10pm", "18:00-22:00", "بين 6 و10 مساءً", "من 6 مساءً إلى 10 مساءً". */
const RANGE = new RegExp(`(?:(?<![\\p{L}])(?:between|from|بين|من)\\s+)?(?<![\\d:])${TIME}\\s*(and|to|till|until|-|و|الي|حتي)\\s*${TIME}`, "gu");
const twelve = (hour: string) => Number(hour) % 12;

function readRange(text: string): { from: string; to: string } | null {
  for (const match of text.matchAll(RANGE)) {
    const [whole, h1, m1, mer1, join, h2, m2, mer2] = match as unknown as [string, string, string | undefined, string | undefined, string, string, string | undefined, string | undefined];
    const named = /^(?:between|from|بين|من)/u.test(whole);
    // Two numbers alone are a range of hours only when something says they're times.
    if (!(m1 || m2 || mer1 || mer2 || (named && (/^(?:between|بين)/u.test(whole) ? /^(?:and|و)$/u.test(join) : true)))) continue;
    if (Number(h1) > 24 || Number(h2) > 24) continue;
    let first = mer1;
    let second = mer2;
    const other = (half: string) => (half === "am" ? "pm" : "am");
    // "9 to 5 pm" starts in the morning; "6 and 10 pm" are both in the evening; "10 pm to 4" ends the next morning.
    if (!first && second && Number(h1) <= 12 && !m1) first = twelve(h1) < twelve(h2) ? second : other(second);
    if (first && !second && Number(h2) <= 12 && !m2) second = twelve(h2) > twelve(h1) ? first : other(first);
    return { from: toTime(h1, m1, first), to: toTime(h2, m2, second) };
  }
  return null;
}

/** Everyday names for a part of the day, used when no clock time is given. */
const DAY_PARTS: Array<[RegExp, string, string]> = [
  [/\b(?:at|in|around|during|over) lunch ?(?:time)?\b|\blunch ?time\b|(?:وقت|في) الغداء/u, "12:00", "15:00"],
  [/\b(?:in|during) the mornings?\b|\b(?:every|each) morning\b|\bmornings\b|في الصباح|صباحا|كل صباح/u, "06:00", "12:00"],
  [/\b(?:in|during) the afternoons?\b|\b(?:every|each) afternoon\b|\bafternoons\b|بعد الظهر|في العصر|عصرا/u, "12:00", "17:00"],
  [/\b(?:in|during) the evenings?\b|\b(?:every|each) evening\b|\bevenings\b|\btonight\b|\bit'?s evening\b|في المساء|(?<![\p{L}])مساء|كل مساء/u, "17:00", "22:00"],
  [/\b(?:at|during the|every|each|late at) nights?\b|\bovernight\b|في الليل|بالليل|ليلا/u, "20:00", "05:00"],
];

const DAY_WORDS: Array<[string, string]> = [
  ["mon", "mondays?|الاثنين|الاتنين"], ["tue", "tuesdays?|الثلاثاء"], ["wed", "wednesdays?|الاربعاء"], ["thu", "thursdays?|الخميس"],
  ["fri", "fridays?|الجمعه"], ["sat", "saturdays?|السبت"], ["sun", "sundays?|الاحد"],
];
const ANY_DAY = DAY_WORDS.map(([, words]) => words).join("|");
const DAY_LIST = new RegExp(`(?:\\b(?:on|every|each|it'?s|is)|(?:يوم|ايام|كل))\\s+((?:${ANY_DAY})(?:\\s*(?:,|and|or|&|و|او)\\s*(?:يوم\\s+)?(?:${ANY_DAY}))*)(?![\\p{L}])`, "u");

/** "not during prayer times", "except in Ramadan": the words before turn the condition round. */
const turnedRound = (text: string, word: string) => new RegExp(`(?:\\bexcept|\\bnot|\\boutside|\\bavoid|\\bunless|\\bno|n't|غير|ما عدا|باستثناء|خارج|الا)\\s+(?:(?:during|at|in|on|when|if|it'?s|the|اوقات|وقت|في|خلال)\\s+)*(?:${word})`, "u").test(text);

/** Plain-words parser used when no model key is set, and for the common phrasings in English and Arabic. */
export function parseRuleWithPatterns(text: string): { rule: TriggerRuleDraft | null; unmatched: string[] } {
  const conditions: Condition[] = [];
  const whole = clockWords(plainText(text));
  let lower = whole;
  const unmatched: string[] = [];
  /** Reads a phrase once and takes it out, so its number isn't read again as a temperature. */
  const take = (pattern: RegExp): RegExpMatchArray | null => {
    const found = lower.match(pattern);
    if (found) lower = lower.replace(found[0], " ");
    return found;
  };

  // Humidity first: "humidity above 70%" is not a temperature.
  const HUMID = "humidity|humid|الرطوبه|رطوبه|رطب";
  const humidity = take(new RegExp(`(?:${HUMID})[^\\d]{0,30}?(\\d{1,3})\\s*%?`, "u")) ?? take(new RegExp(`(?:above|over|below|under|فوق|تحت)?\\s*(\\d{1,3})\\s*% (?:${HUMID})`, "u"));
  if (humidity) conditions.push({ signal: "humidity_percent", op: /below|under|less|lower|at most|تحت|اقل/.test(humidity[0]) ? "<" : /at least/.test(humidity[0]) ? ">=" : ">", value: Number(humidity[1]) });
  else if (new RegExp(HUMID, "u").test(lower)) conditions.push({ signal: "humidity_percent", op: ">", value: 70 });

  // Iftar with a number of minutes or hours before it.
  const IFTAR = "(?:الافطار|افطار|iftar)";
  const minutes = take(new RegExp(`${IFTAR} is within (\\d{1,3}) minutes?`, "u")) ?? take(new RegExp(`(\\d{1,3})\\s*(?:minutes?|mins?|دقيقه|دقايق)\\s*(?:before|to|until|قبل)\\s*${IFTAR}`, "u")) ?? take(new RegExp(`قبل ${IFTAR}\\s*ب\\s*(\\d{1,3})\\s*(?:دقيقه|دقايق)`, "u"));
  const hoursBefore = minutes ? null : take(new RegExp(`(\\d|two|three)\\s*hours?\\s*before\\s*${IFTAR}`, "u"));
  const beforeIftar = minutes ? Number(minutes[1]) : hoursBefore ? ({ two: 2, three: 3 }[hoursBefore[1]!] ?? Number(hoursBefore[1])) * 60
    : new RegExp(`(?:before|until) ${IFTAR}|قبل ${IFTAR}`, "u").test(lower) ? 60 : null;
  if (beforeIftar !== null) {
    conditions.push({ signal: "is_ramadan", op: "==", value: true });
    conditions.push({ signal: "minutes_to_iftar", op: "<=", value: beforeIftar });
    conditions.push({ signal: "minutes_to_iftar", op: ">=", value: 0 });
  } else if (new RegExp(IFTAR, "u").test(lower)) {
    conditions.push({ signal: "after_iftar", op: "==", value: true });
  } else {
    if (/after (?:sunset|maghrib)|بعد (?:الغروب|المغرب|غروب الشمس)/u.test(lower)) conditions.push({ signal: "after_sunset", op: "==", value: true });
    else if (/before sunset|قبل (?:الغروب|المغرب|غروب الشمس)/u.test(lower)) conditions.push({ signal: "after_sunset", op: "==", value: false });
    if (/ramadan|رمضان/.test(lower)) conditions.push({ signal: "is_ramadan", op: "==", value: !turnedRound(lower, "ramadan|رمضان") });
  }
  const PRAYER = "(?:the )?(?:prayers?|adhan|azan|athan|salah|الصلاه|الصلوات|صلاه|الاذان|اذان)";
  if (new RegExp(PRAYER, "u").test(lower)) conditions.push({ signal: "prayer_window", op: "==", value: !turnedRound(lower, PRAYER) });

  if (/traffic|\bjams?\b|congestion|زحمه|ازدحام|الزحام/.test(lower)) {
    const level = take(/level (\d)/);
    conditions.push({ signal: "traffic_level", op: ">=", value: level ? Number(level[1]) : /severe|gridlock/.test(lower) ? 4 : 3 });
  }

  // Clock times, before temperatures: what is left is not a time.
  const range = readRange(lower);
  let timed = false;
  if (range) {
    conditions.push({ signal: "local_time", op: ">=", value: range.from }, { signal: "local_time", op: "<", value: range.to });
    lower = lower.replace(RANGE, " ");
    timed = true;
  } else {
    const at = (words: string) => lower.match(new RegExp(`(?:${words})\\s+(?:(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)(?![\\p{L}])|(\\d{1,2}):(\\d{2}))`, "u"));
    const clock = (m: RegExpMatchArray) => (m[1] ? toTime(m[1], m[2], m[3]) : toTime(m[4]!, m[5], undefined));
    const after = at("after|from|since|بعد|من");
    if (after) conditions.push({ signal: "local_time", op: ">=", value: clock(after) });
    const before = at("before|until|till|قبل|حتي");
    if (before) conditions.push({ signal: "local_time", op: "<", value: clock(before) });
    timed = Boolean(after || before);
  }

  const DEGREES = "(?:°\\s*c?|degrees?(?: celsius)?|deg|celsius|درجه(?: مييويه)?|درجات|مييويه)";
  const orMore = lower.match(new RegExp(`(-?\\d{1,2})\\s*${DEGREES}?\\s*(?:c\\b)?\\s*(?:or (?:more|above|hotter|higher|over)|and (?:above|over)|او اكثر|او اعلي|فما فوق|وما فوق)`, "u"));
  const hot = orMore ? null : lower.match(new RegExp(`(above|over|more than|higher than|hotter than|warmer than|exceeds?|reaches|hits|at least|>=|>|فوق|اعلي من|اكثر من|احر من|تتجاوز|يتجاوز|تزيد عن|تتعدي)\\s*(-?\\d{1,2})(?![\\d:])\\s*(?:${DEGREES}|c\\b)?`, "u"));
  const cold = lower.match(new RegExp(`(below|under|less than|lower than|colder than|cooler than|at most|<=|<|تحت|اقل من|ادني من|ابرد من)\\s*(-?\\d{1,2})\\s*(?:${DEGREES}|c\\b)`, "u"));
  if (orMore) conditions.unshift({ signal: "temperature_c", op: ">=", value: Number(orMore[1]) });
  else if (hot) conditions.unshift({ signal: "temperature_c", op: /^(?:at least|reaches|hits|>=)$/.test(hot[1]!) ? ">=" : ">", value: Number(hot[2]) });
  else if (/\b(?:it'?s|it is|it gets|weather is|is) (?:very |too )?hot\b|\bhot (?:days?|weather)\b|الجو حار|الطقس حار|الحر الشديد/u.test(lower)) conditions.unshift({ signal: "temperature_c", op: ">", value: 35 });
  if (cold) conditions.push({ signal: "temperature_c", op: /^(?:at most|<=)$/.test(cold[1]!) ? "<=" : "<", value: Number(cold[2]) });
  else if (/\b(?:it'?s|it is|it gets|weather is) (?:very |too )?cold\b|\bcold (?:days?|weather)\b|الجو بارد|الطقس بارد/u.test(lower)) conditions.push({ signal: "temperature_c", op: "<", value: 20 });
  if (!timed) {
    const part = DAY_PARTS.find(([words]) => words.test(lower));
    if (part) conditions.push({ signal: "local_time", op: ">=", value: part[1] }, { signal: "local_time", op: "<", value: part[2] });
  }

  const RAIN = "rain(?:s|ing|y)?|المطر|مطر|امطار|تمطر|ممطر";
  if (new RegExp(`(?<![\\p{L}])(?:${RAIN})(?![\\p{L}])`, "u").test(lower)) conditions.push({ signal: "rain", op: "==", value: !turnedRound(lower, RAIN) && !/لا تمطر/.test(lower) });

  const WEEKEND = "weekends?|نهايه الاسبوع|عطله الاسبوع|عطله نهايه الاسبوع|الويكند";
  const weekend = new RegExp(`(?<![\\p{L}])(?:${WEEKEND})(?![\\p{L}])`, "u").test(lower);
  const day = lower.match(DAY_LIST);
  if (weekend) conditions.push({ signal: "is_weekend", op: "==", value: !turnedRound(lower, WEEKEND) });
  else if (/\bweekdays?\b|\bworking days?\b|ايام العمل|ايام الدوام/u.test(lower)) conditions.push({ signal: "is_weekend", op: "==", value: false });
  else if (day) {
    const days = DAY_WORDS.filter(([, words]) => new RegExp(words, "u").test(day[1]!)).map(([code]) => code);
    conditions.push({ signal: "weekday", op: days.length > 1 ? "includes" : "==", value: days.join(",") });
  }

  const match = text.match(/when\s+(.+?)\s+(wins?|loses?|draws?)\b/i) ?? text.match(/^\s*(.+?)\s+(wins|loses|draws)\s*$/i);
  if (match) {
    const outcome = /win/i.test(match[2]!) ? "win" : /lose/i.test(match[2]!) ? "loss" : "draw";
    conditions.push({ signal: "match_result", op: "==", value: `${outcome}:${match[1]!.replace(/^the\s+/i, "").trim().toLowerCase()}` });
  }
  const event = text.match(/(?:during\s+)?(gitex|dubai shopping festival|dsf|dubai summer surprises|\bexpo\b|formula 1|\bf1\b|new year'?s eve|\beid(?: al[- ]\w+)?|national day)/i);
  if (event && (/during\s/i.test(event[0]) || /\bis on\b/i.test(text))) conditions.push({ signal: "event_active", op: "==", value: event[1]!.toLowerCase() });

  const action: TriggerAction = /\b(pause|stop|hide|don'?t show|do not show)\b/i.test(whole) || /(?<![\p{L}])(?:اوقف|ايقاف|اوقفوا|لا تعرض|توقف)(?![\p{L}])/u.test(whole) ? "pause"
    : /\b(boost|more often|increase|double|twice)\b/i.test(whole) || /(?<![\p{L}])(?:ضاعف|زد|بتكرار)(?![\p{L}])|اكثر(?! من|\s*\d)(?<!او اكثر)/u.test(whole) ? "boost" : "show";
  const creative = text.match(/(?:show|play|run|boost|pause|stop)\s+(.+?)\s+(?:ad|creative|video|spot)\b/i);
  if (!conditions.length) {
    unmatched.push(text);
    return { rule: null, unmatched };
  }
  const validated = validateRule({ name: ruleName(text), text, action, creativeName: creative ? creative[1] : null, conditions, cooldownMinutes: 30 });
  return validated.ok ? { rule: validated.rule, unmatched } : { rule: null, unmatched: [text, ...validated.errors] };
}

/** A rule's hours when they run past midnight: "between 22:00 and 04:00" is from 22:00 on, or until 04:00. */
function overnight(conditions: Condition[]): { from: Condition; until: Condition } | null {
  const times = conditions.filter((condition) => condition.signal === "local_time" && typeof condition.value === "string");
  const from = times.find((condition) => condition.op === ">=" || condition.op === ">");
  const until = times.find((condition) => condition.op === "<" || condition.op === "<=");
  if (times.length !== 2 || !from || !until) return null;
  const start = timeToMinutes(String(from.value));
  const end = timeToMinutes(String(until.value));
  return start !== null && end !== null && start > end ? { from, until } : null;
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
  // Hours past midnight hold before midnight or after it, never both at once.
  const night = overnight(rule.conditions);
  if (night) {
    const pair = results.filter((result) => result.condition === night.from || result.condition === night.until);
    if (pair.some((result) => result.met)) for (const result of pair) { result.met = true; result.reason = "Met"; }
  }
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
    case "is_weekend": return yes === (op !== "!=") ? "it's the weekend" : "it isn't the weekend";
    case "after_sunset": return yes === (op !== "!=") ? "it's after sunset" : "it's before sunset";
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
  return `${what} when ${parts.join(" and ")}${times.length ? " (the screen's local time)" : ""}.`;
}
