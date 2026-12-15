// 동작 분석 — 엔진에 그림을 더 잘 보여 주는 요령 (js/motion/boost.js): 확대 · 거울 · 살살 다듬기
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var B, S;
  var near = function (v, want, tol, m) { ok(typeof v === 'number' && Math.abs(v - want) <= tol, m + ' — 기대 ' + want + ' ± ' + tol + ', 실제 ' + v); };
  // 골반 가운데 (cx, cy) · 몸통 길이 0.2 인 사람. 왼손목(15)만 x = wristX 로 둔다
  function person(cx, cy, wristX) {
    var p = [], i;
    for (i = 0; i < 33; i++) p.push({ x: cx, y: cy, z: 0, visibility: 1 });
    p[11] = { x: cx + 0.05, y: cy - 0.2, z: 0, visibility: 1 }; p[12] = { x: cx - 0.05, y: cy - 0.2, z: 0, visibility: 1 };
    p[23] = { x: cx + 0.03, y: cy, z: 0, visibility: 1 }; p[24] = { x: cx - 0.03, y: cy, z: 0, visibility: 1 };
    p[15] = { x: wristX, y: cy - 0.1, z: 0, visibility: 1 };
    return p;
  }
  // 원래 그림에서 사람 p 를 좌우로 뒤집어 그린 그림에서 엔진이 낼 답(왼쪽 · 오른쪽 번호도 바뀐다)
  function flippedAnswer(p) { return B.unmirrorImage(p); }   // 뒤집기는 두 번 하면 제자리 — 같은 함수로 만든다
  var answer = function (lm) { return { landmarks: [lm], worldLandmarks: [lm] }; };

  test('준비', async function () {
    B = await import('/js/motion/boost.js?v=1');
    S = await import('/js/motion/signal.js?v=6');
    ok(B && S, '불러옴');
  });

  test('① 확대: 지금 읽은 넓이의 60% 보다 작을 때만 다시 읽고, 선수를 덜 놓친 쪽을 쓴다', async function () {
    ok(B.worthZoom({ w: 0.3, h: 0.3 }, null), '화면 전체 → 작은 네모');
    ok(!B.worthZoom({ w: 0.9, h: 0.9 }, null), '거의 화면 전체면 다시 읽지 않는다');
    ok(!B.worthZoom({ w: 0.25, h: 0.25 }, { w: 0.3, h: 0.3 }), '이미 꼭 맞는 네모');
    ok(!B.worthZoom(null, null), '네모 없음');
    ok(B.keepZoomed({ missing: 3, stopped: false }, { missing: 3 }), '같으면 확대한 쪽');
    ok(!B.keepZoomed({ missing: 4, stopped: false }, { missing: 3 }), '더 놓쳤으면 처음 쪽');
    ok(!B.keepZoomed({ missing: 0, stopped: true }, { missing: 3 }), '중단했으면 처음 쪽');
  });

  test('② 거울: 뒤집은 답을 되돌리면 왼쪽 · 오른쪽이 맞고, 두 답은 보이는 만큼 평균한다', async function () {
    var p = person(0.5, 0.6, 0.62), back = B.unmirrorImage(flippedAnswer(p));
    near(back[15].x, 0.62, 1e-12, '두 번 뒤집으면 제자리 — 왼손목');
    var f = flippedAnswer(p);
    near(f[16].x, 1 - 0.62, 1e-12, '뒤집은 그림에서는 왼손목이 오른손목 자리로');
    eq(B.unmirrorWorld([{ x: 0.3, y: 1 }].concat(p.slice(1)))[0].x, -0.3, 'world 는 x → -x');
    // 원래 답은 왼손목을 0.62, 뒤집은 답(되돌리면)은 0.66 으로 봄 → 평균 0.64
    var blended = B.blendResults(answer(p), answer(flippedAnswer(person(0.5, 0.6, 0.66))));
    near(blended.landmarks[0][15].x, 0.64, 1e-9, '같은 사람이면 평균');
    var shy = person(0.5, 0.6, 0.66); shy[15].visibility = 0.25;   // 뒤집은 쪽이 손목을 잘 못 봄 → 원래 쪽을 더 믿는다
    near(B.blendResults(answer(p), answer(flippedAnswer(shy))).landmarks[0][15].x, 0.62 + 0.04 * 0.2, 1e-9, '보이는 만큼 가중 평균');
  });

  test('② 거울: 한쪽만 찾았으면 찾은 쪽, 다른 사람을 잡았으면 원래 그림 쪽', async function () {
    var p = person(0.5, 0.6, 0.62), none = { landmarks: [], worldLandmarks: [] };
    eq(B.blendResults(answer(p), none).landmarks[0][15].x, 0.62, '뒤집은 쪽이 못 찾음');
    near(B.blendResults(none, answer(flippedAnswer(p))).landmarks[0][15].x, 0.62, 1e-12, '원래 쪽이 못 찾음 → 되돌린 뒤집은 답');
    var other = person(0.8, 0.6, 0.9);   // 골반이 0.3 떨어짐(몸통 0.2 의 1.5배) → 다른 사람
    eq(B.blendResults(answer(p), answer(flippedAnswer(other))).landmarks[0][15].x, 0.62, '다른 사람이면 원래 쪽');
  });

  test('③ 살살 다듬기: 잡음은 가우시안만큼 줄이고, 꼭대기는 덜 깎는다 · 곧은 선은 그대로', async function () {
    var peak = []; for (var i = 0; i < 41; i++) peak.push(Math.exp(-((i - 20) * (i - 20)) / (2 * 9)));   // 폭(표준편차) 3칸짜리 봉우리
    ok(B.smoothPeaks(peak, 1.2)[20] > S.smooth(peak, 1.2)[20], '꼭대기를 덜 깎음: ' + B.smoothPeaks(peak, 1.2)[20] + ' > ' + S.smooth(peak, 1.2)[20]);
    var seed = 7, noise = []; for (i = 0; i < 4000; i++) { seed = (seed * 16807) % 2147483647; noise.push(seed / 2147483647 - 0.5); }
    var v = function (a) { return a.reduce(function (s, x) { return s + x * x; }, 0) / a.length; };
    var ratio = v(B.smoothPeaks(noise, 1.2)) / v(noise), gauss = v(S.smooth(noise, 1.2)) / v(noise);
    ok(Math.abs(ratio - gauss) < 0.05, '잡음 줄이는 정도가 비슷: SG ' + ratio + ' · 가우시안 ' + gauss);
    var line = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], out = B.smoothPeaks(line, 1.2);
    near(out[6], 7, 1e-9, '곧은 선 가운데는 그대로');
    eq(B.smoothPeaks([1, 2, 3], 0), [1, 2, 3], 'sigma 0 이면 그대로');
  });
})();
