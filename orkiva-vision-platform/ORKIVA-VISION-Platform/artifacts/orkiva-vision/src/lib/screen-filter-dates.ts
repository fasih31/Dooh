import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "@/lib/api-url";
import { t } from "@/lib/site-lang";

/**
 * Free screens by day, for the date picker and the date filter.
 *
 * One request answers, for up to 62 days and a list of screens, how many have a
 * free slot on each day and which are free on every one of those days
 * (POST /api/market/availability/days for brands, GET /api/public/availability
 * on the public site). Nothing is guessed: when a check can't run, the filter
 * shows every screen with a note, and the calendar shows no shading.
 */

export type FreeDaysReply = {
  from: string;
  to: string;
  today: string;
  /** Screens counted: the bookable ones among those asked about. */
  total: number;
  days: Array<{ date: string; free: number; past: boolean }>;
  /** Screens free on every day asked about. */
  free: string[];
  /** Screens counted that are full or closed on at least one of those days. */
  full: string[];
};
export type FreeDaysLoad = (input: { from: string; to: string; screens?: string[] }) => Promise<FreeDaysReply>;

/** The public site's count: listed screens only, rate limited, no prices or booking details. */
export const publicFreeDays: FreeDaysLoad = async ({ from, to, screens }) => {
  const query = new URLSearchParams({ from, to });
  if (screens?.length) query.set("screens", screens.join(","));
  const response = await fetch(apiUrl(`/api/public/availability?${query.toString().replace(/%2C/g, ",")}`), { headers: { accept: "application/json" } });
  const body = (await response.json().catch(() => ({}))) as Partial<FreeDaysReply> & { error?: string };
  if (!response.ok || !Array.isArray(body.days)) throw new Error(body.error ?? "Couldn't check free days");
  return body as FreeDaysReply;
};

/** The longest stretch one request covers; longer stretches are asked in parts. */
const SPAN = 62;
/** Screens named in one request. */
const CHUNK = 300;
/** The longest stretch the date filter checks, so a filter never asks the server for a year of days. */
const MAX_DAYS = 92;
const DAY = 86_400_000;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const span = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Answers already asked for, for a minute, so moving between months and back doesn't ask again. */
const cache = new Map<string, { at: number; reply: Promise<FreeDaysReply> }>();
function cached(load: FreeDaysLoad, key: string, input: { from: string; to: string; screens?: string[] }) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.reply;
  const reply = load(input);
  cache.set(key, { at: Date.now(), reply });
  reply.catch(() => cache.delete(key));
  if (cache.size > 60) cache.delete(cache.keys().next().value!);
  return reply;
}

/** Every request a stretch and a list of screens need: parts of at most 62 days and 300 screens. */
function ask(load: FreeDaysLoad, scope: string, ids: string[], from: string, to: string) {
  const calls: Array<Promise<FreeDaysReply>> = [];
  for (let start = from; start <= to; start = addDays(start, SPAN)) {
    const end = span(start, to) >= SPAN ? addDays(start, SPAN - 1) : to;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      calls.push(cached(load, `${scope}|${start}|${end}|${chunk.join(",")}`, { from: start, to: end, screens: chunk }));
    }
  }
  return Promise.all(calls);
}

/**
 * Which screens are not free on every day from `from` to `to`. Screens the check
 * doesn't count (not taking bookings) are left as they are.
 */
export function useBusyOnDates(load: FreeDaysLoad, scope: string, screens: string[], from: string, to: string, enabled: boolean) {
  const [busy, setBusy] = useState<Set<string> | null>(null);
  const [note, setNote] = useState("");
  const key = useMemo(() => [...screens].sort().join(","), [screens]);
  useEffect(() => {
    setBusy(null);
    setNote("");
    if (!enabled || !from || !to || to < from || !key) return;
    const days = span(from, to);
    if (!Number.isFinite(days)) return;
    if (days > MAX_DAYS) { setNote(t("Pick up to 3 months to check free dates.")); return; }
    let live = true;
    setNote(t("Checking which screens are free on those dates."));
    ask(load, scope, key.split(","), from, to)
      .then((replies) => { if (live) { setBusy(new Set(replies.flatMap((r) => r.full))); setNote(""); } })
      .catch(() => { if (live) { setBusy(null); setNote(t("Couldn't check those dates just now, so every screen is shown.")); } });
    return () => { live = false; };
  }, [load, scope, key, from, to, enabled]);
  return { busy, note };
}

export type DayCounts = {
  /** Screens with a free slot on a day, once known. */
  free: Map<string, number>;
  /** Screens counted. */
  total: number;
  loading: boolean;
  failed: boolean;
};

/** How many of these screens are free on each day of the months shown in the date picker, loaded when it opens and when the month changes. */
export function useDayCounts(load: FreeDaysLoad | undefined, scope: string, screens: string[], months: string[], enabled: boolean): DayCounts | null {
  const [state, setState] = useState<DayCounts | null>(null);
  const key = useMemo(() => [...screens].sort().join(","), [screens]);
  const range = months.length ? `${months[0]}-01|${lastDay(months[months.length - 1]!)}` : "";
  useEffect(() => {
    if (!load || !enabled || !range) { setState(null); return; }
    if (!key) { setState({ free: new Map(), total: 0, loading: false, failed: false }); return; }
    let live = true;
    const [from, to] = range.split("|") as [string, string];
    setState((now) => ({ free: now?.free ?? new Map(), total: now?.total ?? 0, loading: true, failed: false }));
    ask(load, scope, key.split(","), from, to)
      .then((replies) => {
        if (!live) return;
        // Parts of the list add up; parts of the stretch each hold their own days.
        const free = new Map<string, number>();
        const totals = new Map<string, number>();
        for (const reply of replies) {
          for (const d of reply.days) free.set(d.date, (free.get(d.date) ?? 0) + d.free);
          totals.set(reply.from, (totals.get(reply.from) ?? 0) + reply.total);
        }
        setState({ free, total: Math.max(0, ...totals.values()), loading: false, failed: false });
      })
      .catch(() => { if (live) setState({ free: new Map(), total: 0, loading: false, failed: true }); });
    return () => { live = false; };
  }, [load, scope, key, range, enabled]);
  return state;
}

function lastDay(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

/** A day's state in the date picker: fully booked when no screen is free, few when only a handful are. */
export function dayState(counts: DayCounts | null | undefined, date: string): "full" | "few" | "" {
  if (!counts || counts.total <= 0 || (counts.loading && !counts.free.size)) return "";
  const free = counts.free.get(date);
  if (free === undefined) return "";
  if (free === 0) return "full";
  return free < counts.total && free <= Math.max(1, Math.floor(counts.total / 3)) ? "few" : "";
}
