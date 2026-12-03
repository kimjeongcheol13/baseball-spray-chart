// 동작 분석 — 자동 선수 고르기 (js/motion/autopick.js): 한 화면의 여러 사람 중 모드에 맞는 사람 · 그 둘레 네모
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var A, ASPECT = 16 / 9;
  // 관절 33개를 만든다(화면 비율 좌표). cx = 가운데 x, top = 머리 y, h = 키(화면 높이 비율)
  //  · 선 사람: 골반 → 발 = 몸통의 1.7배 · 쪼그린 사람(crouch): 0.9배
  function person(cx, top, h, opt) {
    opt = opt || {};
    var y = opt.crouch ? [0, 0.25, 0.65, 0.75, 1] : [0, 0.18, 0.48, 0.74, 1];   // 코 · 어깨 · 골반 · 무릎 · 발목
    var half = 0.08 * h / ASPECT, lm = [], i;
    for (i = 0; i < 33; i++) lm.push({ x: cx, y: top + y[1] * h, z: 0, visibility: 1 });
    lm[0] = { x: cx, y: top, z: 0, visibility: 1 };
    [[11, 12, 1], [23, 24, 2], [25, 26, 3], [27, 28, 4]].forEach(function (p) {
      lm[p[0]] = { x: cx - half, y: top + y[p[2]] * h, z: 0, visibility: 1 };
      lm[p[1]] = { x: cx + half, y: top + y[p[2]] * h, z: 0, visibility: 1 };
    });
    if (opt.hideLegs) [25, 26, 27, 28].forEach(function (i) { lm[i].visibility = 0.1; });
    return lm;
  }
  // 가운데 외야 카메라 중계 화면: 앞에 크게 투수(등) · 멀리 작게 포수(쪼그림) · 그 옆 타자 · 바로 뒤 심판
  function broadcast() {
    return [
      person(0.5, 0.45, 0.5),                       // 0 투수
      person(0.5, 0.2, 0.08, { crouch: true }),     // 1 포수
      person(0.5 - 0.04, 0.1, 0.15),                // 2 타자 — 포수 옆
      person(0.5 + 0.005, 0.09, 0.14),              // 3 심판 — 포수 바로 뒤
    ];
  }

  test('(준비) 자동 선수 고르기 모듈을 불러온다', async function () {
    A = await import('/js/motion/autopick.js?v=1');
    ok(A.pickPlayer && A.autoRegion && A.bodyOf && A.regionAround, '모듈 로드');
  });

  test('몸: 선 사람과 쪼그린 사람을 가르고, 어깨 · 골반이 안 보이면 사람으로 치지 않는다', async function () {
    eq([A.bodyOf(person(0.5, 0.1, 0.5), ASPECT).crouched, A.bodyOf(person(0.5, 0.1, 0.5, { crouch: true }), ASPECT).crouched], [false, true], '선 · 쪼그림');
    var hidden = person(0.5, 0.1, 0.5);
    hidden[23].visibility = 0.1;
    eq(A.bodyOf(hidden, ASPECT), null, '골반이 안 보임');
    eq(A.bodyOf(person(0.5, 0.1, 0.5, { crouch: true, hideLegs: true }), ASPECT).crouched, false, '다리가 안 보이면 쪼그렸다고 하지 않는다(잘린 사람)');
  });

  test('한 사람뿐이면 고르지 않는다 — 같은 사람이 조각마다 두 번 찾혀도 한 사람', async function () {
    var one = person(0.5, 0.1, 0.6), cut = person(0.5, 0.1, 0.4);   // 아래가 잘려 짧게 잡힌 같은 사람
    eq([A.pickPlayer([one], 'pitch', ASPECT), A.pickPlayer([one, cut], 'bat', ASPECT), A.autoRegion([one, cut], 'pitch', ASPECT)], [-1, -1, null], '안 고름');
    eq(A.pickPlayer([], 'bat', ASPECT), -1, '아무도 없음');
  });

  test('포수가 안 보이면 두 모드 모두 가장 크게 찍힌 선 사람(연습 영상의 선수 + 뒤쪽 코치)', async function () {
    var people = [person(0.8, 0.05, 0.15), person(0.4, 0.2, 0.6)];
    eq([A.pickPlayer(people, 'bat', ASPECT), A.pickPlayer(people, 'pitch', ASPECT)], [1, 1], '큰 사람');
  });

  test('중계 화면: 타자 = 포수 옆에 선 사람, 투수 = 포수 무리 밖의 사람(심판은 고르지 않는다)', async function () {
    var people = broadcast();
    eq([A.pickPlayer(people, 'bat', ASPECT), A.pickPlayer(people, 'pitch', ASPECT)], [2, 0], '타자 · 투수');
    eq(A.pickPlayer(people.slice(0, 2).concat([people[3]]), 'bat', ASPECT), -1, '포수 옆에 선 사람이 없으면 타자를 고르지 않는다');
    eq(A.pickPlayer(people.slice(1), 'pitch', ASPECT), -1, '포수 무리 밖에 아무도 없으면 투수를 고르지 않는다');
  });

  test('네모: 고른 사람을 넉넉히 감싸고(키의 1.4배) 화면 안에 있다', async function () {
    var lm = person(0.5, 0.2, 0.5), r = A.regionAround(lm, ASPECT);
    ok(r.x <= 0.5 && r.x + r.w >= 0.5 && r.y <= 0.2 && r.y + r.h >= 0.7, '사람이 다 들어간다 ' + JSON.stringify(r));
    ok(Math.abs(r.h - 0.7) < 1e-9, '높이 = 키 × 1.4 — 실제 ' + r.h);
    var edge = A.regionAround(person(0.97, 0.45, 0.5), ASPECT);
    ok(edge.x >= 0 && edge.y >= 0 && edge.x + edge.w <= 1 + 1e-9 && edge.y + edge.h <= 1 + 1e-9, '화면 끝 사람도 네모는 화면 안 ' + JSON.stringify(edge));
    var found = A.autoRegion(broadcast(), 'bat', ASPECT);
    eq(found.index, 2, '자동: 타자 번호');
  });
})();
