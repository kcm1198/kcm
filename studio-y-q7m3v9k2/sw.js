// Grace Studio (오프라인) — 오프라인 웹 스튜디오 서비스워커 v5
// 전략: 캐시 우선(cache-first) + 404 방어 폴백
//  · 캐시에 있으면 네트워크를 아예 보지 않고 즉시 캐시로 응답한다(0.01초).
//    → 서버가 404/410/5xx를 돌려주거나 오프라인이어도, 한 번 담긴 파일은 평생 정상 실행!
//  · 캐시에 없을 때만 fetch(req)로 받아온다.
//    - 200(통째)이면 캐시에 저장 후 반환
//    - 206(Range 조각)이면 반환하고, 통째 파일을 뒤에서 한 번 더 받아 캐시해 둔다
//    - !res.ok(특히 404·410·5xx) 또는 네트워크 실패 → 페이지 이동(navigate)이면
//      무조건 캐시된 ./index.html → ./ 로 방어(흰 404 화면이 뜨지 않는다)
//  · ../app-pXX-kr/* 그림, ../audio-kr-library/* 곡도 같은 origin GET이라
//    이 캐시 우선 규칙이 그대로 적용돼 한 번 연 그림/곡은 서버와 무관하게 영구 오프라인 재생!
// 캐시 이름은 오프라인 스튜디오 전용(studio-y-offline-v*)으로 분리해 다른 앱 캐시와 절대 충돌하지 않는다.
const CACHE_PREFIX = "studio-y-offline-";
const CACHE_NAME = CACHE_PREFIX + "v5";
// 프리캐시: HTML·매니페스트·기본 그림 3막(시편 1편)·기본 음악·핵심 UI·공통서재 목록.
// 다른 시편 그림(../app-pXX-kr/*.jpg)과 공통서재 곡(../audio-kr-library/*.mp3)은
// 처음 불러올 때 아래 fetch 핸들러가 통째(200)로 캐시에 넣는다(다음부터는 캐시 우선=서버 무관).
const CACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./bg.jpg",
  "./sketch.jpg",
  "./assets/p1-photo.jpg",
  "./assets/p91-ending.mp4",
  "./icon-192.png",
  "./icon-512.png",
  "./assets/psalm1.mp3",
  "./vendor/mp4-muxer.js",
  "./arts-data.js",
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
//  2) 캐시로 답할 때는 요청된 Range 범위만 잘라 206으로 돌려준다.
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
        "Content-Type": hit.headers.get("Content-Type") || "audio/mpeg",
        "Content-Length": String(slice.byteLength),
        "Content-Range": "bytes " + rg.start + "-" + rg.end + "/" + total,
        "Accept-Ranges": "bytes"
      }
    });
  });
}

// 이 스튜디오 캐시에서 먼저 찾고(질의문자열 ?v=... 무시), 없으면 같은 origin의 다른 캐시도 본다
// (다른 앱이 이미 캐시한 ../app-pXX-kr/* 그림·../audio-kr-library/* 곡 재활용).
function cachedMatch(req) {
  return caches.open(CACHE_NAME)
    .then((cache) => cache.match(req, { ignoreSearch: true }))
    .catch(() => null)
    .then((hit) => hit || caches.match(req, { ignoreSearch: true }));
}

// 페이지 이동(navigate) 404/오프라인 방어용: 캐시된 ./index.html → ./
function cachedIndex() {
  return caches.open(CACHE_NAME)
    .then((cache) => cache.match("./index.html"))
    .catch(() => null)
    .then((hit) => hit || caches.match("./index.html"))
    .then((hit) => hit || caches.match("./"));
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
      .then((keys) => {
        const oldKeys = keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME);
        // v4 이하 캐시에 이미 담아 둔 그림·곡(프리캐시 밖의 ../app-pXX-kr/*, ../audio-kr-library/*)을
        // 버리지 않고 v5 캐시로 옮겨 둔다 → v5 설치 직후 서버가 404로 내려가도 그대로 오프라인 재생.
        return caches.open(CACHE_NAME).then((newCache) =>
          Promise.all(oldKeys.map((oldKey) =>
            caches.open(oldKey).then((oldCache) =>
              oldCache.keys().then((oldReqs) =>
                Promise.all(oldReqs.map((oldReq) =>
                  newCache.match(oldReq, { ignoreSearch: true })
                    .then((already) => already || oldCache.match(oldReq)
                      .then((res) => res && newCache.put(oldReq, res)))
                    .catch(() => {})
                ))
              )
            ).catch(() => {})
          ))
        );
      })
      .then(() => caches.keys())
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
  // 외부 인증 서버 등 다른 origin 요청은 가로채지 않는다 (이 스튜디오는 서버 통신이 없다)
  if (url.origin !== self.location.origin) return;

  const isNavigate = req.mode === "navigate" || req.destination === "document";

  event.respondWith(
    cachedMatch(req).then((hit) => {
      // ① 캐시 히트 → 인터넷 확인 없이 즉시 반환! 서버 404·오프라인과 무관하게 100% 정상 실행
      if (hit) return rangedFromCached(hit, req);

      // ② 캐시 미스일 때만 네트워크
      return fetch(req)
        .then((res) => {
          if (isFullOk(res)) {
            const copy = res.clone();
            caches.open(CACHE_NAME)
              .then((cache) => cache.put(req, copy))
              .catch(() => {});
            return res;
          }
          if (res && res.status === 206 && req.headers.has("range")) {
            // 미디어 조각 응답 → 통째 파일을 뒤에서 한 번 캐시해 둔다(오프라인 재생용)
            cacheMediaFull(url);
            return res;
          }
          // 서버가 404/410/5xx 등 !res.ok를 돌려줘도 페이지 이동은 캐시된 index.html로 방어
          if (!res || !res.ok) {
            if (isNavigate) {
              return cachedIndex().then((indexHit) => indexHit || res);
            }
          }
          return res;
        })
        .catch(() => {
          // 네트워크 실패(오프라인)
          if (isNavigate) {
            return cachedIndex().then((indexHit) => indexHit || new Response("", { status: 504, statusText: "Offline" }));
          }
          return new Response("", { status: 504, statusText: "Offline" });
        });
    })
  );
});
