// 실험 측정(베타) 계산: js/motion/experiments.js — 구속 · 회전수(투수) · 타구 발사각 · 속도(타자)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var X;
  var at = function (frame, fps) { return (frame + 0.5) / fps; };   // 화면이 찍는 시각 = 프레임 가운데

  test('(준비) 실험 측정 모듈을 불러온다', async function () {
    X = await import('/js/motion/experiments.js?v=12');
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

  test('AI 가 본 공 · 사람이 고른 공: 날아간 평균을 놓는 순간 속도(구속계 값)로 · 범위는 더 넓게', function () {
    var avg = { kmh: 133, low: 130, high: 136, frames: 27, sane: true }, r = X.releaseSpeed(avg);
    eq([r.kmh, r.avgKmh, r.avgLow, r.avgHigh, r.sane].join(), '140,133,130,136,true');
    ok(r.low < 130 / 0.95 && r.high > 136 / 0.95, '미트 거리를 모르는 만큼 범위를 넓힌다');
    eq(X.releaseSpeed(null), null, '못 잰 공은 못 잰 대로');
    eq(X.releaseSpeed({ kmh: 300, low: 290, high: 310, sane: true }).sane, false, '말이 안 되는 속도는 다시 확인');
  });

  test('저절로 채운 구속 두 칸: 끝 = 마지막으로 본 공 + 보는 간격의 반, 틀림도 그 반', async function () {
    var step = 1 / 30, near = function (p, q) { return Math.abs(p - q) < 1e-9; };
    var marks = function (fps) { return X.autoSpeedMarks({ start: { t: 1 }, end: { t: 1.5 } }, { fps: fps, slow: 1, stepS: step }); };
    [30, 60, 120, 240].forEach(function (fps) {
      var m = marks(fps);
      ok(near(m.b.t, 1.5 + 1 / 60), fps + 'fps 끝 = 본 공 + 1/60초');
      ok(near(m.a.t, 1 + 0.5 / fps), fps + 'fps 놓는 순간 = 프레임 가운데');
      ok(near(m.a.err, 1 / 60) && near(m.b.err, 1 / 60) && m.a.auto && m.b.auto, '두 칸 다 ±1/60초');
    });
    ok(near(marks(30).b.t, at(45, 30)), '30fps 는 프레임 가운데 그대로(겹쳐 더하지 않는다)');
    var slow = X.autoSpeedMarks({ start: { t: 8 }, end: { t: 12 } }, { fps: 30, slow: 8, stepS: step });
    ok(near(slow.b.t, 12 + 8 / 60) && near(slow.b.err, 8 / 60), '8배 슬로모션 파일: 영상 시각으로는 8배');
  });

  test('구속 범위: 저절로 채운 칸은 ±1/60초, 손으로 찍은 칸은 반 프레임', async function () {
    var speed = function (fps, a, b) { return X.pitchSpeed({ t1: a.t, t2: b.t, err1: a.err, err2: b.err, fps: fps, slow: 1, distance: 16.94 }); };
    var kmh = function (dt) { return Math.round(16.94 / dt * 3.6); };
    var auto = X.autoSpeedMarks({ start: { t: 1 }, end: { t: 1.5 } }, { fps: 240, slow: 1, stepS: 1 / 30 }), dt = auto.b.t - auto.a.t;
    var both = speed(240, auto.a, auto.b);
    eq([both.kmh, both.low, both.high], [kmh(dt), kmh(dt + 1 / 30), kmh(dt - 1 / 30)], '두 칸 다 자동(240fps): ±1/30초');
    var hand = { t: at(360, 240) }, mixed = speed(240, auto.a, hand), dt2 = hand.t - 1 / 240 - auto.a.t, half = 1 / 60 + 0.5 / 240;
    eq([mixed.kmh, mixed.low, mixed.high], [kmh(dt2), kmh(dt2 + half), kmh(dt2 - half)], '미트만 손으로 찍음: 한 프레임 앞당기고 ±1/60초 + 반 프레임');
    var m30 = X.autoSpeedMarks({ start: { t: 1 }, end: { t: 1.5 } }, { fps: 30, slow: 1, stepS: 1 / 30 });
    eq(speed(30, m30.a, m30.b), speed(30, { t: m30.a.t }, { t: m30.b.t }), '30fps 는 전과 같은 숫자');
    var slow4 = X.pitchSpeed({ t1: m30.a.t, t2: m30.b.t, err1: m30.a.err, err2: m30.b.err, fps: 30, slow: 4, distance: 16.94 });
    eq([slow4.kmh, slow4.low, slow4.high], [kmh(0.125), kmh(16 / 120), kmh(14 / 120)], '채운 뒤 「촬영 속도」를 4배로 바꾸면 틀림도 1/4');
    eq(speed(240, auto.a, { t: auto.a.t + 3 / 240 }), null, '틀림보다 가까운 두 순간은 계산하지 않는다');
  });

  // 사건 뒤 첫 프레임을 손으로 고른 칸 · 사건 시각 그대로인 자동 칸. 사건이 프레임 사이 어디든 고르게 오게 하고 평균 dt(초)를 본다
  test('구속: 자동 칸과 손 칸이 섞여도 시각 기준이 같다(평균 비행 시간이 정답)', async function () {
    var FLIGHT = 0.5, N = 20, tap = function (t, fps) { return { t: at(Math.ceil(t * fps - 1e-6), fps) }; };
    var auto = function (t) { return { t: t, err: 1 / 60 }; };
    var meanDt = function (fps, slow, first, second) {
      var sum = 0;
      for (var k = 0; k < N; k++) {
        var t1 = 1 + (k + 0.5) / N / fps, t2 = t1 + FLIGHT * slow, a = first(t1, fps), b = second(t2, fps);
        // 거리를 크게 주면 km/h 반올림이 평균을 흐리지 않는다
        sum += 1e5 * 3.6 / X.pitchSpeed({ t1: a.t, t2: b.t, err1: a.err, err2: b.err, fps: fps, slow: slow, distance: 1e5 }).kmh;
      }
      return sum / N;
    };
    [[30, 1], [60, 1], [120, 1], [240, 1], [30, 8]].forEach(function (c) {
      var name = c[0] + 'fps ' + c[1] + '배 ', right = function (dt) { return Math.abs(dt - FLIGHT) < 1e-4; };
      ok(right(meanDt(c[0], c[1], auto, tap)), name + '놓는 순간 자동 + 끝 손');
      ok(right(meanDt(c[0], c[1], tap, auto)), name + '놓는 순간 손 + 끝 자동');
      ok(right(meanDt(c[0], c[1], tap, tap)), name + '둘 다 손(그대로)');
    });
  });

  test('구속: 앱이 고른 끝 다음 프레임을 「닿은 첫 프레임」으로 찍으면 30fps 는 자동과 같은 숫자', async function () {
    var m = X.autoSpeedMarks({ start: { t: 1 }, end: { t: 1.5 } }, { fps: 30, slow: 1, stepS: 1 / 30 });
    var speed = function (b) { return X.pitchSpeed({ t1: m.a.t, t2: b.t, err1: m.a.err, err2: b.err, fps: 30, slow: 1, distance: 16.94 }).kmh; };
    eq(speed({ t: at(46, 30) }), speed(m.b), '마지막으로 본 공이 45번 프레임 → 닿은 첫 프레임은 46번');
    var mixed = X.pitchSpeed({ t1: m.a.t, t2: at(46, 30), err1: m.a.err, err2: null, fps: 30, slow: 1, distance: 16.94 });
    eq(mixed.frames, 15, '화면에 적는 프레임 수도 맞춘 시각으로 센다');
    eq(X.pitchSpeed({ t1: m.a.t, t2: at(32, 30), err1: m.a.err, err2: null, fps: 30, slow: 1, distance: 16.94 }), null, '맞추면 한 프레임뿐인 두 순간은 계산하지 않는다');
  });

  test('29.97fps 파일을 30fps 로 재도 저절로 잰 구속은 전과 같다(프레임 가운데끼리)', async function () {
    var frame = 1001 / 30000, center = function (t) { return (Math.floor(t * 30 + 1e-6) + 0.5) / 30; };
    for (var i = 30; i < 900; i += 7) {
      var start = { t: i * frame }, end = { t: (i + 14) * frame };
      var m = X.autoSpeedMarks({ start: start, end: end }, { fps: 30, slow: 1, stepS: 1 / 30 });
      eq([m.a.t, m.b.t].map(function (t) { return t.toFixed(9); }), [center(start.t), center(end.t)].map(function (t) { return t.toFixed(9); }), i + '번째 프레임에 놓음');
    }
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

  // 포수 뒤 카메라(홈 뒤 4m, 초점 1000px, 1280×720)에 비친 공 — 0.45초에 16.94m, 평균 속도 = 놓는 속도 × 0.95(고르게 느려짐)
  //  · 회전으로 휜 가속: 가로 3 · 세로 6 m/s²(정답 30 · 61 cm). 감속(공기 저항)은 놓는 순간 방향(가로 0.5 · 세로 -2 m/s)으로 민다
  //  · aim = 카메라가 투구 길을 비스듬히 본 정도(투구 길이 멀리서 모이는 화면 자리 ÷ 초점 거리, 오른쪽 · 위 +)
  function catcherView(aim) {
    var W = 1280, H = 720, f = 1000, cam = 4, T = 0.45, D = 16.94, v0 = D / T / 0.95, drag = 2 * 0.05 * v0 / T;
    var to = aim || { x: 0, y: 0 };
    var shot = function (X, Y, ahead) { var z = cam + ahead; return { x: (W / 2 + f * (X / z + to.x)) / W, y: (H / 2 - f * (Y / z + to.y)) / H }; };
    var ax = 3 - drag * 0.5 / v0, ay = -9.81 + 6 + drag * 2 / v0;
    var ball = function (t) {
      var p = shot(-0.5 + 0.5 * t + 0.5 * ax * t * t, 1.0 - 2 * t + 0.5 * ay * t * t, D - v0 * t + 0.5 * drag * t * t);
      return { t: t, x: p.x, y: p.y };
    };
    return { size: { width: W, height: H }, plate: { p: shot(-0.216, -0.6, 0), q: shot(0.216, -0.6, 0) }, ball: ball, T: T };
  }

  // 같은 공을 투수 뒤(중계 중견수 카메라, 홈에서 cam m · 망원 초점 12000px)에서 본 화면 — 카메라가 홈 쪽을 봐 좌우가 뒤집힌다
  //  · 투수판(폭 0.61m)은 홈 앞 18.44 − 0.432 m, 땅 높이 0.25m. 홈플레이트는 포수 · 타자에 가려 안 쓴다
  function centerView(cam) {
    var W = 1280, H = 720, f = 12000, T = 0.45, D = 16.94, v0 = D / T / 0.95, drag = 2 * 0.05 * v0 / T, rub = 18.44 - 0.432;
    var shot = function (X, Y, ahead) { var z = cam - ahead; return { x: (W / 2 - f * X / z) / W, y: (H / 2 - f * (Y - 0.8) / z) / H }; };
    var ax = 3 - drag * 0.5 / v0, ay = -9.81 + 6 + drag * 2 / v0;
    var ball = function (t) {
      var p = shot(-0.5 + 0.5 * t + 0.5 * ax * t * t, 1.0 - 2 * t + 0.5 * ay * t * t, D - v0 * t + 0.5 * drag * t * t);
      return { t: t, x: p.x, y: p.y };
    };
    return { size: { width: W, height: H }, rubber: { p: shot(-0.305, 0.25, rub), q: shot(0.305, 0.25, rub) }, ball: ball };
  }

  test('무브먼트: 투수 뒤(중계 중견수) 화면도 투수판으로 같은 휨을 되찾는다 · 카메라 거리를 몰라도 범위 안', async function () {
    var v = centerView(135), balls = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball);
    var base = { view: 'center', rubber: v.rubber, plate: null, league: 'pro', flightM: 16.94, size: v.size, fps: 60, slow: 1 };
    var r = X.movement(Object.assign({ balls: balls, cameraM: 135 }, base));
    eq([r.hb.cm, r.ivb.cm, r.avgKmh, r.sane], [30, 61, 136, true], '거리를 알면 정답(포수 뒤와 같은 방향 · 값)');
    eq(X.armSide(r.hb, 'R').side, X.armSide(X.movement(Object.assign({ balls: [0, 0.1, 0.2, 0.3, 0.45].map(catcherView().ball) },
      { plate: catcherView().plate, cameraM: 4, flightM: 16.94, size: catcherView().size, fps: 60, slow: 1 })).hb, 'R').side, '팔 쪽 · 글러브 쪽이 포수 뒤와 같다');
    var far = centerView(160), blank = X.movement(Object.assign({}, base, { balls: [0, 0.1, 0.2, 0.3, 0.45].map(far.ball), rubber: far.rubber, cameraM: 0 }));
    ok(blank.hb.low <= 30 && 30 <= blank.hb.high && blank.ivb.low <= 61 && 61 <= blank.ivb.high, '거리를 비우면(실제 160m) 범위가 정답을 감싼다 — ' + JSON.stringify([blank.hb, blank.ivb]));
    var off = balls.slice(); off[4] = Object.assign({}, off[4], { x: off[4].x + 1.5 / 1280, err: 2 });   // 가장 먼 공(홈 도착)을 1.5px 잘못 찍음
    var shaky = X.movement(Object.assign({ balls: off, cameraM: 135 }, base));
    ok(shaky.hb.low <= 30 && 30 <= shaky.hb.high, '가장 먼 공(홈 도착)이 틀려도 범위가 정답을 감싼다 — ' + JSON.stringify(shaky.hb));
    eq(X.movement(Object.assign({}, base, { balls: balls, rubber: null, cameraM: 135 })), null, '투수판을 안 찍으면 계산 안 함');
    eq(X.movement(Object.assign({}, base, { balls: balls, cameraM: 15 })), null, '카메라가 투수판보다 앞 — 말이 안 됨');
    var g = X.moveGeo({ view: 'center', rubber: v.rubber, league: 'pro', cameraM: 135, size: v.size });
    var s = X.ballSizeRange({ geo: g.geo, aheadM: [16.94, 16.94] }), e = X.ballSizeRange({ geo: g.geo, aheadM: [0, 0] });
    ok(s[1] > e[1], '투수 뒤 화면은 놓는 순간 공이 홈 도착보다 크다 — ' + JSON.stringify([s, e]));
  });

  test('무브먼트: 구속 칸에서 잰 평균 구속으로 비행 시간을 잡는다 — 끝 공이 일찍 끊겨도 정답에 가깝고, 범위는 구속 범위의 두 끝까지, 넣은 구속이 먼저다', async function () {
    var v = centerView(135), base = { view: 'center', rubber: v.rubber, plate: null, league: 'pro', cameraM: 135, flightM: 16.94, size: v.size, fps: 60, slow: 1 };
    var full = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball), run = function (balls, more) { return X.movement(Object.assign({ balls: balls }, base, more)); };
    var avg = 16.94 / 0.45 * 3.6, seen = { kmh: avg, low: 130, high: 142 };
    var r = run(full, { measured: seen });
    eq([r.hb.cm, r.ivb.cm, r.flightS.toFixed(3), r.avgKmh, r.ballsKmh, r.sane], [30, 61, '0.450', 136, 136, true], '비행 시간 = 거리 ÷ 평균 구속');
    var blind = run(full, { measured: null }), none = run(full);
    eq(blind, none, '잰 구속이 없으면 전과 같다');
    var cut = [0, 0.1, 0.2, 0.3, 0.38].map(v.ball), was = run(cut), now = run(cut, { measured: seen });   // 홈 0.07초 앞에서 공을 놓쳤다
    ok(Math.abs(now.ivb.cm - 61) < Math.abs(was.ivb.cm - 61), '떠오름이 정답 61 에 가까워진다: ' + was.ivb.cm + ' → ' + now.ivb.cm);
    eq([now.avgKmh, now.ballsKmh, was.avgKmh, was.ballsKmh], [136, 160, 160, 160], 'ballsKmh 는 빌린 구속과 상관없이 첫 공 ~ 끝 공으로 센다');
    var sharp = full.map(function (b) { return Object.assign({ err: 0.01 }, b); });
    var at = function (low, mid, high) { return run(sharp, { measured: { kmh: mid, low: low, high: high } }).ivb; };
    var slowest = at(118, 118, 118).cm, fastest = at(155, 155, 155).cm, wide = at(118, avg, 155);
    ok(wide.low <= Math.min(slowest, fastest) && wide.high >= Math.max(slowest, fastest), '범위가 구속의 낮은 값(118) ~ 높은 값(155)을 감싼다: ' + JSON.stringify([wide, slowest, fastest]));
    eq(run(full, { kmh: 140, measured: seen }), run(full, { kmh: 140 }), '넣은 구속이 있으면 그 값만 쓴다');
  });

  test('무브먼트: 포수 뒤 화면 자리로 회전만의 휨을 되찾는다(가로 30 · 떠오름 61 · 떨어짐 39 cm — 공기 저항 몫은 뺀다)', async function () {
    var v = catcherView(), balls = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball);
    var base = { plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 60, slow: 1 };
    var r = X.movement(Object.assign({ balls: balls }, base));
    eq([r.hb.cm, r.ivb.cm, r.dropCm, r.avgKmh, r.balls, r.sane], [30, 61, 39, 136, 5, true], '정답(공기 저항 몫까지 넣은 가로 휨은 29)');
    var three = X.movement(Object.assign({ balls: [v.ball(0.45), v.ball(0), v.ball(0.2)] }, base));
    eq([three.hb.cm, three.ivb.cm], [30, 61], '셋이면 충분 · 찍은 순서와 상관없음');
    var slowmo = [0, 0.1, 0.2, 0.3, 0.45].map(function (t) { var b = v.ball(t); b.t = t * 8; return b; });
    eq(X.movement(Object.assign({}, base, { balls: slowmo, slow: 8 })).ivb.cm, 61, '8배 슬로모션');
  });

  test('무브먼트: 구속을 넣으면 놓는 순간이 가려져도 처음 보인 공부터 같은 휨을 내고, 구속이 너무 크면 보여 주지 않는다', async function () {
    var v = catcherView(), kmh = 16.94 / 0.45 * 3.6 / 0.95;   // 정답 평균 속도 ÷ 0.95 = 구속계 값
    var base = { plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 240, slow: 1 };
    var seen = [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45].map(v.ball);   // 앞 0.15초는 투수 몸에 가렸다
    var r = X.movement(Object.assign({ balls: seen, kmh: kmh }, base));
    eq([r.hb.cm, r.ivb.cm, r.sane, r.offPath], [30, 61, true, false], '처음 보인 공부터');
    var sharp = seen.map(function (b) { return Object.assign({ err: 0.01 }, b); });   // 구속 ±3 은 떠오름을 1cm 안팎만 바꾼다 — 범위가 감싸기만 보면 된다
    var at = function (k) { return X.movement(Object.assign({ balls: sharp, kmh: k }, base)).ivb.cm; };
    var rk = X.movement(Object.assign({ balls: sharp, kmh: kmh }, base)).ivb;
    eq(rk.low <= at(kmh + 3) && rk.high >= at(kmh - 3), true,
      '구속 ±3 km/h 를 범위에 넣는다: ' + rk.low + '~' + rk.high + ' ⊇ ' + at(kmh + 3) + '~' + at(kmh - 3));
    var size = { width: 1280, height: 720 }, end = seen[seen.length - 1];
    eq(Math.round(X.aheadAt(0.15, null, end, 16.94, { kmh: kmh, slow: 1 }) * 10) / 10, 11.1, '구속이면 도착만으로 처음 보인 공 거리(끝에 느려져 시간 비율 11.3 보다 가깝다)');
    eq(X.movement(Object.assign({ balls: [0, 0.2, 0.45].map(v.ball), kmh: kmh }, base)).hb.cm, 30, '놓는 순간부터 찍어도 같다');
    eq(X.movement(Object.assign({ balls: seen, kmh: 220 }, base)).sane, false, '구속이 너무 커 첫 공이 놓는 곳보다 멀다');
  });

  test('투수판 두 끝으로 카메라 ~ 홈 거리를 잰다(정식 · 리틀), 투수판이 너무 작으면 못 잰다', async function () {
    var v = catcherView(), W = 1280, H = 720, f = 1000;
    var shot = function (X0, ahead, cam) { var z = cam + ahead; return { x: (W / 2 + f * X0 / z) / W, y: (H / 2 + f * 0.3 / z) / H }; };
    var rubber = function (half, gap) { return { p: shot(-half, gap, 4), q: shot(half, gap, 4) }; };
    var size = { width: W, height: H };
    var pro = X.cameraFromRubber({ plate: v.plate, rubber: rubber(0.305, 18.44 - 0.432), league: 'pro', size: size });
    eq([pro.m, pro.low < 4, pro.high > 4], [4, true, true], '정식 18.44m · 24인치, 찍은 자리 ±1px 범위');
    eq(X.cameraFromRubber({ plate: v.plate, rubber: rubber(0.2285, 14.02 - 0.432), league: 'little', size: size }).m, 4, '리틀 14.02m · 18인치');
    eq(X.cameraFromRubber({ plate: v.plate, rubber: rubber(0.305, 18.44 - 0.432), league: 'pro', size: size, tapPx: 12 }), null, '손가락 흔들림이 투수판 길이의 1/3 쯤 — 못 잰다');
    var tiny = { p: { x: 0.5, y: 0.2 }, q: { x: 0.5 + 6 / W, y: 0.2 } };
    eq(X.cameraFromRubber({ plate: v.plate, rubber: tiny, league: 'pro', size: size }), null, '6px 투수판');
    var big = { p: v.plate.p, q: { x: v.plate.p.x + 2 * (v.plate.q.x - v.plate.p.x), y: v.plate.p.y } };
    eq(X.cameraFromRubber({ plate: v.plate, rubber: big, league: 'pro', size: size }), null, '홈플레이트보다 가깝게 보이는 투수판(잘못 찍음)');
    eq([X.flightFor('pro'), X.flightFor('little')], [16.94, 12.52], '리그별 기본 날아간 거리');
  });

  test('투수 뒤 폰: 홈플레이트가 보이면 두 크기로 거리를 재고, 아니면 걸음 수 · 거리 없이 기본값을 쓰지 않는다', async function () {
    var W = 1280, H = 720, f = 1000, size = { width: W, height: H }, gap = 18.44 - 0.432;
    var shot = function (X0, z) { return { x: (W / 2 + f * X0 / z) / W, y: (H / 2 + f * 1.2 / z) / H }; };
    var rubber = { p: shot(-0.305, 4), q: shot(0.305, 4) }, plate = { p: shot(-0.216, 4 + gap), q: shot(0.216, 4 + gap) };
    var cam = X.cameraFromRubber({ plate: plate, rubber: rubber, league: 'pro', size: size, view: 'center' });
    eq([cam.m, cam.low < cam.m, cam.high > cam.m], [22, true, true], '투수판 4m 뒤 폰 → 홈까지 22m, 홈플레이트 ±1px 범위 ' + cam.low + '~' + cam.high);
    eq(X.cameraFromRubber({ plate: rubber, rubber: plate, league: 'pro', size: size, view: 'center' }), null, '홈플레이트가 투수판보다 크게 보이면(잘못 찍음) 못 잰다');
    var st = X.cameraFromSteps(10, 'pro');
    eq([Math.round(st.m * 10) / 10, st.errM], [25.5, 1], '10걸음 → 홈까지 25.5m ±1m');
    eq([X.cameraFromSteps(0, 'pro'), X.cameraFromSteps(NaN, 'pro')], [null, null], '걸음을 안 적으면 없음');
    eq(X.moveGeo({ view: 'center', rubber: rubber, league: 'pro', size: size, broadcast: false }), null, '투수 뒤 폰인데 거리를 모르면 중계 기본값(135m)을 쓰지 않는다');
    eq(X.moveGeo({ view: 'center', rubber: rubber, league: 'pro', size: size, broadcast: false, cameraM: 22 }).geo.cameraM, 22, '거리를 알면 잰다');
    eq(X.moveGeo({ view: 'center', rubber: rubber, league: 'pro', size: size }).geo.cameraM, 135, '중계 화면은 거리를 비우면 그대로 기본값');
  });

  test('공 크기로 카메라 거리: 공이 멀어지며 작아지는 정도로 잰다 · 공이 적거나 너무 멀면 못 잰다', async function () {
    var W = 1280, F = 16.94, start = { t: 0 }, end = { t: 0.45 };
    var noise = [0.3, -0.2, 0.1, -0.3, 0.2, 0, -0.1, 0.3, -0.2, 0.1, -0.3, 0.2];
    var balls = function (D, f, dir, n) {
      var out = [];
      for (var i = 1; i <= n; i++) {
        var t = end.t * i / n, ahead = X.aheadAt(t, start, end, F), r = f * X.BALL_RADIUS_M / (D + dir * ahead) + noise[i % noise.length];
        out.push({ t: t, rw: r / W });
      }
      return out;
    };
    var wide = X.cameraFromBalls({ balls: balls(24, 1000, -1, 12), start: start, end: end, flightM: F, view: 'center' });
    eq([wide.low < 24, wide.high > 24], [true, true], '폰 광각(홈 쪽 공 반지름 1.5px) 24m → ' + wide.m + ' (' + wide.low + '~' + wide.high + ') — 범위가 정답을 감싼다');
    var zoom = X.cameraFromBalls({ balls: balls(24, 3000, -1, 12), start: start, end: end, flightM: F, view: 'center' });
    eq([Math.abs(zoom.m - 24) < 0.7, zoom.low < 24, zoom.high > 24, zoom.high - zoom.low < wide.high - wide.low], [true, true, true, true], '3배 줌이면 공이 커서 좁다: ' + zoom.m + ' (' + zoom.low + '~' + zoom.high + ')');
    var mix = X.blendCameras([{ m: wide.m, errM: (wide.high - wide.low) / 2 }, X.cameraFromSteps(8, 'pro'), null]);
    eq(mix.errM < Math.min((wide.high - wide.low) / 2, 0.8), true, '걸음 수(8걸음 ±0.8m)와 섞으면 둘보다 좁다: ±' + mix.errM.toFixed(2));
    eq(X.blendCameras([null, null]), null, '아무것도 없으면 없음');
    var cut = X.behindRubber({ m: 21.2, errM: 4.4 }, 'pro');
    eq([cut.m - cut.errM >= 18.4, Math.abs(cut.m + cut.errM - 25.6) < 0.01], [true, true], '투수판(18m) 앞쪽 범위는 잘라 낸다(실제 폰 영상 21.2±4.4m → ' + cut.m.toFixed(1) + '±' + cut.errM.toFixed(1) + ')');
    eq(X.behindRubber({ m: 15, errM: 2 }, 'pro'), null, '범위가 모두 투수판 앞이면 없음');
    eq(X.cameraFromBalls({ balls: balls(24, 1000, -1, 12), start: start, end: end, flightM: F, view: 'catcher' }), null, '포수 뒤인데 공이 작아지면(카메라 자리를 잘못 고름) 못 잰다');
    eq(X.cameraFromBalls({ balls: balls(4, 1000, 1, 12), start: start, end: end, flightM: F, view: 'center' }), null, '투수 뒤인데 공이 커지면 못 잰다');
    var catcher = X.cameraFromBalls({ balls: balls(4, 1000, 1, 12), start: start, end: end, flightM: F, view: 'catcher' });
    eq(Math.abs(catcher.m - 4) < 0.5, true, '포수 뒤 4m → ' + catcher.m);
    eq(X.cameraFromBalls({ balls: balls(24, 1000, -1, 4), start: start, end: end, flightM: F, view: 'center' }), null, '공 4개로는 못 잰다');
    eq(X.cameraFromBalls({ balls: balls(24, 1000, -1, 12).slice(8), start: start, end: end, flightM: F, view: 'center' }), null, '홈 가까이 몰린 공으로는 못 잰다');
    eq(X.cameraFromBalls({ balls: balls(135, 6000, -1, 12), start: start, end: end, flightM: F, view: 'center' }), null, '중계처럼 멀면 크기가 거의 안 바뀌어 못 잰다');
  });

  test('투수 뒤 폰: 걸음 수를 알면 공 크기로 자동 끝 공이 홈 전인지 가린다(시험 영상에서 찾은 공 그대로)', async function () {
    // [시각(초), 반지름 ÷ 영상 폭] — 투수 뒤 시험 영상에서 자동으로 찾은 사이 공 + 끝 공(앞쪽 0 = 크기 못 잼)
    var ball = function (p) { return { t: p[0], rw: p[1] }; };
    var curve = [[1.4667,0],[1.5,0],[1.5333,0],[1.5667,0],[1.6,0.004386],[1.6333,0.003942],[1.6667,0.003661],[1.7,0.003357],[1.7333,0.003022],[1.7667,0.002924],[1.8,0.002681],[1.8667,0.002414]].map(ball);
    var fast = [[1.5,0],[1.5333,0],[1.5667,0.008386],[1.6,0.006387],[1.6333,0.005979],[1.6667,0.00573],[1.7,0.005344],[1.7333,0.005064],[1.7667,0.004788],[1.8,0.004581],[1.8333,0.004228],[1.8667,0.004182],[1.9,0.004251],[1.9333,0]].map(ball);
    var early = function (balls, tRelease, steps) {
      var end = Object.assign({}, balls[balls.length - 1], { tailCut: true });
      return X.endBeforePlate({ balls: balls, tRelease: tRelease, end: end, cameraM: X.cameraFromSteps(steps, 'pro').m, flightM: 16.94 });
    };
    eq(early(curve, 1.45, 6), true, '커브 6걸음: 투수 다리에 가려 1.867초에 끊김(실제 미트 2.018초 · 146 km/h 로 나오던 공) → 숨긴다');
    eq(early(fast, 1.4833, 16), false, '빠른 공: 1.933초 끝(실제 1.931초) → 그대로 보여 준다');
    eq(X.endBeforePlate({ balls: curve, tRelease: 1.45, end: curve[11], cameraM: 0, flightM: 16.94 }), false, '걸음 수 모르면 못 가린다');
  });

  test('공 반지름 재기: 번진 공도 절반 밝기 자리로 잰다 · 다른 밝은 것과 붙으면 못 잰다', async function () {
    var W = 120, H = 80;
    var disk = function (cx, cy, r, extra) {
      var lum = new Float32Array(W * H);
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
        var cover = 0;
        for (var sy = 0; sy < 4; sy++) for (var sx = 0; sx < 4; sx++) if (Math.hypot(x + (sx + 0.5) / 4 - cx, y + (sy + 0.5) / 4 - cy) <= r) cover++;
        lum[y * W + x] = 60 + 140 * cover / 16 + (extra && extra(x, y) ? 140 : 0);
      }
      return lum;
    };
    [2.5, 4, 12].forEach(function (r) {
      var got = X.ballRadiusAt(disk(50.3, 40.6, r), W, H, 50, 40, 2.5 * r);
      eq(Math.abs(got - r) < 0.4, true, '반지름 ' + r + 'px → ' + (got && got.toFixed(2)));
    });
    var stuck = disk(50, 40, 6, function (x) { return x >= 56 && x < 70; });
    eq(X.ballRadiusAt(stuck, W, H, 50, 40, 15), null, '흰 띠에 붙은 공');
    var smear = new Float32Array(W * H), one = disk(40, 40, 4);
    for (var k = 0; k < 16; k++) for (var i = 0; i < W * H; i++) { var x = i % W; smear[i] += (x - k >= 0 ? one[i - k] : 60) / 16; }
    eq(X.ballRadiusAt(smear, W, H, 47.5, 40, 20), null, '공 지름의 두 배 넘게 길게 번진 공은 크기를 재지 않는다');
    var edge = disk(50, 40, 4);
    for (var j = 0; j < W * H; j++) if (j % W < 45) edge[j] = NaN;
    var got = X.ballRadiusAt(edge, W, H, 50, 40, 10);
    eq(Math.abs(got - 4) < 0.4, true, '흔들림을 맞춘 그림의 화면 밖(NaN) 칸이 둘레에 있어도 잰다: ' + (got && got.toFixed(2)));
  });

  test('무브먼트: 투수판으로 잰 카메라 거리 흔들림(cameraErrM)을 범위에 넣는다', async function () {
    var v = catcherView(), balls = [0, 0.1125, 0.225, 0.3375, 0.45].map(v.ball).map(function (b) { return Object.assign({ err: 0.01 }, b); });
    var base = { balls: balls, plate: v.plate, flightM: 16.94, size: v.size, fps: 240, slow: 1 };
    var at = function (cam) { return X.movement(Object.assign({ cameraM: cam }, base)).ivb.cm; };
    var r = X.movement(Object.assign({ cameraM: 4, cameraErrM: 1 }, base)).ivb;
    eq(r.low <= Math.min(at(3), at(5)) && r.high >= Math.max(at(3), at(5)), true, r.low + '~' + r.high + ' ⊇ ' + at(5) + ', ' + at(3));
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
  // 둘레 = 흙색(밝기 110 ± 흔들림), 공 = 흰 원(가장자리는 4×4 나눠 칠해 px 보다 잘게), 큰 흰 판(가장자리에 닿음)
  function patch(w, h, ball, slab) {
    var data = new Uint8ClampedArray(w * h * 4), seed = 7;
    var noise = function () { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 16; };
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var cover = 0;
      for (var sy = 0; sy < 4; sy++) for (var sx = 0; sx < 4; sx++) {
        var px = x + (sx + 0.5) / 4, py = y + (sy + 0.5) / 4;
        if (ball && Math.hypot(px - ball.x, py - ball.y) < ball.r) cover++;
      }
      var v = 110 + noise() + cover / 16 * 130;
      if (slab && x >= slab.x0 && y <= slab.y1) v = 235;
      var i = 4 * (y * w + x); data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
    }
    return { data: data, width: w, height: h };
  }

  test('공 자리 맞추기: 누른 곳이 몇 px 틀려도 공 가운데를 px 보다 잘게 찾는다', async function () {
    var b = X.findBall(patch(60, 60, { x: 31.3, y: 27.6, r: 2.6 }), 24, 34, [1, 6]);
    eq(Math.abs(b.x - 31.3) < 0.3 && Math.abs(b.y - 27.6) < 0.3, true, '0.3px 안 (' + b.x.toFixed(2) + ', ' + b.y.toFixed(2) + ')');
  });

  test('공 자리 맞추기: 가장자리에 닿는 흰 판(유니폼 · 홈플레이트)은 공으로 안 보고, 공이 없으면 null', async function () {
    var b = X.findBall(patch(60, 60, { x: 20.5, y: 40.2, r: 2.5 }, { x0: 40, y1: 20 }), 45, 15, [1, 6]);
    eq(Math.abs(b.x - 20.5) < 0.3 && Math.abs(b.y - 40.2) < 0.3, true, '판 옆의 공');
    eq(X.findBall(patch(60, 60, null, { x0: 40, y1: 20 }), 45, 15, [1, 6]), null, '판만 있음');
    eq(X.findBall(patch(60, 60, null, null), 30, 30, [1, 6]), null, '흙만 있음');
  });

  test('공 자리 맞추기: 더 밝은 흰 선(홈플레이트 가장자리)이 가까이 있어도 둥근 공을 고른다', async function () {
    var img = patch(80, 80, { x: 40.3, y: 25.8, r: 4 }, null), d = img.data;
    for (var y = 55; y < 59; y++) for (var x = 12; x < 68; x++) { var i = 4 * (y * 80 + x); d[i] = d[i + 1] = d[i + 2] = 255; }
    var b = X.findBall(img, 40, 50, [1, 8]);
    eq(!!b && Math.abs(b.x - 40.3) < 0.4 && Math.abs(b.y - 25.8) < 0.4, true, '선 말고 공 ' + (b ? b.x.toFixed(2) + ', ' + b.y.toFixed(2) : 'null'));
  });

  test('공 자리 맞추기: 공이 투수 몸(둘레보다 밝은 큰 판) 앞에 있어도 찾는다', async function () {
    var img = patch(120, 120, null, null), d = img.data;
    for (var y = 30; y < 110; y++) for (var x = 35; x < 90; x++) { var i = 4 * (y * 120 + x); d[i] = d[i + 1] = d[i + 2] = 150; }
    for (var yy = 0; yy < 120; yy++) for (var xx = 0; xx < 120; xx++) {
      var c = Math.max(0, Math.min(1, 2.5 - Math.hypot(xx + 0.5 - 60.4, yy + 0.5 - 50.7)));
      if (c > 0) { var k = 4 * (yy * 120 + xx); d[k] = d[k + 1] = d[k + 2] = d[k] + c * 95; }
    }
    var b = X.findBall(img, 52, 58, [1, 6]);
    eq(!!b && Math.abs(b.x - 60.4) < 0.4 && Math.abs(b.y - 50.7) < 0.4, true, '몸 앞 공 ' + (b ? b.x.toFixed(2) + ', ' + b.y.toFixed(2) : 'null'));
  });

  test('무브먼트: 공을 맞춘 놓는 순간(err 1px)은 손가락 오차보다 범위가 좁다', async function () {
    var v = catcherView(), base = { plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 240, slow: 1 };
    var raw = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball);
    var snapped = raw.map(function (b, i) { return i ? b : Object.assign({ err: 1 }, b); });
    var wide = X.movement(Object.assign({ balls: raw }, base)), tight = X.movement(Object.assign({ balls: snapped }, base));
    eq(tight.hb.high - tight.hb.low < (wide.hb.high - wide.hb.low) / 2, true, '가로 휨 ' + (tight.hb.high - tight.hb.low) + ' vs ' + (wide.hb.high - wide.hb.low));
  });
  test('무브먼트: 공 하나를 몇 px 잘못 찍으면 offPath(길에서 벗어남)가 켜진다', async function () {
    var v = catcherView(), base = { plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 240, slow: 1 };
    var balls = [0, 0.09, 0.18, 0.27, 0.36, 0.45].map(v.ball);
    eq(X.movement(Object.assign({ balls: balls }, base)).offPath, false, '바로 찍음');
    var bad = balls.slice(); bad[2] = Object.assign({}, bad[2], { x: bad[2].x + 3 / 1280 });
    eq(X.movement(Object.assign({ balls: bad }, base)).offPath, true, '사이 공 3px 어긋남');
  });
  test('공 자리 맞추기: 더 밝은 점이 멀리 있어도 누른 곳 가까운 공을 고르고, 한두 칸 반짝임 · 너무 큰 덩어리는 빼다', async function () {
    var img = patch(200, 200, { x: 50.4, y: 60.3, r: 2.5 }, null), d = img.data;
    var paint = function (x0, y0, w, h, v) { for (var y = y0; y < y0 + h; y++) for (var x = x0; x < x0 + w; x++) { var i = 4 * (y * 200 + x); d[i] = d[i + 1] = d[i + 2] = v; } };
    paint(150, 150, 3, 3, 255);   // 더 밝은 단추
    paint(60, 70, 1, 1, 255);     // 반짝이는 한 칸
    var b = X.findBall(img, 55, 66, [1, 5]);
    eq(!!b && Math.abs(b.x - 50.4) < 0.4 && Math.abs(b.y - 60.3) < 0.4, true, '누른 쪽 공 ' + (b ? b.x.toFixed(1) + ', ' + b.y.toFixed(1) : 'null'));
    eq(X.findBall(img, 55, 66, [6, 12]), null, '놓는 순간보다 큰 공만 찾을 때는 작은 공을 안 고른다');
  });

  test('공 크기 범위: 놓는 순간은 작고 홈 도착은 크며, 사이 공은 시각으로 거리를 나눈다', async function () {
    var g = { platePx: 151, cameraM: 4 };
    var s = X.ballSizeRange(Object.assign({ aheadM: [16.94, 16.94] }, g)), e = X.ballSizeRange(Object.assign({ aheadM: [0, 0] }, g));
    eq([s[0] < 2.4 && s[1] > 2.4, e[0] < 12.8 && e[1] > 12.8], [true, true], '놓는 2.4px · 홈 12.8px 를 감싼다');
    eq(Math.round(X.aheadAt(0.3, { t: 0.1 }, { t: 0.5 }, 16) * 10) / 10, 7.8, '가운데 시각엔 가운데(8m)보다 홈 쪽 — 끝에 느려진다');
    eq(X.aheadAt(0.3, { t: 0.1 }, null, 16), null, '홈 도착을 아직 안 찍음');
    eq(X.ballSizeRange(Object.assign({}, g, { platePx: 0, aheadM: [0, 0] })), null, '홈플레이트 없음');
    eq(X.ballSizeRange(Object.assign({}, g, { cameraM: 0, aheadM: [0, 0] })), null, '카메라 거리 없음');
  });

  test('무브먼트: 놓는 순간 공을 3px 잘못 맞춰도(공 다섯) 범위가 정답을 감싸고 경고가 켜진다', async function () {
    var v = catcherView(), base = { plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 240, slow: 1 };
    var balls = [0, 0.1125, 0.225, 0.3375, 0.45].map(v.ball).map(function (b) { return Object.assign({ err: 1 }, b); });
    balls[0] = Object.assign({}, balls[0], { x: balls[0].x + 3 / 1280 });
    var r = X.movement(Object.assign({ balls: balls }, base));
    eq([r.hb.low <= 30 && r.hb.high >= 30, r.ivb.low <= 61 && r.ivb.high >= 61, r.offPath], [true, true, true], '가로 ' + r.hb.low + '~' + r.hb.high + ' · 떠오름 ' + r.ivb.low + '~' + r.ivb.high);
  });

  test('무브먼트: 카메라가 투구 길을 비스듬히 봐도(숙임 · 옆으로 돌림) 같은 휨 — 공기 저항 몫과 함께 지워진다', async function () {
    var v = catcherView({ x: 0.09, y: -0.06 }), balls = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball);
    var r = X.movement({ balls: balls, plate: v.plate, cameraM: 4, flightM: 16.94, size: v.size, fps: 60, slow: 1 });
    eq([r.hb.cm, r.ivb.cm, r.dropCm], [30, 61, 39], '비스듬해도 정답');
  });

  test('무브먼트: 폰이 10° 기울어도 홈플레이트 모서리로 되돌려 같은 휨을 낸다(어느 끝을 먼저 찍어도)', async function () {
    var v = catcherView(), W = v.size.width, H = v.size.height, a = 10 * Math.PI / 180;
    var tilt = function (p) {
      var dx = (p.x - 0.5) * W, dy = (p.y - 0.5) * H;
      return Object.assign({}, p, { x: 0.5 + (Math.cos(a) * dx - Math.sin(a) * dy) / W, y: 0.5 + (Math.sin(a) * dx + Math.cos(a) * dy) / H });
    };
    var balls = [0, 0.1, 0.2, 0.3, 0.45].map(v.ball).map(tilt), base = { cameraM: 4, flightM: 16.94, size: v.size, fps: 60, slow: 1 };
    var r = X.movement(Object.assign({ balls: balls, plate: { p: tilt(v.plate.p), q: tilt(v.plate.q) } }, base));
    eq([r.hb.cm, r.ivb.cm, r.dropCm], [30, 61, 39], '기울어도 정답');
    var swapped = X.movement(Object.assign({ balls: balls, plate: { p: tilt(v.plate.q), q: tilt(v.plate.p) } }, base));
    eq([swapped.hb.cm, swapped.ivb.cm], [30, 61], '끝 순서 바꿔도 같음');
    var side = X.movement(Object.assign({ balls: balls, plate: { p: v.plate.p, q: { x: v.plate.p.x + 0.01, y: v.plate.p.y + 0.1 } } }, base));
    eq(side.sane, false, '40° 넘게 기운 홈플레이트(끝을 잘못 찍음)는 다시 확인');
  });

  // 흙 · 잔디 얼룩 화면(무늬 있음) — (ox, oy) 만큼 밀어 그린다(얼룩 가장자리 1px 을 부드럽게 칠해 px 보다 잘게)
  //  · mover = 움직이는 사람(흰 네모) · net = 그물 칸 간격(px, 화면과 같이 밀린다) · faint = 얼룩 밝기 차(기본 ±60)
  function field(w, h, ox, oy, opt) {
    var v = new Float32Array(w * h).fill(100), seed = 11, o = opt || {};
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (var k = 0; k < w * h / 220; k++) {
      var sx = rnd() * w + ox, sy = rnd() * h + oy, r = 3 + rnd() * 14, val = 120 + (rnd() - 0.5) * 2 * (o.faint || 60);
      for (var y = Math.max(0, Math.floor(sy - r - 1)); y < Math.min(h, sy + r + 2); y++) {
        for (var x = Math.max(0, Math.floor(sx - r - 1)); x < Math.min(w, sx + r + 2); x++) {
          var cover = Math.max(0, Math.min(1, r + 1 - Math.hypot(x - sx, y - sy)));
          v[y * w + x] = val * cover + v[y * w + x] * (1 - cover);
        }
      }
    }
    var data = new Uint8ClampedArray(w * h * 4);
    for (var i = 0; i < w * h; i++) {
      var x0 = i % w, y0 = (i - x0) / w, c = v[i];
      if (o.net) {
        var gx = (((x0 - ox) % o.net) + o.net) % o.net, gy = (((y0 - oy) % o.net) + o.net) % o.net;
        if (gx < 3 || gy < 3) c = 40;
      }
      if (o.mover && Math.abs(x0 - o.mover.x) < 60 && Math.abs(y0 - o.mover.y) < 90) c = 230;
      data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = c; data[4 * i + 3] = 255;
    }
    return { data: data, width: w, height: h };
  }

  test('흔들림: 실제 크기(720 폭)에서 밀린 양을 px 보다 잘게 찾고, 움직이는 사람이 있어도 가운데값으로 버틴다', async function () {
    var ref = field(720, 405, 0, 0, { mover: { x: 360, y: 150 } });
    [[25.6, -17.2], [-38, 30], [3.3, 0.4]].forEach(function (d) {
      var s = X.measureShake(ref, field(720, 405, d[0], d[1], { mover: { x: 420, y: 130 } }));
      eq(!!s && Math.abs(s.dx - d[0]) < 0.3 && Math.abs(s.dy - d[1]) < 0.3, true, d + ' → ' + (s ? s.dx.toFixed(2) + ', ' + s.dy.toFixed(2) : 'null'));
    });
    var still = X.measureShake(ref, ref);
    eq(Math.abs(still.dx) < 0.05 && Math.abs(still.dy) < 0.05, true, '안 흔들림');
    var flat = { data: new Uint8ClampedArray(720 * 405 * 4).fill(120), width: 720, height: 405 };
    eq(X.measureShake(flat, flat), null, '무늬 없는 화면은 못 잰다');
  });

  test('흔들림: 백네트 그물(되풀이 무늬)이 덮으면 한 칸 엇갈린 값 대신 못 잰다', async function () {
    var ref = field(720, 405, 0, 0, { net: 26, faint: 4 });   // 그물 뒤 흐릿한 배경
    [[9.5, -6], [-14, 11], [20, 0]].forEach(function (d) {
      var s = X.measureShake(ref, field(720, 405, d[0], d[1], { net: 26, faint: 4 }));
      eq(!s || (Math.abs(s.dx - d[0]) < 0.5 && Math.abs(s.dy - d[1]) < 0.5), true, d + ' → ' + (s ? s.dx.toFixed(2) + ', ' + s.dy.toFixed(2) : 'null'));
    });
  });

  test('공 자리 맞추기: 손가락이 빗나가 희미한 얼룩을 눌러도 옆의 또렷한 공을 고른다', async function () {
    var img = patch(120, 120, { x: 60.4, y: 60.3, r: 2.5 }, null), d = img.data;
    for (var y = 71; y < 74; y++) for (var x = 44; x < 47; x++) { var i = 4 * (y * 120 + x); d[i] = d[i + 1] = d[i + 2] = 150; }   // 희미한 얼룩(+40)
    var b = X.findBall(img, 45, 72, [1, 5]);   // 공에서 19px(잘라 온 폭의 1/6) 빗나감
    eq(!!b && Math.abs(b.x - 60.4) < 0.4 && Math.abs(b.y - 60.3) < 0.4, true, '또렷한 공 ' + (b ? b.x.toFixed(1) + ', ' + b.y.toFixed(1) : 'null'));
  });
  // 셔터가 열린 동안 공이 움직여 번진 공(세로로 길쭉) — 같은 둘레에 공 자리를 조금씩 옮긴 그림을 평균한다
  function streak(w, h, b, len) {
    var shots = [0, 1, 2, 3, 4, 5, 6].map(function (k) { return patch(w, h, { x: b.x, y: b.y - len / 2 + len * k / 6, r: b.r }); });
    var out = shots[0];
    for (var i = 0; i < out.data.length; i += 4) {
      var v = shots.reduce(function (s, im) { return s + im.data[i]; }, 0) / shots.length;
      out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
    }
    return out;
  }

  test('공 자리 맞추기: 셔터 동안 번진 공(공 지름만큼 길쭉)은 번진 줄의 가운데(그 프레임의 가운데 시각 자리)를 찾는다', async function () {
    var b = X.findBall(streak(60, 60, { x: 30.4, y: 29.7, r: 2.5 }, 5), 27, 33, [1, 6]);
    eq(!!b && Math.abs(b.x - 30.4) < 0.5 && Math.abs(b.y - 29.7) < 0.5, true, '번진 공 ' + (b ? b.x.toFixed(2) + ', ' + b.y.toFixed(2) : 'null'));
  });

  test('공 자리 맞추기: 백네트 그물(어두운 줄)이 공 앞을 가로질러도 공 가운데를 찾는다', async function () {
    var img = patch(60, 60, { x: 30.4, y: 29.7, r: 3 }), d = img.data;
    for (var y = 0; y < 60; y++) for (var x = 0; x < 60; x++) {
      if ((x + y) % 9 !== 0 && (x - y + 90) % 9 !== 0) continue;   // 45° 마름모 그물, 9px 간격 · 1px 줄
      var i = 4 * (y * 60 + x); d[i] = d[i + 1] = d[i + 2] = 50;
    }
    var b = X.findBall(img, 26, 33, [1, 6]);
    eq(!!b && Math.abs(b.x - 30.4) < 0.6 && Math.abs(b.y - 29.7) < 0.6, true, '그물 뒤 공 ' + (b ? b.x.toFixed(2) + ', ' + b.y.toFixed(2) : 'null'));
  });

  // 흙(120 ± 흔들림) 위 흰 띠(투수판, +110): 가운데 y · 두께 th · 기울기 deg, 4×4 나눠 칠하고 3×3 평균(1px 번짐)
  //  · x0 · x1 은 0.25px 칸에 둔다(4×4 나눠 칠한 끝 = 정답) · foot = 띠 가운데를 가리는 어두운 신발(x 범위)
  //  · bright = 띠가 흙보다 밝은 만큼(기본 110) · glint = 띠 위 번쩍이는 곳(x 범위, 밝기 255)
  function rubber(w, h, o) {
    var lum = new Float32Array(w * h), seed = o.seed || 3;
    var noise = function () { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 16; };
    var c = Math.cos((o.deg || 0) * Math.PI / 180), sn = Math.sin((o.deg || 0) * Math.PI / 180), cx = (o.x0 + o.x1) / 2;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var cover = 0;
      for (var k = 0; k < 16; k++) {
        var X0 = x + ((k % 4) + 0.5) / 4 - cx, Y0 = y + (Math.floor(k / 4) + 0.5) / 4 - o.y;
        var along = X0 * c + Y0 * sn + cx, side = -X0 * sn + Y0 * c;
        if (along >= o.x0 && along <= o.x1 && Math.abs(side) <= o.th / 2) cover++;
      }
      var foot = o.foot && x >= o.foot[0] && x < o.foot[1] && Math.abs(y - o.y) < o.th + 3;
      var glint = o.glint && cover > 0 && x >= o.glint[0] && x < o.glint[1];
      lum[y * w + x] = foot ? 60 : glint ? 255 : 120 + cover / 16 * (o.bright || 110);
    }
    var data = new Uint8ClampedArray(w * h * 4);
    for (var y2 = 0; y2 < h; y2++) for (var x2 = 0; x2 < w; x2++) {
      var sum = 0, n = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var X = x2 + dx, Y = y2 + dy;
        if (X >= 0 && Y >= 0 && X < w && Y < h) { sum += lum[Y * w + X]; n++; }
      }
      var i = 4 * (y2 * w + x2); data[i] = data[i + 1] = data[i + 2] = sum / n + noise(); data[i + 3] = 255;
    }
    return { data: data, width: w, height: h };
  }
  var endsOk = function (r, a, b, tol) {
    return !!r && Math.hypot(r.a.x - a.x, r.a.y - a.y) < tol && Math.hypot(r.b.x - b.x, r.b.y - b.y) < tol;
  };
  var showEnds = function (r) { return r ? [r.a.x, r.a.y, r.b.x, r.b.y].map(function (v) { return v.toFixed(2); }).join(', ') : 'null'; };

  test('투수판 끝 맞추기: 손가락이 끝 밖 · 안 · 위아래로 엇갈려 눌러도 두 끝을 0.3px 안으로 찾는다', async function () {
    var flat = { x0: 25.25, x1: 55.5, y: 20.4, th: 3 }, A = { x: 25.25, y: 20.4 }, B = { x: 55.5, y: 20.4 };
    var out = X.findRubber(rubber(90, 40, flat), { x: 22, y: 22 }, { x: 58, y: 18 });
    eq(endsOk(out, A, B, 0.3), true, '끝 밖 · 비뚤게 ' + showEnds(out));
    var inside = X.findRubber(rubber(90, 40, flat), { x: 29, y: 22 }, { x: 52, y: 19 }, 4);
    eq(endsOk(inside, A, B, 0.3), true, '끝 안쪽 3px(손가락 틀림 4px) ' + showEnds(inside));
    var hidden = X.findRubber(rubber(90, 40, Object.assign({ foot: [36, 44] }, flat)), { x: 24, y: 21 }, { x: 57, y: 20 });
    eq(endsOk(hidden, A, B, 0.3), true, '가운데를 신발이 가림 ' + showEnds(hidden));
    var c = Math.cos(8 * Math.PI / 180), sn = Math.sin(8 * Math.PI / 180), half = 15.125;
    var tilt = X.findRubber(rubber(90, 50, { x0: 25.25, x1: 55.5, y: 25, th: 3, deg: 8 }), { x: 24, y: 23 }, { x: 57, y: 28 });
    eq(endsOk(tilt, { x: 40.375 - half * c, y: 25 - half * sn }, { x: 40.375 + half * c, y: 25 + half * sn }, 0.3), true, '8° 기운 투수판 ' + showEnds(tilt));
  });

  test('투수판 끝 맞추기: 손가락 틀림만큼 더 멀리 보고 더 봐준다 · 번쩍이는 곳에 끌리지 않는다', async function () {
    var A = { x: 25.25, y: 20.4 }, B = { x: 55.5, y: 20.4 }, img = rubber(90, 40, { x0: 25.25, x1: 55.5, y: 20.4, th: 3 });
    var near = [{ x: 30.4, y: 20.4 }, { x: 50.4, y: 20.4 }];   // 30px 띠 안쪽 20px 만 누름(찾은 길이 1.5배)
    eq(X.findRubber(img, near[0], near[1]), null, '손가락 틀림 0 — 누른 길이와 너무 다름');
    var loose = X.findRubber(img, near[0], near[1], 4);
    eq(endsOk(loose, A, B, 0.3), true, '손가락 틀림 4px 면 받아 준다 ' + showEnds(loose));
    var long = rubber(90, 40, { x0: 22.25, x1: 58.5, y: 20.4, th: 3 });   // 누른 곳 바깥으로 8px 씩 더 이어진 띠
    eq(X.findRubber(long, near[0], near[1]), null, '손가락 틀림 0 — 누른 길이의 0.35배(7px) 밖은 안 본다');
    var far = X.findRubber(long, near[0], near[1], 5);
    eq(endsOk(far, { x: 22.25, y: 20.4 }, { x: 58.5, y: 20.4 }, 0.3), true, '손가락 틀림 5px 면 10px 까지 본다 ' + showEnds(far));
    var shiny = rubber(90, 40, { x0: 25.25, x1: 55.5, y: 20.4, th: 3, bright: 80, glint: [38, 42] });
    var lit = X.findRubber(shiny, { x: 24, y: 21 }, { x: 57, y: 20 });
    eq(endsOk(lit, A, B, 0.3), true, '가운데 번쩍임 — 끝은 띠 밝기로 ' + showEnds(lit));
  });

  test('투수판 끝 맞추기: 흰 띠가 없거나, 너무 짧거나, 누른 길이와 너무 다르면 null', async function () {
    eq(X.findRubber(rubber(90, 40, { x0: 0, x1: 0, y: -50, th: 0 }), { x: 24, y: 21 }, { x: 57, y: 20 }), null, '흙만 있음');
    eq(X.findRubber(rubber(90, 40, { x0: 25.25, x1: 55.5, y: 20.4, th: 3 }), { x: 37, y: 20 }, { x: 43, y: 20 }), null, '8px 보다 짧게 누름');
    eq(X.findRubber(rubber(90, 40, { x0: 10.25, x1: 80.5, y: 20.4, th: 3 }), { x: 30, y: 20 }, { x: 50, y: 20 }), null, '누른 것보다 훨씬 긴 흰 줄(라인)');
    eq(X.findRubber(rubber(90, 40, { x0: 25.25, x1: 55.5, y: 20.4, th: 12 }), { x: 24, y: 21 }, { x: 57, y: 20 }), null, '두꺼운 흰 판(띠가 아님)');
    var blotch = rubber(60, 30, { x0: 0, x1: 0, y: -50, th: 0 }), d = blotch.data;
    for (var i = 0; i < d.length; i += 4) {   // 밝고 어두운 흙 얼룩(가로 6px 마다 번갈아 ±60)
      var x = (i / 4) % 60, v = d[i] + (Math.floor(x / 6) % 2 ? 60 : -60);
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    eq(X.findRubber(blotch, { x: 15, y: 15 }, { x: 45, y: 15 }, 3), null, '줄무늬 흙(밝기가 고르지 않음)');
  });

  test('투수판 끝 맞추기: 흙 잡음 위에서 끝 사이 길이가 평균 0.25px 안(띠 밖 밝기를 빼고 잰다)', async function () {
    var errs = [5, 9, 13].map(function (sd) {
      var r = X.findRubber(rubber(90, 40, { x0: 25.25, x1: 55.5, y: 20.4, th: 3, seed: sd }), { x: 27, y: 23 }, { x: 52, y: 18 });
      return r ? Math.abs(Math.hypot(r.b.x - r.a.x, r.b.y - r.a.y) - 30.25) : 99;
    });
    var mean = errs.reduce(function (a, b) { return a + b; }, 0) / errs.length;
    eq(mean < 0.25, true, '길이 틀림 평균 ' + mean.toFixed(2));
  });

  test('투수판 끝 맞추기: 흰 띠 없는 흙 얼룩 300곳 중 투수판으로 잘못 보는 곳이 5곳 이하', async function () {
    var seed = 7, hits = 0;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (var t = 0; t < 300; t++) {
      var w = 60, h = 30, base = new Float32Array(w * h).fill(120), d = new Uint8ClampedArray(w * h * 4);
      for (var k = 0; k < 12; k++) {   // 크기 · 밝기가 제각각인 얼룩 12개
        var cx = rnd() * w, cy = rnd() * h, r = 1 + rnd() * 4, v = (rnd() - 0.5) * 200;
        for (var i = 0; i < w * h; i++) if (Math.hypot(i % w - cx, Math.floor(i / w) - cy) < r) base[i] += v;
      }
      for (var j = 0; j < w * h; j++) { d[4 * j] = d[4 * j + 1] = d[4 * j + 2] = base[j] + (rnd() - 0.5) * 30; d[4 * j + 3] = 255; }
      if (X.findRubber({ data: d, width: w, height: h }, { x: 15, y: 15 }, { x: 45, y: 15 }, 3)) hits++;
    }
    eq(hits <= 5, true, '잘못 본 곳 ' + hits + ' / 300');
  });
  test('공 크기로 홈 도착 시각: 일찍 끊긴 자동 끝 공을 가린다(시험 영상 커브 · 빠른 공 4K)', async function () {
    var b = function (t, r, w) { return { t: t, rw: r / (w || 1920) }; };
    var curve = [b(1.6, 8.4), b(1.633, 7.6), b(1.667, 7.0), b(1.7, 6.4), b(1.733, 5.8), b(1.767, 5.6), b(1.8, 5.1), b(1.867, 4.6)];
    var at = X.arrivalFromSizes({ balls: curve, tRelease: 1.455, cameraM: 22.5, flightM: X.DEFAULT_FLIGHT_M });
    eq(at.t - at.sd - 1.867 > 0.07, true, '커브 끝 1.867초 → 크기로는 ' + at.t.toFixed(3) + '초 ±' + at.sd.toFixed(3) + '(실제 2.017)');
    var fast = [[1.533, 20], [1.567, 17.9], [1.6, 15.6], [1.633, 14.3], [1.667, 13], [1.7, 11.5], [1.733, 10.7], [1.767, 10.2], [1.8, 9.4], [1.833, 9]];
    var at4k = X.arrivalFromSizes({ balls: fast.map(function (p) { return b(p[0], p[1], 3840); }), tRelease: 1.455, cameraM: 22.5, flightM: X.DEFAULT_FLIGHT_M });
    eq(Math.abs(at4k.t - 1.93) < 0.04, true, '빠른 공 4K 도착 ' + at4k.t.toFixed(3) + '초(실제 1.93)');
    eq(X.arrivalFromSizes({ balls: curve.slice(0, 3), tRelease: 1.455, cameraM: 22.5, flightM: 17 }), null, '크기 잰 공이 적으면 모른다');
  });
})();
