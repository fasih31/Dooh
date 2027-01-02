import { apiOrigin } from "@/lib/api-url";

/*
 * Servers on small hosting plans go to sleep when nobody uses them and need
 * up to a minute to start again. While they start, requests fail with a
 * network error or a 502, 503 or 504. This wrapper retries safe requests
 * (GET and HEAD) to our own API for up to about 90 seconds, and tells the
 * page when a request is slow so it can show a short "starting up" notice.
 */

export const SLOW_EVENT = "orkiva:api-slow";
export const READY_EVENT = "orkiva:api-ready";
/** The API no longer accepts this session: it ended while the person was working (components/session-end). */
export const ENDED_EVENT = "orkiva:session-ended";

const RETRY_STATUS = new Set([502, 503, 504]);
const MAX_WAIT_MS = 90_000;
const SLOW_AFTER_MS = 4_000;

let pending = 0;
let slowShown = false;

function isOurApi(url: string): boolean {
  try {
    const u = new URL(url, window.location.href);
    if (!u.pathname.startsWith("/api/")) return false;
    if (u.origin === window.location.origin) return true;
    return Boolean(apiOrigin) && u.origin === new URL(apiOrigin).origin;
  } catch {
    return false;
  }
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    const t = window.setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        window.clearTimeout(t);
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

function markSlow() {
  if (!slowShown) {
    slowShown = true;
    window.dispatchEvent(new Event(SLOW_EVENT));
  }
}

/** A signed-in request turned away. Checking the saved session when the site opens is the workspace's own job. */
function noticeEnded(url: string, headers: HeadersInit | undefined, status: number) {
  if (status !== 401 || url.includes("/api/auth/session")) return;
  const sent = new Headers(headers).get("authorization") ?? "";
  const token = window.sessionStorage.getItem("orkiva-session-token");
  // Only for the session in use now: a screen's own key, or an older session, says nothing about it.
  if (token && sent === `Bearer ${token}`) window.dispatchEvent(new Event(ENDED_EVENT));
}

function settle() {
  pending = Math.max(0, pending - 1);
  if (pending === 0 && slowShown) {
    slowShown = false;
    window.dispatchEvent(new Event(READY_EVENT));
  }
}

export function installWakeRetry(): void {
  if (typeof window === "undefined" || (window as { __orkivaWake?: boolean }).__orkivaWake) return;
  (window as { __orkivaWake?: boolean }).__orkivaWake = true;
  const original = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!isOurApi(url)) return original(input, init);
    const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined);
    // Anything that changes something is sent once, never repeated, but the page still says why it is slow.
    if (method !== "GET" && method !== "HEAD") {
      const timer = window.setTimeout(markSlow, SLOW_AFTER_MS);
      pending += 1;
      try { const res = await original(input, init); noticeEnded(url, headers, res.status); return res; } finally { window.clearTimeout(timer); settle(); }
    }

    const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
    const started = Date.now();
    const slowTimer = window.setTimeout(markSlow, SLOW_AFTER_MS);
    pending += 1;
    let delay = 1_500;
    try {
      for (;;) {
        try {
          const res = await original(input instanceof Request ? input.clone() : input, init);
          if (!RETRY_STATUS.has(res.status) || Date.now() - started > MAX_WAIT_MS) { noticeEnded(url, headers, res.status); return res; }
        } catch (err) {
          if (signal?.aborted || (err as { name?: string })?.name === "AbortError") throw err;
          if (Date.now() - started > MAX_WAIT_MS) throw err;
        }
        markSlow();
        await sleep(delay, signal);
        delay = Math.min(delay * 1.6, 8_000);
      }
    } finally {
      window.clearTimeout(slowTimer);
      settle();
    }
  };
}

/** Starts the API early, so it is awake by the time the page asks for data. */
export function warmApi(): void {
  const target = apiOrigin ? `${apiOrigin}/api/healthz` : "/api/healthz";
  window.fetch(target, { cache: "no-store" }).catch(() => undefined);
}
