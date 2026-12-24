// 타구 자동 측정(js/motion/autoball.js): 그려 낸 영상(토스 → 타구)에서 공을 스스로 찾아 발사각 · 속도를 낸다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var A;
  var SIZE = { width: 640, height: 360 }, TALL = 200, PX_PER_M = TALL / 1.7, HANDS = { x: 420, y: 220 };
  var near = function (got, want, tol, what) { ok(Math.abs(got - want) <= tol, what + ': ' + got.toFixed(2) + ' (바라는 값 ' + want + ' ± ' + tol + ')'); };

  // 시각 t(임팩트 = 0)의 공 자리: 오른쪽에서 밀려오다(토스) 맞은 뒤 왼쪽 위로 난다
  function ballAt(t, shot) {
    var v = (t < 0 ? 25 : shot.kmh) / 3.6 * PX_PER_M, a = t < 0 ? Math.PI : shot.deg * Math.PI / 180;
    return { x: HANDS.x - 30 - Math.cos(a) * v * t, y: HANDS.y - Math.sin(a) * v * t + 9.81 * PX_PER_M * t * t / 2 };
  }

  // 한 장을 그린다: 얼룩덜룩한 배경(흔들림을 잴 무늬) + 몸통처럼 조금씩 움직이는 큰 덩어리 + 공
  function paint(t, shot, push) {
    var c = document.createElement('canvas'); c.width = SIZE.width; c.height = SIZE.height;
    var g = c.getContext('2d');
    g.fillStyle = '#3c5a3c'; g.fillRect(0, 0, SIZE.width, SIZE.height);
    g.translate(push, 0);
    for (var i = 0; i < 160; i++) { g.fillStyle = 'rgb(' + (50 + i * 37 % 60) + ',' + (80 + i * 53 % 50) + ',60)'; g.fillRect(i * 97 % 700 - 30, i * 61 % 380 - 10, 22, 14); }
    g.fillStyle = '#222838'; g.fillRect(HANDS.x + 20 + 12 * Math.sin(t * 6), HANDS.y - 60, 46, 170);
    if (shot) { var p = ballAt(t, shot); g.fillStyle = '#f4f4ee'; g.beginPath(); g.arc(p.x, p.y, 4.6, 0, 7); g.fill(); }
    return g.getImageData(0, 0, SIZE.width, SIZE.height);
  }

  // 초당 fps 장으로 찍은 영상을 넣고 찾는다 · shaky = 장마다 화면이 옆으로 밀린다
  function find(shot, fps, shaky) {
    var watch = A.ballWatch(SIZE, 1 / fps, { staturePx: TALL, hands: HANDS, forward: -1, tMain: 0 });
    for (var k = Math.ceil(-0.35 * fps); k <= 0.3 * fps; k++) watch.add((k + 0.4) / fps, paint((k + 0.4) / fps, shot, shaky ? 5 * Math.sin(k * 1.7) : 0));
    return watch.find();
  }
  var numbers = function (found, heightM) { return A.battedNumbers(found, { staturePx: TALL, heightM: heightM, forward: -1 }); };

  test('(준비) 타구 자동 측정 모듈을 불러온다', async function () {
    A = await import('/js/motion/autoball.js?v=14');
    ok(A.ballWatch && A.battedNumbers && A.staturePx && A.lookFrames, '모듈 로드');
  });

  test('30장 · 60장 영상: 그린 그대로 발사각 · 속도가 나온다', async function () {
    [[30, 60, 25], [60, 100, 25], [60, 110, 8]].forEach(function (c) {
      var found = find({ kmh: c[1], deg: c[2] }, c[0]);
      ok(found, c[0] + '장 영상에서 ' + c[1] + 'km/h 타구를 찾는다');
      var n = numbers(found, 1.7);
      near(n.deg, c[2], 2, '발사각'); near(n.kmh, c[1], c[1] * 0.07, '속도');
      ok(n.low <= c[1] && n.high >= c[1], '범위 안에 진짜 값 ' + n.low.toFixed(0) + '~' + n.high.toFixed(0));
    });
  });

  test('들어온 공 셋 · 타구 둘뿐인 30장 영상: AI 가 들어온 공을 봤으면 움직임으로 본 타구와 이어 잰다', async function () {
    var shot = { kmh: 110, deg: 25 }, fps = 30;
    var look = function (byAi) {
      var watch = A.ballWatch(SIZE, 1 / fps, { staturePx: TALL, hands: HANDS, forward: -1, tMain: 0 });
      for (var k = -10; k <= 9; k++) {
        var t = (k + 0.4) / fps, seen = k >= -3 && k <= 1, p = ballAt(t, shot);
        watch.add(t, paint(t, seen ? shot : null, 0), byAi ? (seen && t < 0 ? [{ x: p.x, y: p.y, thick: 9, long: 9, conf: 0.7 }] : []) : null);
      }
      return watch.find();
    };
    eq(look(false), null, 'AI 없이는 다섯 장으로 믿지 않는다');
    var found = look(true);
    ok(found, 'AI 와 합치면 찾는다');
    eq([found.balls.length, found.meet.balls].join(), '2,3', '타구 둘 · 들어온 공 셋');
    near(numbers(found, 1.7).deg, 25, 3, '발사각'); near(numbers(found, 1.7).kmh, 110, 11, '속도');
  });

  test('손에 들어 흔들린 영상도 같은 값', async function () {
    var found = find({ kmh: 100, deg: 25 }, 60, true);
    ok(found, '흔들려도 찾는다');
    near(numbers(found, 1.7).deg, 25, 2.5, '발사각'); near(numbers(found, 1.7).kmh, 100, 8, '속도');
  });

  test('공이 없으면 숫자를 만들지 않는다 · 키를 모르면 속도만 비운다', async function () {
    eq(find(null, 60), null, '공 없는 영상');
    eq(find(null, 60, true), null, '흔들리기만 한 영상');
    var found = find({ kmh: 100, deg: 25 }, 60);
    eq(numbers(found, null).kmh, null, '키 없음');
    near(numbers(found, 1.36).kmh / numbers(found, 1.7).kmh, 0.8, 1e-6, '속도는 키에 비례(리틀 136cm)');
  });

  // 손 둘레에 공만 한 얼룩이 장마다 per 개씩 아무 데나 나타나는 장면(나뭇잎 · 그물 · 관중)
  function clutter(per, fps, rnd) {
    var shots = [], spot = function (middle, spread) { return middle + (rnd() + rnd() + rnd() - 1.5) * spread; };
    for (var k = 0, t = -0.4; t <= 0.35; k++, t += 1 / fps) {
      var blobs = [];
      for (var i = 0; i < per; i++) blobs.push({ t: t, k: k, x: spot(HANDS.x, 200), y: spot(HANDS.y, 160) });
      shots.push({ t: t, blobs: blobs });
    }
    return shots;
  }

  test('어지러운 장면(공 없음)에서 타구를 지어내지 않는다', async function () {
    var seed = 7, rnd = function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    var scene = { hands: HANDS, forward: -1, tMain: 0, stepS: 1 / 60, pxPerM: PX_PER_M, ballPx: 0.073 * PX_PER_M, drop: 9.81 * PX_PER_M };
    [4, 6, 8].forEach(function (per) {
      var wrong = 0;
      for (var n = 0; n < 20; n++) if (A.findPath(clutter(per, 60, rnd), scene)) wrong++;
      ok(wrong <= 1, '얼룩 ' + per + '개씩: 20번 중 ' + wrong + '번 헛찾음');
    });
  });

  test('앞 · 뒤 영상의 어지러운 장면(공 없음)에서도 타구를 지어내지 않는다', async function () {
    var seed = 11, rnd = function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    var camera = { size: { width: 1280, height: 720 }, feet: { x: HANDS.x, y: HANDS.y + 1.2 * PX_PER_M } };
    var scene = { hands: HANDS, forward: 0, tMain: 0, stepS: 1 / 60, pxPerM: PX_PER_M, ballPx: 0.073 * PX_PER_M, drop: 9.81 * PX_PER_M, camera: camera };
    [4, 6, 8].forEach(function (per) {
      var wrong = 0;
      for (var n = 0; n < 20; n++) if (A.findPath(clutter(per, 60, rnd), scene)) wrong++;
      ok(wrong <= 1, '얼룩 ' + per + '개씩: 20번 중 ' + wrong + '번 헛찾음');
    });
  });

  test('볼 프레임 고르기: 120장은 건너뛰고, 구간 밖은 영상 끝까지만 잇는다', async function () {
    var clip = function (hz, n) { return { frames: Array(n).fill({}), times: null, start: 1, hz: hz }; };
    var l = A.lookFrames(clip(30, 60), 30, { slow: 1, duration: 10 });
    eq([l.times.length, l.stepS, l.tMain], [23, 1 / 30, 2], '30장: 앞 12 · 임팩트 · 뒤 10');
    eq(A.lookFrames(clip(120, 240), 120, { slow: 1, duration: 10 }).stepS, 2 / 120, '120장은 두 장에 하나');
    eq(A.lookFrames(clip(30, 240), 120, { slow: 8, duration: 60 }).stepS, 4 / 240, '8배 슬로모션도 실제 시간으로');
    var end = A.lookFrames(clip(30, 33), 30, { slow: 1, duration: 2.2 });
    ok(end.at[end.at.length - 1] > 2.1 && end.times[end.times.length - 1] < 2.2, '구간이 일찍 끝나도 영상 끝까지 본다');
  });

  // ── 포수 뒤에서 찍은 영상: 폰 1배(초점 = 긴 변 × 0.8) · 1.3m 높이 · 6° 내려다봄 · 타자까지 6m ──
  var BACK = { width: 1280, height: 720, f: 1024, tilt: 6 * Math.PI / 180, camH: 1.3, dist: 6 };
  var hitAt = function () { return [0.25, 1.3 - 0.9, BACK.dist]; };   // 맞은 자리(옆 · 아래 · 앞, m) — 손 높이 0.9m
  function backPx(P) {
    var c = Math.cos(BACK.tilt), s = Math.sin(BACK.tilt), y = P[1] * c - P[2] * s, z = P[1] * s + P[2] * c;
    return { x: BACK.width / 2 + BACK.f * P[0] / z, y: BACK.height / 2 + BACK.f * y / z, r: BACK.f * 0.0365 / z };
  }
  function backBall(t, shot) {   // 시각 t(임팩트 = 0) 의 공(m) — 맞기 전엔 투수 쪽에서 다가온다. front = 카메라가 투수 쪽(공이 카메라로 온다)
    var ahead = shot.front ? -1 : 1, HIT = hitAt();
    if (shot.miss) return [HIT[0] + 0.3, HIT[1] + 0.5 * t, HIT[2] - ahead * 30 * t];
    if (t < 0) return [HIT[0], HIT[1] + 0.5 * t, HIT[2] - ahead * 30 * t];
    var v = shot.kmh / 3.6, a = shot.deg * Math.PI / 180, s = shot.side * Math.PI / 180;
    return [HIT[0] + v * Math.cos(a) * Math.sin(s) * t, HIT[1] - v * Math.sin(a) * t + 9.81 * t * t / 2, HIT[2] + ahead * v * Math.cos(a) * Math.cos(s) * t];
  }
  function paintBack(t, shot) {
    var c = document.createElement('canvas'); c.width = BACK.width; c.height = BACK.height;
    var g = c.getContext('2d');
    g.fillStyle = '#4a6a3c'; g.fillRect(0, 0, BACK.width, BACK.height);
    for (var i = 0; i < 300; i++) { g.fillStyle = 'rgb(' + (60 + i * 37 % 60) + ',' + (90 + i * 53 % 50) + ',60)'; g.fillRect(i * 97 % 1320 - 30, i * 61 % 740 - 10, 40, 24); }
    var feet = backPx([0, 1.3, BACK.dist]), head = backPx([0, 1.3 - 1.7, BACK.dist]);
    g.fillStyle = '#222838'; g.fillRect(feet.x - 40 + 10 * Math.sin(t * 6), head.y, 80, feet.y - head.y);
    if (shot && backBall(t, shot)[2] > 1) { var p = backPx(backBall(t, shot)); g.fillStyle = '#f4f4ee'; g.beginPath(); g.arc(p.x, p.y, Math.max(1.2, p.r), 0, 7); g.fill(); }
    return g.getImageData(0, 0, BACK.width, BACK.height);
  }
  function findBack(shot, fps) {
    var hands = backPx(hitAt()), feet = backPx([0, 1.3 - 0.08, BACK.dist]), tall = 1.7 * BACK.f / BACK.dist;
    var watch = A.ballWatch(BACK, 1 / fps, { staturePx: tall, hands: hands, forward: 0, feet: feet, tMain: 0 });
    for (var k = Math.ceil(-0.35 * fps); k <= 0.3 * fps; k++) watch.add((k + 0.4) / fps, paintBack((k + 0.4) / fps, shot));
    var found = watch.find();
    return found && A.battedNumbers(found, { staturePx: tall, heightM: 1.7, forward: 0, camera: { size: BACK, feet: feet } });
  }

  test('포수 뒤에서 찍은 영상: 멀어지는 공으로 발사각 · 속도를 낸다(폰 1배로 어림한 거리)', async function () {
    [[60, 120, 25, 10], [60, 110, 8, -12], [30, 120, 30, 0], [60, 100, -8, 15]].forEach(function (c) {
      var n = findBack({ kmh: c[1], deg: c[2], side: c[3] }, c[0]);
      ok(n, c[0] + '장 영상에서 ' + c[1] + 'km/h · ' + c[2] + '° 타구를 찾는다');
      if (!n) return;
      near(n.deg, c[2], 3, '발사각'); near(n.kmh, c[1], c[1] * 0.1, '속도');
      ok(n.degLow <= c[2] && n.degHigh >= c[2], '발사각 범위 안에 진짜 값 ' + n.degLow.toFixed(0) + '~' + n.degHigh.toFixed(0));
      ok(n.low <= c[1] && n.high >= c[1], '속도 범위 안에 진짜 값 ' + n.low.toFixed(0) + '~' + n.high.toFixed(0));
      near(n.distanceM, 6, 0.5, '어림한 카메라 거리'); ok(n.guessed, '어림했다고 알린다');
    });
    eq(findBack(null, 60), null, '공 없는 영상에선 아무것도 안 만든다');
    eq(findBack({ miss: true }, 60), null, '헛스윙 · 지켜본 공(손 곁을 지나 카메라로 온 투구)은 타구가 아니다');
    eq(findBack({ miss: true }, 30), null, '30장 영상도');
  });

  test('투수 쪽(투수 뒤 그물 · 14m)에서 찍은 영상: 카메라로 다가오는 공도 잰다', async function () {
    BACK.dist = 14;
    try {
      [[60, 110, 12, 25], [30, 100, 20, -30], [60, 130, 2, 5]].forEach(function (c) {
        var n = findBack({ kmh: c[1], deg: c[2], side: c[3], front: true }, c[0]);
        ok(n, c[0] + '장 영상에서 다가오는 ' + c[1] + 'km/h · ' + c[2] + '° 타구를 찾는다');
        if (!n) return;
        near(n.deg, c[2], 3, '발사각'); near(n.kmh, c[1], c[1] * 0.1, '속도');
      });
      eq(findBack({ miss: true, front: true }, 60), null, '헛스윙 · 지켜본 공(손 곁을 지나 멀어지는 투구)은 타구가 아니다');
      eq(findBack({ miss: true, front: true }, 30), null, '30장 영상도');
    } finally { BACK.dist = 6; }
  });

  test('포수 뒤 영상: 카메라 거리를 적으면 그 거리로 계산한다', async function () {
    var B = await import('/js/motion/balldepth.js?v=7');
    var balls = [1, 2, 3, 4, 5].map(function (k) { var t = k / 60, p = backPx(backBall(t, { kmh: 120, deg: 20, side: 0 })); return { t: t, x: p.x, y: p.y }; });
    var setup = { size: BACK, pxPerM: BACK.f / 6, feet: backPx([0, 1.3 - 0.08, 6]) };
    var meet = { t: 0, p: backPx(hitAt()) };
    var guess = B.depthNumbers({ balls: balls, meet: meet }, setup), told = B.depthNumbers({ balls: balls, meet: meet }, Object.assign({}, setup, { distanceM: 6 }));
    near(told.deg, 20, 1, '맞는 거리를 적으면 발사각'); near(told.distanceM, 6, 1e-9, '적은 거리를 그대로'); ok(!told.guessed, '적은 거리라고 알린다');
    var far = B.depthNumbers({ balls: balls, meet: meet }, Object.assign({}, setup, { distanceM: 12 }));
    ok(far.deg < guess.deg - 5, '두 배 먼 거리를 적으면 앞뒤로 더 빨리 간 공이라 발사각이 낮아진다 ' + far.deg.toFixed(0) + '° < ' + guess.deg.toFixed(0) + '°');
  });
})();
