// 회전수 자동 측정(js/motion/autospin.js): 그려 낸 도는 공(실밥 곡선)을 프레임마다 잘라 같은 모양이 다시 보이는 간격으로 rpm 을 낸다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var S;
  var W = 200, H = 120;
  var near = function (got, want, tol, what) { ok(Math.abs(got - want) <= tol, what + ': ' + got + ' (바라는 값 ' + want + ' ± ' + tol + ')'); };

  // 지름 d 의 공을 (x, y) 에 각 a(라디안)만큼 돌려 그린다 — 실밥 같은 굽은 줄 둘 + 한쪽에만 점(반 바퀴 대칭이 아니게)
  function frame(x, y, d, a) {
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var g = c.getContext('2d');
    g.fillStyle = '#3a5a3a'; g.fillRect(0, 0, W, H);
    g.translate(x, y); g.rotate(a);
    g.fillStyle = '#f2f0e8'; g.beginPath(); g.arc(0, 0, d / 2, 0, 7); g.fill();
    g.strokeStyle = '#b02020'; g.lineWidth = d / 9;
    g.beginPath(); g.arc(-d * 0.55, 0, d * 0.42, -1, 1); g.stroke();
    g.beginPath(); g.arc(d * 0.55, 0, d * 0.42, Math.PI - 1, Math.PI + 1); g.stroke();
    g.fillStyle = '#202020'; g.beginPath(); g.arc(0, -d * 0.28, d / 10, 0, 7); g.fill();
    var img = g.getImageData(0, 0, W, H), lum = new Float32Array(W * H);
    for (var i = 0; i < lum.length; i++) lum[i] = 0.299 * img.data[4 * i] + 0.587 * img.data[4 * i + 1] + 0.114 * img.data[4 * i + 2];
    return lum;
  }

  // rate 장/초 영상에서 rpm 으로 도는 공을 n 장 · 가운데를 jitter px 만큼 틀리게 잘라 잰다
  function measure(rpm, rate, d, n, jitter) {
    var patches = [];
    for (var k = 0; k < n; k++) {
      var t = k / rate, x = 30 + k * 4, y = 60 + Math.sin(k) * 2;
      var lum = frame(x, y, d, 2 * Math.PI * rpm / 60 * t);
      patches.push(S.cropBall(lum, W, H, x + jitter * Math.sin(k * 2.3), y + jitter * Math.cos(k * 1.7), d));
    }
    return S.spinFromPatches(patches, { rate: rate, ballPx: d });
  }

  test('(준비) 회전수 자동 측정 모듈을 불러온다', async function () {
    S = await import('/js/motion/autospin.js?v=7');
    ok(S.spinFromPatches && S.cropBall, '모듈 로드');
  });

  test('240장 영상: 그린 회전수가 나온다(가운데가 1px 어긋나도)', async function () {
    [[2400, 20], [1800, 24], [2800, 18], [1200, 20]].forEach(function (c) {
      var r = measure(c[0], 240, c[1], 40, 1);
      ok(r.rpm, c[0] + 'rpm 을 잰다 ' + JSON.stringify(r));
      if (!r.rpm) return;
      near(r.rpm, c[0], c[0] * 0.05, '회전수'); ok(r.low <= c[0] && r.high >= c[0], '범위 안 ' + r.low + '~' + r.high); ok(r.sane, '말이 되는 값');
    });
  });

  test('못 재는 영상은 숫자 없이 까닭만', async function () {
    eq(measure(2400, 240, 10, 40, 0).why, 'small', '공이 작다');
    eq(measure(2400, 60, 20, 40, 0).why, 'slow', '60장 영상');
    eq(measure(2400, 240, 20, 8, 0).why, 'short', '몇 장 안 보인 공');
    var seed = 7, rand = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };   // 늘 같은 「아무렇게나」(Math.random 은 가끔 닮은 간격이 우연히 생긴다)
    var still = []; for (var k = 0; k < 30; k++) still.push(S.cropBall(frame(60, 60, 20, rand() * 7), W, H, 60, 60, 20));
    eq(S.spinFromPatches(still, { rate: 240, ballPx: 20 }).why, 'unclear', '아무렇게나 도는 공(닮은 간격이 없음)');
  });
})();
