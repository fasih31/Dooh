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

const CONSENT_STORAGE_NAME = "orkiva_consent_v1";
const OPEN_EVENT = "orkiva:consent-open";

function config(): AnalyticsConfig | null {
  if (typeof window === "undefined") return null;
  const value = window.__orkivaAnalytics;
  return value && typeof value.id === "string" && value.id ? value : null;
}

export function analyticsEnabled(): boolean {
  return config() !== null;
}

// Only campaign tags stay in the address; anything else in a query or hash (sign-in links, tokens, typed
// searches) is dropped. Keep this in step with the copy in deploy/test-site/45-analytics.sh, which sets the
// same page context before Google's tag loads.
const KEPT_QUERY = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid"];
// Path parts that look like record ids (numbers, uuids, long random strings) are replaced.
const ID_PART = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|(?=.*\d)[A-Za-z0-9_-]{16,})$/i;

/** An address with ids replaced by :id and no hash; only campaign tags are kept, and only when asked. */
export function sanitizeUrl(href: string, keepCampaign = true): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return "";
  }
  const path = url.pathname.split("/").map((part) => (ID_PART.test(part) ? ":id" : part)).join("/");
  const kept = new URLSearchParams();
  if (keepCampaign) {
    for (const key of KEPT_QUERY) {
      const value = url.searchParams.get(key);
      if (value) kept.set(key, value.slice(0, 100));
    }
  }
  const rest = kept.toString();
  return `${url.origin}${path}${rest ? `?${rest}` : ""}`;
}

/** Pages whose address carries a one-time secret (account links, sign-in tokens): nothing is sent there. */
export function isSecretPage(path: string, hash: string): boolean {
  return /^(\/ar)?\/auth\//.test(path) || /(^#|&)(orkiva_token|token)=/.test(hash);
}

/**
 * Points every later hit, automatic or ours, at the cleaned address, and switches Google's tag off
 * entirely on pages with a secret in the address. Called on every route change and before every event.
 * Returns false where nothing may be sent.
 */
export function syncPageContext(): boolean {
  const settings = config();
  if (!settings || !window.gtag) return false;
  const secret = isSecretPage(window.location.pathname, window.location.hash);
  (window as unknown as Record<string, unknown>)[`ga-disable-${settings.id}`] = secret;
  if (secret) return false;
  const context = {
    page_location: sanitizeUrl(window.location.href),
    page_referrer: document.referrer ? sanitizeUrl(document.referrer, false) : "",
  };
  try {
    window.gtag("set", context);
    if (settings.gtm) window.dataLayer?.push(context);
  } catch {
    /* analytics must never break the page */
  }
  return true;
}

/** Sends one event with the cleaned page address. Does nothing when analytics is off or on a secret page. */
export function track(event: string, params: Params = {}): void {
  const settings = config();
  if (!settings || !window.gtag || !syncPageContext()) return;
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== ""));
  const withPage = { page_location: sanitizeUrl(window.location.href), ...clean };
  try {
    if (settings.gtm) window.dataLayer?.push({ event, ...withPage });
    else window.gtag("event", event, withPage);
  } catch {
    /* analytics must never break the page */
  }
}

export function trackPageView(): void {
  if (!analyticsEnabled()) return;
  track("page_view", {
    page_title: document.title,
    language: document.documentElement.lang || "en",
  });
}

export function storedConsent(): ConsentChoice | null {
  try {
    const value = window.localStorage.getItem(CONSENT_STORAGE_NAME);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

/** Saves the visitor's choice and tells Google's tag. Advertising storage always stays denied. */
export function setConsent(choice: ConsentChoice): void {
  try {
    window.localStorage.setItem(CONSENT_STORAGE_NAME, choice);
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
