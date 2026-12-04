// 동작 분석 — 분석 · 찾기 동안 화면 꺼짐 막기 (js/motion/awake.js): 바쁠 때 걸고, 끝나면 풀고, 돌아오면 다시 건다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var W;
  // 가짜 wakeLock: 받은 잠금 목록 · fail = 다음 request 거절 · badRelease = 잠금 풀기가 거절됨
  function fakeApi() {
    var api = { locks: [], fail: false, badRelease: false };
    api.request = function (kind) {
      if (api.fail) return Promise.reject(new Error('안 됨'));
      var l = { kind: kind, released: false };
      l.release = function () { l.released = true; return api.badRelease ? Promise.reject(new Error('이미 풀림')) : Promise.resolve(); };
      api.locks.push(l);
      return Promise.resolve(l);
    };
    return api;
  }
  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
  var held = function (api) { return api.locks.filter(function (l) { return !l.released; }).length; };

  test('(준비) 화면 꺼짐 막기 모듈을 불러온다', async function () {
    W = await import('/js/motion/awake.js?v=1');
    ok(W.makeAwake, '모듈 로드');
  });

  test('바쁘면 화면 잠금을 하나만 걸고, 끝나면 푼다 · 받기 전에 끝나도 받자마자 푼다', async function () {
    var api = fakeApi(), a = W.makeAwake(api);
    a.set(true); a.set(true); await tick();
    eq([api.locks.length, api.locks[0].kind], [1, 'screen'], '두 번 불러도 화면 잠금 하나');
    a.set(false); await tick();
    eq(held(api), 0, '끝나면 푼다');
    a.set(true); a.set(false); await tick();
    eq([api.locks.length, held(api)], [2, 0], '받기 전에 끝남 → 받자마자 푼다');
    a.set(true); a.set(false); a.set(true); await tick();
    eq(held(api), 1, '켜고 끄고 다시 켜도 걸린 잠금은 하나');
    a.set(false); await tick();
    eq(held(api), 0, '모두 풀림');
  });

  test('화면이 꺼졌다 돌아오면(브라우저가 푼 뒤) 아직 바쁠 때만 다시 건다', async function () {
    var api = fakeApi(), a = W.makeAwake(api);
    a.set(true); await tick();
    api.locks[0].released = true;   // 브라우저가 풀었다
    a.resume(); await tick();
    eq(api.locks.length, 2, '다시 건다');
    a.set(false); a.resume(); await tick();
    eq(api.locks.length, 2, '바쁘지 않으면 걸지 않는다');
  });

  test('막을 수 없는 브라우저 · 거절 · 풀기 실패에도 조용히 지나간다(처리 안 된 거절 0)', async function () {
    var loud = 0, onLoud = function () { loud++; };
    window.addEventListener('unhandledrejection', onLoud);
    try {
      W.makeAwake(null).set(true);
      var api = fakeApi(), a = W.makeAwake(api);
      api.fail = true; a.set(true); await tick(); await tick();
      api.fail = false; a.resume(); await tick();
      eq(api.locks.length, 1, '거절된 뒤 다시 보이면 또 건다');
      api.badRelease = true; a.set(false); await tick();
      a.set(true); a.set(false); await tick(); await tick();
      eq(loud, 0, '처리 안 된 거절');
    } finally {
      window.removeEventListener('unhandledrejection', onLoud);
    }
  });
})();
