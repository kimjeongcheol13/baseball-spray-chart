// 투구 자동 측정(js/motion/autopitch.js): 그려 낸 옆 영상(팔을 휘둘러 공을 놓는다)에서 던진 공을 스스로 찾아 구속을 낸다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var A, B;
  var SIZE = { width: 960, height: 400 }, TALL = 260, PX_PER_M = TALL / 1.8, HAND = { x: 300, y: 130 }, GLOVE = { x: 360, y: 250 };
  var near = function (got, want, tol, what) { ok(Math.abs(got - want) <= tol, what + ': ' + got.toFixed(2) + ' (바라는 값 ' + want + ' ± ' + tol + ')'); };

  // 시각 t(놓는 순간 = 0)의 공 자리: 놓기 전에는 손에 있고(팔과 함께 돈다), 놓은 뒤 오른쪽(투수 앞)으로 날아간다
  function ballAt(t, shot) {
    if (t < 0) return null;
    var v = shot.kmh / 3.6 * PX_PER_M, a = shot.deg * Math.PI / 180;
    return { x: HAND.x + Math.cos(a) * v * t, y: HAND.y - Math.sin(a) * v * t + 9.81 * PX_PER_M * t * t / 2 };
  }

  // 한 장: 얼룩 배경 + 투수 몸(조금씩 움직임) + 휘두르는 팔(손 둘레를 도는 막대) + 공
  function paint(t, shot, push) {
    var c = document.createElement('canvas'); c.width = SIZE.width; c.height = SIZE.height;
    var g = c.getContext('2d');
    g.fillStyle = '#4a5f3a'; g.fillRect(0, 0, SIZE.width, SIZE.height);
    g.translate(push, 0);
    for (var i = 0; i < 220; i++) { g.fillStyle = 'rgb(' + (60 + i * 37 % 60) + ',' + (80 + i * 53 % 50) + ',60)'; g.fillRect(i * 97 % 1000 - 30, i * 61 % 420 - 10, 22, 14); }
    g.fillStyle = '#d8d8d0'; g.fillRect(HAND.x - 130 + 40 * t, HAND.y - 20, 70, 230);   // 흰 유니폼 몸통
    var arm = 1.2 + 18 * t; g.strokeStyle = '#c8b090'; g.lineWidth = 12;
    g.beginPath(); g.moveTo(HAND.x - 70, HAND.y + 10); g.lineTo(HAND.x - 70 + 70 * Math.cos(arm), HAND.y + 10 - 70 * Math.sin(arm)); g.stroke();
    var p = shot && ballAt(t, shot);
    if (p) { g.fillStyle = '#f6f6f0'; g.beginPath(); g.arc(p.x, p.y, 0.0365 * PX_PER_M, 0, 7); g.fill(); }
    return g.getImageData(0, 0, SIZE.width, SIZE.height);
  }

  // 좌우를 뒤집은 그림(왼쪽으로 던지는 투수)
  function mirror(img) {
    var c = document.createElement('canvas'); c.width = SIZE.width; c.height = SIZE.height;
    var g = c.getContext('2d'), d = document.createElement('canvas'); d.width = SIZE.width; d.height = SIZE.height;
    d.getContext('2d').putImageData(img, 0, 0);
    g.translate(SIZE.width, 0); g.scale(-1, 1); g.drawImage(d, 0, 0);
    return g.getImageData(0, 0, SIZE.width, SIZE.height);
  }
  var flipX = function (p) { return { x: SIZE.width - p.x, y: p.y }; };

  // 장면은 pitcherScene 처럼 두 손목(글러브 손목은 미끼) · 방향은 정하지 않는다
  function find(shot, fps, shaky, release, left) {
    var hands = (left ? [flipX(GLOVE), flipX(HAND)] : [GLOVE, HAND]).map(function (h) { return { t: 0, x: h.x, y: h.y }; });
    var watch = B.ballWatch(SIZE, 1 / fps, { staturePx: TALL, hands: hands, forward: 0, thinOfBall: 0.3, tMain: release || 0 }, A.findPitch);
    for (var k = Math.ceil(-0.3 * fps); k <= 0.25 * fps; k++) {
      var img = paint((k + 0.4) / fps, shot, shaky ? 4 * Math.sin(k * 1.7) : 0);
      watch.add((k + 0.4) / fps, left ? mirror(img) : img);
    }
    return watch.find();
  }
  var numbers = function (found, heightM) { return A.pitchNumbers(found, { staturePx: TALL, heightM: heightM }); };

  test('(준비) 투구 자동 측정 모듈을 불러온다', async function () {
    A = await import('/js/motion/autopitch.js?v=15');
    B = await import('/js/motion/autoball.js?v=20');
    ok(A.findPitch && A.pitchNumbers && A.pitcherScene, '모듈 로드');
  });

  test('60 · 120 · 240장 영상: 그린 그대로 구속이 나온다', async function () {
    [[60, 130, -3], [120, 140, -5], [240, 110, 2], [60, 90, -8]].forEach(function (c) {
      var found = find({ kmh: c[1], deg: c[2] }, c[0]);
      ok(found, c[0] + '장 영상에서 ' + c[1] + 'km/h 공을 찾는다');
      if (!found) return;
      var n = numbers(found, 1.8);
      near(n.kmh, c[1], c[1] * 0.03, '구속'); near(n.deg, c[2], 1.5, '놓는 각');
      ok(n.low <= c[1] && n.high >= c[1], '범위 안에 진짜 값 ' + n.low.toFixed(0) + '~' + n.high.toFixed(0));
      ok(Math.abs(found.meet.t) <= 1.5 / c[0] + 0.01, '놓는 순간 ' + found.meet.t.toFixed(3) + '초');
    });
  });

  test('왼쪽으로 던져도(좌우가 바뀐 영상) 같은 구속 · 각 — 던진 손 · 방향은 공 길로 고른다', async function () {
    var found = find({ kmh: 130, deg: -3 }, 120, false, 0, true);
    ok(found, '왼쪽으로 간 공을 찾는다');
    if (!found) return;
    var n = numbers(found, 1.8);
    near(n.kmh, 130, 4, '구속'); near(n.deg, -3, 1.5, '놓는 각');
    ok(Math.abs(found.meet.p.x - flipX(HAND).x) < 40, '던진 손목 쪽에서 나왔다');
  });

  test('손에 들어 흔들린 영상도 같은 값', async function () {
    var found = find({ kmh: 130, deg: -3 }, 120, true);
    ok(found, '흔들려도 찾는다');
    if (found) near(numbers(found, 1.8).kmh, 130, 5, '구속');
  });

  test('공이 없거나 · 릴리스가 동떨어지면 숫자를 만들지 않는다 · 키를 모르면 구속만 비운다', async function () {
    eq(find(null, 120), null, '공 없는 영상(팔만 휘두름)');
    eq(find({ kmh: 130, deg: -3 }, 120, false, 0.4), null, '뼈대 릴리스와 0.4초 어긋난 공');
    var found = find({ kmh: 130, deg: -3 }, 120);
    eq(numbers(found, null).kmh, null, '키 없음');
    near(numbers(found, 1.44).kmh / numbers(found, 1.8).kmh, 0.8, 0.01, '구속은 키에 비례(중력 되돌림 몫만 조금 다르다)');
  });

  test('앞 · 뒤에서 찍은 영상은 투수 장면을 만들지 않는다', async function () {
    var lm = []; for (var i = 0; i < 33; i++) lm.push({ x: 0.5, y: 0.5, visibility: 1 });
    lm[27] = { x: 0.6, y: 0.9, visibility: 1 }; lm[28] = { x: 0.4, y: 0.9, visibility: 1 };
    var frames = [{ image: lm }];
    ok(A.pitcherScene({ frames: frames, at: [0], main: 0, hand: 'R', size: SIZE }), '옆 영상');
    eq(A.pitcherScene({ frames: frames, at: [0], main: 0, hand: 'R', size: SIZE, depth: true }), null, '앞 · 뒤 영상');
  });
})();
