const CACHE = "kcm-pwa-v1";
const ASSETS = [
  "/kcm/",
  "/kcm/index.html",
  "/kcm/manifest.webmanifest",
  "/kcm/sw.js",
  "/kcm/icons/icon-192.png",
  "/kcm/icons/icon-512.png"
];

// 설치 시 캐시
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// 활성화 시 오래된 캐시 정리
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.map(k => (k !== CACHE ? caches.delete(k) : null)))
    )
  );
  self.clients.claim();
});

// 네트워크 우선(실패 시 캐시) — 업데이트 반영이 쉬움
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match("/kcm/")))
  );
});
