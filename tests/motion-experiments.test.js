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
    eq(Math.round(X.aheadAt(0.15, null, end, 16.94, { kmh: kmh, slow: 1 }) * 10) / 10, 11.3, '구속이면 도착만으로 처음 보인 공 거리(16.94 × 0.3/0.45)');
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
    eq(X.aheadAt(0.3, { t: 0.1 }, { t: 0.5 }, 16), 8, '가운데 시각 = 가운데 거리');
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
})();
