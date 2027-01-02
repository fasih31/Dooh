import { useEffect, useRef } from "react";

/** How long to wait for a page that is still loading before its frame takes the focus instead. */
const WAIT_MS = 6_000;

/**
 * After a move to another page, the keyboard and the screen reader start at its heading, so the page's name is read
 * out and Tab goes on from there. Not on the first page of a visit, not when only the query or the #part changes,
 * and never once the person has already started on something in the page.
 */
export function useFocusOnNewPage(path: string): void {
  const last = useRef(path);
  useEffect(() => {
    if (last.current === path) return;
    last.current = path;
    // A link to a part of a page (#pay) goes to that part.
    if (window.location.hash) return;
    const started = Date.now();
    let timer = 0;
    const look = () => {
      const main = document.querySelector<HTMLElement>("main");
      const active = document.activeElement;
      if (active && active !== main && active !== document.body && main?.contains(active)) return;
      const target = main?.querySelector<HTMLElement>("h1") ?? (Date.now() - started > WAIT_MS ? main : null);
      if (!target) { if (Date.now() - started <= WAIT_MS) timer = window.setTimeout(look, 60); return; }
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    };
    timer = window.setTimeout(look, 30);
    return () => window.clearTimeout(timer);
  }, [path]);
}
