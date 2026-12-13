const CACHE = "orkiva-grid-shell-v9";
const SHELL = [
  "/",
  "/offline.html",
  "/mobile",
  "/manifest.webmanifest",
  "/pwa-192.png",
  "/pwa-512.png",
  "/pwa-maskable-512.png",
  "/pwa-icon.svg",
  "/pwa-maskable.svg",
  "/favicon.svg",
  "/images/orkiva-grid-city-network-v1.jpg",
  "/images/hfd-all-home-v1.jpg",
  "/images/hfd-all-advertiser-v1.jpg",
  "/images/hfd-all-agency-v1.jpg",
  "/images/hfd-all-publisher-v1.jpg",
  "/images/hfd-all-contact-v1.jpg",
];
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
  if (
    url.search ||
    (!SHELL_PATHS.has(url.pathname) && !url.pathname.startsWith("/assets/"))
  )
    return;
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok)
            caches
              .open(CACHE)
              .then((cache) => cache.put(request, response.clone()));
          return response;
        }),
    ),
  );
});
