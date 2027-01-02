import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Loader2, MessageCircle, X } from "lucide-react";
import { basePath, t } from "@/lib/site-lang";
import "@/site-chat.css";

/**
 * The button that opens the help chat, on every public page and inside the app. The chat itself
 * (components/site-chat-panel.tsx) and the guides it answers from are downloaded when it is first opened.
 */
const SiteChatPanel = lazy(() => import("@/components/site-chat-panel").then((m) => ({ default: m.SiteChatPanel })));

/** Pages with their own help, where the floating chat stays out of the way. */
const NO_CHAT = ["/support", "/help", "/support-inbox"];

export function SiteChat({ variant = "site" }: { variant?: "site" | "app" }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const launcher = useRef<HTMLButtonElement | null>(null);
  const [lift, setLift] = useState(0);
  // Focus goes back to whatever opened the chat: this button, or the header's or the menu's on phones.
  const opener = useRef<HTMLElement | null>(null);
  const show = useCallback((from: HTMLElement | null) => { opener.current = from; setAsked(true); setOpen(true); }, []);
  const close = useCallback(() => {
    setOpen(false);
    window.setTimeout(() => {
      const back = opener.current?.isConnected && opener.current.offsetParent !== null ? opener.current : launcher.current;
      back?.focus();
    }, 0);
  }, []);
  // The website's header opens it on phones, and the app's search box and menu open it there (portal-shell).
  useEffect(() => {
    const openFrom = (event: Event) => show((event as CustomEvent<HTMLElement | undefined>).detail ?? null);
    window.addEventListener("orkiva-open-chat", openFrom);
    return () => window.removeEventListener("orkiva-open-chat", openFrom);
  }, [show]);

  // Sit above the cookie note while it shows, whatever its height in each language.
  useEffect(() => {
    const frame = launcher.current?.closest(".pg-site");
    const measure = () => {
      const note = frame?.querySelector(".pg-cookie");
      const button = launcher.current;
      if (!note || !button) return setLift(0);
      const n = note.getBoundingClientRect();
      const b = button.getBoundingClientRect();
      setLift(b.right > n.left && b.left < n.right ? Math.ceil(window.innerHeight - n.top + 12) : 0);
    };
    measure();
    const watch = new MutationObserver(measure);
    if (frame) watch.observe(frame, { childList: true });
    window.addEventListener("resize", measure);
    return () => { watch.disconnect(); window.removeEventListener("resize", measure); };
  }, [location]);

  // The Support and Help pages have the same assistant on the page itself, and the team works in its own inbox.
  if (NO_CHAT.includes(basePath(location))) return null;
  return (
    <div className={`sc-root${variant === "app" ? " is-app" : ""}`} data-testid="site-chat" style={lift ? { bottom: lift } : undefined}>
      {asked && (
        <Suspense fallback={open ? <p className="sc-panel sc-note is-quiet" role="status"><Loader2 size={13} className="sc-spin" aria-hidden /> {t("Loading…")}</p> : null}>
          <SiteChatPanel variant={variant} open={open} lift={lift} onClose={close} />
        </Suspense>
      )}
      <button ref={launcher} type="button" className="sc-launcher" onClick={() => { if (open) close(); else show(launcher.current); }} aria-expanded={open} aria-label={open ? t("Close") : t("Ask ORKIVA")} data-testid="site-chat-open">
        {open ? <X size={20} aria-hidden /> : <MessageCircle size={20} aria-hidden />}
        {!open && <span>{t("Ask")}</span>}
      </button>
    </div>
  );
}
