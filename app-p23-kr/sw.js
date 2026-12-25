// 시편 23편 암송 수채화 (Grace Watercolor 인증 연동판) — 서비스워커
// 전략: 네트워크 우선(network-first) + 오프라인 시 캐시 폴백
// (온라인일 때는 항상 최신 파일을 받고, 받은 응답으로 캐시를 갱신하므로 업데이트된 파일이 구버전에 갇히지 않는다)
// 캐시 이름은 인증 연동판 전용(psalm23-kr-gw-auth-v*)으로 분리해 기존 데모 캐시(psalm23-kr-pwa-v*)와 절대 충돌하지 않는다.
const CACHE_PREFIX = "psalm23-kr-gw-auth-";
const CACHE_NAME = CACHE_PREFIX + "v2";
// 프리캐시: 1번 곡(Grace on repeat, assets/psalm23.mp3)까지만 미리 받아 두고
// 2~6번 곡(assets/psalm23-02.mp3 ~ psalm23-06.mp3, 합계 약 28MB)은 재생할 때 처음 받아
// 아래 fetch 핸들러가 그때그때 캐시에 넣는다(다음부터는 오프라인에서도 재생).
const CACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./bg.jpg",
  "./sketch.jpg",
  "./assets/p23-photo.jpg",
  "./icon-192.png",
  "./icon-512.png",
  "./assets/psalm23.mp3",
  "./vendor/mp4-muxer.js"
];

function cacheOne(cache, url) {
  // 한 파일이 일시적으로 실패해도 나머지 자산은 캐시되도록 개별 캐시 (+ 1회 재시도)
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
  // 인증 서버(/api/*) 요청은 어떤 경우에도 가로채거나 오프라인 캐시하지 않는다 (network-only)
  if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname.indexOf("/api/") !== -1) return;
  // same-origin 정적 자산만 캐시 대상 (인증 서버는 다른 origin이라 여기서도 제외된다)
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
