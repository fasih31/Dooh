import { useEffect, useRef, type RefObject } from "react";

const STOPS = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const shown = (el: HTMLElement) => el.offsetParent !== null || el.getClientRects().length > 0;

/** The open windows, newest last: only the newest one answers the keyboard. */
const windows: object[] = [];

/**
 * What every window over the page needs: the keyboard starts inside it, Tab stays in it, Escape closes it, the page
 * behind can't be reached or scrolled, and closing it goes back to the button that opened it. An element marked
 * data-backdrop still takes the tap that closes the window. Put the returned ref on the window itself (give it
 * tabIndex={-1}). `first` is where the keyboard starts; otherwise the window itself, so a screen reader reads its title.
 */
export function useDialog<T extends HTMLElement>(open: boolean, onClose: (() => void) | null, first?: RefObject<HTMLElement | null>): RefObject<T | null> {
  const panel = useRef<T | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const box = panel.current;
    if (!open || !box) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Everything beside the window, at each level up to the page, is out of reach while it is open.
    const behind: HTMLElement[] = [];
    for (let el: HTMLElement | null = box; el && el !== document.body; el = el.parentElement)
      for (const other of el.parentElement?.children ?? [])
        if (other !== el && other instanceof HTMLElement && !other.inert && other.getAttribute("role") !== "status" && !("backdrop" in other.dataset) && !/^(SCRIPT|STYLE)$/.test(other.tagName)) { other.inert = true; behind.push(other); }
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const start = () => (first?.current ?? box).focus({ preventScroll: true });
    start();
    // A menu that slides in can't take the keyboard until its first frame.
    const again = box.contains(document.activeElement) ? 0 : window.setTimeout(start, 50);
    const me = {};
    windows.push(me);
    const onKey = (event: KeyboardEvent) => {
      if (windows[windows.length - 1] !== me) return;
      if (event.key === "Escape") {
        if (!close.current) return;
        event.preventDefault();
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const stops = [...box.querySelectorAll<HTMLElement>(STOPS)].filter(shown);
      if (!stops.length) { event.preventDefault(); return; }
      const top = stops[0]!; const end = stops[stops.length - 1]!;
      const at = document.activeElement;
      if (event.shiftKey && (at === top || at === box)) { event.preventDefault(); end.focus(); }
      else if (!event.shiftKey && at === end) { event.preventDefault(); top.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(again);
      document.removeEventListener("keydown", onKey, true);
      windows.splice(windows.indexOf(me), 1);
      for (const el of behind) el.inert = false;
      document.body.style.overflow = scroll;
      if (opener?.isConnected && shown(opener)) opener.focus({ preventScroll: true });
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return panel;
}
