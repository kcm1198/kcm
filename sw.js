const CACHE = "kcm-pwa-20260127-120247";
const ASSETS = [
  "/kcm/",
  "/kcm/index.html",
  "/kcm/mobile-viewer.html",
  "/kcm/manifest.webmanifest",
  "/kcm/icons/icon-192.png",
  "/kcm/icons/icon-512.png"
];

// install: precache
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

// activate: clean old
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.map(k => (k !== CACHE ? caches.delete(k) : null))))
      .then(() => self.clients.claim())
  );
});

// allow page to trigger immediate activation
self.addEventListener("message", (event) => {
  const msg = event?.data;
  if (!msg) return;
  if (msg.type === "SKIP_WAITING") self.skipWaiting();
  if (msg.type === "CLEAR_CACHES") {
    event.waitUntil(
      caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k))))
    );
  }
});

// fetch: network-first for html, cache-first for others
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // only handle our scope
  if (!url.pathname.startsWith("/kcm/")) return;

  const accept = req.headers.get("accept") || "";
  const isHTML = accept.includes("text/html") || url.pathname.endsWith(".html") || url.pathname.endsWith("/kcm/") || url.pathname === "/kcm/";

  if (isHTML) {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then(r => r || caches.match("/kcm/index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((cache) => cache.put(req, copy));
      return res;
    }))
  );
});
