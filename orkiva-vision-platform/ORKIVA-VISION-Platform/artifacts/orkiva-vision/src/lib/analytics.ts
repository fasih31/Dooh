/**
 * Google Analytics, only where the server turns it on.
 *
 * The container writes /analytics-config.js at start (deploy/test-site/45-analytics.sh). On the
 * production website it sets window.__orkivaAnalytics, the Consent Mode defaults (everything denied)
 * and loads Google's tag. Everywhere else the file is empty, so every function here does nothing and
 * no banner shows. Never send names, emails, phone numbers, company names or account ids.
 */

type AnalyticsConfig = { id: string; gtm?: string };
type Params = Record<string, unknown>;
export type ConsentChoice = "granted" | "denied";

declare global {
  interface Window {
    __orkivaAnalytics?: AnalyticsConfig;
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const CONSENT_KEY = "orkiva_consent_v1";
const OPEN_EVENT = "orkiva:consent-open";

function config(): AnalyticsConfig | null {
  if (typeof window === "undefined") return null;
  const value = window.__orkivaAnalytics;
  return value && typeof value.id === "string" && value.id ? value : null;
}

export function analyticsEnabled(): boolean {
  return config() !== null;
}

/** Sends one event. Does nothing when analytics is off. */
export function track(event: string, params: Params = {}): void {
  const settings = config();
  if (!settings || !window.gtag) return;
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== ""));
  try {
    if (settings.gtm) window.dataLayer?.push({ event, ...clean });
    else window.gtag("event", event, clean);
  } catch {
    /* analytics must never break the page */
  }
}

// Only campaign tags stay in the address; anything else in a query or hash (sign-in links, tokens) is dropped.
const KEPT_QUERY = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid"];
// Path parts that look like record ids (numbers, uuids, long random strings) are replaced.
const ID_PART = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|(?=.*\d)[A-Za-z0-9_-]{16,})$/i;

function pageLocation(): string {
  const { origin, pathname, search } = window.location;
  const path = pathname.split("/").map((part) => (ID_PART.test(part) ? ":id" : part)).join("/");
  const query = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of KEPT_QUERY) {
    const value = query.get(key);
    if (value) kept.set(key, value.slice(0, 100));
  }
  const rest = kept.toString();
  return `${origin}${path}${rest ? `?${rest}` : ""}`;
}

export function trackPageView(): void {
  if (!analyticsEnabled()) return;
  track("page_view", {
    page_location: pageLocation(),
    page_title: document.title,
    language: document.documentElement.lang || "en",
  });
}

export function storedConsent(): ConsentChoice | null {
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

/** Saves the visitor's choice and tells Google's tag. Advertising storage always stays denied. */
export function setConsent(choice: ConsentChoice): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, choice);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  window.gtag?.("consent", "update", { analytics_storage: choice });
}

/** Opens the consent banner again (the footer's "Cookie settings" link). */
export function openConsentSettings(): void {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function onConsentSettingsOpen(listener: () => void): () => void {
  window.addEventListener(OPEN_EVENT, listener);
  return () => window.removeEventListener(OPEN_EVENT, listener);
}
