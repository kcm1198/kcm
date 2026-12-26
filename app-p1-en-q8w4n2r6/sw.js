// Psalm 1 Watercolor Recitation (English KJV · Grace Watercolor licensed edition) — service worker
// Strategy: network-first, falling back to cache when offline.
// (When online it always fetches the latest file and refreshes the cache with the response,
//  so updated files never stay stuck behind an older version.)
// The cache name is kept separate for the English edition (psalm1-en-gw-auth-v*) so it never
// collides with the Korean edition cache (psalm1-gw-auth-*).
const CACHE_PREFIX = "psalm1-en-gw-auth-";
const CACHE_NAME = CACHE_PREFIX + "v12";
const CACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./bg.jpg",
  "./sketch.jpg",
  "./assets/p1-photo.jpg",
  "./icon-192.png",
  "./icon-512.png",
  "./assets/psalm1.mp3",
  "./vendor/mp4-muxer.js"
];

function cacheOne(cache, url) {
  // Cache each asset separately so one temporary failure doesn't block the rest (+ one retry)
  return cache.add(url).catch(() => cache.add(url).catch(() => {}));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(CACHE_ASSETS.map((url) => cacheOne(cache, url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never intercept or cache license server (/api/*) requests (network-only)
  if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname.indexOf("/api/") !== -1) return;
  // Cache same-origin static assets only (the auth server is another origin, so it is excluded here too)
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((hit) => {
          if (hit) return hit;
          if (req.mode === "navigate") {
            return caches.match("./index.html")
              .then((indexHit) => indexHit || caches.match("./"))
              .then((hit2) => hit2 || new Response("", { status: 504, statusText: "Offline" }));
          }
          return new Response("", { status: 504, statusText: "Offline" });
        }))
  );
});
