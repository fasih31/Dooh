import { drawsMaps } from "@/lib/draws-maps";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { List, Map as MapIcon, X } from "lucide-react";
import { t } from "@/lib/site-lang";
import "./screen-filters.css";

/** Wide enough for the list and the map side by side. */
export function useSplit(min = 1024) {
  const [split, setSplit] = useState(() => typeof window !== "undefined" && window.innerWidth >= min);
  useEffect(() => {
    const check = () => setSplit(window.innerWidth >= min);
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [min]);
  // A browser that can't draw the map gets the list across the whole width instead of an empty box beside it.
  return split && drawsMaps();
}

/**
 * The results under the filter bar. On a computer the list sits on the left and
 * the map on the right, the map staying in view while the list scrolls. On a
 * phone or tablet the list comes first, with a Map button (a List button on the
 * map) at the end of the sticky filter bar, so it stays in reach without covering
 * the cards; it floats at the bottom only on a page without a filter bar.
 */
export function ScreenResults({ list, map, mode, onMode, floatBottom = 20, below = 0, testId, empty = false }: {
  list: ReactNode; map: ReactNode; mode: "list" | "map"; onMode: (mode: "list" | "map") => void; floatBottom?: number;
  /** Nothing to show: the list says why, and the map and its button stay away. */
  empty?: boolean;
  /** Room taken by a bar fixed to the bottom of a phone screen (the app's menu), so the map ends above it. */
  below?: number; testId?: string;
}) {
  const split = useSplit();
  const root = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const node = root.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry!.isIntersecting), { rootMargin: "-30% 0px -10% 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  // Not over the first cards when the page opens: the button comes once the person starts moving through the list.
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (moved) return;
    const check = () => { if (window.scrollY > 60) setMoved(true); };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [moved]);
  const showMap = (split || mode === "map") && !empty && drawsMaps();
  const listOnly = !drawsMaps();
  // The filter bar above keeps a slot for the Map / List switch, so on a phone it never floats over the cards' text.
  // Without a filter bar on the page, the switch floats at the bottom as before.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    let node: HTMLElement | null = root.current?.parentElement ?? null;
    while (node && !node.querySelector("[data-sf-toggle-slot]")) node = node.parentElement;
    setSlot(node?.querySelector<HTMLElement>("[data-sf-toggle-slot]") ?? null);
  }, []);
  // The floating button lives at the end of the page, so no moving parent can carry it away from the screen's bottom edge.
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => { setHost((root.current?.closest(".pg-site") as HTMLElement | null) ?? document.body); }, []);
  // The floating button sits in the middle of the results, not of the whole window (the app's menu takes the side on a tablet).
  const [centre, setCentre] = useState<number | null>(null);
  useEffect(() => {
    const measure = () => { const box = root.current?.getBoundingClientRect(); if (box) setCentre(Math.round(box.left + box.width / 2)); };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [mode]);
  const switchTo = (next: "list" | "map") => {
    onMode(next);
    // Keep the top of the results just under the filter bar after the switch.
    window.requestAnimationFrame(() => {
      const node = root.current;
      if (!node) return;
      const stick = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sf-stick")) || 0;
      const y = node.getBoundingClientRect().top + window.scrollY - stick - 8;
      if (Math.abs(window.scrollY - y) > 4) window.scrollTo({ top: Math.max(0, y) });
    });
  };
  return (
    <div ref={root} className={`sfl${split && !empty ? " is-split" : showMap ? " is-phone-map" : ""}${listOnly ? " is-list-only" : ""}${slot ? " is-docked" : ""}`} style={{ ["--sf-below" as string]: `${below}px` }} data-testid={testId}>
      {(split || !showMap) && <div className="sfl-col">{list}</div>}
      {showMap && <div className="sfl-map" data-testid={testId ? `${testId}-map` : undefined}>{map}</div>}
      {!split && !listOnly && !empty && slot && createPortal(
        <button type="button" className="sfl-toggle" onClick={() => switchTo(mode === "list" ? "map" : "list")}
          data-testid={mode === "list" ? "button-show-map" : "button-show-list"}>
          {mode === "list" ? <><MapIcon size={18} aria-hidden /> {t("Map")}</> : <><List size={18} aria-hidden /> {t("List")}</>}
        </button>,
        slot,
      )}
      {!split && !listOnly && !empty && !slot && inView && (moved || mode === "map") && host && createPortal(
        <button type="button" className="sfl-float" style={{ bottom: `calc(${floatBottom}px + env(safe-area-inset-bottom))`, ...(centre ? { ["--sf-float-x" as string]: `${centre}px` } : {}) }} onClick={() => switchTo(mode === "list" ? "map" : "list")}
          data-testid={mode === "list" ? "button-show-map" : "button-show-list"}>
          {mode === "list" ? <><MapIcon size={18} aria-hidden /> {t("Map")}</> : <><List size={18} aria-hidden /> {t("List")}</>}
        </button>,
        host,
      )}
    </div>
  );
}

/** One screen in the results: a small photo beside the key facts, a Book button, and a details button on the photo. */
export function CompactCard({ testId, screenId, media, flag, name, place, facts, price, actions, active, picked, onHover, onDetails, detailsLabel, tick, onSelect, save }: {
  testId?: string; screenId: string; media: ReactNode; flag?: ReactNode; name: string; place: ReactNode; facts: ReactNode[]; price?: ReactNode; actions?: ReactNode;
  active?: boolean; picked?: boolean; onHover?: (on: boolean) => void; onDetails?: () => void; detailsLabel?: string; tick?: ReactNode;
  /** A click on the card itself (not its buttons): picks it on the map beside the list. */
  onSelect?: () => void;
  /** The bookmark at the card's corner. */
  save?: ReactNode;
}) {
  return (
    <article className={`sfc${active ? " is-active" : ""}${picked ? " is-picked" : ""}${onSelect ? " is-pickable" : ""}`} data-testid={testId} data-screen-id={screenId}
      onClick={onSelect ? (event) => { if (!(event.target as HTMLElement).closest("button, a, input, label")) onSelect(); } : undefined}
      onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onFocus={() => onHover?.(true)} onBlur={() => onHover?.(false)}>
      {onDetails ? (
        <button type="button" className="sfc-media" onClick={onDetails} aria-label={detailsLabel}>{media}{flag && <span className="sfc-flag">{flag}</span>}{tick}</button>
      ) : <span className="sfc-media">{media}{flag && <span className="sfc-flag">{flag}</span>}{tick}</span>}
      <div className="sfc-body">
        <h3 className="sfc-name">{name}</h3>
        <p className="sfc-place">{place}</p>
        {facts.length > 0 && <div className="sfc-facts">{facts.map((fact, i) => <span key={i}>{fact}</span>)}</div>}
        {(price || actions) && <div className="sfc-foot">{price ? <span className="sfc-price">{price}</span> : null}{actions && <span className="sfc-actions">{actions}</span>}</div>}
      </div>
      {save}
    </article>
  );
}

/** A grey card the shape of a CompactCard, shown while the screens load. */
export function CompactSkeleton() {
  return <div className="sfc is-skeleton" aria-hidden><span className="sfc-media" /><div className="sfc-body"><span className="sfc-bone" /><span className="sfc-bone is-short" /><span className="sfc-bone is-short" /></div></div>;
}

/**
 * A screen's full details over the page: a sheet from the bottom on a phone, a
 * dialog in the middle on a computer. Escape, Back, the close button and a tap
 * outside close it.
 */
export function DetailDialog({ open, onClose, title, children, testId, foot }: { open: boolean; onClose: () => void; title: string; children: ReactNode; testId?: string; /** The main action, kept in view under the details. */ foot?: ReactNode }) {
  const panel = useRef<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [host, setHost] = useState<HTMLElement | null>(null);
  const anchor = useRef<HTMLSpanElement | null>(null);
  useEffect(() => { setHost((anchor.current?.closest(".pg-site") as HTMLElement | null) ?? document.body); }, []);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    window.history.pushState({ ...(window.history.state ?? {}), screenDetail: true }, "", window.location.href);
    let pushed = true;
    const onPop = () => { pushed = false; close.current(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close.current(); return; }
      if (event.key !== "Tab" || !panel.current) return;
      const list = [...panel.current.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, select, video, [tabindex]:not([tabindex='-1'])")].filter((el) => el.offsetParent !== null);
      if (!list.length) return;
      const first = list[0]!, last = list[list.length - 1]!;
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
      if (pushed && window.history.state?.screenDetail) window.history.back();
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);
  return (
    <>
      <span ref={anchor} hidden />
      {open && host && createPortal(
        <div className="sf-layer is-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <div ref={panel} className="sf-panel is-detail" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
            <div className="sf-panel-head">
              <h2 className="sf-panel-title">{title}</h2>
              <button type="button" className="sf-icon-button" onClick={onClose} aria-label={t("Close")} data-autofocus data-testid="button-close-detail"><X size={18} /></button>
            </div>
            <div className="sf-panel-body">{children}</div>
            {foot ? <div className="sf-panel-foot">{foot}</div> : null}
          </div>
        </div>,
        host,
      )}
    </>
  );
}
