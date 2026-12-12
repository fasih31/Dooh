import { useCallback, useEffect, useState } from "react";

/** Shared with the signed-in app, so the choice follows people across the platform. */
const KEY = "orkiva-theme";
const EVENT = "orkiva-theme-change";

function readDark(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(KEY) === "dark";
  } catch {
    return false;
  }
}

/** Light by default; dark once someone picks it. */
export function useSiteTheme(): [boolean, () => void] {
  const [dark, setDark] = useState(readDark);
  useEffect(() => {
    const sync = () => setDark(readDark());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0b0c10" : "#ffffff");
  }, [dark]);
  const toggle = useCallback(() => {
    const next = !readDark();
    try {
      window.localStorage.setItem(KEY, next ? "dark" : "light");
    } catch {
      /* private mode: the switch still works for this page */
    }
    setDark(next);
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [dark, toggle];
}
