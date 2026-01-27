const CACHE = "kcm-pwa-v14-mobilefix7";
const ASSETS = [
  "/kcm/",
  "/kcm/index.html?v=20",
  "/kcm/mobile-viewer.html?v=20",
  "/kcm/manifest.webmanifest",
  "/kcm/sw.js",
  "/kcm/icons/icon-192.png",
  "/kcm/icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.map(k => (k !== CACHE ? caches.delete(k) : null))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  event.respondWith(
    fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((cache) => cache.put(req, copy));
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match("/kcm/")))
  );
});
