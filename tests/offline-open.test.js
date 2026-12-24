// 인터넷이 없거나 신호가 아주 약한 야구장에서 앱 열기 (파일럿 준비 11-07)
//   · sw.js: HTML 이 3초 안에 안 오면 전에 연 같은 주소를 먼저 보여 준다. 다른 주소로 바꿔치지 않는다
//   · index.html _slSwWarm: 앱을 여는 데 쓴 파일 중 SW 캐시에 없는 것만 다시 요청해 담는다. 전날 한 번만 열어도 다음 날 뜨게
//   러너는 서비스 워커를 막아 둔다(run.mjs) → sw.js 는 가짜 self · caches · fetch 로 직접 돌리고, 실제 설치는 PR 때 손으로 쟀다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test, sleep = T.sleep;
  var PAGE = location.origin + '/index.html?app=1', ROOT_HTML = new URL('./index.html', location.href).href;

  async function loadSw(fetchStub, cached) {
    var src = await (await fetch('sw.js')).text(), on = {}, store = {};
    Object.keys(cached || {}).forEach(function (u) { store[u] = new Response(cached[u]); });
    var key = function (r) { return typeof r === 'string' ? new URL(r, location.href).href : r.url; };
    var cache = {
      put: function (r, res) { store[key(r)] = res; return Promise.resolve(); },
      match: function (r) { return Promise.resolve(store[key(r)]); },
      keys: function () { return Promise.resolve([]); },
      add: function (u) { store[key(u)] = new Response('담김'); return Promise.resolve(); }
    };
    var caches = {
      open: function () { return Promise.resolve(cache); },
      match: function (r, o) {
        var u = key(r), hit = store[u] || (o && o.ignoreSearch && store[Object.keys(store).filter(function (k) { return k.split('?')[0] === u.split('?')[0]; })[0]]);
        return Promise.resolve(hit && hit.clone());
      }
    };
    new Function('self', 'caches', 'fetch', src)({ addEventListener: function (t, f) { on[t] = f; }, skipWaiting: function () {}, clients: {} }, caches, fetchStub);
    return { on: on, store: store };
  }
  // 주소창 이동과 같은 HTML 요청을 흘려보낸다. got.text = 페이지가 받은 내용
  function open(sw, url) {
    var got = { text: null, kept: [] };
    sw.on.fetch({
      request: new Request(url, { headers: { accept: 'text/html' } }),
      waitUntil: function (p) { got.kept.push(p); },
      respondWith: function (p) { p.then(function (r) { return r.text(); }).then(function (t) { got.text = t; }); }
    });
    return got;
  }
  function later() { var d = {}; d.promise = new Promise(function (r) { d.resolve = r; }); return d; }

  test('약한 신호: HTML 이 3초 안에 안 오면 전에 연 같은 주소를 보여 주고, 늦게 온 최신본은 캐시에 담는다', async function () {
    var net = later(), sw = await loadSw(function () { return net.promise; }, (function () { var c = {}; c[PAGE] = '어제 화면'; return c; })());
    var got = open(sw, PAGE);
    await sleep(2000);
    eq(got.text, null, '3초 전에는 네트워크를 기다린다');
    await sleep(1500);
    eq(got.text, '어제 화면', '3초가 지나면 같은 주소 캐시');
    eq(got.kept.length, 1, '늦은 응답을 받을 때까지 SW 가 살아 있게 한다');
    net.resolve(new Response('오늘 화면', { status: 200 }));
    await got.kept[0]; await sleep(50);
    eq(await sw.store[PAGE].clone().text(), '오늘 화면', '다음에 열 때 쓸 최신본');
  });

  test('약한 신호: ?app=1 이 지워진 주소로만 담겨 있어도 같은 페이지면 3초 뒤 보여 준다', async function () {
    var c = {}; c[location.origin + '/index.html'] = '어제 화면';
    var sw = await loadSw(function () { return new Promise(function () {}); }, c);
    var got = open(sw, PAGE);
    await sleep(3500);
    eq(got.text, '어제 화면', '? 만 다른 같은 페이지');
  });

  test('약한 신호: 전에 안 연 주소는 3초가 지나도 앱 화면으로 바꿔치지 않고 네트워크를 기다린다', async function () {
    var net = later(), sw = await loadSw(function () { return net.promise; }, (function () { var c = {}; c[ROOT_HTML] = '앱 화면'; return c; })());
    var got = open(sw, location.origin + '/landing.html');
    await sleep(3500);
    eq(got.text, null, '아직 기다린다');
    net.resolve(new Response('랜딩', { status: 200 }));
    await sleep(50);
    eq(got.text, '랜딩', '네트워크 응답');
  });

  test('신호가 괜찮으면 네트워크 응답, 인터넷이 없으면 바로 캐시', async function () {
    var c = {}; c[PAGE] = '어제 화면';
    var sw = await loadSw(function () { return Promise.resolve(new Response('오늘 화면', { status: 200 })); }, c);
    var got = open(sw, PAGE);
    await sleep(50);
    eq(got.text, '오늘 화면', '네트워크 응답');

    var off = await loadSw(function () { return Promise.reject(new TypeError('offline')); }, (function () { var d = {}; d[ROOT_HTML] = '앱 화면'; return d; })());
    var g2 = open(off, PAGE);
    await sleep(50);
    eq(g2.text, '앱 화면', '인터넷 없음: 3초 기다리지 않고 index.html');
  });

  test('파일 담기: SW 가 없으면 안 돌고, 캐시에 없는 파일만 다시 요청한다. API 호출 · 통계는 다시 부르지 않는다', async function () {
    ok(typeof window._slSwWarm === 'function', 'index.html 에 _slSwWarm');
    var sw = navigator.serviceWorker, keep = {
      fetch: window.fetch,
      entries: performance.getEntriesByType,
      caches: Object.getOwnPropertyDescriptor(window, 'caches')
    };
    var o = location.origin, asked = [], ctl = null, E = function (t, n) { return { initiatorType: t, name: n }; };
    var list = [
      E('script', o + '/js/core.js?v=1'), E('script', o + '/js/app.js?v=271'), E('link', o + '/css/a.css?v=1'), E('css', 'https://fonts.gstatic.com/a.woff2'),
      E('img', o + '/player-logo.png'), E('script', 'https://cdnjs.cloudflare.com/x.min.js'),
      E('script', 'https://www.googletagmanager.com/gtag/js?id=G'), E('fetch', 'https://x.supabase.co/rest/v1/games'),
      E('xmlhttprequest', o + '/api'), E('beacon', 'https://region1.google-analytics.com/g/collect'),
      E('fetch', o + '/vendor/m/pose.task'), E('fetch', 'https://cdn.example.com/vendor/x.task')
    ];
    try {
      Object.defineProperty(sw, 'controller', { configurable: true, get: function () { return ctl; } });
      Object.defineProperty(window, 'caches', { configurable: true, value: { match: function (u) { return Promise.resolve(u === o + '/js/app.js?v=271' ? {} : undefined); } } });
      performance.getEntriesByType = function () { return list; };
      window.fetch = function (u, opt) { asked.push([u.replace(location.href.split('#')[0], 'PAGE'), opt && opt.headers && opt.headers.Accept || '']); return Promise.resolve(new Response('')); };
      window._slSwWarm();
      await sleep(30);
      eq(asked, [], 'SW 가 페이지를 잡기 전에는 요청 없음');
      ctl = {};
      window._slSwWarm();
      await sleep(30);
      eq(asked.map(function (a) { return a[0]; }).sort(), [
        'PAGE', o + '/css/a.css?v=1', o + '/js/core.js?v=1', o + '/player-logo.png', 'https://cdnjs.cloudflare.com/x.min.js', 'https://fonts.gstatic.com/a.woff2', o + '/vendor/m/pose.task'
      ].sort(), '캐시에 없는 파일과 이 페이지만 (같은 사이트 vendor/ 는 fetch 로 받아도 담는다)');
      eq(asked.filter(function (a) { return a[0] === 'PAGE'; })[0][1], 'text/html', '이 페이지는 HTML 요청으로 (SW 가 HTML 길로 담게)');
    } finally {
      delete sw.controller;
      if (keep.caches) Object.defineProperty(window, 'caches', keep.caches); else delete window.caches;
      performance.getEntriesByType = keep.entries;
      window.fetch = keep.fetch;
    }
  });
  // 모션 페이지(motion.html)는 index.html 로 바꿔치면 안 된다 — 인터넷 없이 열었을 때 타구 기록 앱 화면이 떴다(2026-12-08)
  test('인터넷 없음: 모션 페이지는 ? 뒤만 다른 같은 페이지를 주고, 앱 화면으로 바꿔치지 않는다', async function () {
    var c = {};
    c[new URL('./motion.html', location.href).href] = '모션 화면';
    c[ROOT_HTML] = '앱 화면';
    var sw = await loadSw(function () { return Promise.reject(new TypeError('offline')); }, c);
    var got = open(sw, location.origin + '/motion.html?mode=verify');
    await sleep(50);
    eq(got.text, '모션 화면', 'motion.html?mode=verify → 모션 페이지');

    var only = {}; only[ROOT_HTML] = '앱 화면';
    var sw2 = await loadSw(function () { return Promise.reject(new TypeError('offline')); }, only);
    var g2 = open(sw2, location.origin + '/motion.html');
    await sleep(50);
    eq(g2.text, '앱 화면', '모션 페이지가 캐시에 아예 없으면 지금처럼 앱 화면(빈 화면보다 낫다)');
  });

  test('설치하면 사전 캐싱에 앱 · 모션 · 랜딩 페이지가 모두 담긴다', async function () {
    var sw = await loadSw(function () { return Promise.reject(new TypeError("offline")); }, {});
    var kept = [];
    sw.on.install({ waitUntil: function (p) { kept.push(p); } });
    await Promise.all(kept);
    ['./index.html', './motion.html', './landing.html', './'].forEach(function (u) {
      ok(!!sw.store[new URL(u, location.href).href], u + ' 담김');
    });
  });
  // vendor/(동작 분석 엔진 · 모델, 수십 MB)는 한 번 받으면 다시 받지 않는다 — 두 번째부터 인터넷 없이 분석(2026-12-20)
  test('vendor 파일: 캐시에 없으면 받아 담고, 담긴 것은 네트워크에 묻지 않으며, 인터넷이 없어도 준다', async function () {
    var calls = 0, net = function () { calls++; return Promise.resolve(new Response('모델', { status: 200 })); };
    var url = location.origin + '/vendor/mediapipe-pose-landmarker/pose_landmarker_full.task';
    var sw = await loadSw(net, {});
    var ask = function (s) { var got = {}; s.on.fetch({ request: new Request(url), waitUntil: function () {}, respondWith: function (p) { got.p = p; } }); return got.p.then(function (r) { return r.text(); }); };
    eq(await ask(sw), '모델', '처음: 네트워크에서 받음');
    eq(calls, 1, '한 번 받음');
    ok(!!sw.store[url], '받은 것을 담았다');
    eq(await ask(sw), '모델', '두 번째: 담긴 것');
    eq(calls, 1, '두 번째는 네트워크에 묻지 않는다(뒤에서 다시 받지도 않는다)');
    var moved = await loadSw(function () { var r = new Response('<html>로그인</html>', { status: 200 }); Object.defineProperty(r, 'redirected', { value: true }); return Promise.resolve(r); }, {});
    await ask(moved);
    ok(!moved.store[url], '다른 곳으로 돌려보낸 응답(와이파이 로그인 화면 등)은 담지 않는다');
    var c = {}; c[url] = '담긴 모델';
    var off = await loadSw(function () { return Promise.reject(new TypeError('offline')); }, c);
    eq(await ask(off), '담긴 모델', '인터넷이 없어도 담긴 것을 준다');
  });
  test('앱 판이 올라 옛 캐시를 지워도 vendor 캐시는 남긴다', async function () {
    var src = await (await fetch('sw.js')).text(), on = {}, gone = [];
    var caches = { keys: function () { return Promise.resolve(['spraylab-v1', 'spraylab-vendor-1', 'other-app']); },
      delete: function (k) { gone.push(k); return Promise.resolve(true); } };
    var self = { addEventListener: function (t, f) { on[t] = f; }, skipWaiting: function () {},
      clients: { claim: function () { return Promise.resolve(); }, matchAll: function () { return Promise.resolve([]); } } };
    new Function('self', 'caches', 'fetch', src)(self, caches, function () {});
    var kept = [];
    on.activate({ waitUntil: function (p) { kept.push(p); } });
    await Promise.all(kept);
    eq(gone, ['spraylab-v1'], '옛 앱 캐시만 지움(vendor · 다른 앱 캐시는 남김)');
  });
  // 되메우기(js/swwarm.js)는 두 페이지가 같은 파일을 읽는다 — 한쪽만 고쳐 어긋나지 않게
  test('모션 페이지도 sw.js 등록과 되메우기 파일을 읽는다', async function () {
    var html = await (await fetch('motion.html')).text();
    ok(html.indexOf("navigator.serviceWorker.register('./sw.js'") > 0, 'motion.html 이 sw.js 를 등록');
    ok(html.indexOf('js/swwarm.js') > 0, 'motion.html 이 swwarm.js 를 읽음');
    var app = await (await fetch('index.html')).text();
    ok(app.indexOf('js/swwarm.js') > 0, 'index.html 도 같은 파일을 읽음');
    ok(app.indexOf('window._slSwWarm = function') < 0, '되메우기 코드가 index.html 에 복사돼 있지 않음');
  });
})();
