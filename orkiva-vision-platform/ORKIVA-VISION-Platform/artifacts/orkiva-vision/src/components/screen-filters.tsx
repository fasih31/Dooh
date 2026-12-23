import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { t, tf } from "@/lib/site-lang";
import {
  EMPTY_FILTERS, SORT_WORDS, activeChips, activeCount, facets, money, priceCurrency, readFilters, resultText, showText, writeFilters,
  type FilterItem, type FilterState, type Option, type SortKey,
} from "@/lib/screen-filters";
import "./screen-filters.css";

/**
 * The screen filters used on the Screen map, the public marketplace and Book
 * screens. On a phone (or any narrow box) it is a search box and a Filters
 * button that opens a bottom sheet; on a wide box the place and sort pickers sit
 * in the bar and the rest opens in a side panel. The filters live in the address.
 */

/** Filter state kept in the address with replaceState, so links and the back button keep it. */
export function useScreenFilters(): [FilterState, Dispatch<SetStateAction<FilterState>>] {
  const [state, setState] = useState<FilterState>(() => (typeof window === "undefined" ? EMPTY_FILTERS : readFilters(window.location.search)));
  const latest = useRef(state);
  latest.current = state;
  const path = useRef(typeof window === "undefined" ? "" : window.location.pathname);
  const write = useCallback(() => {
    if (window.location.pathname !== path.current) return;
    const url = `${window.location.pathname}${writeFilters(latest.current, window.location.search)}${window.location.hash}`;
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", url);
  }, []);
  useEffect(() => { write(); }, [state, write]);
  // Closing the filter sheet with Back steps to the address from before it opened: write the filters back.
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
  /** Free on picked dates (brands only: the free-days check is theirs). */
  dates?: boolean;
  near?: boolean;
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
  testIds?: { root?: string; search?: string; country?: string };
  /** A row of city buttons under the bar, always in view (the public marketplace). Their test ids start with this. */
  quickCities?: string;
};

/** Wide enough for the place pickers in the bar. Measured on the box itself, since Book screens sits beside a menu. */
function useWide(node: React.RefObject<HTMLElement | null>, min = 760) {
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = node.current;
    if (!el) return;
    const check = () => setWide(el.getBoundingClientRect().width >= min && window.innerWidth >= 1024);
    check();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    observer?.observe(el);
    window.addEventListener("resize", check);
    return () => { observer?.disconnect(); window.removeEventListener("resize", check); };
  }, [node, min]);
  return wide;
}

const withCount = (o: Option) => `${o.label} (${o.count})`;

function Select({ label, value, onChange, options, all, testId, id }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; all?: string; testId?: string; id: string }) {
  return (
    <label className="sf-field" htmlFor={id}>
      <span className="sf-label">{label}</span>
      <select id={id} className="sf-select" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
        {all !== undefined && <option value="">{all}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.count ? withCount(o) : o.label}</option>)}
      </select>
    </label>
  );
}

function Chips({ legend, options, picked, onToggle, any, testId }: { legend: string; options: Option[]; picked: string[]; onToggle: (v: string) => void; any?: () => void; testId?: string }) {
  return (
    <fieldset className="sf-group" data-testid={testId}>
      <legend className="sf-label">{legend}</legend>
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

/** A bottom sheet on a phone, a side panel on a wide screen. Escape, Back, the close button and a tap outside close it. */
function Sheet({ open, onClose, title, side, footer, children, labelId, id, host }: { open: boolean; onClose: () => void; title: string; side: boolean; footer: ReactNode; children: ReactNode; labelId: string; id: string; host: HTMLElement | null }) {
  const panel = useRef<HTMLDivElement | null>(null);
  const pushed = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    // One step in the history while it is open, so the phone's Back button closes it instead of leaving the page.
    window.history.pushState({ ...(window.history.state ?? {}), screenFilters: true }, "", window.location.href);
    pushed.current = true;
    const onPop = () => { pushed.current = false; close.current(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close.current(); return; }
      if (event.key !== "Tab" || !panel.current) return;
      const focusable = [...panel.current.querySelectorAll<HTMLElement>("button:not([disabled]), select, input, [href], [tabindex]:not([tabindex='-1'])")].filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0]!, last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.setTimeout(() => panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus(), 30);
    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (pushed.current && window.history.state?.screenFilters) { pushed.current = false; window.history.back(); }
      before?.focus?.();
    };
  }, [open]);
  if (!open || !host) return null;
  return createPortal(
    <div className={`sf-layer${side ? " is-side" : ""}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} id={id} className={`sf-sheet ${side ? "is-side" : "is-bottom"}`} role="dialog" aria-modal="true" aria-labelledby={labelId}>
        <div className="sf-sheet-head">
          <h2 id={labelId} className="sf-sheet-title">{title}</h2>
          <button type="button" className="sf-icon-button" onClick={onClose} aria-label={t("Close filters")} data-autofocus data-testid="button-close-filters"><X size={18} /></button>
        </div>
        <div className="sf-sheet-body">{children}</div>
        <div className="sf-sheet-foot">{footer}</div>
      </div>
    </div>,
    host,
  );
}

export function ScreenFilters({ items, state, onChange, resultCount, features = {}, packages, nearWords, datesNote, searchPlaceholder, testIds = {}, quickCities }: Props) {
  const uid = useId().replace(/:/g, "");
  const root = useRef<HTMLDivElement | null>(null);
  const wide = useWide(root);
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setHost((root.current?.closest(".pg-site") as HTMLElement | null) ?? document.body); }, []);
  const f = useMemo(() => facets(items, state, nearWords), [items, state, nearWords]);
  const chips = useMemo(() => activeChips(state, items, { packages, nearWords, freeNow: features.free === "now" }), [state, items, packages, nearWords, features.free]);
  const set = (patch: Partial<FilterState>) => onChange({ ...state, ...patch });
  const toggle = (key: "types" | "near", value: string) => set({ [key]: state[key].includes(value) ? state[key].filter((v) => v !== value) : [...state[key], value] } as Partial<FilterState>);
  const currency = priceCurrency(items, state);
  const sorts = (features.sorts ?? ["recommended", "price-asc", "price-desc", "people", "free"]).filter((s) =>
    (s !== "price-asc" && s !== "price-desc") || (features.price && f.prices.length > 0)).filter((s) => s !== "free" || f.hasFree).filter((s) => s !== "people" || f.hasPeople);
  // The Filters button counts what is inside its panel; place pickers already in view are not counted again.
  const inView = [wide && state.country, (wide || quickCities) && state.city, wide && state.area].filter(Boolean).length;
  const count = activeCount(state) - inView;
  const clearAll = () => onChange({ ...EMPTY_FILTERS, sort: state.sort });
  const today = new Date().toISOString().slice(0, 10);
  const dateProblem = state.from && state.to && state.to < state.from ? t("The last day must be on or after the first day.") : "";

  const place = (
    <>
      {f.countries.length > 1 && <Select id={`${uid}-country`} label={t("Country")} value={state.country} all={t("All countries")} options={f.countries} testId={testIds.country}
        onChange={(v) => set({ country: v, city: "", area: "", min: null, max: null })} />}
      {f.cities.length > 0 && !quickCities && <Select id={`${uid}-city`} label={t("City")} value={state.city} all={t("All cities")} options={f.cities} testId="select-filter-city"
        onChange={(v) => set({ city: v, area: "" })} />}
      <Select id={`${uid}-area`} label={t("Area")} value={state.area} all={t("All areas")} options={f.areas} testId="select-filter-area" onChange={(v) => set({ area: v })} />
    </>
  );
  const sortPicker = sorts.length > 1 ? (
    <Select id={`${uid}-sort`} label={t("Sort")} value={state.sort} options={sorts.map((s) => ({ value: s, label: t(SORT_WORDS[s]), count: 0 }))} testId="select-filter-sort"
      onChange={(v) => set({ sort: v as SortKey })} />
  ) : null;

  const panel = (
    <div className="sf-panel">
      {!wide && sortPicker}
      {!wide && <fieldset className="sf-group"><legend className="sf-label">{t("Location")}</legend><div className="sf-stack">{place}</div></fieldset>}
      {f.types.length > 0 && <Chips legend={t("Type of place")} options={f.types} picked={state.types} onToggle={(v) => toggle("types", v)} testId="filter-types" />}
      {features.near && f.near.length > 0 && <Chips legend={t("Near")} options={f.near} picked={state.near} onToggle={(v) => toggle("near", v)} testId="filter-near" />}
      {features.price && f.prices.length > 0 && (
        <fieldset className="sf-group" data-testid="filter-price">
          <legend className="sf-label">{t("Price a day")}</legend>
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
              <p className="sf-note">{t("Pick a country to filter by price, since prices here are in more than one currency.")}</p>
              <ul className="sf-ranges">{f.prices.map((p) => <li key={p.currency}>{tf("Prices here run from {low} to {high} a day.", { low: money(p.low, p.currency), high: money(p.high, p.currency) })}</li>)}</ul>
            </>
          )}
        </fieldset>
      )}
      {(f.shapes.length > 1 || state.shape) && <Chips legend={t("Screen shape")} options={f.shapes} picked={state.shape ? [state.shape] : []} any={() => set({ shape: "" })} onToggle={(v) => set({ shape: state.shape === v ? "" : (v as FilterState["shape"]) })} testId="filter-shape" />}
      {(f.formats.length > 1 || state.format) && <Chips legend={t("Kind of screen")} options={f.formats} picked={state.format ? [state.format] : []} any={() => set({ format: "" })} onToggle={(v) => set({ format: state.format === v ? "" : (v as FilterState["format"]) })} testId="filter-format" />}
      {(f.sizes.length > 1 || state.size) && <Chips legend={t("Screen size")} options={f.sizes} picked={state.size ? [state.size] : []} any={() => set({ size: "" })} onToggle={(v) => set({ size: state.size === v ? "" : (v as FilterState["size"]) })} testId="filter-size" />}
      {((features.free && f.hasFree) || features.dates) && (
        <fieldset className="sf-group" data-testid="filter-availability">
          <legend className="sf-label">{t("Availability")}</legend>
          {features.free && f.hasFree && (
            <label className="sf-check">
              <input type="checkbox" checked={state.free} onChange={(e) => set({ free: e.target.checked })} data-testid="toggle-filter-free" />
              <span>{features.free === "now" ? t("Only screens free to book now") : t("Only screens with free slots today")}</span>
            </label>
          )}
          {features.dates && (
            <>
              <p className="sf-sub">{t("Free on these dates")}</p>
              <div className="sf-row">
                <label className="sf-field" htmlFor={`${uid}-from`}><span className="sf-sub">{t("First day")}</span>
                  <input id={`${uid}-from`} className="sf-input" type="date" min={today} value={state.from} onChange={(e) => set({ from: e.target.value })} data-testid="input-filter-from" /></label>
                <label className="sf-field" htmlFor={`${uid}-to`}><span className="sf-sub">{t("Last day")}</span>
                  <input id={`${uid}-to`} className="sf-input" type="date" min={state.from || today} value={state.to} onChange={(e) => set({ to: e.target.value })} data-testid="input-filter-to" /></label>
              </div>
              {dateProblem ? <p className="sf-note is-warn" role="alert">{dateProblem}</p> : datesNote ? <p className="sf-note" role="status">{datesNote}</p> : null}
            </>
          )}
        </fieldset>
      )}
      {packages && packages.length > 0 && (
        <Select id={`${uid}-pkg`} label={t("Audience")} value={state.pkg} all={t("Any audience")} options={packages.map((p) => ({ value: p.id, label: t(p.name), count: 0 }))} testId="select-filter-audience" onChange={(v) => set({ pkg: v })} />
      )}
    </div>
  );

  return (
    <div ref={root} className={`sf ${wide ? "is-wide" : "is-narrow"}`} data-testid={testIds.root ?? "screen-filters"}>
      <div className="sf-bar">
        <label className="sf-search" htmlFor={`${uid}-q`}>
          <Search size={17} aria-hidden />
          <span className="sr-only">{t("Search screens")}</span>
          <input id={`${uid}-q`} type="search" enterKeyHint="search" value={state.q} maxLength={80} onChange={(e) => set({ q: e.target.value })}
            placeholder={wide ? searchPlaceholder ?? t("Search name, street, venue or area") : t("Search screens")} data-testid={testIds.search} autoComplete="off" />
          {state.q && <button type="button" className="sf-icon-button is-small" onClick={() => set({ q: "" })} aria-label={t("Clear the search")}><X size={16} /></button>}
        </label>
        <button type="button" className="sf-open" onClick={() => setOpen(true)} aria-expanded={open} aria-haspopup="dialog" aria-controls={`${uid}-sheet`}
          aria-label={count ? tf("Filters, {n} on", { n: count }) : wide ? t("More filters") : t("Filter")} data-testid="button-open-filters">
          <SlidersHorizontal size={17} aria-hidden /><span>{wide ? t("More filters") : t("Filter")}</span>{count > 0 && <span className="sf-badge" aria-hidden>{count}</span>}
        </button>
        {wide && <div className="sf-inline">{place}{sortPicker}</div>}
      </div>
      {quickCities && f.cities.length > 1 && (
        <div className="sf-quick" role="group" aria-label={t("Filter by city")}>
          {[{ value: "", label: t("All cities"), count: f.cities.reduce((n, c) => n + c.count, 0) }, ...f.cities].map((o) => (
            <button key={o.value || "all"} type="button" className="sf-chip" aria-pressed={state.city === o.value} onClick={() => set({ city: o.value, area: "" })}
              data-testid={`${quickCities}-city-${o.value ? o.value.toLowerCase().replace(/\s+/g, "-") : "all"}`}>
              {o.label}<small>{o.count}</small>
            </button>
          ))}
        </div>
      )}
      <div className="sf-summary">
        <span className="sf-count" aria-live="polite" data-testid="filter-result-count">{resultText(resultCount)}</span>
        {chips.length > 0 && (
          <ul className="sf-active" aria-label={t("Filters on")}>
            {chips.map((chip) => (
              <li key={chip.key}>
                <button type="button" className="sf-pill" onClick={() => onChange(chip.clear(state))} aria-label={tf("Remove filter: {name}", { name: chip.typed ? `${chip.label} ${chip.typed}` : chip.label })}>
                  <bdi>{chip.label}{chip.typed ? <> <bdi dir="auto" translate="no">{chip.typed}</bdi></> : null}</bdi><X size={14} aria-hidden />
                </button>
              </li>
            ))}
            <li><button type="button" className="sf-clear" onClick={clearAll} data-testid="button-clear-filters">{t("Clear all")}</button></li>
          </ul>
        )}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("Filters")} side={wide} labelId={`${uid}-title`} id={`${uid}-sheet`} host={host}
        footer={<>
          <button type="button" className="sf-quiet" onClick={clearAll} disabled={!chips.length}>{t("Clear all")}</button>
          <button type="button" className="sf-primary" onClick={() => setOpen(false)} data-testid="button-show-results">{showText(resultCount)}</button>
        </>}>
        {panel}
      </Sheet>
    </div>
  );
}
