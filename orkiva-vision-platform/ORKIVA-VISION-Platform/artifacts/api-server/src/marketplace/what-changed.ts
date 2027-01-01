/**
 * "What changed": when a brand sends an ad again after the regulator refused
 * it, the reviewer sees the refusal note next to exactly what is different,
 * so a second review takes a minute instead of a full read.
 *
 * Both ads are stored and never edited, so the changes are worked out once,
 * when the new ad is sent, and kept with it.
 */

export type WordPart = { text: string; kind: "same" | "added" | "removed" };

export type AdChange = {
  what: "file" | "name" | "words" | "screens" | "dates" | "hours" | "website" | "moment" | "live" | "permit";
  label: string;
  before?: string;
  after?: string;
  /** For the words on the ad: each word, kept, added or taken out. */
  parts?: WordPart[];
  added?: string[];
  removed?: string[];
};

/** What is compared: the parts of an ad a reviewer judges. */
export type AdSnapshot = {
  title: string;
  copy: string;
  sha256: string;
  creativeId: string;
  mime: string;
  screens: Array<{ id: string; name: string }>;
  validFrom: string;
  validTo: string;
  dailyHours?: { start: string; end: string };
  landingUrl?: string;
  moment?: string;
  liveLine?: string;
  /** The ad permit's number. */
  adPermit?: string;
};

export type FixOf = {
  id: string;
  title: string;
  /** The regulator's reason for refusing the earlier ad. */
  note: string;
  refusedBy: string;
  refusedAt: string;
  /** The earlier file, so the reviewer can see both. */
  before: { creativeId: string; mime: string };
  changes: AdChange[];
  /** True when the file itself is the same as the refused one. */
  sameFile: boolean;
  /** The brand's own words on what they changed. */
  brandNote?: string;
  /** The same ad, changed after the reviewer asked for changes (not refused): note, refusedBy and refusedAt are the request. */
  asked?: boolean;
};

const MAX_WORDS = 160;
const tokens = (text: string) => text.trim().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);

/** Word by word, the longest common run kept, the rest marked added or taken out. */
export function wordDiff(before: string, after: string): WordPart[] {
  const a = tokens(before);
  const b = tokens(after);
  const table: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const parts: WordPart[] = [];
  const push = (text: string, kind: WordPart["kind"]) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += ` ${text}`;
    else parts.push({ text, kind });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { push(a[i]!, "same"); i += 1; j += 1; }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) { push(a[i]!, "removed"); i += 1; }
    else { push(b[j]!, "added"); j += 1; }
  }
  while (i < a.length) { push(a[i]!, "removed"); i += 1; }
  while (j < b.length) { push(b[j]!, "added"); j += 1; }
  return parts;
}

/** Date and, where it matters, time of day in the screens' own time zone, like 2026-12-20 14:00. */
function localParts(iso: string, timeZone: string): { date: string; time: string } {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return { date: iso.slice(0, 10), time: "00:00" };
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** The booked window as text. Times are shown only when one of the ends is not at midnight. */
export function windowText(from: string, to: string, withTime: boolean, timeZone: string): string {
  const a = localParts(from, timeZone);
  const b = localParts(to, timeZone);
  return withTime ? `${a.date} ${a.time} to ${b.date} ${b.time}` : `${a.date} to ${b.date}`;
}
const hoursText = (hours?: { start: string; end: string }) => (hours ? `${hours.start} to ${hours.end} daily` : "All day");

/** Everything that differs between the refused ad and the new one, most important first. */
export function adChanges(before: AdSnapshot, after: AdSnapshot, timeZone = "Asia/Dubai"): AdChange[] {
  const changes: AdChange[] = [];
  if (before.sha256 !== after.sha256) {
    changes.push({ what: "file", label: before.mime.split("/")[0] === after.mime.split("/")[0] ? "New file" : `New file, now a ${after.mime.startsWith("video/") ? "video" : "picture"}` });
  }
  if (before.copy.trim() !== after.copy.trim()) {
    changes.push({ what: "words", label: "Words on the ad", before: before.copy, after: after.copy, parts: wordDiff(before.copy, after.copy) });
  }
  if (before.title.trim() !== after.title.trim()) changes.push({ what: "name", label: "Name", before: before.title, after: after.title });
  if (before.liveLine !== after.liveLine) changes.push({ what: "live", label: "Live text over the ad", before: before.liveLine ?? "None", after: after.liveLine ?? "None" });
  if (before.moment !== after.moment) changes.push({ what: "moment", label: "When it plays", before: before.moment ?? "All the time", after: after.moment ?? "All the time" });
  if ((before.adPermit ?? "") !== (after.adPermit ?? "")) changes.push({ what: "permit", label: "Ad permit number", before: before.adPermit ?? "None", after: after.adPermit ?? "None" });
  if (before.landingUrl !== after.landingUrl) changes.push({ what: "website", label: "Website behind the QR codes", before: before.landingUrl ?? "None", after: after.landingUrl ?? "None" });
  const beforeIds = new Set(before.screens.map((s) => s.id));
  const afterIds = new Set(after.screens.map((s) => s.id));
  const added = after.screens.filter((s) => !beforeIds.has(s.id)).map((s) => s.name);
  const removed = before.screens.filter((s) => !afterIds.has(s.id)).map((s) => s.name);
  if (added.length || removed.length) changes.push({ what: "screens", label: "Screens", added, removed });
  // Whole timestamps are compared, so moving only the start or end time counts as a change.
  if (Date.parse(before.validFrom) !== Date.parse(after.validFrom) || Date.parse(before.validTo) !== Date.parse(after.validTo)) {
    const stamps = [before.validFrom, before.validTo, after.validFrom, after.validTo];
    const sameDays = windowText(before.validFrom, before.validTo, false, timeZone) === windowText(after.validFrom, after.validTo, false, timeZone);
    const withTime = sameDays || stamps.some((iso) => localParts(iso, timeZone).time !== "00:00");
    changes.push({ what: "dates", label: "Dates", before: windowText(before.validFrom, before.validTo, withTime, timeZone), after: windowText(after.validFrom, after.validTo, withTime, timeZone) });
  }
  if (hoursText(before.dailyHours) !== hoursText(after.dailyHours)) changes.push({ what: "hours", label: "Daily hours", before: hoursText(before.dailyHours), after: hoursText(after.dailyHours) });
  return changes;
}
