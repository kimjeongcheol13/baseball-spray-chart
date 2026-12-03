// 동작 분석 — 자동 선수 고르기 (js/motion/autopick.js): 한 화면의 여러 사람 중 가장 크게 찍힌 사람 · 그 둘레 네모
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var A, ASPECT = 16 / 9;
  // 관절 33개를 만든다(화면 비율 좌표). cx = 가운데 x, top = 머리 y, h = 키(화면 높이 비율)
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
    return lm;
  }
  var pick = function (people) { return A.pickPlayer(people, ASPECT); };

  test('(준비) 자동 선수 고르기 모듈을 불러온다', async function () {
    A = await import('/js/motion/autopick.js?v=1');
    ok(A.pickPlayer && A.autoRegion && A.bodyOf && A.regionAround && A.wholeIn, '모듈 로드');
  });

  test('몸: 어깨 · 골반이 안 보이면 사람으로 치지 않는다', async function () {
    var b = A.bodyOf(person(0.5, 0.1, 0.5), ASPECT);
    ok(Math.abs(b.height - 0.5) < 1e-9 && Math.abs(b.x - 0.5 * ASPECT) < 1e-9, '키 · 가운데(화면 높이 단위) ' + JSON.stringify(b));
    var hidden = person(0.5, 0.1, 0.5);
    hidden[23].visibility = 0.1;
    eq(A.bodyOf(hidden, ASPECT), null, '골반이 안 보임');
  });

  test('한 사람뿐이면 고르지 않는다 — 같은 사람이 조각마다 두 번 찾혀도(가운데 · 머리 · 발이 같음) 한 사람', async function () {
    var one = person(0.5, 0.1, 0.6);
    eq([pick([one]), pick([one, person(0.5, 0.1, 0.6)]), pick([]), A.autoRegion([one, one], ASPECT)], [-1, -1, -1, null], '안 고름');
  });

  test('여러 사람이면 가장 크게 찍힌 사람(연습 영상의 선수 + 뒤쪽 코치 · 중계 화면의 투수 + 뒤쪽 야수)', async function () {
    eq(pick([person(0.8, 0.05, 0.15), person(0.4, 0.2, 0.6)]), 1, '큰 사람');
    eq(pick([person(0.4, 0.2, 0.6), person(0.5, 0.2, 0.08, { crouch: true }), person(0.46, 0.1, 0.15)]), 0, '쪼그린 사람이 있어도 크기로만');
  });

  test('앞뒤로 겹쳐 선 두 사람(가운데 · 발이 같아도 머리 높이가 다름)은 한 사람으로 합치지 않는다', async function () {
    var front = person(0.5, 0.2, 0.08, { crouch: true }), behind = person(0.505, 0.14, 0.14);   // 포수와 바로 뒤 심판(발 높이 같음)
    eq(pick([front, behind]), 1, '둘로 보고 큰 쪽');
  });

  test('조각에 걸친 사람은 뺀다(조각 기준 좌표가 가장자리에 닿음)', async function () {
    ok(A.wholeIn(person(0.5, 0.1, 0.6)), '다 들어옴');
    ok(!A.wholeIn(person(0.5, 0.5, 0.6)) && !A.wholeIn(person(0.01, 0.1, 0.5)), '아래 · 왼쪽 끝에 걸침');
  });

  test('네모: 고른 사람을 넉넉히 감싸고(키의 1.4배) 화면 안에 있다', async function () {
    var r = A.regionAround(person(0.5, 0.2, 0.5), ASPECT);
    ok(r.x <= 0.5 && r.x + r.w >= 0.5 && r.y <= 0.2 && r.y + r.h >= 0.7, '사람이 다 들어간다 ' + JSON.stringify(r));
    ok(Math.abs(r.h - 0.7) < 1e-9, '높이 = 키 × 1.4 — 실제 ' + r.h);
    var edge = A.regionAround(person(0.97, 0.45, 0.5), ASPECT);
    ok(edge.x >= 0 && edge.y >= 0 && edge.x + edge.w <= 1 + 1e-9 && edge.y + edge.h <= 1 + 1e-9, '화면 끝 사람도 네모는 화면 안 ' + JSON.stringify(edge));
    eq(A.autoRegion([person(0.8, 0.05, 0.15), person(0.4, 0.2, 0.6)], ASPECT).index, 1, '자동: 큰 사람 번호');
  });
})();
