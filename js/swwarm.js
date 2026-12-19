// 앱 · 모션 페이지가 같이 쓰는 「SW 캐시 되메우기」 — index.html · motion.html 이 이 파일 하나를 읽는다
//  · 전에는 index.html 안에만 있어서, 모션 페이지로 바로 들어온 기기는 다음 날 인터넷 없이 열면 껍데기가 떴다(2026-12-08)
if ('serviceWorker' in navigator) {
    // 앱을 여는 데 쓴 파일을 SW 캐시에 마저 담는다. 전날 한 번만 열면 다음 날 인터넷 없이 앱이 안 떴다:
    //  · 처음 여는 동안 받은 파일은 SW 를 거치지 않았다 (설치가 끝나기 전)
    //  · 외부 <script>·<link> 는 SW 가 내용을 못 봐 담지 않는다 (신호가 약하면 이것들이 화면을 막는다)
    // 캐시에 없는 것만 다시 요청하면 SW 가 담는다. 브라우저 캐시에서 오므로 다시 내려받지 않는다. API 호출(fetch · 통계)은 빼고 파일만
    window._slSwWarm = function() {
      if (!navigator.serviceWorker.controller || !window.caches) return;
      var page = location.href.split('#')[0];
      var urls = performance.getEntriesByType('resource').filter(function(r) {
        // vendor/(동작 분석 엔진 · 모델)는 fetch 로 받아 initiatorType 이 달라도 담는다 — SW 가 붙기 전에 분석한 첫 방문도 다음엔 인터넷 없이
        var vendor = r.name.indexOf(new URL('vendor/', location.href).href) === 0;
        return vendor || (['script', 'link', 'css', 'img'].indexOf(r.initiatorType) >= 0 && !/google(tagmanager|-analytics)\.com\//.test(r.name));
      }).map(function(r) { return r.name; });
      [page].concat(urls).forEach(function(u) {
        caches.match(u).then(function(hit) {
          if (!hit) return fetch(u, u === page ? { headers: { Accept: 'text/html' } } : {});
        }).catch(function() {});
      });
    };
    // load 만 기다리면 안 된다: 신호가 약해 통계 스크립트가 매달리면 load 가 한참 안 온다. 모듈까지 다 받은 DOMContentLoaded 뒤에 담고, load 때 남은 것을 한 번 더
    function _slSwWarmSoon() {
      var soon = function() { setTimeout(window._slSwWarm, 500); };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', soon); else soon();
      if (document.readyState !== 'complete') window.addEventListener('load', soon);
    }
    _slSwWarmSoon();   // 이미 SW 가 있을 때. 첫 방문은 아래 controllerchange 에서
    navigator.serviceWorker.addEventListener('controllerchange', _slSwWarmSoon);
}
