import { useEffect, useState } from "react";
import { availability } from "@/lib/market-client";
import { t } from "@/lib/site-lang";

/** The longest stretch the date filter checks, so a filter never asks the server for a year of days. */
const MAX_DAYS = 92;

/**
 * Which screens are not free on every day from `from` to `to`, from the brand's
 * free-days check (POST /api/market/availability, one month and up to 100
 * screens a call, one country at a time). Nothing is guessed: when the check
 * can't run, `busy` stays null and the page shows every screen with a note.
 */
export function useBusyOnDates(screens: Array<{ id: string; name: string; country: string }>, from: string, to: string, enabled: boolean) {
  const [busy, setBusy] = useState<Set<string> | null>(null);
  const [note, setNote] = useState("");
  const key = screens.map((s) => s.id).join(",");
  useEffect(() => {
    setBusy(null);
    setNote("");
    if (!enabled || !from || !to || to < from || !screens.length) return;
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
    if (!Number.isFinite(days)) return;
    if (days > MAX_DAYS) { setNote(t("Pick up to 3 months to check free dates.")); return; }
    let live = true;
    setNote(t("Checking which screens are free on those dates."));
    const months: string[] = [];
    for (let m = from.slice(0, 7); m <= to.slice(0, 7);) {
      months.push(m);
      const [y, mo] = m.split("-").map(Number) as [number, number];
      m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
    }
    const byCountry = new Map<string, typeof screens>();
    for (const s of screens) byCountry.set(s.country, [...(byCountry.get(s.country) ?? []), s]);
    const calls: Array<Promise<string[]>> = [];
    for (const group of byCountry.values()) {
      for (let i = 0; i < group.length; i += 100) {
        const chunk = group.slice(i, i + 100);
        const names = new Map<string, string[]>();
        for (const s of chunk) names.set(s.name, [...(names.get(s.name) ?? []), s.id]);
        for (const month of months) {
          calls.push(availability(chunk.map((s) => s.id), month).then((reply) => reply.days
            .filter((d) => d.date >= from && d.date <= to)
            // Newer servers name the screens by id too; older ones only by name.
            .flatMap((d) => d.notFreeIds ?? d.notFree.flatMap((name) => names.get(name) ?? []))));
        }
      }
    }
    Promise.all(calls)
      .then((lists) => { if (live) { setBusy(new Set(lists.flat())); setNote(""); } })
      .catch(() => { if (live) { setBusy(null); setNote(t("Couldn't check those dates just now, so every screen is shown.")); } });
    return () => { live = false; };
  }, [key, from, to, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return { busy, note };
}
