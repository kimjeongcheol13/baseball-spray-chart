// 실험 측정(베타) 계산: js/motion/experiments.js — 구속 · 회전수(투수) · 타구 발사각 · 속도(타자)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var X;
  var at = function (frame, fps) { return (frame + 0.5) / fps; };   // 화면이 찍는 시각 = 프레임 가운데

  test('(준비) 실험 측정 모듈을 불러온다', async function () {
    X = await import('/js/motion/experiments.js?v=2');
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

  // 포수 뒤 카메라(홈 뒤 4m, 초점 1000px, 1280×720)에 비친 공 — 가로 가속 3 m/s² · 세로 가속 -9.81+6 m/s², 0.45초에 16.94m
  function catcherView() {
    var W = 1280, H = 720, f = 1000, cam = 4, T = 0.45, D = 16.94;
    var shot = function (X, Y, ahead) { var z = cam + ahead; return { x: (W / 2 + f * X / z) / W, y: (H / 2 - f * Y / z) / H }; };
    var ball = function (t) {
      var p = shot(-0.5 + 0.5 * t + 1.5 * t * t, 1.0 - 2 * t + 0.5 * (-9.81 + 6) * t * t, D * (1 - t / T));
      return { t: t, x: p.x, y: p.y };
    };
    return { size: { width: W, height: H }, plate: { p: shot(-0.216, -0.6, 0), q: shot(0.216, -0.6, 0) }, ball: ball, T: T };
  }

  test('무브먼트: 포수 뒤 화면 자리로 휨을 되찾는다(가로 30 · 떠오름 61 · 떨어짐 39 cm)', async function () {
    var v = catcherView(), balls = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball);
    var base = { plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 60, slow: 1 };
    var r = X.movement(Object.assign({ balls: balls }, base));
    eq([r.hb.cm, r.ivb.cm, r.dropCm, r.avgKmh, r.balls, r.sane], [30, 61, 39, 136, 5, true], '정답');
    var three = X.movement(Object.assign({ balls: [v.ball(0.45), v.ball(0), v.ball(0.2)] }, base));
    eq([three.hb.cm, three.ivb.cm], [30, 61], '셋이면 충분 · 찍은 순서와 상관없음');
    var slowmo = [0, 0.1, 0.2, 0.3, 0.45].map(function (t) { var b = v.ball(t); b.t = t * 8; return b; });
    eq(X.movement(Object.assign({}, base, { balls: slowmo, slow: 8 })).ivb.cm, 61, '8배 슬로모션');
  });

  test('무브먼트: 프레임 ±1 · 놓는 순간 손떨림만큼 범위를 붙이고, 30fps 는 60fps 보다 넓다', async function () {
    var v = catcherView(), balls = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball);
    var base = { balls: balls, plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, slow: 1 };
    var r60 = X.movement(Object.assign({ fps: 60 }, base)), r30 = X.movement(Object.assign({ fps: 30 }, base));
    eq(r60.hb.low < 30 && r60.hb.high > 30 && r60.ivb.low < 61 && r60.ivb.high > 61, true, '값을 감싼다');
    eq(r30.ivb.high - r30.ivb.low > r60.ivb.high - r60.ivb.low, true, '프레임이 적으면 넓다');
    eq(X.movement(Object.assign({ fps: 0 }, base)), null, 'fps 없음');
  });

  test('무브먼트: 우투수는 화면 왼쪽이 팔 쪽 · 범위가 0을 넘나들면 방향을 정하지 않는다', async function () {
    var left = { cm: -30, low: -40, high: -20 };
    eq(X.armSide(left, 'R'), { side: 'arm', cm: 30, low: 20, high: 40 }, '우투 · 왼쪽 = 팔 쪽');
    eq(X.armSide(left, 'L').side, 'glove', '좌투 · 왼쪽 = 글러브 쪽');
    eq(X.armSide({ cm: 5, low: -10, high: 20 }, 'R').side, null, '0을 넘나듦');
  });

  test('무브먼트: 공 둘 · 홈플레이트 · 카메라 거리 없으면 계산하지 않는다', async function () {
    var v = catcherView(), balls = [0, 0.2, 0.45].map(v.ball), base = { balls: balls, plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 60, slow: 1 };
    eq(X.movement(Object.assign({}, base, { balls: balls.slice(0, 2) })), null, '공 둘');
    eq(X.movement(Object.assign({}, base, { plate: null })), null, '홈플레이트 없음');
    eq(X.movement(Object.assign({}, base, { cameraM: 0 })), null, '카메라 거리 없음');
    eq(X.movement(Object.assign({}, base, { balls: [balls[0], balls[0], balls[2]] })), null, '같은 프레임 둘');
  });
})();
