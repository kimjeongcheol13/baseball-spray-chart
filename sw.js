// SprayLab Service Worker v262
// 전략: HTML = 네트워크 우선 + 캐시 저장(오프라인 폴백용)
//        CSS/JS/이미지 = stale-while-revalidate (캐시 즉시 반환 + 백그라운드 갱신)
const CACHE_NAME = 'spraylab-v262';

// 동작 분석 엔진 · 모델(vendor/ — 폴더 이름에 판 번호가 있어 같은 주소의 내용은 바뀌지 않는다, 합쳐 약 60MB)
//  · 앱 캐시와 따로 둔다: 앱 판(CACHE_NAME)이 오를 때마다 지우면 수십 MB 를 다시 받는다. 파일을 바꿀 때는 새 폴더 + 이 이름의 숫자를 올린다
const VENDOR_CACHE = 'spraylab-vendor-1';
const VENDOR_PREFIX = new URL('vendor/', location.href).href;   // 이 앱의 vendor/ 만(같은 사이트의 다른 저장소 · 폴더는 아니다)

// HTML 을 이만큼 기다려도 안 오면(신호가 아주 약할 때) 전에 열어 둔 같은 주소를 먼저 보여 준다 (받은 최신본은 그대로 캐시에 들어가 다음에 열 때 쓴다)
const HTML_WAIT_MS = 3000;

// 설치 시 사전 캐싱할 핵심 로컬 파일 목록
// (버전 쿼리 없는 경로 — 런타임에 ?v= 버전드 요청이 들어오면 stale-while-revalidate로 추가 캐싱됨)
const CACHE_FILES = [
  './',
  './index.html',
  './motion.html',
  './motion-pc.html',
  './landing.html',
  './css/styles.css',
  './css/features.css',
  './js/core.js',
  './js/app.js',
  './js/ocr.js',
  './js/constants.js',
  './js/analytics.js',
  './player-logo.png',
  './manifest.json',
];

// 페이지에서 SKIP_WAITING 메시지 수신 시 즉시 활성화
self.addEventListener('message', function(e) {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('install', function(e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      // allSettled: 일부 실패(예: CDN 리소스)해도 설치 중단하지 않음
      return Promise.allSettled(
        CACHE_FILES.map(function(url) { return cache.add(url); })
      );
    })
  );
});

self.addEventListener('activate', function(e) {
  // 구버전 캐시 삭제, 현재 캐시 유지 — 이 앱이 만든 캐시(spraylab-*)만 지운다 (같은 출처의 다른 캐시는 건드리지 않음)
  e.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.filter(function(k) { return k.startsWith('spraylab-') && k !== CACHE_NAME && k !== VENDOR_CACHE; })
            .map(function(k) { return caches.delete(k); })
      );
    }).then(function() { return self.clients.claim(); })
      .then(function() {
        // 새 SW가 활성화되면 열려 있는 모든 페이지에 알림 → 페이지가 깨끗하게 새로고침
        return self.clients.matchAll({ type: 'window' }).then(function(clients) {
          clients.forEach(function(client) {
            client.postMessage({ type: 'SW_ACTIVATED' });
          });
        });
      })
  );
});

self.addEventListener('fetch', function(e) {
  var req = e.request;

  // GET 요청만 처리 — Supabase POST/WebSocket 등은 SW 통과 (silent pass-through)
  if (req.method !== 'GET') return;

  // Supabase API(GET 포함)는 SW 가 가로채지 않는다: 같은 URL 이라도 헤더(x-team-code · Authorization)에 따라 응답이 달라지는데
  // 아래 stale-while-revalidate 는 URL 만으로 캐시해 오래된(또는 권한 변경 직후의 빈) 응답을 먼저 돌려준다
  if (new URL(req.url).hostname.endsWith('.supabase.co')) return;

  // 동작 분석 AI 훈련 코치의 모델 파일(수백 MB · Hugging Face · GitHub)은 SW 캐시에 넣지 않는다 — web-llm 이 자기 캐시(webllm/*)에 한 번만 넣는다
  var host = new URL(req.url).hostname;
  if (host === 'huggingface.co' || host === 'hf.co' || host.endsWith('.hf.co') || host.endsWith('.huggingface.co') || host === 'raw.githubusercontent.com') return;

  // 같은 사이트의 vendor/(동작 분석 엔진 · 모델): 캐시에 있으면 네트워크에 묻지 않는다 — 아래 stale-while-revalidate 는 열 때마다
  // 뒤에서 다시 받아 엔진(15MB) · 모델(6~31MB)을 매번 내려받았다. 처음 받은 것을 담아 두 번째부터 인터넷 없이 분석한다
  //  · 담기는 waitUntil 로 붙잡는다: 느린 망에서 모델(최대 31MB)을 다 받기 전에 SW 가 잠들면 담기가 끊겨 매번 다시 받았다
  //  · 다른 곳으로 돌려보낸 응답(공용 와이파이 로그인 화면 등)은 담지 않는다 — 다시 묻지 않으니 한 번 담기면 계속 깨진다
  if (req.url.indexOf(VENDOR_PREFIX) === 0) {
    e.respondWith(caches.open(VENDOR_CACHE).then(function(cache) {
      return cache.match(req).then(function(hit) {
        return hit || fetch(req).then(function(res) {
          if (res && res.status === 200 && !res.redirected) e.waitUntil(cache.put(req, res.clone()).catch(function() {}));
          return res;
        });
      });
    }));
    return;
  }

  // HTML 네비게이션: 네트워크 우선, 성공 시 캐시에도 저장, 실패 시 캐시 폴백
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    var net =
      fetch(new Request(req, { cache: 'no-cache' }))
        .then(function(res) {
          if (res && res.status === 200) {
            return res.text().then(function(html) {
              // SVG 로고를 이미지로 강제 교체
              html = html.replace(
                /<svg class="nav-logo"[\s\S]*?<\/svg>/,
                '<img class="nav-logo" src="player-logo.png" alt="SprayLab">'
              );
              html = html.replace(
                /<svg class="aw-logo-icon"[\s\S]*?<\/svg>/,
                '<img class="aw-logo-icon" src="player-logo.png" alt="SprayLab">'
              );
              var newRes = new Response(html, {
                status: res.status,
                statusText: res.statusText,
                headers: {'Content-Type': 'text/html; charset=utf-8'}
              });
              // 복사본은 지금 만든다: then 안에서 만들면 그때는 respondWith 가 본문을 이미 읽어 clone() 이 오류 → 저장이 안 됐다.
              //  그래서 캐시의 페이지가 설치 때 것에 머물러, 모션 JS 버전이 오르면 인터넷 없이 열 때 옛 app.js 를 찾다 빈 화면이 떴다(2026-12-10)
              var copy = newRes.clone();
              caches.open(CACHE_NAME).then(function(cache) { cache.put(req, copy); });
              return newRes;
            });
          }
          return res;
        })
        .catch(function() {
          // 오프라인 폴백: 정확한 URL → index.html → 루트 순서로 탐색
          return caches.match(req)
            // 같은 페이지를 ?물음표 뒤만 다르게 열었을 때(motion.html?mode=verify) — 이 줄이 없으면 아래 index.html 이
            // 모든 페이지의 폴백이 되어, 인터넷 없이 모션 페이지를 열면 타구 기록 앱 화면이 떴다
            .then(function(r) { return r || caches.match(req, { ignoreSearch: true }); })
            .then(function(r) { return r || caches.match('./index.html'); })
            .then(function(r) { return r || caches.match('./'); });
        });
    e.waitUntil(net);
    e.respondWith(new Promise(function(resolve) {
      // 같은 페이지만 쓴다(?app=1 은 열자마자 주소에서 지워져 뒤의 ? 는 다를 수 있다): 처음 가는 다른 페이지(landing.html 등)는 앱 화면으로 바꿔치지 않고 계속 기다린다
      var wait = setTimeout(function() {
        caches.match(req)
          .then(function(r) { return r || caches.match(req, { ignoreSearch: true }); })
          .then(function(r) { if (r) resolve(r); });
      }, HTML_WAIT_MS);
      net.then(function(r) { clearTimeout(wait); resolve(r); });
    }));
    return;
  }

  // CSS / JS / 이미지: stale-while-revalidate
  // 캐시에 있으면 즉시 반환 + 백그라운드에서 최신 버전 갱신
  e.respondWith(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.match(req).then(function(cached) {
        var fetchPromise = fetch(req).then(function(res) {
          if (res && res.status === 200) {
            cache.put(req, res.clone());
            // ?v= 버전드 에셋: 동일 pathname의 구버전 항목 자동 정리
            var url = new URL(req.url);
            if (url.search) {
              cache.keys().then(function(entries) {
                entries.forEach(function(entry) {
                  var eu = new URL(entry.url);
                  if (eu.pathname === url.pathname && eu.search !== url.search) {
                    cache.delete(entry);
                  }
                });
              });
            }
          }
          return res;
        }).catch(function() { return cached; }); // 오프라인 시 캐시 반환

        return cached || fetchPromise;
      });
    })
  );
});
