// The build puts a stamp of its own files in place of "dev" (vite.config.ts), so each new version starts with an
// empty cache and the files of the old one are dropped.
const CACHE = "orkiva-grid-shell-dev";
// Kept from the start: only what the "You're offline" page and the installed app need. Everything else is kept when
// it is first used, so a first visit downloads nothing it doesn't show.
const SHELL = ["/offline.html", "/manifest.webmanifest", "/pwa-192.png"];
const SHELL_PATHS = new Set(SHELL);
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith("orkiva-grid-shell-") && key !== CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) return;
  // Short links on posters and screens go to the server, which forwards to the brand's site.
  if (url.pathname.startsWith("/go/")) return;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("/offline.html")),
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  // The website's own photos have a version in their name, and so do the files in /assets/.
  if (
    url.search ||
    (!SHELL_PATHS.has(url.pathname) &&
      !url.pathname.startsWith("/assets/") &&
      !url.pathname.startsWith("/images/"))
  )
    return;
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          // Copied before the page starts reading it, and only when it came whole.
          if (response.status === 200) {
            const copy = response.clone();
            event.waitUntil(
              caches
                .open(CACHE)
                .then((cache) => cache.put(request, copy))
                .catch(() => undefined),
            );
          }
          return response;
        }),
    ),
  );
});
