import { useEffect, useState } from "react";

/** The website's "Pause motion" choice, kept on the device. The moving pictures and the typed examples follow it. */
const KEY = "orkiva-motion";
const EVENT = "orkiva-motion-change";
let paused: boolean | null = null;

export function motionPaused(): boolean {
  if (paused === null) {
    try { paused = typeof window !== "undefined" && window.localStorage.getItem(KEY) === "paused"; } catch { paused = false; }
  }
  return paused;
}

function setMotionPaused(next: boolean): void {
  paused = next;
  try { if (next) window.localStorage.setItem(KEY, "paused"); else window.localStorage.removeItem(KEY); } catch { /* private mode: for this page only */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useMotionPaused(): [boolean, () => void] {
  const [value, setValue] = useState(motionPaused);
  useEffect(() => {
    const sync = () => setValue(motionPaused());
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return [value, () => setMotionPaused(!motionPaused())];
}
