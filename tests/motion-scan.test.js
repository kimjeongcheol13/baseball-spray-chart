// 동작 분석 — 긴 영상에서 스윙 · 투구 순간 찾기 (js/motion/scan.js): 움직임 봉우리 찾기 · 사람 확인 · 구간 잡기
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var S;
  var near = function (v, want, tol, m) { ok(typeof v === 'number' && Math.abs(v - want) <= tol, m + ' — 기대 ' + want + ' ± ' + tol + ', 실제 ' + v); };
  // 30초 영상을 0.1초 간격으로: 평소 움직임 0.001, bursts = [[시각, 높이, 몰림]], cuts = 화면이 바뀐 시각
  function samples(bursts, cuts, focus) {
    var out = [], i;
    for (i = 1; i <= 300; i++) {
      var t = i / 10, level = 0.001, f = focus || 0.7;
      bursts.forEach(function (b) { var d = Math.abs(t - b[0]); if (d < 0.3) { level += b[1] * (1 - d / 0.3); if (b[2] !== undefined) f = b[2]; } });
      out.push({ t: t, level: level, focus: f, cut: (cuts || []).some(function (c) { return Math.abs(c - t) < 0.05; }) });
    }
    return out;
  }

  test('(준비) 순간 찾기 모듈을 불러온다', async function () {
    S = await import('/js/motion/scan.js?v=11');
    ok(S.findMoments && S.focusOf && S.verifyMoment && S.probeWindow && S.rangeAround && S.keepApart, '모듈 로드');
  });

  test('몰림: 한 곳만 바뀌면 1 에 가깝고, 화면 전체가 고르게 바뀌면 0.1 쯤 · 같으면 0', async function () {
    var n = 100 * 4, a = new Uint8ClampedArray(n), b = new Uint8ClampedArray(n), c = new Uint8ClampedArray(n), i;
    for (i = 0; i < n; i += 4) { c[i] = c[i + 1] = c[i + 2] = 50; }
    b[0] = b[1] = b[2] = 200;
    near(S.focusOf(a, b), 1, 1e-9, '한 칸만');
    near(S.focusOf(a, c), 0.1, 1e-9, '전체가 고르게');
    eq([S.focusOf(a, a), S.focusOf(null, a)], [0, 0], '같은 화면 · 견줄 수 없음');
  });

  test('봉우리: 평소보다 솟은 곳을 찾고, 가까운 것은 하나로, 시각 순으로', async function () {
    var m = S.findMoments(samples([[5, 0.01], [12, 0.006], [12.8, 0.004], [25, 0.02]]), 30);
    eq(m.map(function (x) { return Math.round(x.peak); }), [5, 12, 25], '세 곳(12.8 은 12 와 2초 안이라 하나로)');
    var a = m[0];
    near(a.start, a.peak - 1.6, 1e-9, '구간 시작 = 봉우리 1.6초 전'); near(a.end, a.peak + 1.0, 1e-9, '구간 끝 = 1초 뒤');
    eq(S.findMoments(samples([]), 30), [], '솟은 곳이 없으면 없음');
  });

  test('슬로 영상: 촬영 속도만큼 늘린 영상에서도 같은 봉우리를 같은 간격 규칙으로 찾는다', async function () {
    // 4배 슬로 = 시각만 4배(움직임은 scanVideo 가 실제 시간당 값으로 맞춰 넘긴다)
    var slowed = samples([[5, 0.01], [12, 0.006], [12.8, 0.004], [25, 0.02]]).map(function (x) { return Object.assign({}, x, { t: x.t * 4 }); });
    var m = S.findMoments(slowed, 120, 4);
    eq(m.map(function (x) { return Math.round(x.peak); }), [20, 48, 100], '세 곳(48 과 51.2 는 실제 2초 안이라 하나로)');
    eq(S.findMoments(slowed, 120).length, 4, '촬영 속도를 모르면 51.2 가 따로 남는다');
  });

  test('후보 자르기: 긴 영상은 더 뽑고, 한곳에 몰린 움직임(넓은 중계 투구 장면)을 크게 솟은 카메라 이동보다 먼저 남긴다', async function () {
    // 4분 영상: 7.5초마다 봉우리 30개 — 셋 중 하나는 작지만 몰린 움직임(투구), 나머지는 크고 퍼진 움직임(카메라 이동 · 리플레이)
    var bursts = [], out = [], i, k;
    for (k = 0; k < 30; k++) bursts.push(k % 3 === 0 ? [5 + k * 7.5, 0.004, 0.85] : [5 + k * 7.5, 0.03, 0.45]);
    for (i = 1; i <= 2400; i++) {
      var t = i / 10, level = 0.001, f = 0.7;
      bursts.forEach(function (b) { var d = Math.abs(t - b[0]); if (d < 0.3) { level += b[1] * (1 - d / 0.3); f = b[2]; } });
      out.push({ t: t, level: level, focus: f, cut: false });
    }
    eq([S.candidateCap(240), S.candidateCap(60), S.candidateCap(240, 4), S.candidateCap(3600)], [24, 16, 16, 60], '4분 = 24개 · 짧으면 16개 · 4배 슬로 4분 = 실제 1분 · 1시간도 60개까지');
    var m = S.findMoments(out, 240), pitches = bursts.filter(function (b) { return b[2] > 0.5; });
    eq(m.length, 24, '영상 길이만큼');
    ok(pitches.every(function (b) { return m.some(function (x) { return Math.abs(x.peak - b[0]) < 0.5; }); }), '몰린 봉우리 10곳이 다 남는다');
  });

  test('간격 거르기: 먼저 넣은 것(빠른 것)을 남기고 실제 2초 안의 것은 뺀다', async function () {
    var found = [{ t: 3.37 }, { t: 3.37 }, { t: 9 }, { t: 4.5 }], t = function (x) { return x.t; };
    eq(S.keepApart(found, 1, t).map(t), [3.37, 9], '같은 시각 · 가까운 시각을 뺀다');
    eq(S.keepApart(found, 4, t).map(t), [3.37], '4배 슬로면 영상 8초 안을 뺀다');
  });

  test('봉우리: 화면이 바뀐 곳은 건너뛰고 구간이 장면 밖으로 나가지 않는다 · 퍼진 움직임(카메라 이동)은 거의 버린다', async function () {
    var m = S.findMoments(samples([[10.5, 0.01]], [10]), 30);
    eq(m.length, 1, '하나');
    ok(m[0].start >= 10, '장면 시작(10초) 앞으로 나가지 않는다: ' + m[0].start);
    eq([m[0].shotFrom > 10, m[0].shotTo], [true, 30], '장면 경계');
    eq(S.findMoments(samples([[15, 0.02, 0.32]]), 30), [], '몰림 0.32 (화면 전체가 움직임) → 버림');
    eq(S.findMoments(samples([[15, 0.02, 0.8]]), 30).length, 1, '같은 크기라도 한 곳에 몰리면 후보');
  });

  test('사람 확인: 몸통이 보이고 손이 빠르면 통과 · 몸이 너무 크거나(클로즈업) 몸통이 안 보이면 탈락 · 가장 빠른 시각', async function () {
    // 몸통 길이 size(화면 높이 대비), 손목이 0.1초마다 dx 씩 움직이는 사람
    var frames = function (size, dx, seenEvery) { var out = [], k, i; for (k = 0; k < 8; k++) { var p = []; for (i = 0; i < 33; i++) p.push({ x: 0.5, y: 0.5, visibility: 1 });
      p[11] = { x: 0.48, y: 0.5 - size, visibility: 1 }; p[12] = { x: 0.52, y: 0.5 - size, visibility: 1 }; p[23] = { x: 0.48, y: 0.5, visibility: 1 }; p[24] = { x: 0.52, y: 0.5, visibility: 1 };
      p[15] = { x: 0.5 + dx * k * (k === 5 ? 1.5 : 1), y: 0.4, visibility: 1 }; p[16] = { x: 0.5, y: 0.4, visibility: 1 };
      out.push({ t: k * 0.1, image: seenEvery && k % seenEvery ? null : p }); } return out; };
    var swing = S.verifyMoment(frames(0.15, 0.08), 1);
    ok(swing.ok && swing.seen === 8 && Math.abs(swing.size - 0.15) < 1e-9, '스윙: ' + JSON.stringify(swing));
    near(swing.at, 0.5, 1e-9, '손이 가장 빨랐던 두 장면(4 → 5) 중 뒤 장면 시각');
    eq(S.verifyMoment(frames(0.15, 0.002), 1).ok, false, '손이 느리면 탈락');
    eq(S.verifyMoment(frames(0.35, 0.2), 1).ok, false, '클로즈업(몸통 0.35)은 탈락');
    eq(S.verifyMoment(frames(0.15, 0.08, 4), 1), { ok: false, speed: 0, seen: 2, size: 0, at: null }, '몸통이 2장면만 보이면 탈락');
    // 슬로모션: 영상 시간으로는 느려도(빠르기 3) 촬영 속도 2배면 실제 빠르기 6 으로 통과
    var dx = 0.08 * 3 / swing.speed, slowed = frames(0.15, dx);
    var asIs = S.verifyMoment(slowed, 1), real = S.verifyMoment(slowed, 1, S.VERIFY_RULES, 2);
    near(asIs.speed, 3, 1e-9, '영상 시간 빠르기');
    eq(asIs.ok, false, '일반으로 재면 탈락');
    eq([real.ok, real.at], [true, asIs.at], '2배 슬로로 재면 통과 · 같은 시각');
    near(real.speed, 6, 1e-9, '실제 빠르기 = 영상 빠르기 × 2');
  });

  test('확인 구간 · 분석 구간: 봉우리 앞을 넓게 보고, 분석 구간은 가장 빠른 순간 앞 1.6초 · 뒤 1초를 장면 안에서', async function () {
    var m = { peak: 15.6, shotFrom: 12.6, shotTo: 15.9 };
    var w = S.probeWindow(m);
    near(w.from, 14.4, 1e-9, '봉우리 1.2초 전부터'); near(w.to, 15.9, 1e-9, '장면 끝까지');
    var r = S.rangeAround(m, 14.3);
    near(r.start, 12.7, 1e-9, '시작'); near(r.end, 15.3, 1e-9, '끝');
    eq(S.rangeAround(m, 13.0).start, 12.6, '장면 앞으로는 나가지 않는다');
    // 2배 슬로: 실제 시간이 같도록 영상 시간으로 2배 넓힌다 · 분석 구간은 maxLen 까지만
    var wide = { peak: 20, shotFrom: 0, shotTo: 40 };
    eq(S.probeWindow(wide, 2), { from: 17.6, to: 20.8 }, '확인 구간 2배');
    eq(S.rangeAround(wide, 20, 2), { start: 16.8, end: 22 }, '분석 구간 2배');
    var capped = S.rangeAround(wide, 20, 8, 13);
    near(capped.end - capped.start, 13, 1e-9, '8배 슬로도 분석 구간은 최대 길이까지');
    near((20 - capped.start) / (capped.end - 20), 1.6, 1e-9, '앞 · 뒤 비율은 그대로');
    var edge = S.rangeAround({ peak: 20, shotFrom: 18, shotTo: 40 }, 20, 8, 12);
    eq(edge.start, 18, '장면 앞에서 잘리면 시작은 장면 시작'); near(edge.end, 20 + 12 / 2.6, 1e-9, '끝은 최대 길이 비율 그대로(더 늘리지 않음)');
  });

  test('확인 순서: 움직임이 몰린 후보부터, 같은 무리 안에서는 크게 솟은 것부터', async function () {
    var m = [{ peak: 1, score: 8, focus: 0.38 }, { peak: 2, score: 2.8, focus: 0.86 }, { peak: 3, score: 5, focus: 0.7 }, { peak: 4, score: 9, focus: 0.4 }];
    eq(S.checkOrder(m).map(function (x) { return x.peak; }), [3, 2, 4, 1], 'checkOrder');
    var f = S.findMoments(samples([[5, 0.01]]), 30)[0];
    ok(f.focus > 0.6 && f.focus <= 0.7 + 1e-9, '후보에 몰림이 붙는다: ' + f.focus);
  });
  test('촬영 속도 칸이 비거나 숫자가 아니면 일반 영상(1) — 0 이면 찾기가 끝없이 돈다', async function () {
    eq([null, '', 'abc', '0', '-2', undefined].map(S.slowOf), [1, 1, 1, 1, 1, 1], '빈 값 → 1');
    eq(['1', '2', '4', '8'].map(S.slowOf), [1, 2, 4, 8], '고른 값 그대로');
  });
})();
