// 시편 104편 암송 수채화 (Grace Watercolor 인증 연동판) — 서비스워커
// 전략: 네트워크 우선(network-first) + 오프라인 시 캐시 폴백
// (온라인일 때는 항상 최신 파일을 받고, 받은 응답으로 캐시를 갱신하므로 업데이트된 파일이 구버전에 갇히지 않는다)
// 캐시 이름은 인증 연동판 전용(psalm104-kr-gw-auth-v4)으로 분리해 기존 데모 캐시(psalm104-kr-pwa-v*)와 절대 충돌하지 않는다.
const CACHE_PREFIX = "psalm104-kr-gw-auth-";
const CACHE_NAME = CACHE_PREFIX + "v13";
// 프리캐시: 이 앱의 기본 내장 곡까지만 미리 받아 두고(초기 로딩 가볍게),
// '시편의 한글판 공통서재' 곡(../audio-kr-library/*.mp3)과 나머지 내장 곡은
// 재생할 때 처음 받아 아래 fetch 핸들러가 그때그때 통째(200)로 캐시에 넣는다(다음부터는 오프라인에서도 재생).
const CACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./bg.jpg",
  "./sketch.jpg",
  "./assets/p104-photo.jpg",
  "./icon-192.png",
  "./icon-512.png",
  "./assets/psalm104.mp3",
  "./vendor/mp4-muxer.js",
  // 공통서재 목록(2KB JSON)은 오프라인 첫 실행에서도 시트에 보이도록 함께 프리캐시(곡 MP3는 프리캐시하지 않는다)
  "../audio-kr-library/library.json"
];

function cacheOne(cache, url) {
  // 한 파일이 일시적으로 실패해도 나머지 자산은 캐시되도록 개별 캐시 (+ 1회 재시도)
  return cache.add(url).catch(() => cache.add(url).catch(() => {}));
}

// ── 미디어 파일(MP3) Range 대응 ─────────────────────────────────────
// <audio>는 보통 Range 요청(bytes=...)을 보내고 서버는 206 조각 응답으로 답한다.
// 206 응답은 Cache API에 저장할 수 없으므로:
//  1) 206을 받으면 같은 파일을 Range 없이 한 번만 더 받아 통째(200)로 캐시해 두고,
//  2) 오프라인에서 캐시로 답할 때는 요청된 Range 범위만 잘라 206으로 돌려준다.
// 이 앱의 내장 곡과 '시편의 한글판 공통서재'(../audio-kr-library/*.mp3) 모두 이 경로로 캐시된다.
function isFullOk(res) {
  return !!(res && res.ok && res.status === 200 && res.type === "basic");
}

function cacheMediaFull(url) {
  const key = url.origin + url.pathname;
  return caches.open(CACHE_NAME).then((cache) =>
    cache.match(key).then((hit) => {
      if (hit) return;
      return fetch(key).then((full) => {
        if (isFullOk(full)) return cache.put(key, full);
      }).catch(() => {});
    })
  ).catch(() => {});
}

function parseByteRange(rangeHeader, total) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader || "").trim());
  if (!m) return null;
  let start, end;
  if (m[1] === "") {
    const n = parseInt(m[2], 10);
    if (!n) return null;
    start = Math.max(0, total - n);
    end = total - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === "" ? total - 1 : Math.min(parseInt(m[2], 10), total - 1);
  }
  if (!isFinite(start) || !isFinite(end) || start < 0 || end < start || start >= total) return null;
  return { start: start, end: end };
}

function rangedFromCached(hit, req) {
  const rangeHeader = req.headers.get("range");
  if (!rangeHeader) return Promise.resolve(hit);
  return hit.arrayBuffer().then((buf) => {
    const total = buf.byteLength;
    const rg = parseByteRange(rangeHeader, total);
    if (!rg) {
      return new Response("", { status: 416, statusText: "Range Not Satisfiable", headers: { "Content-Range": "bytes */" + total } });
    }
    const slice = buf.slice(rg.start, rg.end + 1);
    return new Response(slice, {
      status: 206,
      statusText: "Partial Content",
      headers: {
        "Content-Type": hit.headers.get("Content-Type") || "application/octet-stream",
        "Content-Length": String(slice.byteLength),
        "Content-Range": "bytes " + rg.start + "-" + rg.end + "/" + total,
        "Accept-Ranges": "bytes"
      }
    });
  });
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
        if (isFullOk(res)) {
          const copy = res.clone();
          caches.open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        } else if (res && res.status === 206 && req.headers.has("range")) {
          // 미디어 조각 응답 → 통째 파일을 뒤에서 한 번 캐시해 둔다(오프라인 재생용)
          cacheMediaFull(url);
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((hit) => {
          if (hit) return rangedFromCached(hit, req);
          if (req.mode === "navigate") {
            return caches.match("./index.html")
              .then((indexHit) => indexHit || caches.match("./"))
              .then((hit2) => hit2 || new Response("", { status: 504, statusText: "Offline" }));
          }
          return new Response("", { status: 504, statusText: "Offline" });
        }))
  );
});
