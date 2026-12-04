// 중계 · 유튜브 영상 함정 막기: 같은 그림 두 장(doubles.js) · 배속 거꾸로 재기(experiments.js) · 흔들림 큰 값 낮춤(spread.js)
//  · 카메라가 다른 기록 가르기(framing.js) · 「촬영 속도」 칸에 없는 배수 넣기(slow.js)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var D, X, S, F, W;

  test('(준비) 모듈을 불러온다', async function () {
    D = await import('/js/motion/doubles.js?v=1');
    X = await import('/js/motion/experiments.js?v=3');
    S = await import('/js/motion/spread.js?v=10');
    F = await import('/js/motion/framing.js?v=3');
    W = await import('/js/motion/slow.js?v=1');
    ok(D.doubledParity && X.slowFromKnown && S.spreadQuality && F.framingGap && W.setSlow, '모듈 로드');
  });

  // 실제 KBO 유튜브 「60fps」 파일에서 잰 차이(2026-12-03) — 한 칸 건너 작다
  var KBO = [null, 0.0036, 0.0003, 0.0031, 0.0001, 0.0032, 0.0000, 0.0029, 0.0001, 0.0166, 0.0006, 0.0181, 0.0043, 0.0208, 0.0004, 0.0052, 0.0000];

  test('같은 그림 두 장: 한 칸 건너 작으면 두 번째 장의 홀짝을, 고르게 이어지면 null', function () {
    eq(D.doubledParity(KBO), 0, 'KBO 유튜브 — 짝수 칸이 앞 장과 같은 그림');
    eq(D.doubledParity([null].concat(KBO.slice(1).concat([0.004]))), 0, '끝에 한 칸 더해도 같다');
    var shifted = [null, 0.0002].concat(KBO.slice(1));
    eq(D.doubledParity(shifted), 1, '한 칸 밀리면 홀수 칸');
    var even = [null]; for (var i = 0; i < 20; i++) even.push(0.002 + (i % 3) * 0.0004);
    eq(D.doubledParity(even), null, '진짜 60fps(고르게 이어짐)');
  });

  test('같은 그림 두 장: 선수가 가만히 있으면(잡음뿐) 가르지 않는다', function () {
    var still = [null]; for (var i = 0; i < 20; i++) still.push(i % 2 ? 0.0001 : 0.0007);
    eq(D.doubledParity(still), null, '이웃 차이가 바닥값(0.001)보다 작다');
    eq(D.doubledParity([null, 0.004, 0.0001]), null, '칸이 너무 적다');
  });

  test('같은 그림 두 장 빼기: 남은 프레임과 앞에서 건너뛴 수', function () {
    var f = ['a', 'b', 'c', 'd', 'e'];
    eq(D.dropDoubles(f, 0, 1), { frames: ['a', 'c', 'e'], skip: 0 }, '0번부터 · 홀수가 두 번째 장');
    eq(D.dropDoubles(f, 0, 0), { frames: ['b', 'd'], skip: 1 }, '0번부터 · 짝수가 두 번째 장 → 첫 장을 건너뜀');
    eq(D.dropDoubles(f, 3, 1), { frames: ['b', 'd'], skip: 1 }, '3번부터(장면을 자른 뒤) — 원래 번호로 홀짝을 본다');
  });

  test('배속 거꾸로 재기: 아는 구속으로 실제 배수와 ±1 프레임 범위', function () {
    // 일반 영상으로 두고 잰 리플레이: 6배 느린 영상이면 잰 구속이 실제의 1/6
    var speed = X.pitchSpeed({ t1: 0, t2: 2.4, fps: 30, slow: 1, distance: 16.94 });
    var s = X.slowFromKnown(speed, 1, 152);
    ok(Math.abs(s.slow - 6) <= 0.1, '약 6배 — ' + JSON.stringify(s));
    ok(s.low <= s.slow && s.slow <= s.high && s.low < s.high, '범위가 값을 감싼다 — ' + JSON.stringify(s));
    var again = X.slowFromKnown(X.pitchSpeed({ t1: 0, t2: 2.4, fps: 30, slow: s.slow, distance: 16.94 }), s.slow, 152);
    ok(s.slow >= again.low && s.slow <= again.high, '그 배수로 두면 범위 안(버튼이 다시 안 뜬다) — ' + JSON.stringify(again));
    eq(X.slowFromKnown(speed, 1, 0), null, '아는 구속이 없으면 null');
    eq(X.slowFromKnown(null, 1, 150), null, '구속을 못 쟀으면 null');
  });

  function result(pelvis, trunk) {
    return { ok: true, metrics: { pelvisPeak: pelvis, trunkPeak: trunk, maxSeparation: 0 }, quality: { level: 'mid', notes: ['lowFps'] } };
  }

  test('흔들림 폭이 회전 속도의 절반을 넘으면 신뢰도 「낮음」 + wobbly', function () {
    var cf = S.spreadQuality(result(689, 437), { pelvisPeak: 493, trunkPeak: 436, maxSeparation: 18 });
    eq(cf.level, 'low', '중견수 화면(437 ± 436)');
    eq(cf.notes, ['lowFps', 'wobbly'], '원래 안내 + wobbly');
    var side = result(313, 621);
    eq(S.spreadQuality(side, { pelvisPeak: 99, trunkPeak: 82, maxSeparation: 0 }), side.quality, '옆 리플레이(313 ± 99)는 그대로');
    eq(S.spreadQuality(result(10, 600), { pelvisPeak: null, trunkPeak: 50, maxSeparation: 40 }).level, 'mid', '분리각 · 잴 수 없는 폭은 보지 않는다');
    eq(S.spreadQuality({ ok: false }, null), undefined, '분석 실패는 건드리지 않는다');
  });

  test('카메라가 다른 기록: 거리(크기) · 자리 · 같음', function () {
    var a = { size: 0.2, cx: 0.5, cy: 0.6 };
    eq(F.framingGap(a, { size: 0.12, cx: 0.5, cy: 0.6 }), 'size', '크기 40% 다름');
    eq(F.framingGap(a, { size: 0.2, cx: 0.3, cy: 0.6 }), 'spot', '자리 0.2 옮김');
    eq(F.framingGap(a, { size: 0.21, cx: 0.52, cy: 0.6 }), null, '비슷함');
    eq(F.framingGap(a, null), null, '지난 값 없음');
    eq(F.framingGap(null, a), null, '지금 값 없음');
  });

  test('「촬영 속도」 칸: 목록에 없는 배수는 더해서 고른다(칸이 비지 않게)', function () {
    var sel = document.createElement('select');
    ['1', '2', '4', '8'].forEach(function (v) { sel.add(new Option(v, v)); });
    W.setSlow(sel, 4);
    eq([sel.value, sel.options.length], ['4', 4], '있는 값은 고르기만');
    W.setSlow(sel, 6.3);
    eq([sel.value, sel.options.length], ['6.3', 5], '없는 값은 더하고 고른다');
    W.setSlow(sel, 6.3);
    eq(sel.options.length, 5, '두 번 넣어도 하나');
  });
})();
