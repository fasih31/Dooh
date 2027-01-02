import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { siteLang, t, tf } from "@/lib/site-lang";
import { countryShortName } from "@/lib/place-catalog";
import {
  EMPTY_FILTERS, SORT_WORDS, SUGGESTION_GROUPS, activeChips, carriedFilters, carryFilters, dateRangeText, emptyFixes, facets, hasFilterQuery, money, moreCount, priceCurrency,
  priceText, readFilters, resultText, showText, suggestions, writeFilters,
  type FilterContext, type FilterItem, type FilterState, type Option, type SortKey, type Suggestion,
} from "@/lib/screen-filters";
import { DateRangePicker } from "@/components/date-range-picker";
import { useDayCounts, type FreeDaysLoad } from "@/lib/screen-filter-dates";
import { Tile } from "@/components/rows";
import { placeKind } from "@/lib/kinds";
import "./screen-filters.css";

/**
 * The screen filters used on the Screen map, the public marketplace and Book
 * screens: a bar that stays under the header while the list scrolls, with a search
 * box that suggests places and screens. On a phone one row under it says what is
 * chosen now ("Any place, any area") and opens every choice in one sheet, so the
 * screens themselves come first. On a computer each filter (Country, City, Type of
 * place, Dates, Price, More filters) opens its own small panel. Below the bar, the
 * results line says how many screens there are and which filters are on.
 */

/** Filter state kept in the address with replaceState, so links and the back button keep it. With carry, it also comes along between pages. */
export function useScreenFilters(options: { carry?: boolean } = {}): [FilterState, Dispatch<SetStateAction<FilterState>>] {
  const [state, setState] = useState<FilterState>(() => {
    if (typeof window === "undefined") return EMPTY_FILTERS;
    if (options.carry && !hasFilterQuery(window.location.search)) return carriedFilters() ?? EMPTY_FILTERS;
    return readFilters(window.location.search);
  });
  const latest = useRef(state);
  latest.current = state;
  const path = useRef(typeof window === "undefined" ? "" : window.location.pathname);
  const write = useCallback(() => {
    if (window.location.pathname !== path.current) return;
    const url = `${window.location.pathname}${writeFilters(latest.current, window.location.search)}${window.location.hash}`;
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", url);
  }, []);
  useEffect(() => { write(); if (options.carry) carryFilters(state); }, [state, write, options.carry]);
  // Closing a filter sheet with Back steps to the address from before it opened: write the filters back.
  useEffect(() => {
    const again = () => window.setTimeout(write, 0);
    window.addEventListener("popstate", again);
    return () => window.removeEventListener("popstate", again);
  }, [write]);
  return [state, setState];
}

export type ScreenFilterFeatures = {
  /** Price a day: off on the public site, where prices show only after sign-in. */
  price?: boolean;
  /** "Only screens with free slots": today's free slots (signed in) or free to book now (public). */
  free?: "today" | "now" | false;
  /** Dates: "check" filters by the brand's free-days check; "carry" keeps them for after sign-in (public site). */
  dates?: "check" | "carry" | false;
  sorts?: SortKey[];
};

type Props = {
  items: FilterItem[];
  state: FilterState;
  onChange: (next: FilterState) => void;
  resultCount: number;
  features?: ScreenFilterFeatures;
  packages?: Array<{ id: string; name: string }>;
  nearWords?: Record<string, string>;
  /** A short line under the dates: checking, or why they couldn't be checked. */
  datesNote?: string;
  searchPlaceholder?: string;
  testIds?: { root?: string; search?: string };
  /** Picking a screen in the search suggestions. Without it, the search shows that screen. */
  onPickScreen?: (id: string) => void;
  /** Extra buttons at the end of the results line (a map button, "Pick all shown"). */
  actions?: ReactNode;
  /** Free screens by day for the date picker: how to ask, and the screens the other filters leave (dates aside). */
  freeDays?: { load: FreeDaysLoad; scope: string; screens: string[] };
  /** Hears which panel opens, so a page can wait with what only that panel needs (audience groups, today's free slots). */
  onPanel?: (panel: PillKey) => void;
};
const NO_SCREENS: string[] = [];
const CHIP_KEYS = new Set(["shape", "format", "size", "free", "pkg", "box"]);
/** True when any filter is on, whichever control it sits in. */
const hasFilters = (s: FilterState) => Boolean(s.q.trim() || s.country || s.city || s.area || s.types.length || s.near.length || s.min !== null || s.max !== null || s.shape || s.format || s.size || s.free || (s.from && s.to) || s.pkg || s.box);

/** A phone or narrow window gets sheets from the bottom; wider ones get small panels under each filter. */
export function useNarrow(max = 767) {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth <= max);
  useEffect(() => {
    const check = () => setNarrow(window.innerWidth <= max);
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [max]);
  return narrow;
}

/** How far down the page's own header reaches, so the filter bar sticks right under it. */
export function useHeaderBottom() {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const header = document.querySelector<HTMLElement>(".pg-nav, body header.sticky");
      setTop(header ? Math.max(0, Math.round(header.getBoundingClientRect().height)) : 0);
    };
    measure();
    window.addEventListener("resize", measure);
    const timer = window.setTimeout(measure, 400);
    return () => { window.removeEventListener("resize", measure); window.clearTimeout(timer); };
  }, []);
  return top;
}

const focusables = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>("button:not([disabled]), select, input:not([disabled]), [href], [tabindex]:not([tabindex='-1'])")].filter((el) => el.offsetParent !== null || el === document.activeElement);

/**
 * A small panel under its filter on a computer, a sheet from the bottom on a phone.
 * Escape, Back, the close button and a tap outside close it; focus stays inside and goes back to the filter after.
 */
function Panel({ open, onClose, anchor, title, children, footer, narrow, width = 380, tall = 460, id, testId }: {
  open: boolean; onClose: () => void; anchor: RefObject<HTMLElement | null>; title: string; children: ReactNode; footer: ReactNode; narrow: boolean; width?: number;
  /** About how tall the panel wants to be on a computer, so it can move up when there is no room under its filter. */
  tall?: number; id: string; testId?: string;
}) {
  const panel = useRef<HTMLDivElement | null>(null);
  const pushed = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const [place, setPlace] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    setHost((anchor.current?.closest(".pg-site") as HTMLElement | null) ?? document.body);
    if (narrow) { setPlace(null); return; }
    const position = () => {
      const pageWidth = document.documentElement.clientWidth; // without the scrollbar
      const box = anchor.current?.getBoundingClientRect();
      if (!box) return;
      const w = Math.min(width, pageWidth - 24);
      const rtl = document.documentElement.dir === "rtl";
      let left = rtl ? box.right - w : box.left;
      left = Math.max(12, Math.min(left, pageWidth - w - 12));
      // Under the filter when there is room; otherwise moved up so the whole panel shows.
      const room = Math.min(tall, window.innerHeight - 24);
      const top = window.innerHeight - (box.bottom + 8) - 16 >= room ? box.bottom + 8 : Math.max(12, window.innerHeight - room - 12);
      setPlace({ top, left, width: w, maxHeight: window.innerHeight - top - 12 });
    };
    // Follow the filter while the page moves under it (scrolling, or the list growing and shrinking as filters change).
    let frame = 0;
    let last = "";
    const follow = () => {
      const box = anchor.current?.getBoundingClientRect();
      const key = box ? `${Math.round(box.left)},${Math.round(box.bottom)},${window.innerWidth},${window.innerHeight}` : "";
      if (key !== last) { last = key; position(); }
      frame = window.requestAnimationFrame(follow);
    };
    follow();
    return () => window.cancelAnimationFrame(frame);
  }, [open, narrow, width, tall, anchor]);
  useEffect(() => {
    if (!open) return;
    const before = anchor.current;
    // One step in the history while it is open, so the phone's Back button closes it instead of leaving the page.
    window.history.pushState({ ...(window.history.state ?? {}), screenFilters: true }, "", window.location.href);
    pushed.current = true;
    const onPop = () => { pushed.current = false; close.current(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close.current(); return; }
      if (event.key !== "Tab" || !panel.current) return;
      const list = focusables(panel.current);
      if (!list.length) return;
      const first = list[0]!, last = list[list.length - 1]!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      if (!narrow) close.current();
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    const overflow = document.body.style.overflow;
    if (narrow) document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      const root = panel.current;
      if (!root) return;
      (root.querySelector<HTMLElement>("[data-autofocus]") ?? focusables(root)[0])?.focus({ preventScroll: true });
    }, 30);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      document.body.style.overflow = overflow;
      if (pushed.current && window.history.state?.screenFilters) { pushed.current = false; window.history.back(); }
      before?.focus?.({ preventScroll: true });
    };
  }, [open, narrow, anchor]);
  if (!open || !host || (!narrow && !place)) return null;
  const labelId = `${id}-title`;
  const body = (
    <div ref={panel} id={id} className={`sf-panel ${narrow ? "is-sheet" : "is-pop"}`} role="dialog" aria-modal={narrow ? "true" : undefined} aria-labelledby={labelId} data-testid={testId}
      style={place ? { top: place.top, left: place.left, width: place.width, maxHeight: place.maxHeight } : undefined}>
      <div className="sf-panel-head">
        <h2 id={labelId} className="sf-panel-title">{title}</h2>
        <button type="button" className="sf-icon-button" onClick={onClose} aria-label={t("Close")} data-testid="button-close-filter-panel"><X size={18} /></button>
      </div>
      <div className="sf-panel-body">{children}</div>
      <div className="sf-panel-foot">{footer}</div>
    </div>
  );
  return createPortal(
    narrow
      ? <div className="sf-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>{body}</div>
      : body,
    host,
  );
}

/** One choice in a list: a radio row or a tick box row, 48px tall. */
function Choice({ on, label, count, onClick, kind = "radio", testId }: { on: boolean; label: string; count?: number; onClick: () => void; kind?: "radio" | "check"; testId?: string }) {
  return (
    <button type="button" role={kind === "radio" ? "radio" : "checkbox"} aria-checked={on} className="sf-choice" onClick={onClick} data-testid={testId}>
      <span className={`sf-mark is-${kind}`} aria-hidden>{on && (kind === "check" ? <Check size={14} strokeWidth={3} /> : <i />)}</span>
      <span className="sf-choice-label">{label}</span>
      {count !== undefined && <span className="sf-choice-count">{count}</span>}
    </button>
  );
}

function ChipGroup({ legend, options, picked, onToggle, any, testId }: { legend: string; options: Option[]; picked: string[]; onToggle: (v: string) => void; any?: () => void; testId?: string }) {
  return (
    <fieldset className="sf-group" data-testid={testId}>
      <legend className="sf-legend">{legend}</legend>
      <div className="sf-chips">
        {any && <button type="button" className="sf-chip" aria-pressed={picked.length === 0} onClick={any}>{t("Any")}</button>}
        {options.map((o) => (
          <button key={o.value} type="button" className="sf-chip" aria-pressed={picked.includes(o.value)} onClick={() => onToggle(o.value)} data-value={o.value}>
            {o.label}{o.count ? <small>{o.count}</small> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

type PillKey = "country" | "city" | "kinds" | "dates" | "price" | "more" | "all";
/** Kinds of place shown before "More places", so the sheet stays short. */
const FIRST_KINDS = 6;

/** The kinds of place with their pictures, two beside each other. Several can be on. */
function PlaceTiles({ legend, options, picked, onToggle, english, testId, first }: { legend: string; options: Option[]; picked: string[]; onToggle: (v: string) => void; /** The English word behind each choice, which picks its picture. */ english: (v: string) => string; testId: string; /** How many show before "More places". */ first?: number }) {
  const [all, setAll] = useState(false);
  const shown = all || !first || options.length <= first + 1 ? options : options.filter((o, i) => i < first || picked.includes(o.value));
  return (
    <fieldset className="sf-group">
      <legend className="sf-legend">{legend}</legend>
      <div className="sf-tiles">
        {shown.map((o) => (
          <button key={o.value} type="button" className="sf-tile" aria-pressed={picked.includes(o.value)} onClick={() => onToggle(o.value)} data-testid={`${testId}-${o.value}`}>
            <Tile kind={placeKind(english(o.value), o.value)} size={36} />
            <span className="sf-tile-name">{o.label}</span>
            {picked.includes(o.value) && <Check size={18} aria-hidden className="sf-tile-check" />}
          </button>
        ))}
      </div>
      {shown.length < options.length && <button type="button" className="sf-link" onClick={() => setAll(true)} data-testid={`${testId}-all`}>{t("More places")}</button>}
    </fieldset>
  );
}

/** One choice in the phone's sheet that says what is set and opens in place. */
function SheetFold({ label, value, open, onToggle, children, testId }: { label: string; value: string; open: boolean; onToggle: () => void; children: ReactNode; testId: string }) {
  const uid = useId();
  return (
    <div className="sf-fold">
      <button type="button" className="sf-fold-head" aria-expanded={open} aria-controls={uid} onClick={onToggle} data-testid={testId}>
        <span className="sf-fold-words"><span className="sf-fold-label">{label}</span><span className="sf-fold-value">{value}</span></span>
        <ChevronDown size={18} aria-hidden className={open ? "is-open" : undefined} />
      </button>
      {open && <div id={uid} className="sf-fold-body">{children}</div>}
    </div>
  );
}

/** A quick filter: shows its value when on ("Dubai", "Mall +1") and has its own clear button. */
function Pill({ label, value, open, onOpen, onClear, anchor, controls, testId, badge, icon }: {
  label: string; value: string; open: boolean; onOpen: () => void; onClear?: () => void; anchor: RefObject<HTMLButtonElement | null>; controls: string; testId: string; badge?: number; icon?: ReactNode;
}) {
  const on = Boolean(value) || Boolean(badge);
  return (
    <span className={`sf-pill${on ? " is-on" : ""}${open ? " is-open" : ""}`}>
      <button ref={anchor} type="button" className="sf-pill-main" onClick={onOpen} aria-expanded={open} aria-haspopup="dialog" aria-controls={controls} data-testid={testId}
        aria-label={value ? `${label}: ${value}` : badge ? tf("{name}, {n} on", { name: label, n: badge }) : label}>
        {icon}
        <bdi className="sf-pill-text">{value || label}</bdi>
        {badge ? <span className="sf-badge" aria-hidden>{badge}</span> : null}
        {!value && !badge && !icon && <ChevronDown size={15} aria-hidden className="sf-pill-chevron" />}
      </button>
      {value && onClear && (
        <button type="button" className="sf-pill-clear" onClick={onClear} aria-label={tf("Remove {name}", { name: `${label}: ${value}` })} data-testid={`${testId}-clear`}>
          <X size={15} aria-hidden />
        </button>
      )}
    </span>
  );
}

/** The search box with grouped suggestions: countries, cities, areas, places and screens, in English and Arabic. */
function SearchBox({ items, state, onChange, nearWords, placeholder, testId, onPickScreen, focusNow, onDone }: {
  items: FilterItem[]; state: FilterState; onChange: (next: FilterState) => void; nearWords?: Record<string, string>; placeholder: string; testId?: string;
  onPickScreen?: (id: string) => void; focusNow?: boolean; onDone?: () => void;
}) {
  const uid = useId().replace(/:/g, "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const list = useMemo(() => (open ? suggestions(items, state.q, nearWords) : []), [open, items, state.q, nearWords]);
  useEffect(() => { setActive(-1); }, [state.q]);
  useEffect(() => { if (focusNow) input.current?.focus(); }, [focusNow]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) { setOpen(false); done.current?.(); } };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const finish = () => { setOpen(false); input.current?.blur(); done.current?.(); };
  const pick = (s: Suggestion) => {
    if (s.screenId && onPickScreen) { onChange({ ...state, q: "" }); onPickScreen(s.screenId); }
    else onChange(s.apply(state));
    finish();
  };
  const onKey = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive((i) => Math.min(list.length - 1, i + 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(-1, i - 1)); }
    else if (event.key === "Enter") { event.preventDefault(); if (active >= 0 && list[active]) pick(list[active]!); else finish(); }
    else if (event.key === "Escape") { event.preventDefault(); if (open) setOpen(false); else if (state.q) onChange({ ...state, q: "" }); else finish(); }
  };
  let lastGroup = "";
  return (
    <div ref={box} className="sf-search-wrap">
      <label className="sf-search" htmlFor={`${uid}-q`}>
        <Search size={18} aria-hidden />
        <span className="sr-only">{t("Search screens")}</span>
        <input ref={input} id={`${uid}-q`} type="search" enterKeyHint="search" value={state.q} maxLength={80} autoComplete="off" spellCheck={false}
          role="combobox" aria-expanded={open && list.length > 0} aria-controls={`${uid}-list`} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${uid}-o${active}` : undefined}
          onFocus={() => setOpen(true)} onChange={(e) => { onChange({ ...state, q: e.target.value }); setOpen(true); }} onKeyDown={onKey}
          placeholder={placeholder} data-testid={testId} />
        {state.q && <button type="button" className="sf-icon-button is-small" onClick={() => { onChange({ ...state, q: "" }); input.current?.focus(); }} aria-label={t("Clear the search")} data-testid="button-clear-search"><X size={16} /></button>}
      </label>
      {open && list.length > 0 && (
        <div className="sf-suggest" id={`${uid}-list`} role="listbox" aria-label={t("Suggestions")} data-testid="search-suggestions">
          {list.map((s, i) => {
            const head = s.group !== lastGroup ? <p className="sf-suggest-group" role="presentation">{!state.q.trim() && s.group === "cities" ? t("Popular cities") : t(SUGGESTION_GROUPS[s.group])}</p> : null;
            lastGroup = s.group;
            return (
              <div key={s.key} role="none">
                {head}
                <div id={`${uid}-o${i}`} role="option" aria-selected={i === active} className={`sf-suggest-row${i === active ? " is-active" : ""}`}
                  onPointerDown={(e) => e.preventDefault()} onClick={() => pick(s)} onMouseEnter={() => setActive(i)} data-testid={`suggestion-${s.key}`}>
                  <bdi className="sf-suggest-label">{s.label}</bdi>
                  <span className="sf-suggest-detail">{s.detail}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Where to look next when nothing matches: which filter removed the screens, with one-tap ways out. */
export function NoResults({ items, state, onChange, ctx, total, testId = "filters-empty" }: { items: FilterItem[]; state: FilterState; onChange: (next: FilterState) => void; ctx?: FilterContext; total: number; testId?: string }) {
  const fixes = useMemo(() => emptyFixes(items, state, ctx ?? {}, {
    dates: t("Dates"), price: t("Price"), more: t("More filters"), search: t("the search"), kinds: t("Type of place"), box: t("Map area"),
  }), [items, state, ctx]);
  if (!total) return <div className="sf-empty" data-testid={testId}><h3>{t("No screens are open for booking yet.")}</h3></div>;
  // A city or country with no screens at all says so, rather than blaming the other filters.
  const place = state.city ? t(state.city) : state.country ? countryShortName(state.country) : "";
  const placeEmpty = Boolean(place) && !items.some((i) => (!state.city || i.city === state.city) && (!state.country || i.country === state.country));
  return (
    <div className="sf-empty" role="status" data-testid={testId}>
      <span className="sf-empty-icon" aria-hidden><Search size={22} /></span>
      <h3>{placeEmpty ? tf("No screens in {place} yet.", { place }) : t("No screens match these filters.")}</h3>
      <p>{fixes.length ? t("Try one of these:") : t("Clear the filters to see every screen.")}</p>
      <div className="sf-empty-fixes">
        {fixes.map((fix, i) => (
          <button key={fix.key} type="button" className={i === 0 ? "sf-primary" : "sf-quiet"} onClick={() => onChange(fix.next)} data-testid={`fix-${fix.key}`}>{fix.label}</button>
        ))}
        <button type="button" className="sf-link" onClick={() => onChange({ ...EMPTY_FILTERS, sort: state.sort })} data-testid="fix-clear-all">{t("Clear all filters")}</button>
      </div>
    </div>
  );
}

export function ScreenFilters({ items, state, onChange, resultCount, features = {}, packages, nearWords, datesNote, searchPlaceholder, testIds = {}, onPickScreen, actions, freeDays, onPanel }: Props) {
  const uid = useId().replace(/:/g, "");
  const narrow = useNarrow();
  const top = useHeaderBottom();
  const [open, setOpen] = useState<PillKey | null>(null);
  const anchorCountry = useRef<HTMLButtonElement | null>(null);
  const anchorCity = useRef<HTMLButtonElement | null>(null);
  const anchorKinds = useRef<HTMLButtonElement | null>(null);
  const anchorDates = useRef<HTMLButtonElement | null>(null);
  const anchorPrice = useRef<HTMLButtonElement | null>(null);
  const anchorMore = useRef<HTMLButtonElement | null>(null);
  const anchorAll = useRef<HTMLButtonElement | null>(null);
  // In the phone's one sheet, dates and the finer filters open in place.
  const [fold, setFold] = useState<"" | "dates" | "more">("");
  const all = useMemo(() => facets(items, EMPTY_FILTERS, nearWords), [items, nearWords]);
  // The months the date picker shows, so the free-days count loads for them when it opens and when the month changes.
  const [shownMonths, setShownMonths] = useState<string[]>([]);
  const dayCounts = useDayCounts(freeDays?.load, freeDays?.scope ?? "", freeDays?.screens ?? NO_SCREENS, shownMonths, (open === "dates" || (open === "all" && fold === "dates")) && Boolean(features.dates));
  const f = useMemo(() => facets(items, state, nearWords), [items, state, nearWords]);
  // Country, city, type of place, dates, price and the search each show their own value with a clear button, so only
  // what sits inside More filters (and a map area) needs a chip here.
  const chips = useMemo(() => activeChips(state, items, { packages, nearWords, freeNow: features.free === "now" }).filter((chip) => CHIP_KEYS.has(chip.key)), [state, items, packages, nearWords, features.free]);
  const filtered = hasFilters(state);
  // The country alone is where the person works, not a filter to clear; its own pill or the sheet changes it.
  const clearHere = hasFilters({ ...state, country: "" });
  const set = (patch: Partial<FilterState>) => onChange({ ...state, ...patch });
  const currency = priceCurrency(items, state);
  const sorts = (features.sorts ?? ["recommended", "price-asc", "price-desc", "people", "free"]).filter((s) =>
    (s !== "price-asc" && s !== "price-desc") || (features.price && all.prices.length > 0)).filter((s) => s !== "free" || f.hasFree).filter((s) => s !== "people" || f.hasPeople);
  const clearAll = () => onChange({ ...EMPTY_FILTERS, sort: state.sort });
  const close = useCallback(() => setOpen(null), []);
  const lang = siteLang();
  // A panel opened low on a computer screen would have no room: bring the bar up under the header first.
  const openPanel = (key: PillKey) => {
    const node = bar.current;
    if (!narrow && node) {
      const box = node.getBoundingClientRect();
      if (box.bottom > window.innerHeight * 0.45) window.scrollTo({ top: window.scrollY + box.top - top, behavior: "instant" });
    }
    onPanel?.(key);
    setOpen(key);
  };

  // On a phone, once the bar is stuck under the header, the search folds into a button so the list keeps its room.
  const sentinel = useRef<HTMLDivElement | null>(null);
  const [stuck, setStuck] = useState(false);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => { frame = 0; const node = sentinel.current; if (node) setStuck(node.getBoundingClientRect().top < top + 1); };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(check); };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (frame) window.cancelAnimationFrame(frame); };
  }, [top]);
  const folded = narrow && stuck && !searching;
  const bar = useRef<HTMLDivElement | null>(null);
  // A wide window with a narrow column (a tablet beside the app's menu) puts the search above the quick filters.
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const node = bar.current;
    if (!node) return;
    const check = () => setStacked(node.getBoundingClientRect().width < 1080);
    check();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, []);
  // How far down the header and this bar reach, for the map beside the list (it stays in view just under them).
  useEffect(() => {
    const node = bar.current;
    if (!node) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty("--sf-stick", `${Math.round(top + node.getBoundingClientRect().height)}px`);
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(node);
    return () => { observer?.disconnect(); root.style.removeProperty("--sf-stick"); };
  }, [top]);
  const stopSearching = useCallback(() => setSearching(false), []);
  // The pill row scrolls sideways when it doesn't fit; a soft edge shows there is more, until the end is reached.
  const pillRow = useRef<HTMLDivElement | null>(null);
  const [pillsMore, setPillsMore] = useState(false);
  const checkPills = useCallback(() => {
    const row = pillRow.current;
    if (!row) return;
    setPillsMore(row.scrollWidth > row.clientWidth + 2 && Math.abs(row.scrollLeft) + row.clientWidth < row.scrollWidth - 4);
  }, []);
  useEffect(() => {
    const row = pillRow.current;
    if (!row) return;
    checkPills();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(checkPills);
    observer?.observe(row);
    for (const child of row.children) observer?.observe(child);
    return () => observer?.disconnect();
  }, [checkPills, state, folded]);

  const kindsPicked = [...state.types, ...state.near];
  const kindName = (v: string) => (state.types.includes(v) ? t(v) : t(nearWords?.[v] ?? v));
  const kindValue = kindsPicked.length ? (kindsPicked.length > 1 ? tf("{first} +{n}", { first: kindName(kindsPicked[0]!), n: kindsPicked.length - 1 }) : kindName(kindsPicked[0]!)) : "";
  const areaAr = items.find((i) => i.area === state.area)?.areaAr;
  const cityValue = state.area ? (lang === "ar" && areaAr ? areaAr : state.area) : state.city ? t(state.city) : "";
  const showCountry = all.countries.length > 1;
  const showCity = all.cities.length > 0;
  const showKinds = all.inside.length + all.close.length > 0;
  const showPrice = Boolean(features.price) && all.prices.length > 0;
  const more = moreCount(state);
  const show = showText(resultCount);
  const english = (v: string) => (state.types.includes(v) || all.inside.some((o) => o.value === v) ? v : nearWords?.[v] ?? v);
  // What is chosen now, in words: the kind of place and where, then days, price and the rest.
  const where = cityValue || (state.country ? countryShortName(state.country) : "");
  const chosenTitle = kindValue && where ? tf("{kind} in {place}", { kind: kindValue, place: where }) : kindValue ? tf("{kind}, any area", { kind: kindValue }) : where ? tf("Any place in {place}", { place: where }) : t("Any place, any area");
  const chosenLine = [
    features.dates ? (state.from && state.to ? dateRangeText(state.from, state.to) : t("Any day")) : "",
    showPrice ? priceText(state, currency ?? "") || t("Any price") : "",
    more ? (more === 1 ? t("1 more choice") : tf("{n} more choices", { n: more })) : "",
  ].filter(Boolean).join(" · ");
  const toggleType = (v: string) => set({ types: state.types.includes(v) ? state.types.filter((x) => x !== v) : [...state.types, v] });
  const toggleNear = (v: string) => set({ near: state.near.includes(v) ? state.near.filter((x) => x !== v) : [...state.near, v] });
  const footer = (clear: () => void, disabled: boolean) => (
    <>
      <button type="button" className="sf-quiet" onClick={clear} disabled={disabled} data-testid="button-panel-clear">{t("Reset")}</button>
      <button type="button" className="sf-primary" onClick={close} data-testid="button-show-results">{show}</button>
    </>
  );
  const pickCountry = (code: string) => set({ country: code, city: code && items.some((i) => i.city === state.city && i.country === code) ? state.city : "", area: "", min: null, max: null });
  const pickCity = (city: string, country: string) => set({ city, area: "", country, ...(state.country !== country ? { min: null, max: null } : {}) });

  // The same choices sit in their own panels on a computer and together in one sheet on a phone.
  const datesBody = (
    <>
      <DateRangePicker from={state.from} to={state.to} min={isoToday()} months={narrow ? 1 : 2} onChange={(from, to) => set({ from, to })} counts={freeDays ? dayCounts : undefined} onMonths={setShownMonths} />
      <p className="sf-note">{features.dates === "check" ? (datesNote || t("Only screens free on every one of these days are shown.")) : t("Free dates are checked once you sign in. Your dates come with you.")}</p>
    </>
  );
  const priceBody = (
    <>
      {currency ? (
        <>
          <div className="sf-row">
            <label className="sf-field" htmlFor={`${uid}-min`}><span className="sf-sub">{tf("Lowest ({currency})", { currency })}</span>
              <input id={`${uid}-min`} className="sf-input" type="number" inputMode="numeric" min={0} step={50} value={state.min ?? ""} placeholder={String(f.prices.find((p) => p.currency === currency)?.low ?? "")}
                onChange={(e) => set({ min: e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value))) })} data-testid="input-filter-min" /></label>
            <label className="sf-field" htmlFor={`${uid}-max`}><span className="sf-sub">{tf("Highest ({currency})", { currency })}</span>
              <input id={`${uid}-max`} className="sf-input" type="number" inputMode="numeric" min={0} step={50} value={state.max ?? ""} placeholder={String(f.prices.find((p) => p.currency === currency)?.high ?? "")}
                onChange={(e) => set({ max: e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value))) })} data-testid="input-filter-max" /></label>
          </div>
          {f.prices.filter((p) => p.currency === currency).map((p) => <p key={p.currency} className="sf-note">{tf("Prices here run from {low} to {high} a day.", { low: money(p.low, p.currency), high: money(p.high, p.currency) })}</p>)}
          {state.min !== null && state.max !== null && state.max < state.min && <p className="sf-note is-warn" role="alert">{t("The highest price is below the lowest.")}</p>}
        </>
      ) : (
        <>
          <p className="sf-note">{t("Prices here are in more than one currency. Pick a country first.")}</p>
          <div className="sf-chips">{all.countries.map((c) => <button key={c.value} type="button" className="sf-chip" aria-pressed={false} onClick={() => pickCountry(c.value)} data-testid={`price-country-${c.value}`}>{countryShortName(c.value)}</button>)}</div>
          <ul className="sf-ranges">{f.prices.map((p) => <li key={p.currency}>{tf("Prices here run from {low} to {high} a day.", { low: money(p.low, p.currency), high: money(p.high, p.currency) })}</li>)}</ul>
        </>
      )}
    </>
  );
  const moreBody = (
    <div className="sf-more">
      {sorts.length > 1 && <ChipGroup legend={t("Sort")} options={sorts.map((s) => ({ value: s, label: t(SORT_WORDS[s]), count: 0 }))} picked={[state.sort]} onToggle={(v) => set({ sort: v as SortKey })} testId="filter-sort" />}
      {(all.shapes.length > 1 || state.shape) && <ChipGroup legend={t("Screen shape")} options={f.shapes} picked={state.shape ? [state.shape] : []} any={() => set({ shape: "" })} onToggle={(v) => set({ shape: state.shape === v ? "" : (v as FilterState["shape"]) })} testId="filter-shape" />}
      {(all.sizes.length > 1 || state.size) && <ChipGroup legend={t("Screen size")} options={f.sizes} picked={state.size ? [state.size] : []} any={() => set({ size: "" })} onToggle={(v) => set({ size: state.size === v ? "" : (v as FilterState["size"]) })} testId="filter-size" />}
      {(all.formats.length > 1 || state.format) && <ChipGroup legend={t("Digital or printed")} options={f.formats} picked={state.format ? [state.format] : []} any={() => set({ format: "" })} onToggle={(v) => set({ format: state.format === v ? "" : (v as FilterState["format"]) })} testId="filter-format" />}
      {features.free && f.hasFree && (
        <fieldset className="sf-group" data-testid="filter-availability">
          <legend className="sf-legend">{t("Free slots")}</legend>
          <label className="sf-check">
            <input type="checkbox" checked={state.free} onChange={(e) => set({ free: e.target.checked })} data-testid="toggle-filter-free" />
            <span>{features.free === "now" ? t("Only screens free to book now") : t("Only screens with free slots today")}</span>
          </label>
        </fieldset>
      )}
      {packages && packages.length > 0 && (
        <fieldset className="sf-group" data-testid="filter-audience">
          <legend className="sf-legend">{t("Audience")}</legend>
          <div className="sf-chips">
            <button type="button" className="sf-chip" aria-pressed={!state.pkg} onClick={() => set({ pkg: "" })}>{t("Any audience")}</button>
            {packages.map((p) => <button key={p.id} type="button" className="sf-chip" aria-pressed={state.pkg === p.id} onClick={() => set({ pkg: state.pkg === p.id ? "" : p.id })}>{t(p.name)}</button>)}
          </div>
        </fieldset>
      )}
    </div>
  );

  return (
    <div className={`sf ${narrow ? "is-narrow" : "is-wide"}${stacked ? " is-stacked" : ""}`} data-testid={testIds.root ?? "screen-filters"}>
      <div ref={sentinel} className="sf-sentinel" aria-hidden />
      <div ref={bar} className={`sf-bar${stuck ? " is-stuck" : ""}${folded ? " is-folded" : ""}`} style={{ top }} role="search" aria-label={t("Filter screens")}>
        {!folded && (
          <SearchBox items={items} state={state} onChange={onChange} nearWords={nearWords} placeholder={searchPlaceholder ?? t("Search a city, place or screen")}
            testId={testIds.search} onPickScreen={onPickScreen} focusNow={searching} onDone={searching ? stopSearching : undefined} />
        )}
        {/* The quick filters, and at their end a slot where the results put their Map / List switch on a phone or tablet,
            so the switch stays in reach without floating over the cards. */}
        <div className="sf-pillbar">
        {narrow && folded && (
          <button type="button" className="sf-find" onClick={() => setSearching(true)} aria-label={state.q ? tf("Search: {words}", { words: state.q }) : t("Search screens")} data-testid="button-open-search"><Search size={20} aria-hidden /></button>
        )}
        {narrow && (
          <button ref={anchorAll} type="button" className={`sf-chosen${folded ? " is-small" : ""}`} onClick={() => openPanel("all")} aria-haspopup="dialog" aria-expanded={open === "all"} aria-controls={`${uid}-all`} data-testid="button-open-filters">
            {!folded && <Tile kind={placeKind(kindsPicked[0] ? english(kindsPicked[0]) : undefined)} />}
            <span className="sf-chosen-words"><span className="sf-chosen-title">{chosenTitle}</span>{!folded && <span className="sf-chosen-line">{chosenLine}</span>}</span>
            <span className="sf-chosen-change">{t("Change")}<ChevronDown size={18} aria-hidden /></span>
          </button>
        )}
        {!narrow && <div ref={pillRow} className={`sf-pills${pillsMore ? " is-more" : ""}`} role="group" aria-label={t("Quick filters")} onScroll={checkPills}>
          {showCountry && <Pill label={t("Country")} value={state.country ? countryShortName(state.country) : ""} open={open === "country"} onOpen={() => openPanel("country")} anchor={anchorCountry}
            onClear={() => pickCountry("")} controls={`${uid}-country`} testId="pill-country" />}
          {showCity && <Pill label={t("City")} value={cityValue} open={open === "city"} onOpen={() => openPanel("city")} anchor={anchorCity}
            onClear={() => set({ city: "", area: "" })} controls={`${uid}-city`} testId="pill-city" />}
          {showKinds && <Pill label={t("Type of place")} value={kindValue} open={open === "kinds"} onOpen={() => openPanel("kinds")} anchor={anchorKinds}
            onClear={() => set({ types: [], near: [] })} controls={`${uid}-kinds`} testId="pill-kinds" />}
          {features.dates && <Pill label={t("Dates")} value={state.from && state.to ? dateRangeText(state.from, state.to) : ""} open={open === "dates"} onOpen={() => openPanel("dates")} anchor={anchorDates}
            onClear={() => set({ from: "", to: "" })} controls={`${uid}-dates`} testId="pill-dates" />}
          {showPrice && <Pill label={t("Price")} value={priceText(state, currency ?? "")} open={open === "price"} onOpen={() => openPanel("price")} anchor={anchorPrice}
            onClear={() => set({ min: null, max: null })} controls={`${uid}-price`} testId="pill-price" />}
          <Pill label={t("More filters")} value="" badge={more} open={open === "more"} onOpen={() => openPanel("more")} anchor={anchorMore} controls={`${uid}-more`} testId="button-open-filters"
            icon={<SlidersHorizontal size={16} aria-hidden />} />
        </div>}
        <div className="sf-toggle-slot" data-sf-toggle-slot />
        </div>
      </div>

      <div className="sf-results">
        <div className="sf-results-top">
          <h2 className="sf-count" aria-live="polite" data-testid="filter-result-count">{resultText(resultCount)}</h2>
          {clearHere && <button type="button" className="sf-link" onClick={clearAll} data-testid="button-clear-filters">{t("Clear all")}</button>}
          {/* On a phone sorting sits in the sheet with the other choices. */}
          {!narrow && sorts.length > 1 && (
            <label className="sf-sort" htmlFor={`${uid}-sort`}>
              <span className="sf-sort-label">{t("Sort")}</span>
              <select id={`${uid}-sort`} value={state.sort} onChange={(e) => set({ sort: e.target.value as SortKey })} data-testid="select-filter-sort">
                {sorts.map((s) => <option key={s} value={s}>{t(SORT_WORDS[s])}</option>)}
              </select>
              <ChevronDown size={15} aria-hidden />
            </label>
          )}
          {actions}
        </div>
        {chips.length > 0 && (
          <ul className="sf-active" aria-label={t("Filters on")}>
            {chips.map((chip) => (
              <li key={chip.key}>
                <button type="button" className="sf-tag" onClick={() => onChange(chip.clear(state))} aria-label={tf("Remove filter: {name}", { name: chip.typed ? `${chip.label} ${chip.typed}` : chip.label })}>
                  <bdi>{chip.label}{chip.typed ? <> <bdi dir="auto" translate="no">{chip.typed}</bdi></> : null}</bdi><X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {features.dates === "carry" && state.from && state.to && <p className="sf-note" data-testid="dates-carry-note">{t("Free dates are checked once you sign in. Your dates come with you.")}</p>}
        {features.dates === "check" && datesNote && <p className="sf-note" role="status">{datesNote}</p>}
      </div>

      {narrow && (
        <Panel open={open === "all"} onClose={close} anchor={anchorAll} title={t("Which screens?")} narrow id={`${uid}-all`} testId="panel-all" footer={footer(clearAll, !filtered && state.sort === "recommended")}>
          <div className="sf-more">
            {showCountry && <ChipGroup legend={t("Country")} options={all.countries} picked={state.country ? [state.country] : []} any={() => pickCountry("")} onToggle={(v) => pickCountry(state.country === v ? "" : v)} testId="sheet-country" />}
            {showCity && <ChipGroup legend={t("City")} options={(state.country ? f.cityGroups : all.cityGroups).flatMap((group) => group.cities)} picked={state.city ? [state.city] : []} any={() => set({ city: "", area: "" })}
              onToggle={(v) => { if (state.city === v) set({ city: "", area: "" }); else pickCity(v, all.cityGroups.find((group) => group.cities.some((c) => c.value === v))?.country ?? state.country); }} testId="sheet-city" />}
            {state.city && f.areas.length > 1 && <ChipGroup legend={tf("Areas in {city}", { city: t(state.city) })} options={f.areas} picked={state.area ? [state.area] : []} any={() => set({ area: "" })} onToggle={(v) => set({ area: state.area === v ? "" : v })} testId="sheet-area" />}
            {all.inside.length > 0 && <PlaceTiles legend={t("The screen is in")} options={mergeCounts(all.inside, f.inside, state.types)} picked={state.types} onToggle={toggleType} english={english} testId="kind" first={FIRST_KINDS} />}
            {all.close.length > 0 && <PlaceTiles legend={t("Close to")} options={mergeCounts(all.close, f.close, state.near)} picked={state.near} onToggle={toggleNear} english={english} testId="near" first={4} />}
            <div className="sf-folds">
              {features.dates && <SheetFold label={t("Dates")} value={state.from && state.to ? dateRangeText(state.from, state.to) : t("Any day")} open={fold === "dates"} onToggle={() => setFold(fold === "dates" ? "" : "dates")} testId="fold-dates">{datesBody}</SheetFold>}
              <SheetFold label={showPrice ? t("Price, size and order") : t("Size and order")} value={[priceText(state, currency ?? ""), more ? (more === 1 ? t("1 more choice") : tf("{n} more choices", { n: more })) : "", state.sort === "recommended" ? "" : t(SORT_WORDS[state.sort])].filter(Boolean).join(" · ") || t("Any")}
                open={fold === "more"} onToggle={() => { if (fold !== "more") onPanel?.("more"); setFold(fold === "more" ? "" : "more"); }} testId="fold-more">
                {showPrice && <fieldset className="sf-group"><legend className="sf-legend">{t("Price a day")}</legend>{priceBody}</fieldset>}
                {moreBody}
              </SheetFold>
            </div>
          </div>
        </Panel>
      )}

      <Panel open={open === "country"} onClose={close} anchor={anchorCountry} title={t("Country")} narrow={narrow} id={`${uid}-country`} testId="panel-country"
        footer={footer(() => pickCountry(""), !state.country)}>
        <div role="radiogroup" aria-label={t("Country")} className="sf-list">
          <Choice on={!state.country} label={t("All countries")} count={items.length} onClick={() => pickCountry("")} testId="country-all" />
          {all.countries.map((c) => <Choice key={c.value} on={state.country === c.value} label={c.label} count={c.count} testId={`country-${c.value}`} onClick={() => pickCountry(c.value)} />)}
        </div>
        {features.price && <p className="sf-note">{t("Prices show in each country's own currency.")}</p>}
      </Panel>

      <Panel open={open === "city"} onClose={close} anchor={anchorCity} title={t("City")} narrow={narrow} id={`${uid}-city`} testId="panel-city"
        footer={footer(() => set({ city: "", area: "" }), !state.city && !state.area)}>
        <div role="radiogroup" aria-label={t("City")} className="sf-list">
          {(state.country ? f.cityGroups : all.cityGroups).map((group) => (
            <div key={group.country} className="sf-list-group">
              {(!state.country && all.cityGroups.length > 1) && <p className="sf-list-head">{group.label}</p>}
              <Choice on={state.country === group.country && !state.city} label={tf("All of {country}", { country: countryShortName(group.country) })} count={group.count}
                onClick={() => pickCity("", group.country)} testId={`city-all-${group.country}`} />
              {group.cities.map((c) => (
                <Choice key={c.value} on={state.city === c.value} label={c.label} count={c.count} testId={`city-${c.value.toLowerCase().replace(/\s+/g, "-")}`} onClick={() => pickCity(c.value, group.country)} />
              ))}
            </div>
          ))}
        </div>
        {state.city && f.areas.length > 1 && (
          <div className="sf-list-group">
            <p className="sf-list-head">{tf("Areas in {city}", { city: t(state.city) })}</p>
            <div className="sf-chips">
              <button type="button" className="sf-chip" aria-pressed={!state.area} onClick={() => set({ area: "" })}>{t("All areas")}</button>
              {f.areas.map((a) => <button key={a.value} type="button" className="sf-chip" aria-pressed={state.area === a.value} onClick={() => set({ area: state.area === a.value ? "" : a.value })} data-testid={`area-${a.value}`}>{a.label}<small>{a.count}</small></button>)}
            </div>
          </div>
        )}
      </Panel>

      <Panel open={open === "kinds"} onClose={close} anchor={anchorKinds} title={t("Type of place")} narrow={narrow} id={`${uid}-kinds`} testId="panel-kinds"
        footer={footer(() => set({ types: [], near: [] }), !kindsPicked.length)}>
        {all.inside.length > 0 && (
          <div className="sf-list" role="group" aria-labelledby={`${uid}-in`}>
            <p className="sf-list-head" id={`${uid}-in`}>{t("The screen is in")}</p>
            {mergeCounts(all.inside, f.inside, state.types).map((o) => (
              <Choice key={o.value} kind="check" on={state.types.includes(o.value)} label={o.label} count={o.count} testId={`kind-${o.value}`}
                onClick={() => set({ types: state.types.includes(o.value) ? state.types.filter((v) => v !== o.value) : [...state.types, o.value] })} />
            ))}
          </div>
        )}
        {all.close.length > 0 && (
          <div className="sf-list" role="group" aria-labelledby={`${uid}-near`}>
            <p className="sf-list-head" id={`${uid}-near`}>{t("Close to")}</p>
            {mergeCounts(all.close, f.close, state.near).map((o) => (
              <Choice key={o.value} kind="check" on={state.near.includes(o.value)} label={o.label} count={o.count} testId={`near-${o.value}`}
                onClick={() => set({ near: state.near.includes(o.value) ? state.near.filter((v) => v !== o.value) : [...state.near, o.value] })} />
            ))}
          </div>
        )}
      </Panel>

      {features.dates && (
        <Panel open={open === "dates"} onClose={close} anchor={anchorDates} title={t("Dates")} narrow={narrow} width={720} tall={600} id={`${uid}-dates`} testId="panel-dates"
          footer={footer(() => set({ from: "", to: "" }), !state.from && !state.to)}>
          {datesBody}
        </Panel>
      )}

      {showPrice && (
        <Panel open={open === "price"} onClose={close} anchor={anchorPrice} title={t("Price a day")} narrow={narrow} id={`${uid}-price`} testId="panel-price"
          footer={footer(() => set({ min: null, max: null }), state.min === null && state.max === null)}>
          {priceBody}
        </Panel>
      )}

      <Panel open={open === "more"} onClose={close} anchor={anchorMore} title={t("More filters")} narrow={narrow} width={440} id={`${uid}-more`} testId="panel-more"
        footer={footer(() => set({ shape: "", format: "", size: "", free: false, pkg: "", sort: "recommended" }), !more && state.sort === "recommended")}>
        {moreBody}
      </Panel>
    </div>
  );
}

/** Every choice from the whole list, with the count where the other filters are on, so a pick never disappears. */
function mergeCounts(every: Option[], scoped: Option[], picked: string[]): Option[] {
  const counts = new Map(scoped.map((o) => [o.value, o.count]));
  return every.map((o) => ({ ...o, count: counts.get(o.value) ?? 0 })).filter((o) => o.count > 0 || picked.includes(o.value));
}

/** Today in the browser's own calendar, as yyyy-mm-dd. */
export function isoToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
