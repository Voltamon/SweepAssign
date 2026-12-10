const CACHE_NAME = "bound-worker-v1";
const SHELL_CACHE_KEY = "/worker";
const PRECACHE_URLS = [
  "/worker",
  "/worker-manifest.webmanifest",
  "/icons/worker-192.png",
  "/icons/worker-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            fetch(url, { credentials: "same-origin" }).then((resp) => {
              if (resp.ok) return cache.put(url, resp);
              return null;
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API or OAuth endpoints.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp.ok && url.pathname.startsWith("/worker")) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(SHELL_CACHE_KEY, copy));
          }
          return resp;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) || (await caches.match(SHELL_CACHE_KEY));
          return cached || Response.error();
        })
    );
    return;
  }

  const isCacheableStatic =
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/data/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/worker-manifest.webmanifest";

  if (!isCacheableStatic) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((resp) => {
        if (resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return resp;
      });
    })
  );
});
