import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { siteLang, t, tf } from "@/lib/site-lang";
import { countText } from "@/lib/site-count";
import { dayState, type DayCounts } from "@/lib/screen-filter-dates";

/**
 * A date range calendar: two months side by side on a computer, one on a phone,
 * right to left in Arabic, with past days switched off. The first tap picks the
 * first day and the second the last day; arrow keys move between days.
 * Dates are yyyy-mm-dd strings, in the browser's own calendar.
 *
 * With `counts`, a day on which none of the screens being looked at has a free
 * slot is struck through as fully booked, and a day with only a few free has a
 * small dot. Those days can still be picked; the line under the calendar says so.
 * `onMonths` hears which months are shown, so the counts load for them.
 *
 * With `every` (a booking, where each picked screen must be free) a day is struck when any of them is taken.
 * With `lengths` the quick choices set how long it runs, from the first day already picked or the earliest one.
 */

const MAX_DAYS = 92;
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (value: string) => { const [y, m, d] = value.split("-").map(Number) as [number, number, number]; return new Date(y, m - 1, d); };
const addDays = (value: string, n: number) => { const d = parse(value); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (month: string, n: number) => { const [y, m] = month.split("-").map(Number) as [number, number]; const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);
const locale = () => (siteLang() === "ar" ? "ar-AE-u-nu-latn" : "en-GB");

/** The week starts on Sunday, as most Gulf calendars do. */
const WEEK_START = 0;

function monthDays(month: string): Array<string | null> {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const first = new Date(y, m - 1, 1);
  const count = new Date(y, m, 0).getDate();
  const blanks = (first.getDay() - WEEK_START + 7) % 7;
  return [...Array.from({ length: blanks }, () => null), ...Array.from({ length: count }, (_, i) => `${month}-${pad(i + 1)}`)];
}

export function DateRangePicker({ from, to, min, months, onChange, counts, onMonths, every, lengths, today }: {
  from: string; to: string; min: string; months: 1 | 2; onChange: (from: string, to: string) => void;
  counts?: DayCounts | null; onMonths?: (months: string[]) => void; every?: boolean; lengths?: boolean; today?: string;
}) {
  const [view, setView] = useState(() => (from || min).slice(0, 7));
  const [focus, setFocus] = useState(() => from || min);
  const [hover, setHover] = useState("");
  const grid = useRef<HTMLDivElement | null>(null);
  const moved = useRef(false);
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  const minMonth = min.slice(0, 7);
  const shown = useMemo(() => Array.from({ length: months }, (_, i) => addMonths(view, i)), [view, months]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2023, 0, 1 + ((i + WEEK_START) % 7)); // 1 Jan 2023 was a Sunday
    return { short: d.toLocaleDateString(locale(), { weekday: siteLang() === "ar" ? "narrow" : "short" }), long: d.toLocaleDateString(locale(), { weekday: "long" }) };
  }), []);
  const monthTitle = (month: string) => parse(`${month}-01`).toLocaleDateString(locale(), { month: "long", year: "numeric" });
  const fullDate = (value: string) => parse(value).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const shownKey = shown.join(",");
  const tell = useRef(onMonths);
  tell.current = onMonths;
  useEffect(() => { tell.current?.(shownKey.split(",")); }, [shownKey]);
  // Dates set from outside (a plan, other free dates, a start moved for approval) bring their month into view.
  useEffect(() => { if (from && !shownKey.split(",").includes(from.slice(0, 7))) { setView(from.slice(0, 7)); setFocus(from); } }, [from]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view < minMonth) setView(minMonth); }, [minMonth]); // eslint-disable-line react-hooks/exhaustive-deps
  const stateOf = (day: string) => {
    if (!every) return dayState(counts, day);
    const free = counts?.free.get(day);
    return counts && counts.total > 0 && free !== undefined && free < counts.total ? "full" : "";
  };
  const anyFull = Boolean(counts && shown.some((m) => monthDays(m).some((d) => d && d >= min && stateOf(d) === "full")));
  const anyFew = Boolean(counts && shown.some((m) => monthDays(m).some((d) => d && d >= min && stateOf(d) === "few")));

  // After an arrow key, move keyboard focus to the new day.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, view]);

  const pick = (day: string) => {
    if (day < min) return;
    if (!from || to || day < from) { onChange(day, ""); return; }
    if (daysBetween(from, day) > MAX_DAYS) { onChange(from, addDays(from, MAX_DAYS)); return; }
    onChange(from, day);
  };
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, day: string) => {
    const step: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 7, ArrowUp: -7 };
    let next = "";
    if (event.key in step) next = addDays(day, step[event.key]!);
    else if (event.key === "PageDown") next = addDays(day, 30);
    else if (event.key === "PageUp") next = addDays(day, -30);
    else if (event.key === "Home") next = addDays(day, -((parse(day).getDay() - WEEK_START + 7) % 7));
    else if (event.key === "End") next = addDays(day, 6 - ((parse(day).getDay() - WEEK_START + 7) % 7));
    else return;
    event.preventDefault();
    if (next < min) next = min;
    moved.current = true;
    const month = next.slice(0, 7);
    if (month < view) setView(month);
    else if (month > addMonths(view, months - 1)) setView(addMonths(month, -(months - 1)));
    setFocus(next);
  };
  // Until the last day is picked, the range follows the pointer so the person sees what they will get.
  const end = to || (from && hover && hover >= from && daysBetween(from, hover) <= MAX_DAYS ? hover : "");
  const first = from && from >= min ? from : min;
  const presets = lengths ? [
    { key: "week", label: t("1 week"), from: first, to: addDays(first, 6) },
    { key: "two", label: t("2 weeks"), from: first, to: addDays(first, 13) },
    { key: "month", label: t("1 month"), from: first, to: addDays(first, 29) },
  ] : [
    { key: "week", label: t("Next 7 days"), from: min, to: addDays(min, 6) },
    { key: "two", label: t("Next 2 weeks"), from: min, to: addDays(min, 13) },
    { key: "month", label: t("Next 30 days"), from: min, to: addDays(min, 29) },
  ];
  const focusInView = shown.some((m) => focus.startsWith(m));
  const tabDay = focusInView ? focus : (shown[0]! < minMonth ? min : shown[0] === minMonth ? min : `${shown[0]}-01`);
  const nights = from && to ? daysBetween(from, to) + 1 : 0;
  const Prev = rtl ? ChevronRight : ChevronLeft;
  const Next = rtl ? ChevronLeft : ChevronRight;

  return (
    <div className="drp" data-testid="date-range-picker">
      <div className="drp-presets" role="group" aria-label={t("Quick dates")}>
        {presets.map((p) => (
          <button key={p.key} type="button" className="sf-chip" aria-pressed={from === p.from && to === p.to} onClick={() => { onChange(p.from, p.to); setView(p.from.slice(0, 7)); setFocus(p.from); }} data-testid={`dates-${p.key}`}>{p.label}</button>
        ))}
      </div>
      <p className="drp-status" aria-live="polite" data-testid="dates-status">
        {!from ? t("Pick the first day.") : !to ? t("Now pick the last day.") : tf("{days} picked", { days: countText(nights, "day") })}
      </p>
      <div className="drp-months" ref={grid} onMouseLeave={() => setHover("")}>
        {shown.map((month, index) => (
          <div key={month} className="drp-month">
            <div className="drp-head">
              {index === 0 ? (
                <button type="button" className="sf-icon-button" onClick={() => setView(addMonths(view, -1))} disabled={view <= minMonth} aria-label={t("Previous month")} data-testid="dates-prev"><Prev size={18} /></button>
              ) : <span className="drp-spacer" />}
              <h3 className="drp-title" aria-live="polite">{monthTitle(month)}</h3>
              {index === shown.length - 1 ? (
                <button type="button" className="sf-icon-button" onClick={() => setView(addMonths(view, 1))} aria-label={t("Next month")} data-testid="dates-next"><Next size={18} /></button>
              ) : <span className="drp-spacer" />}
            </div>
            <div className="drp-grid" role="grid" aria-label={monthTitle(month)}>
              <div className="drp-row" role="row">
                {weekdays.map((w) => <span key={w.long} className="drp-weekday" role="columnheader" aria-label={w.long}><abbr title={w.long}>{w.short}</abbr></span>)}
              </div>
              {chunk(monthDays(month), 7).map((week, w) => (
                <div key={w} className="drp-row" role="row">
                  {week.map((day, i) => {
                    if (!day) return <span key={`b${i}`} className="drp-blank" role="gridcell" />;
                    const past = day < min;
                    const isStart = day === from;
                    const isEnd = day === end && Boolean(end);
                    const inRange = Boolean(from && end && day > from && day < end);
                    const state = past ? "" : stateOf(day);
                    const stateWords = state === "full" ? (every ? t("Taken on a screen you picked") : t("Fully booked")) : state === "few" ? t("Only a few screens free") : "";
                    return (
                      <span key={day} role="gridcell" className={`drp-cell${inRange ? " is-range" : ""}${isStart && end ? " is-from" : ""}${isEnd && day !== from ? " is-to" : ""}`}>
                        <button type="button" className={`drp-day${isStart || isEnd ? " is-picked" : ""}${day === (today ?? min) ? " is-today" : ""}${state ? ` is-${state}` : ""}`} data-day={day} data-state={state || undefined}
                          disabled={past} aria-disabled={past} aria-pressed={isStart || (isEnd && Boolean(to))} aria-label={stateWords ? `${fullDate(day)}, ${stateWords}` : fullDate(day)}
                          tabIndex={day === tabDay ? 0 : -1} onClick={() => { setFocus(day); pick(day); }} onKeyDown={(e) => onKey(e, day)}
                          onMouseEnter={() => setHover(day)} onFocus={() => setFocus(day)}>
                          <span className="drp-num">{Number(day.slice(8))}</span>
                          {state === "few" && <span className="drp-dot" aria-hidden />}
                        </button>
                      </span>
                    );
                  })}
                  {week.length < 7 && Array.from({ length: 7 - week.length }, (_, i) => <span key={`e${i}`} className="drp-blank" role="gridcell" />)}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {counts && (
        <div className="drp-legend" aria-live="polite" data-testid="dates-legend">
          {counts.loading ? <p className="drp-hint">{t("Checking which days are free…")}</p>
            : counts.failed ? <p className="drp-hint">{t("Couldn't check free days just now. Every day can still be picked.")}</p>
              : counts.total === 0 ? null
                : <>
                  {(anyFull || anyFew) && <p className="drp-keys">
                    {anyFull && <span className="drp-key"><span className="drp-day is-full is-sample" aria-hidden><span className="drp-num">7</span></span>{every ? t("Taken on a screen you picked") : t("Fully booked")}</span>}
                    {anyFew && <span className="drp-key"><span className="drp-day is-few is-sample" aria-hidden><span className="drp-num">8</span><span className="drp-dot" /></span>{t("Only a few free")}</span>}
                  </p>}
                  {anyFull && !every && <p className="drp-hint" data-testid="dates-hint">{t("Struck days have no free slot on any screen in your list. You can still pick them, but no screen will show for them.")}</p>}
                </>}
        </div>
      )}
    </div>
  );
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
