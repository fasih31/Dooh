import type { ReactNode } from "react";
import { Link } from "wouter";
import { demoAvailable } from "@/lib/demo-link";
import { useSignupOpen } from "@/lib/signup-open";
import { lh, t } from "@/lib/site-lang";

/**
 * A link to "Create account". While new accounts are closed it opens the demo instead (or the contact page), so no
 * button on the website promises an account that can't be made yet. `closed`: "hide" where the demo is already beside it.
 */
export function JoinLink({ to, closed = "demo", className, children, testId }: { to: string; closed?: "demo" | "contact" | "hide"; className?: string; children: ReactNode; testId?: string }) {
  const { open } = useSignupOpen();
  if (open !== false || !to.startsWith("/create-account")) return <Link className={className} href={lh(to)} data-testid={testId}>{children}</Link>;
  if (closed === "hide") return null;
  const demo = closed === "demo" && demoAvailable;
  return <Link className={className} href={lh(demo ? "/demo" : "/contact")} data-testid={testId}>{t(demo ? "Try the demo" : "Contact us")}</Link>;
}
