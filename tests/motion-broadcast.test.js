// 중계 · 유튜브 영상 함정 막기: 같은 그림 두 장(doubles.js) · 배속 거꾸로 재기(experiments.js) · 흔들림 큰 값 낮춤(spread.js)
//  · 카메라가 다른 기록 가르기(framing.js) · 「촬영 속도」 칸에 없는 배수 넣기(slow.js)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var D, X, S, F, W, TA;

  test('(준비) 모듈을 불러온다', async function () {
    D = await import('/js/motion/doubles.js?v=3');
    X = await import('/js/motion/experiments.js?v=11');
    S = await import('/js/motion/spread.js?v=52');
    F = await import('/js/motion/framing.js?v=24');
    W = await import('/js/motion/slow.js?v=1');
    TA = await import('/js/motion/timeaxis.js?v=1');
    ok(D.repeatMask && D.doubledParity && X.slowFromKnown && S.spreadQuality && F.framingGap && W.setSlow, '모듈 로드');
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

  // 실제 중계 클립(정우주 v1 pitch3, 2026-12-07)에서 앱이 잰 화면 차이 132칸 — 32×18 RGB, pose.js cutWatcher
  //  · 움직임이 적어(중앙값 0.0014) 겹치지 않은 쪽 홀짝도 0.40 이 작게 나왔다 → 예전 규칙(반대쪽 0.2 이하)으로는 못 가렸다
  var QUIET = [
    null, 0.0008, 0.0010, 0.0009, 0.0006, 0.0005, 0.0007, 0.0021, 0.0013, 0.0014, 0.0012, 0.0008, 0.0008, 0.0007,
    0.0009, 0.0011, 0.0002, 0.0002, 0.0004, 0.0005, 0.0008, 0.0009, 0.0009, 0.0008, 0.0005, 0.0004, 0.0004, 0.0004,
    0.0004, 0.0004, 0.0002, 0.0004, 0.0003, 0.0003, 0.0002, 0.0002, 0.0002, 0.0011, 0.0007, 0.0017, 0.0007, 0.0031,
    0.0006, 0.0055, 0.0008, 0.0080, 0.0005, 0.0120, 0.0004, 0.0132, 0.0010, 0.0142, 0.0013, 0.0099, 0.0008, 0.0101,
    0.0004, 0.0095, 0.0006, 0.0082, 0.0007, 0.0093, 0.0009, 0.0174, 0.0005, 0.0154, 0.0007, 0.0165, 0.0005, 0.0174,
    0.0007, 0.0179, 0.0011, 0.0140, 0.0009, 0.0146, 0.0011, 0.0182, 0.0006, 0.0004, 0.0166, 0.0007, 0.0178, 0.0011,
    0.0168, 0.0014, 0.0215, 0.0011, 0.0192, 0.0014, 0.0180, 0.0012, 0.0156, 0.0019, 0.0190, 0.0014, 0.0186, 0.0012,
    0.0204, 0.0016, 0.0181, 0.0015, 0.0156, 0.0014, 0.0175, 0.0021, 0.0139, 0.0014, 0.0136, 0.0019, 0.0150, 0.0014,
    0.0108, 0.0019, 0.0147, 0.0017, 0.0144, 0.0023, 0.0188, 0.0019, 0.0224, 0.0018, 0.0171, 0.0020, 0.0162, 0.0023,
    0.0164, 0.0015, 0.0185, 0.0019, 0.0144, 0.0013
  ];

  test('같은 그림 가리기: 움직임이 적은 중계 영상도 한쪽 홀짝이 뚜렷하면 가린다', function () {
    eq(D.repeatMask(KBO).slice(0, 6), [true, false, true, false, true, false], '두 번째 장의 홀짝이 true');
    var even = [null]; for (var i = 0; i < 20; i++) even.push(0.002 + (i % 3) * 0.0004);
    eq(D.repeatMask(even), null, '진짜 60fps 는 가리지 않는다');
    eq(D.doubledParity(QUIET), 1, '실제 pitch3 — 홀수 칸이 「앞 장과 같은 그림」(0.93 대 0.40)');
    var m = D.repeatMask(QUIET);
    eq(m && [m.length, m[1], m[2], m[3]], [QUIET.length, true, false, true], '홀수 칸을 뺀다');
  });

  test('같은 그림을 쓴 칸 빼기: 시각이 같거나 그림이 앞 장과 같으면 뺀다', function () {
    var f = ['a', 'a', 'b', 'b'], t = [0, 0, 1, 1];
    eq(D.dropSame(f, t, null), { frames: ['a', 'b'], times: [0, 1], keep: [0, 2] }, '한 프레임을 두 칸이 읽음 — 시각이 같다');
    // 그림만 두 장씩 든 중계 파일: 시각은 모두 다르므로 화면 차이로 가린 목록으로 뺀다
    var times = [0, 1, 2, 3, 4, 5];
    eq(D.dropSame(['a', 'a', 'b', 'b', 'c', 'c'], times, [false, true, false, true, false, true]),
       { frames: ['a', 'b', 'c'], times: [0, 2, 4], keep: [0, 2, 4] }, '그림이 같은 칸(keep = 남긴 칸의 원래 번호)');
    eq(D.dropSame(['a', 'b', 'c'], [0, 1, 2], null).times, [0, 1, 2], '겹침이 없으면 그대로');
    eq(D.dropSame(['a', 'b'], [0, 1], [true, false]).frames, ['a', 'b'], '첫 칸은 언제나 남긴다');
  });

  // 영상 없이 저장한 기록을 다시 계산하는 길(page-records.js recalcInput)이 쓰는 두 조각
  test('좌표로 같은 그림 가리기: 관절 좌표가 한 자리도 다르지 않으면 같은 그림이다', function () {
    var pose = function (v) { var out = [], j; for (j = 0; j < 33; j++) out.push({ x: v + j, y: v, z: 0 }); return out; };
    var frame = function (v) { return { world: pose(v), image: pose(v) }; };
    var dbl = [], one = [], i;
    for (i = 0; i < 20; i++) { dbl.push(frame(i), frame(i)); one.push(frame(i)); }
    var mask = D.repeatBySamePose(dbl);
    ok(mask && mask.filter(function (x) { return x; }).length === 20, '두 장씩 든 기록: 둘째 장 20칸을 가린다');
    ok(mask && !mask[0] && mask[1] && !mask[2], '첫 칸은 가리지 않고 한 칸 건너 가린다');
    eq(D.repeatBySamePose(one), null, '보통 기록은 null');
    eq(D.repeatBySamePose([frame(0), frame(1), frame(1)]), null, '견줄 쌍이 적으면(minCount) 판단하지 않는다');
    var missing = [], k;
    for (k = 0; k < 20; k++) missing.push({ world: null, image: null });
    eq(D.repeatBySamePose(missing), null, '사람을 못 찾은 칸끼리는 견주지 않는다(전부 같아 보인다)');
    // 뺀 뒤 대표 초당 장 수는 반이 된다 → 회전 속도도 반
    var grid = dbl.map(function (_, i2) { return i2 / 60; });
    var kept = D.dropSame(dbl, grid, mask);
    eq(kept.frames.length, 20, '20칸이 남는다');
    ok(Math.abs(TA.meanRate(kept.times, 60) - 30) < 0.01, '초당 장 수 60 → 30');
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

  test('칸마다 쓰인 시각: 쓸 수 있는 목록인지 가린다(아니면 칸 번호로 센다)', function () {
    eq(!!TA.risingTimes([0, 0.1, 0.2], 3), true, '길이 · 숫자 · 오름차순');
    eq(!!TA.risingTimes([0, 0.1, 0.1], 3), true, '같은 프레임을 두 칸이 읽으면 같은 시각이 이어진다');
    eq(TA.risingTimes([0, 0.1], 3), null, '길이가 다르다');
    eq(TA.risingTimes([0, null, 0.2], 3), null, '빈 칸(옮겨 읽은 구간)');
    eq(TA.risingTimes([0, 0.2, 0.1], 3), null, '뒤로 간다');
    eq(TA.risingTimes(null, 3), null, '목록이 없다');
    eq(TA.usableTimes([0, 0.1, 0.1], 3), null, '계산에는 같은 시각이 이어지면 못 쓴다');
  });

  test('같은 그림 가리기: 고르는 쪽 홀짝의 표본이 적으면 판단하지 않는다', function () {
    // 홀 칸 1개만 「같은 그림」으로 보이고 짝 칸은 움직임이 없어 표본에서 빠진 경우 — 총합만 세면 비율 1.00 으로 60fps 영상을 반 토막 낸다
    var diffs = [0.5, 0.5, 0.5, 0.0001, 0.0001, 0.0001, 0.0001, 0.0001, 0.5, 0.5, 0.5];
    eq(D.doubledParity(diffs), null, '가른 칸이 minCount 미만이면 null');
    var quiet = QUIET.slice();
    eq(D.doubledParity(quiet), 1, '실제 중계 클립(표본 충분)은 그대로 가린다');
  });

  // 저장 → 다시 계산 길: 프레임마다의 시각이 한 칸이라도 빠지면, 다시 계산할 때만 고른 간격이 되어 숫자가 조용히 달라진다
  //  · 그 길은 화면 모듈(page-records.js)에 있어 함수로 부를 수 없다 → 소스 글자로 네 자리를 확인한다(motion-state-owner.test.js 와 같은 방식)
  test('저장한 기록: 시각이 저장 · 되살리기 · 다시 계산에 모두 실린다', async function () {
    var src = await (await fetch('/js/motion/page-records.js?t=' + Date.now())).text();
    var lines = src.split(String.fromCharCode(10));
    var line = function (needle) { return (lines.filter(function (l) { return l.indexOf(needle) >= 0; })[0] || ''); };
    ok(/times: c\.times/.test(line('await putClip(')), '저장할 때 넣는다(putClip)');
    ok(/times:/.test(line('const clipInput =')) || /times: clip\.times/.test(src), '다시 계산 · 나란히 보기에 넣는다(clipInput)');
    ok(/times: shiftTimes\(clip\.times/.test(line('setClip({ frames')), '불러올 때 되살린다(setClip)');
    ok(/times: shiftTimes\(clip\.times/.test(line('return { frames, main:')), '나란히 보기에 넣는다(duelSide)');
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
