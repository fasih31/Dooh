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
  what: "file" | "name" | "words" | "screens" | "dates" | "hours" | "website" | "moment" | "live";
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

const day = (iso: string) => iso.slice(0, 10);
const hoursText = (hours?: { start: string; end: string }) => (hours ? `${hours.start} to ${hours.end} daily` : "All day");

/** Everything that differs between the refused ad and the new one, most important first. */
export function adChanges(before: AdSnapshot, after: AdSnapshot): AdChange[] {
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
  if (before.landingUrl !== after.landingUrl) changes.push({ what: "website", label: "Website behind the QR codes", before: before.landingUrl ?? "None", after: after.landingUrl ?? "None" });
  const beforeIds = new Set(before.screens.map((s) => s.id));
  const afterIds = new Set(after.screens.map((s) => s.id));
  const added = after.screens.filter((s) => !beforeIds.has(s.id)).map((s) => s.name);
  const removed = before.screens.filter((s) => !afterIds.has(s.id)).map((s) => s.name);
  if (added.length || removed.length) changes.push({ what: "screens", label: "Screens", added, removed });
  if (day(before.validFrom) !== day(after.validFrom) || day(before.validTo) !== day(after.validTo)) {
    changes.push({ what: "dates", label: "Dates", before: `${day(before.validFrom)} to ${day(before.validTo)}`, after: `${day(after.validFrom)} to ${day(after.validTo)}` });
  }
  if (hoursText(before.dailyHours) !== hoursText(after.dailyHours)) changes.push({ what: "hours", label: "Daily hours", before: hoursText(before.dailyHours), after: hoursText(after.dailyHours) });
  return changes;
}
