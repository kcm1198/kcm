// 시편 1편 암송 수채화 체험판 — 서비스워커
// 전략: 네트워크 우선(network-first) + 오프라인 시 캐시 폴백
// (온라인일 때는 항상 최신 파일을 받고, 받은 응답으로 캐시를 갱신하므로 업데이트된 파일이 구버전에 갇히지 않는다)
const CACHE_PREFIX = "psalm1-pwa-";
const CACHE_NAME = CACHE_PREFIX + "v1";
const CACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./bg.jpg",
  "./sketch.jpg",
  "./icon-192.png",
  "./icon-512.png",
  "./track-20s.mp3",
  "./track-40s.mp3",
  "./track-60s.mp3"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CACHE_ASSETS))
      .catch(() => {})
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
