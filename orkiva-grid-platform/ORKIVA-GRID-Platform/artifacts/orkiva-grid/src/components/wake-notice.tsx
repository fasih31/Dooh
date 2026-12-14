import { useEffect, useState } from "react";
import { READY_EVENT, SLOW_EVENT } from "@/lib/wake-retry";
import { t } from "@/lib/site-lang";

/** A small note shown while the server is starting up after a quiet spell. */
export function WakeNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(true);
    const off = () => setShow(false);
    window.addEventListener(SLOW_EVENT, on);
    window.addEventListener(READY_EVENT, off);
    return () => {
      window.removeEventListener(SLOW_EVENT, on);
      window.removeEventListener(READY_EVENT, off);
    };
  }, []);
  if (!show) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-4 z-[100] flex justify-center px-4 pointer-events-none"
    >
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border bg-background/95 px-4 py-2 text-sm shadow-lg backdrop-blur">
        <span className="h-2 w-2 animate-pulse rounded-full bg-primary" aria-hidden />
        <span>{t("Getting things ready. This can take up to a minute after a quiet spell.")}</span>
      </div>
    </div>
  );
}
