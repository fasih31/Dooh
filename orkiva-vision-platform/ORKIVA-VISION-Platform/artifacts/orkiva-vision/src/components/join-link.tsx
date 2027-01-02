import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { demoAvailable, demoIsExternal, demoSignInHref } from "@/lib/demo-link";
import { useJoinOpen } from "@/lib/signup-open";
import { lh, t, tf } from "@/lib/site-lang";

type Closed = "demo" | "contact" | "hide";

/** Where a "Create account" button leads while new accounts are closed: the demo, the contact page, or nowhere. */
export function closedTarget(closed: Closed = "demo"): { href: string; label: string } | null {
  if (closed === "hide") return null;
  return closed === "demo" && demoAvailable ? { href: "/demo", label: "Try the demo" } : { href: "/contact", label: "Contact us" };
}

/**
 * A link to "Create account". While new accounts are closed it opens the demo instead (or the contact page), so no
 * button on the website promises an account that can't be made yet. `closed`: "hide" where the same link is already
 * beside it. Any other address is an ordinary link.
 */
export function JoinLink({ to, closed = "demo", className = "", children, testId }: { to: string; closed?: Closed; className?: string; children: ReactNode; testId?: string }) {
  const { open, waiting } = useJoinOpen();
  const join = to.startsWith("/create-account");
  if (!join || open) return <Link className={`${className}${join && waiting ? " is-waiting" : ""}`} href={lh(to)} data-testid={testId}>{children}</Link>;
  const target = closedTarget(closed);
  return target && <Link className={className} href={lh(target.href)} data-testid={testId}>{t(target.label)}</Link>;
}

const KEEP = 600;
/**
 * Starts a booking from the website, with the words someone typed or the screen they picked. With accounts open it
 * goes to "Create account", and booking picks the words or the screen up afterwards. While they are closed it opens
 * the demo's booking page with the words in it, or the contact page with the message started.
 */
export function useStartBooking(): { closed: boolean; /** "demo" or "contact" while accounts are closed. */ leadsTo: "account" | "demo" | "contact"; start: (wish?: { words?: string; screen?: { id: string; name: string } }) => void } {
  const { open } = useJoinOpen();
  const [, navigate] = useLocation();
  const leadsTo = open ? "account" : demoAvailable ? "demo" : "contact";
  return {
    closed: !open,
    leadsTo,
    start({ words = "", screen } = {}) {
      const typed = words.trim();
      if (leadsTo === "account") {
        try {
          if (typed) window.localStorage.setItem("orkiva.ask", typed.slice(0, 2000));
          if (screen) window.localStorage.setItem("orkiva.screen", screen.id);
        } catch { /* private mode */ }
        navigate(lh("/create-account"));
        return;
      }
      if (leadsTo === "demo") {
        // The address may only be so long (lib/return-path), and Arabic letters take six characters each.
        let kept = typed;
        for (let n = KEEP; n === KEEP || encodeURIComponent(kept).length > 1800; n -= 20) kept = Array.from(typed).slice(0, n).join("");
        const href = demoSignInHref("advertiser", kept ? `/send-ad?ask=${encodeURIComponent(kept)}` : "/send-ad");
        if (demoIsExternal) window.location.assign(href); else navigate(href);
        return;
      }
      const message = typed || (screen ? tf("I would like to book {name}.", { name: screen.name }) : "");
      navigate(lh(`/contact${message ? `?message=${encodeURIComponent(Array.from(message).slice(0, KEEP).join(""))}` : ""}`));
    },
  };
}
