// 실험 측정(베타) 계산: js/motion/experiments.js — 구속 · 회전수(투수) · 타구 발사각 · 속도(타자)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var X;
  var at = function (frame, fps) { return (frame + 0.5) / fps; };   // 화면이 찍는 시각 = 프레임 가운데

  test('(준비) 실험 측정 모듈을 불러온다', async function () {
    X = await import('/js/motion/experiments.js?v=1');
    ok(X.pitchSpeed && X.spinRate && X.launch && X.span, '모듈 로드');
    eq(X.DEFAULT_FLIGHT_M, 16.94, '기본 날아간 거리 = 18.44 − 1.5');
  });

  test('두 시각 사이: 순서가 바뀌었거나 1프레임뿐이면 계산하지 않는다', async function () {
    eq(X.span(at(10, 30), at(25, 30), 30, 1), { frames: 15, dt: 0.5 }, '15프레임 = 0.5초');
    eq(X.span(at(25, 30), at(10, 30), 30, 1), null, '순서 바뀜');
    eq(X.span(at(10, 30), at(11, 30), 30, 1), null, '1프레임');
    eq(X.span(at(0, 30), at(8, 30), 30, 8).dt, 8 / 240, '8배 슬로모션 30fps 파일 = 실제 240fps');
  });

  test('구속: 거리 ÷ 시간, 범위는 양 끝 ±1프레임', async function () {
    var r = X.pitchSpeed({ t1: at(30, 30), t2: at(45, 30), fps: 30, slow: 1, distance: 16.94 });
    eq([r.kmh, r.low, r.high, r.frames, r.sane], [122, 114, 131, 15, true], '30fps 15프레임');
    var slow = X.pitchSpeed({ t1: at(0, 30), t2: at(120, 30), fps: 30, slow: 8, distance: 16.94 });
    eq([slow.kmh, slow.low, slow.high], [122, 121, 123], '같은 공을 240fps 로 찍으면 범위가 좁다');
    eq(X.pitchSpeed({ t1: at(0, 30), t2: at(3, 30), fps: 30, slow: 1, distance: 16.94 }).sane, false, '말이 안 되는 속도는 다시 확인');
    eq(X.pitchSpeed({ t1: at(0, 30), t2: at(15, 30), fps: 30, slow: 1, distance: 0 }), null, '거리 없음');
  });

  test('회전수: 바퀴 ÷ 시간, 한 바퀴가 4프레임 미만이면 놓쳤을 수 있다', async function () {
    var r = X.spinRate({ t1: at(0, 240), t2: at(7, 240), fps: 240, slow: 1, turns: 1 });
    eq([r.rpm, r.low, r.high, r.frames, r.tooFast, r.sane], [2060, 1800, 2400, 7, false, true], '240fps 7프레임에 한 바퀴');
    eq(X.spinRate({ t1: at(0, 240), t2: at(6, 240), fps: 240, slow: 1, turns: 2 }).tooFast, true, '한 바퀴 3프레임');
    eq(X.spinRate({ t1: at(0, 30), t2: at(7, 30), fps: 30, slow: 8, turns: 1 }).rpm, 2060, '슬로모션 파일도 같은 값');
  });

  test('타구: 화면에서 위로 뜬 각 · 기준 길이로 속도, 기준이 없으면 각만', async function () {
    var size = { width: 1920, height: 1080 }, tan = Math.tan(30 * Math.PI / 180);
    var a = { t: at(0, 240), x: 0.5, y: 0.5 }, b = { t: at(4, 240), x: 0.6, y: 0.5 - 192 * tan / 1080 };
    var ruler = { p: { x: 0.1, y: 0.2 }, q: { x: 0.1, y: 0.7 }, meters: 1.8 };   // 540px = 1.8m
    var r = X.launch({ a: a, b: b, ruler: ruler, fps: 240, slow: 1, size: size });
    eq([r.deg, r.kmh, r.frames, r.saneDeg, r.sane], [30, 160, 4, true, true], '30° · 160 km/h');
    var left = X.launch({ a: a, b: { t: b.t, x: 0.4, y: b.y }, ruler: null, fps: 240, slow: 1, size: size });
    eq([left.deg, left.kmh], [30, null], '왼쪽으로 날아가도 같은 각, 기준 없으면 속도 없음');
    var down = X.launch({ a: a, b: { t: b.t, x: 0.6, y: 0.6 }, ruler: null, fps: 240, slow: 1, size: size });
    ok(down.deg < 0, '땅볼은 음수 각: ' + down.deg);
    eq(X.launch({ a: a, b: { t: b.t, x: 0.5, y: 0.5 }, ruler: null, fps: 240, slow: 1, size: size }), null, '공이 안 움직임');
  });
})();
