// 동작 분석 — 자동 선수 고르기 (js/motion/autopick.js): 한 화면의 여러 사람 중 가장 크게 찍힌 사람(타격) · 크게 움직인 사람(투구) · 그 둘레 네모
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
    if (opt.hands) {   // 두 손목 자리를 직접: [벌린 폭(어깨 반폭 배수), 높이(어깨 0 → 골반 1)]
      var hy = top + (y[1] + opt.hands[1] * (y[2] - y[1])) * h;
      lm[15] = { x: cx - opt.hands[0] * half, y: hy, z: 0, visibility: 1 };
      lm[16] = { x: cx + opt.hands[0] * half, y: hy, z: 0, visibility: 1 };
    }
    if (opt.handsDown) {   // 손을 몸 옆에 내림(심판 · 코치) — 안 주면 두 손이 어깨 높이에 모임(방망이를 쥔 타자)
      lm[15] = { x: cx - 2 * half, y: top + y[2] * h, z: 0, visibility: 1 };
      lm[16] = { x: cx + 2 * half, y: top + y[2] * h, z: 0, visibility: 1 };
    }
    return lm;
  }
  var pick = function (people) { return A.pickPlayer(people, ASPECT); };

  test('(준비) 자동 선수 고르기 모듈을 불러온다', async function () {
    A = await import('/js/motion/autopick.js?v=22');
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

  test('포수 뒤에서 찍은 영상: 다리가 화면 밖으로 잘린 카메라 앞 심판 · 포수 대신 화면 안의 타자 · 다 잘렸거나 작으면 예전처럼 큰 사람', async function () {
    var umpire = person(0.11, 0.35, 0.83), catcher = person(0.4, 0.62, 0.45, { crouch: true }), batter = person(0.36, 0.33, 0.3), pitcher = person(0.68, 0.28, 0.11);
    eq(pick([umpire, catcher, batter, pitcher]), 2, '타자');
    eq(pick([umpire, catcher, pitcher]), 0, '타자가 가려 안 보이면 먼 투수(작음) 대신 예전처럼 가장 큰 사람');
    eq(pick([umpire, catcher]), 0, '둘 다 잘림');
  });

  // 백네트 뒤 영상: 타자가 심판에 가렸을 때 먼 투수(세트 자세 — 가슴 아래에 손을 모음)는 다리가 화면 안이어도 고르지 않는다(autopick.js behind)
  test('포수 뒤 영상: 아무도 안 쥐었으면 남의 머리보다 발이 위인 먼 투수는 안 고른다 — 쥔 타자는 앞사람 뒤(중견수 쪽 중계)여도 고른다', async function () {
    var umpire = person(0.42, 0.4, 0.75, { handsDown: true }), pitcher = person(0.66, 0.06, 0.24, { hands: [0.3, 0.6] });
    eq(pick([umpire, pitcher]), 0, '타자가 가렸으면 투수 대신 심판(안 쥠 안내 · 뒤에서 타자 다시 찾기로 이어진다)');
    var hidden = person(0.34, 0.42, 0.2, { hands: [4, 0] });
    eq(pick([umpire, pitcher, hidden]), 2, '반쯤 가려 투수보다 작게 잡힌 타자');
    var front = person(0.5, 0.3, 0.5, { handsDown: true }), batter = person(0.45, 0.05, 0.22);
    eq(pick([front, batter]), 1, '중견수 쪽: 앞의 투수보다 뒤(위)에 선 쥔 타자');
    eq(pick([person(0.4, 0.2, 0.6, { handsDown: true }), person(0.42, 0.85, 0.04)]), 0, '화면 아래 작게 잘못 잡힌 뼈대 때문에 빼지 않는다');
    var reach = function (people, first) { var r = A.batterRegion(people, ASPECT, first); return r && r.index; };
    var setHigh = person(0.66, 0.06, 0.24, { hands: [0.3, 0.2] }), standing = person(0.2, 0.3, 0.5);
    eq(reach([setHigh], umpire), null, '다시 찾기: 다리 잘린 심판 뒤 먼 투수는 손을 가슴에 모아도 아니다');
    eq(reach([setHigh, standing], umpire), 1, '다시 찾기: 그 옆에 선 쥔 타자');
    eq(reach([person(0.25, 0.05, 0.22), front], front), 0, '다시 찾기: 앞사람(중견수 쪽 투수)의 발이 화면 맨 아래가 아니면 그 뒤에 선 쥔 타자도 고른다');
  });

  test('옆쪽에서 찍은 영상: 다리가 다 보이는 큰 심판 · 코치(손 내림)보다 방망이를 쥔 타자 · 아무도 안 쥐었으면 예전처럼 큰 사람', async function () {
    var umpire = person(0.7, 0.25, 0.6, { handsDown: true }), batter = person(0.4, 0.3, 0.35), coach = person(0.2, 0.3, 0.4, { handsDown: true });
    eq(pick([umpire, batter]), 1, '타자');
    eq(pick([umpire, coach, batter]), 2, '코치도 있을 때');
    eq(pick([umpire, coach]), 0, '아무도 안 쥠 → 큰 사람');
    var clasped = person(0.7, 0.25, 0.6, { hands: [0.3, 0.8] }), wide = person(0.7, 0.25, 0.6, { hands: [4, 0] });
    eq(pick([clasped, batter]), 1, '허리 앞에 손 모은 심판(가깝지만 낮음)은 쥔 것 아님');
    eq(pick([wide, batter]), 1, '가슴 높이로 크게 벌린 손(높지만 멂)도 쥔 것 아님');
  });

  // 처음 볼 때 심판만 잡히면(타자가 작은 조각엔 안 들어감) 중간 조각으로 다시 본다(findbatter.js)
  test('다시 보기: 주인공(고른 사람 · 한 사람뿐이면 그 사람)이 방망이를 안 쥐었을 때만 · 아무도 없거나 쥐었으면 안 본다', async function () {
    var umpire = person(0.7, 0.25, 0.6, { handsDown: true }), batter = person(0.4, 0.3, 0.35);
    eq(A.notBatter([umpire], ASPECT), umpire, '심판 한 명뿐');
    eq(A.notBatter([umpire, person(0.2, 0.3, 0.1)], ASPECT), umpire, '심판 + 먼 투수');
    eq(A.notBatter([batter], ASPECT), null, '타자 한 명');
    eq(A.notBatter([umpire, batter], ASPECT), null, '고른 사람이 타자');
    eq(A.notBatter([], ASPECT), null, '아무도 없음');
  });

  test('다시 본 사람들: 처음 주인공과 다른 자리에 선 · 방망이 쥔 사람만 — 같은 사람 · 꿇어앉은 포수 · 손 내린 사람 · 작은 사람은 아니다', async function () {
    var umpire = person(0.7, 0.25, 0.6, { handsDown: true }), batter = person(0.4, 0.3, 0.35);
    var got = A.batterRegion([umpire, batter], ASPECT, umpire);
    eq(got && got.index, 1, '타자');
    ok(got && got.region.x < 0.4 && got.region.x + got.region.w > 0.4, '네모가 타자를 감쌈');
    eq(A.batterRegion([batter], ASPECT, person(0.41, 0.3, 0.35, { handsDown: true })), null, '같은 자리 = 같은 사람 → 처음 네모 그대로');
    var kneel = person(0.4, 0.4, 0.35);   // 무릎 꿇음: 골반이 내려오고 발목이 무릎 높이 → 골반 → 발목이 몸통의 0.3배(실제 포수 0.45)
    kneel[23].y = kneel[24].y = 0.4 + 0.62 * 0.35;
    kneel[27].y = kneel[28].y = kneel[25].y;
    eq(A.batterRegion([kneel], ASPECT, umpire), null, '꿇어앉은 포수(손 모음)');
    eq(A.batterRegion([person(0.4, 0.3, 0.35, { handsDown: true })], ASPECT, umpire), null, '손 내림');
    eq(A.batterRegion([person(0.4, 0.3, 0.15)], ASPECT, umpire), null, '작은 사람(먼 야수)');
    eq(A.batterRegion([person(0.4, 0.3, 0.22)], ASPECT, person(0.7, 0.25, 0.6, { handsDown: true })), null, '두 손 모은 투수(처음 사람 키의 0.37배)');
  });

  test('멀리서 찍은 타격 영상: 방망이를 쥔 작은 타자는 혼자여도 네모 · 안 쥔 사람 · 앉은 포수 · 더 먼 사람은 안 고른다', async function () {
    var batter = person(0.4, 0.4, 0.17), umpire = person(0.6, 0.38, 0.2, { handsDown: true });
    var index = function (people) { var got = A.farBatter(people, ASPECT); return got && got.index; };
    eq(index([batter]), 0, '혼자 — pickPlayer 는 안 고른다');
    ok(A.farBatter([batter], ASPECT).region.h < 0.5, '네모가 화면보다 훨씬 작다');
    eq(index([umpire, person(0.2, 0.4, 0.12), batter]), 2, '큰 심판보다 방망이 쥔 타자 · 쥔 사람 중 큰 쪽');
    eq([index([]), index([umpire])], [null, null], '아무도 없음 · 안 쥔 사람뿐');
    eq(index([person(0.4, 0.4, 0.07)]), null, '너무 작음');
    eq(index([umpire, person(0.4, 0.82, 0.17)]), null, '발이 화면 아래로 잘림');
    eq(index([person(0.6, 0.3, 0.28, { handsDown: true }), person(0.2, 0.4, 0.105)]), null, '가장 큰 사람의 0.4배보다 작은 먼 투수');
    var kneel = person(0.5, 0.4, 0.17);   // 꿇어앉은 포수: 골반이 내려오고 발목이 무릎 높이
    kneel[23].y = kneel[24].y = 0.4 + 0.62 * 0.17;
    kneel[27].y = kneel[28].y = kneel[25].y;
    eq(index([kneel]), null, '꿇어앉은 포수');
  });

  test('타자 찾는 차례: 크게 찍힌 타자는 한 번만 · 멀리 찍혔으면 작은 조각까지 · 그만두면 더 보지 않는다', async function () {
    var F = await import('/js/motion/findbatter.js?v=24'), P = await import('/js/motion/pose.js?v=61');
    var again = null;   // 다시 볼 때 쓴 조각들
    var run = async function (seen, stopped) {   // seen = 작은 · 다시 보기(중간 + 큰) · 아주 작은 조각에서 잡히는 사람들 → [고른 사람의 자리, 본 횟수]
      var looks = 0;
      var which = function (t) { return t === P.SMALL_TILES ? 0 : t === P.TINY_TILES ? 2 : (again = t, 1); };
      var got = await F.findBatter(async function (t) { looks++; return seen[which(t)] || []; }, ASPECT, function () { return Boolean(stopped); });
      return [got && got.index, looks];
    };
    var big = person(0.4, 0.3, 0.45), small = person(0.4, 0.4, 0.17), umpire = person(0.7, 0.3, 0.4, { handsDown: true }), fielder = person(0.2, 0.4, 0.2, { handsDown: true });
    eq(await run([[big, umpire]]), [0, 1], '방망이 쥔 타자가 크게 보이면 한 번만 본다');
    eq(await run([[umpire], [big]]), [0, 2], '심판뿐이면 중간 · 큰 조각에서 타자');
    ok(P.MID_TILES.concat(P.LARGE_TILES).every(function (t) { return again.indexOf(t) >= 0; }), '다시 볼 때 큰 조각(0.8)도 본다 — 화면 높이 0.67 인 포수 뒤 타자(back_55)');
    eq(await run([[umpire], []]), [null, 2], '크게 찍힌 사람이 있으면 멀리서 찍은 영상이 아니다');
    eq(await run([[small]]), [0, 1], '멀리 혼자 선 타자');
    eq(await run([[], [], [small]]), [0, 2], '아무도 없으면 아주 작은 조각으로');
    eq(await run([[fielder], [], [fielder, small]]), [1, 3], '안 쥔 사람뿐이면 아주 작은 조각에서 쥔 사람');
    eq(await run([[], [], [small]], true), [null, 1], '그만두기');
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

  // ── 투구: 구간을 여러 번 보고 크게 움직인 사람 ──
  // 발 · 손을 벌리고 무릎을 든 정도(0 = 선 자세)만 바꾼 사람
  function moving(cx, top, h, stride) {
    var lm = person(cx, top, h), side = stride * 0.3 * h / ASPECT;
    lm[27].x -= side; lm[28].x += side;
    lm[15] = { x: cx - side, y: top + 0.3 * h, z: 0, visibility: 1 };
    lm[16] = { x: cx + side, y: top + 0.3 * h, z: 0, visibility: 1 };
    lm[25].y -= stride * 0.2 * h;
    return lm;
  }
  var STRIDES = [0, 0.2, 1, 1.5, 0.4];   // 선 자세 → 다리 들기 → 내딛기 → 마무리
  var centerOf = function (got) { return got && Math.round((got.region.x + got.region.w / 2) * 100) / 100; };
  var mover = function (looks) { return centerOf(A.pickMover(looks, ASPECT)); };

  test('보는 시각: 0초부터 센 눈금이라 겹치는 구간은 같은 시각을 보고, 길이가 달라도 5~12번 본다', async function () {
    eq(A.lookTimes({ start: 0.75, end: 3.25 }), [1, 1.5, 2, 2.5, 3], '다시 읽는 2.5초 칸');
    var whole = A.lookTimes({ start: 0, end: 3.6 });
    ok(A.lookTimes({ start: 0.75, end: 3.25 }).every(function (t) { return whole.indexOf(t) >= 0; }), '처음 구간에서 이미 본 시각들');
    [[0, 0.8], [2.1, 3.1], [0.3, 4], [1, 7.5], [0, 12]].forEach(function (r) {
      var n = A.lookTimes({ start: r[0], end: r[1] }).length;
      ok(n >= 5 && n <= 12, r.join('~') + '초 → ' + n + '번');
    });
  });

  test('투구: 선 코치 · 타자가 더 크게 찍혀도 크게 움직인 사람', async function () {
    eq(mover(STRIDES.map(function (k) { return [moving(0.8, 0.2, 0.55, 0), moving(0.4, 0.3, 0.45, k)]; })), 0.4, '코치 0.55 · 투수 0.45');
    eq(mover(STRIDES.map(function (k, i) { return i === 1 ? [moving(0.7, 0.4, 0.3, 0.1)] : [moving(0.7, 0.4, 0.3, 0.1), moving(0.35, 0.4, 0.38, k)]; })), 0.35, '투수를 한 번 못 찾아도');
  });

  test('투구: 뒤에 겹쳐 선 심판의 머리와 투수의 발이 합쳐 잡힌 큰 뼈대는 고르지 않는다', async function () {
    var looks = STRIDES.map(function (k) { return [moving(0.4, 0.2, 0.55, 1.5 - k), moving(0.4, 0.4, 0.35, k), moving(0.8, 0.2, 0.2, 0)]; });   // 발 높이 0.75 는 같다
    var region = A.pickMover(looks, ASPECT).region;
    ok(Math.abs(region.h - 0.35 * 1.4) < 0.03, '네모 높이 = 투수 키 × 1.4 — 실제 ' + region.h);
    var alone = A.pickMover(looks.map(function (people) { return people.slice(0, 2); }), ASPECT);
    ok(alone && Math.abs(alone.region.h - 0.35 * 1.4) < 0.03, '합쳐 잡힌 것 말고 투수뿐이어도 투수를 고른다');
  });

  test('투구: 작게 찍힌 사람은 많이 움직여도 안 고르고, 화면보다 큰 클로즈업은 뺀다', async function () {
    eq(mover(STRIDES.map(function (k) { return [moving(0.4, 0.3, 0.4, k), moving(0.9, 0.1, 0.1, 2 * k)]; })), 0.4, '뒤쪽 야수');
    var scenes = STRIDES.concat(STRIDES).map(function (k, i) { return i < 4 ? [moving(0.5, -0.1, 1.3, k)] : [moving(0.35, 0.4, 0.38, k), moving(0.7, 0.4, 0.3, 0)]; });
    eq(mover(scenes), 0.35, '앞 장면이 클로즈업');
  });

  // 포수 뒤 경기 영상: 카메라 앞 심판은 등지고 거의 안 움직이고, 먼 투수는 카메라를 보고 던진다(작은 조각에서만 찾힌다)
  function facing(lm, toward) { lm[0].z = toward ? -0.2 : 0.2; return lm; }   // 코가 어깨보다 카메라 쪽(-)이면 카메라를 본다
  var STILL = [0, 0.05, 0.1, 0.05, 0];
  test('투구 · 포수 뒤 영상: 등진 채 거의 안 움직인 카메라 앞 심판 대신 멀리서 카메라를 보는 투수', async function () {
    var looks = STILL.map(function (k) { return [facing(moving(0.3, 0.45, 0.5, k), false), person(0.55, 0.6, 0.35, { crouch: true })]; });
    var closer = STRIDES.map(function (k) { return [facing(moving(0.7, 0.2, 0.15, k), true)]; });
    ok(A.behindPlate(looks, ASPECT), '포수 뒤 영상');
    eq(centerOf(A.farPitcher(looks, closer, ASPECT)), 0.7, '먼 투수');
    var squat = STRIDES.map(function (k) { return [facing(person(0.7, 0.2, 0.15, { crouch: true }), true)]; });
    eq(A.farPitcher(looks, squat, ASPECT), null, '쪼그린 사람(포수)은 아니다');
    eq(A.farPitcher(looks, closer.map(function (people, i) { return i ? [] : people; }), ASPECT), null, '한 번만 보인 사람은 아니다');
    eq(A.farPitcher(looks, closer.map(function (people) { return people.map(function (lm) { return facing(lm, false); }); }), ASPECT), null, '등진 사람은 아니다');
    var tall = STRIDES.map(function (k) { return [facing(moving(0.7, 0.05, 0.3, k), true)]; });
    eq(A.farPitcher(looks, tall, ASPECT), null, '앞사람 키의 절반 넘게 큰 먼 사람은 아니다(망원 중계의 타자 · 심판)');
    var mostly = STRIDES.map(function (k, i) { return [facing(moving(0.7, 0.2, 0.15, k), i < 3)]; });
    eq(centerOf(A.farPitcher(looks, mostly, ASPECT)), 0.7, '카메라를 본 때가 딱 FACING_SHARE(5번 중 3번)여도 투수');
  });

  test('투구 · 포수 뒤 영상이 아니다: 중계 화면의 투수(등지고 크게 움직임) · 카메라를 본 앞사람 · 작게 찍힌 앞사람', async function () {
    var still = function (h, toward) { return STILL.map(function (k) { return [facing(moving(0.3, 0.9 - h, h, k), toward), person(0.55, 0.6, 0.35, { crouch: true })]; }); };
    ok(!A.behindPlate(STRIDES.map(function (k) { return [facing(moving(0.4, 0.3, 0.5, k), false), moving(0.8, 0.2, 0.15, 0)]; }), ASPECT), '중계 화면의 투수');
    ok(!A.behindPlate(still(0.5, true), ASPECT), '카메라를 본 앞사람');
    ok(!A.behindPlate(still(0.2, false), ASPECT), '작게 찍힌 앞사람(멀리 찍은 영상)');
    ok(A.behindPlate(still(0.5, false), ASPECT), '(견주기) 크게 · 등지고 · 가만히면 포수 뒤 영상');
    var half = STILL.map(function (k, i) { return [facing(moving(0.3, 0.4, 0.5, k), i % 2 === 1), person(0.55, 0.6, 0.35, { crouch: true })]; });
    ok(A.behindPlate(half, ASPECT), '옆으로 선 앞 타자(카메라를 본 때가 절반 미만)도 포수 뒤 영상');
  });

  test('투구 찾는 차례(findpitcher.js): 고르면 한 번만 보고 · 포수 뒤 영상이면 작은 조각으로 더 봐서 먼 투수', async function () {
    var F = await import('/js/motion/findpitcher.js?v=18');
    async function run(big, tiny) {
      var asked = [];
      var got = await F.findPitcher(function (tiles) { asked.push(tiles.length > 8 ? 'tiny' : 'big'); return Promise.resolve(asked.length > 1 ? tiny : big); }, ASPECT);
      return [asked.join(' '), centerOf(got)];
    }
    eq(await run(STRIDES.map(function (k) { return [moving(0.8, 0.2, 0.55, 0), moving(0.4, 0.3, 0.45, k)]; })), ['big', 0.4], '크게 움직인 투수');
    eq(await run(STRIDES.map(function () { return [moving(0.4, 0.3, 0.5, 0)]; })), ['big', null], '혼자 크게 서 있음 — 고르지 않고 더 보지도 않는다');
    var front = STILL.map(function (k) { return [facing(moving(0.3, 0.45, 0.5, k), false), person(0.55, 0.6, 0.35, { crouch: true })]; });
    var far = STRIDES.map(function (k) { return [facing(moving(0.7, 0.2, 0.15, k), true)]; });
    eq(await run(front, far), ['big tiny', 0.7], '포수 뒤 영상의 먼 투수');
  });

  test('투구: 한 사람뿐이거나 아무도 안 움직이면 고르지 않는다', async function () {
    eq(mover(STRIDES.map(function (k) { return [moving(0.4, 0.3, 0.5, k), moving(0.4, 0.3, 0.5, k)]; })), null, '한 사람(조각마다 두 번 찾힘)');
    var far = STRIDES.map(function (k, i) { return [moving(i < 3 ? 0.2 : 0.5, 0.3, 0.5, k)]; });   // 네 번째에 몸통 길이보다 멀리 옮겨 가 둘로 끊긴다
    eq(mover(far), null, '혼자 크게 내딛어도 두 사람으로 세지 않는다');
    ok(mover(far.map(function (people) { return people.concat([moving(0.95, 0.1, 0.1, 0)]); })) !== null, '(견주기) 뒤에 한 사람 더 있으면 고른다');
    eq(mover(STRIDES.map(function () { return [moving(0.4, 0.3, 0.5, 0), moving(0.8, 0.3, 0.4, 0)]; })), null, '둘 다 가만히');
    eq([mover([]), mover([[], []])], [null, null], '아무도 없음');
  });

  test('투구: 멀리서 찍은 영상만 작은 조각으로 다시 보고, 너무 작은 사람은 고르지 않는다', async function () {
    var one = [moving(0.4, 0.3, 0.5, 0)], far = [moving(0.9, 0.4, 0.2, 0)];
    eq(A.shotFromFar([one, one, one, [], []], ASPECT), false, '혼자 크게 찍힌 투수(다시 보면 폰에서 오래 걸린다)');
    eq(A.shotFromFar([far, far, far, far, one], ASPECT), true, '작은 사람만 보임');
    eq(A.shotFromFar([], ASPECT), false, '찾기 전에 중단');
    eq(mover(STRIDES.map(function (k) { return [moving(0.4, 0.3, 0.06, k), moving(0.8, 0.3, 0.05, 0)]; })), null, '저 멀리 움직이는 사람');
  });

  // 자동 네모가 선수를 놓치면(포수 뒤 영상에서 심판을 고름) 멈추지 않고 화면 전체로 다시 읽는다(page-analyze readRange)
  function boxRun(o) {
    var log = [], misses = 0;
    var arg = {
      whole: Boolean(o.whole),
      pick: function () { log.push('pick'); return Promise.resolve(o.pick !== false); },
      repick: 'repick' in o ? function () { log.push('repick'); return Promise.resolve(o.repick); } : undefined,
      read: function (picked) { log.push(picked ? 'read-box' : 'read-whole'); return Promise.resolve(o.read === null ? null : { picked: picked }); },
      missed: function (out) { log.push('missed?'); misses++; return Boolean(misses === 1 ? o.missed : o.missedAgain) && out.picked; },
      clear: function () { log.push('clear'); },
      stopped: function () { return Boolean(o.stopped); },
    };
    return A.readAutoBox(arg).then(function (got) { return { log: log, picked: got.picked, whole: got.whole, out: got.out }; });
  }
  test('자동 네모: 네모 가운데 선수를 놓치면 네모를 지우고 화면 전체로 다시 읽고, 그 분석 동안은 고르지 않는다', async function () {
    var g = await boxRun({ missed: true });
    eq([g.log, g.picked, g.whole, g.out.picked], [['pick', 'read-box', 'missed?', 'clear', 'read-whole'], false, true, false], '놓침 → 화면 전체');
    g = await boxRun({ whole: true });
    eq([g.log, g.picked, g.whole], [['clear', 'read-whole'], false, true], '다시 읽기는 고르지 않고 화면 전체(되돌려 놓은 네모도 지움)');
  });
  test('자동 네모(타격): 놓치면 한 번 다시 골라 읽고(back_55 크게 찍힌 타자) · 또 놓치거나 못 고르면 화면 전체', async function () {
    var g = await boxRun({ missed: true, repick: true });
    eq([g.log, g.picked, g.whole], [['pick', 'read-box', 'missed?', 'repick', 'read-box', 'missed?'], true, false], '다시 고른 네모로 찾음');
    g = await boxRun({ missed: true, repick: true, missedAgain: true });
    eq([g.log, g.picked, g.whole], [['pick', 'read-box', 'missed?', 'repick', 'read-box', 'missed?', 'clear', 'read-whole'], false, true], '또 놓침 → 화면 전체');
    g = await boxRun({ missed: true, repick: false });
    eq([g.log, g.whole], [['pick', 'read-box', 'missed?', 'repick', 'clear', 'read-whole'], true], '못 고름 → 화면 전체');
  });
  test('자동 네모: 선수를 찾았거나 · 고르지 않았거나 · 중단 · 못 읽었으면 다시 읽지 않는다', async function () {
    var g = await boxRun({});
    eq([g.log, g.picked, g.whole], [['pick', 'read-box', 'missed?'], true, false], '찾음');
    g = await boxRun({ pick: false });
    eq([g.log, g.picked, g.whole], [['pick', 'read-whole'], false, false], '한 사람뿐이라 안 고름(사용자 네모도 여기 — missed 안 봄)');
    g = await boxRun({ stopped: true, missed: true });
    eq([g.log, g.out, g.whole], [['pick'], null, false], '중단');
    g = await boxRun({ read: null, missed: true });
    eq([g.log, g.out, g.whole], [['pick', 'read-box'], null, false], '못 읽음(중단)');
  });

  test('뒤에 나온 타자: 처음 찾은 시각부터 읽고, 이번에도 타자가 아니면 다음 시각 · 두 번까지만 · 중단하면 멈춘다', async function () {
    function run(o) {
      var log = [];
      return A.laterBatter({
        times: [1, 2, 3, 4],
        find: function (t) { log.push('find' + t); return Promise.resolve(o.hits.indexOf(t) >= 0 ? 'BOX' : null); },
        read: function (region, t) { log.push('read' + t); return Promise.resolve(o.none ? null : { t: t }); },
        fine: function (out) { return (o.good || []).indexOf(out.t) >= 0; },
        again: function (out, t) { log.push('again' + t); return Promise.resolve(o.exact || null); },
        same: function () { return !o.other; },
        stopped: function () { return log.length >= (o.stopAfter || Infinity); },
      }).then(function (out) { return [log.join(' '), out && (out.id || out.t)]; });
    }
    eq(await run({ hits: [2, 3], good: [2] }), ['find1 find2 read2 again2', 2], '처음 찾은 타자');
    eq(await run({ hits: [2, 3], good: [3] }), ['find1 find2 read2 find3 read3 again3', 3], '첫 사람은 타자가 아님');
    eq(await run({ hits: [1], good: [1], exact: { t: 1, id: 'exact' } }), ['find1 read1 again1', 'exact'], '임팩트에 맞춰 다시 읽은 것');
    eq(await run({ hits: [1], good: [1], exact: { t: 1, id: 'exact' }, other: true }), ['find1 read1 again1', 1], '다시 읽은 것이 다른 장면의 순간');
    eq(await run({ hits: [1], good: [1], exact: { t: 9, id: 'exact' } }), ['find1 read1 again1', 1], '다시 읽은 것이 타자가 아님');
    eq(await run({ hits: [1, 2, 3, 4], good: [4] }), ['find1 read1 find2 read2', null], '다시 읽기는 두 번까지');
    eq(await run({ hits: [] }), ['find1 find2 find3 find4', null], '못 찾음');
    eq(await run({ hits: [2], good: [2], stopAfter: 2 }), ['find1 find2', null], '찾다가 중단');
    eq(await run({ hits: [1], none: true }), ['find1 read1 find2 find3 find4', null], '못 읽음');
  });
})();
