// 무브먼트 공 자동 찾기(js/motion/automove.js): 투수 뒤에서 그려 낸 영상(공이 멀어지며 작아진다)에서 던진 공을 홈까지 찾는다
(function () {
  var T = window.__T, ok = T.ok, test = T.test;
  var A, B;
  var SIZE = { width: 960, height: 540 }, TALL = 400, F = 900, CAM_H = 1.5, FPS = 30;
  var HAND = { x: 0.3, y: 1.8, z: 3 }, GLOVE = { x: -0.4, y: 1.3, z: 3.2 };   // 카메라 3m 앞에서 놓는다(m)
  var screen = function (p) { return { x: SIZE.width / 2 + F * p.x / p.z, y: SIZE.height / 2 - F * (p.y - CAM_H) / p.z }; };

  // 놓은 뒤 t초 공(m): 앞(z)으로 130km/h, 조금 아래로 · 중력
  function ballAt(t) {
    if (t < 0 || t > 0.5) return null;
    return { x: HAND.x - 0.4 * t, y: HAND.y - 1 * t - 4.9 * t * t, z: HAND.z + 36 * t };
  }

  // 한 장: 얼룩 배경 + 투수 몸(움직임) + 공(멀수록 작다)
  // withBall: true = 흰 공 · 'dark' = 공 길 그대로 가는 어둡고 큰 덩어리(미트 · 팔처럼 공 아닌 것) · 'tail' = 공 + 잡힌 뒤 뛰는 얼룩
  function paint(t, withBall) {
    var c = document.createElement('canvas'); c.width = SIZE.width; c.height = SIZE.height;
    var g = c.getContext('2d');
    g.fillStyle = '#3d5a3a'; g.fillRect(0, 0, SIZE.width, SIZE.height);
    for (var i = 0; i < 260; i++) { g.fillStyle = 'rgb(' + (50 + i * 37 % 60) + ',' + (70 + i * 53 % 50) + ',55)'; g.fillRect(i * 97 % 1000 - 30, i * 61 % 560 - 10, 22, 14); }
    g.fillStyle = '#2a3a8a'; g.fillRect(600 + 200 * t, 300, 160, 240);   // 투수 등(공 길 옆)
    var hidden3 = withBall === 'gap3' && t > (7 + 0.2) / FPS && t < (10 + 0.2) / FPS;   // 'gap3' = 투수 다리에 석 장 잇달아 가림
    var skipped = (withBall === 'gap' && Math.abs(t - (9 + 0.4) / FPS) < 1e-6) || hidden3;   // 'gap' = 흰 공인데 한가운데 한 장만 안 그림
    var b = withBall && !skipped && ballAt(t);   // 'big' · 'tail' 도 0.5초까지는 흰 공
    var dark = withBall === 'dark', r = b && (dark ? 9 : Math.max(1.2, F * 0.0365 / b.z));
    if (b) { var p = screen(b); g.fillStyle = dark ? '#151515' : '#f6f6f0'; g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill(); }
    if (withBall === 'big' && t > 0.5 && t < 0.62) {   // 잡힌 뒤 공 길 그대로 이어 가는 큰 흰 얼룩(공보다 몇 배 큼)
      var q = screen({ x: HAND.x - 0.4 * t, y: HAND.y - 1 * t - 4.9 * t * t, z: HAND.z + 36 * t });
      g.fillStyle = '#f6f6f0'; g.beginPath(); g.arc(q.x, q.y, 8, 0, 7); g.fill();
    }
    if (withBall === 'tail' && t > 0.5 && t < 0.62) {   // 잡힌 뒤 포수 몸 얼룩: 같은 쪽으로 공 걸음(끝 무렵 5px)의 4배 넘게 뛴다(실제 그려 낸 영상)
      var e = screen(ballAt(0.5)); g.fillStyle = '#f6f6f0'; g.beginPath(); g.arc(e.x - 3 * (t - 0.5) * FPS, e.y + 22 * (t - 0.5) * FPS, 2, 0, 7); g.fill();
    }
    return g.getImageData(0, 0, SIZE.width, SIZE.height);
  }

  // 뼈대 한 장(손목 둘만) — throwScene 이 읽는 모양
  function poseFrames() {
    var image = new Array(33).fill(null), toUnit = function (p) { var s = screen(p); return { x: s.x / SIZE.width, y: s.y / SIZE.height }; };
    image[15] = toUnit(GLOVE); image[16] = toUnit(HAND);
    return [{ image: image }];
  }

  function find(withBall) {
    var scene = A.throwScene({ frames: poseFrames(), at: [0], main: 0, size: SIZE });
    var watch = B.ballWatch(SIZE, 1 / FPS, Object.assign({}, scene, { staturePx: TALL, tMain: 0 }), A.findThrow);
    for (var k = -4; k <= 0.7 * FPS; k++) watch.add((k + 0.4) / FPS, paint((k + 0.4) / FPS, withBall));
    return watch.find();
  }

  test('(준비) 무브먼트 공 찾기 모듈을 불러온다', async function () {
    A = await import('/js/motion/automove.js?v=13');
    B = await import('/js/motion/autoball.js?v=17');
    ok(A.findThrow && A.throwMarks && A.throwScene, '모듈 로드');
  });

  test('투수 뒤 30fps: 손에서 나와 작아지며 멀어지는 공을 홈 가까이까지 잇는다', async function () {
    var found = find(true);
    ok(found, '던진 공을 찾는다');
    if (!found) return;
    ok(found.balls.length >= 10, '공 ' + found.balls.length + '개(0.5초 · 30fps 면 15장 가까이)');
    var last = found.balls[found.balls.length - 1].t;
    ok(last >= 0.4, '마지막 공 ' + last.toFixed(2) + '초(홈 0.5초 가까이)');
    ok(Math.abs(found.meet.t) <= 1 / FPS + 0.01, '놓는 순간 ' + found.meet.t.toFixed(3) + '초');
  });

  test('찾은 공 → 찍는 칸(놓는 순간 · 사이 공 · 마지막 공): 시각 차례 · 화면 비율 · 공 찾음 표시', async function () {
    var found = find(true);
    if (!found) { ok(false, '공을 못 찾아 칸을 못 만든다'); return; }
    var m = A.throwMarks(found, { size: SIZE, slow: 2 });
    ok(m.mid.length >= 3, '사이 공 ' + m.mid.length + '개(계산에 셋 이상)');
    ok(m.mid.every(function (b) { return b.t > m.start.t && b.t < m.end.t; }), '사이 공은 두 순간 사이');
    ok([m.start, m.end].concat(m.mid).every(function (b) { return b.snapped && b.x > 0 && b.x < 1 && b.y > 0 && b.y < 1; }), '모두 찾은 공 · 화면 안');
    ok(Math.abs(m.end.t - 2 * found.balls[found.balls.length - 1].t) < 1e-9, '슬로모션 배수만큼 영상 시각');
    ok(m.ref && m.ref.image && m.ref.image.width > 0 && Math.abs(m.ref.t - 2 * found.ref.t) < 1e-9, '흔들림 기준 프레임(그림 · 영상 시각)을 함께 넘긴다');
  });

  test('찾은 공의 크기(rw)로 카메라 ~ 마지막 공 거리를 잰다 — 줄자 · 걸음 수 · 홈플레이트 없이', async function () {
    var found = find(true);
    if (!found) { ok(false, '공을 못 찾아 크기를 못 잰다'); return; }
    var X = await import('/js/motion/experiments.js?v=10');
    var m = A.throwMarks(found, { size: SIZE, slow: 1 }), sized = m.mid.concat([m.end]).filter(function (b) { return b.rw > 0; });
    ok(sized.length >= 5, '크기를 잰 공 ' + sized.length + '개');
    var zEnd = HAND.z + 36 * m.end.t, flightM = 36 * (m.end.t - m.start.t);
    var cam = X.cameraFromBalls({ balls: sized, start: m.start, end: m.end, flightM: flightM, view: 'center' });
    ok(cam && cam.low <= zEnd && cam.high >= zEnd && Math.abs(cam.m - zEnd) < 2,
      '정답 ' + zEnd.toFixed(1) + 'm → ' + (cam ? cam.m + ' (' + cam.low + '~' + cam.high + ')' : '못 잼'));
  });

  test('공 길처럼 가도 둥근 흰 공이 아닌 큰 덩어리(미트 · 팔)는 공으로 잡지 않는다', async function () {
    ok(!find('dark'), '어둡고 큰 덩어리 길을 공으로 고르지 않는다');
  });

  test('미트에 잡힌 뒤 크게 뛰는 얼룩은 공 길 끝에 붙이지 않는다', async function () {
    var found = find('tail');
    ok(found, '던진 공은 찾는다');
    if (!found) return;
    var last = found.balls[found.balls.length - 1].t;
    ok(last <= 0.5 + 1 / FPS, '마지막 공 ' + last.toFixed(3) + '초(공은 0.5초에 잡힘 — 한 장 뒤 얼룩은 공 반 걸음 곁이라 괜찮다)');
    ok(last >= 0.4, '마지막 공 ' + last.toFixed(3) + '초(너무 일찍 자르지 않는다)');
  });

  test('홈 뒤 공 길 그대로 이어지는 큰 얼룩(갑자기 커진 공)은 붙이지 않는다', async function () {
    var found = find('big');
    ok(found, '던진 공은 찾는다');
    if (!found) return;
    var last = found.balls[found.balls.length - 1].t;
    ok(last <= 0.5 + 1e-6 && last >= 0.4, '마지막 공 ' + last.toFixed(3) + '초(공은 0.5초에 잡힘)');
    ok(found.tailCut === true, '끝에서 얼룩을 뗐다고 알린다(tailCut — 화면이 끝 공을 더 따진다)');
  });

  test('손에 붙어 밀린 첫 공(첫 걸음이 다음 걸음의 반도 안 됨)은 떼고, 제대로 된 첫 공은 둔다', async function () {
    // 실제 4K 시험 영상에서 찾은 앞 공들(1080 기준 px): 첫 공이 손에 붙어 둘째 공 4.5px 앞에 잡혔다
    var at = function (t, x, y) { return { t: t, x: x, y: y }; };
    var rest = [at(1.5, 735.5, 256), at(1.533, 731, 280), at(1.567, 727.5, 299.5),
      at(1.6, 724.5, 316.5), at(1.633, 721, 331), at(1.667, 718.5, 344.5)];
    var stuck = A.dropOffFirst([at(1.467, 741.5, 251.5)].concat(rest));
    ok(stuck.length === rest.length && stuck[0].t === 1.5, '밀린 첫 공을 뗀다(남은 첫 공 ' + stuck[0].t + '초)');
    var fine = A.dropOffFirst([at(1.467, 740, 228)].concat(rest));
    ok(fine.length === rest.length + 1, '1080 영상처럼 제대로 잡힌 첫 공은 둔다');
    ok(A.dropOffFirst([at(1.467, 741.5, 251.5)].concat(rest), 1.3).length === rest.length + 1, '떼면 릴리스 창 밖이 되는 첫 공은 둔다');
  });

  test('갑자기 커진 공: 멀어지는 공은 몇 장 앞과도 견주고, 다가오는 공은 바로 앞 장과만 견준다', async function () {
    var at = function (t, r) { return { t: t, x: 0, y: 0, r: r }; };
    ok(A.grewTooBig([at(0, 9), at(0.033, 7), at(0.067, 0), at(0.1, 0), at(0.133, 16)]), '멀어지던 공이 세 장 뒤 7 → 16px');
    ok(!A.grewTooBig([at(0, 3), at(0.033, 4), at(0.067, 0), at(0.1, 0), at(0.133, 9)]), '다가오던 공이 세 장 뒤 4 → 9px 는 공');
    ok(A.grewTooBig([at(0, 3), at(0.033, 4), at(0.067, 9)]), '다가오던 공도 바로 다음 장에 4 → 9px 는 공이 아니다');
  });

  test('갑자기 빨라진 공: 멀어지는 공이 한 장에 앞 걸음의 1.6배 넘게 가면 공이 아니다(다가오는 공은 따지지 않는다)', async function () {
    // 실제 시험 영상 커브(1080 px): 다리에 가린 뒤 다른 물체로 옮겨 간 곳
    var at = function (t, x, y, r) { return { t: t, x: x, y: y, r: r }; };
    var away = [at(1.667, 705, 241, 9.6), at(1.7, 704, 255, 8.6), at(1.733, 702, 269, 8.2), at(1.767, 701, 285, 7.7),
      at(1.8, 700, 298, 6.9), at(1.833, 700, 320, 6.9), at(1.867, 694, 334, 0)];
    ok(!A.spedUp(away), '1.867초까지는 공 길(걸음 13~22px)');
    ok(A.spedUp(away.concat([at(1.9, 687, 366, 0)])), '1.9초 32px 는 공이 아니다');
    var near = away.map(function (b, k) { return at(b.t, b.x, b.y, b.r && 4 + k); });
    ok(!A.spedUp(near.concat([at(1.9, 687, 366, 0)])), '다가오는 공(포수 뒤)은 화면에서 빨라지니 따지지 않는다');
  });

  test('날아가는 중 한 장을 놓쳐도 공 길을 거기서 자르지 않는다', async function () {
    var found = find('gap');
    ok(found, '던진 공을 찾는다');
    if (found) ok(found.balls[found.balls.length - 1].t >= 0.4, '마지막 공 ' + found.balls[found.balls.length - 1].t.toFixed(3) + '초(홈 0.5초 가까이)');
  });

  test('날아가는 중 석 장 잇달아 가려도(느린 커브 · 투수 다리) 홈 가까이까지 잇는다', async function () {
    var found = find('gap3');
    ok(found, '던진 공을 찾는다');
    if (found) ok(found.balls[found.balls.length - 1].t >= 0.4, '마지막 공 ' + found.balls[found.balls.length - 1].t.toFixed(3) + '초(홈 0.5초 가까이)');
  });

  test('공 없이 몸만 움직이면 아무것도 찾지 않는다', async function () {
    ok(!find(false), '빈 영상에서 공을 지어내지 않는다');
  });
})();
