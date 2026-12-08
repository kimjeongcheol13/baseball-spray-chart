// 동작 분석 — 선수 상자로 스윙 · 투구 찾기 판정 규칙 (js/motion/find-rules.js): 상자 안 선수 · 투구 · 스윙 · 확실 / 후보 · 장면 같음
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var F;
  // 서 있는 사람 13관절 [x, y, 보임] (몸통 길이 0.2 · 화면 비율 1): 0 코 · 1·2 어깨 · 3·4 팔꿈치 · 5·6 손목 · 7·8 골반 · 9·10 무릎 · 11·12 발목
  function person(dx, mods) {
    var p = [[0.5, 0.3], [0.47, 0.4], [0.53, 0.4], [0.45, 0.48], [0.55, 0.48], [0.45, 0.55], [0.55, 0.55],
      [0.48, 0.6], [0.52, 0.6], [0.48, 0.72], [0.52, 0.72], [0.48, 0.88], [0.52, 0.88]];
    p = p.map(function (q) { return [q[0] + (dx || 0), q[1], 1]; });
    Object.keys(mods || {}).forEach(function (k) { p[k] = [mods[k][0], mods[k][1], 1]; });
    return p;
  }
  // 0.1초마다 한 사람: at(t) → 관절 고치기
  function clip(from, to, at) {
    var out = [];
    for (var k = Math.round(from * 10); k <= Math.round(to * 10); k++) out.push({ t: k / 10, p: person(0, at ? at(k / 10) : null) });
    return out;
  }
  // 투구: 2.0~2.5초 왼 무릎 들기 → 3.0~3.3초 오른 손목이 0.1초에 0.15씩(몸통 7.5배/초)
  function pitchAt(t) {
    if (t >= 2 && t <= 2.5) return { 9: [0.48, 0.62] };
    if (t >= 3 && t <= 3.3) return { 6: [0.55 + (t - 3) * 1.5, 0.55] };
    if (t > 3.3) return { 6: [0.55 + 0.45, 0.55] };
    return null;
  }
  // 스윙: 두 손목을 붙여 쥐고 함께 옆으로
  function swingAt(t) {
    var x = t >= 3 && t <= 3.3 ? (t - 3) * 1.5 : t > 3.3 ? 0.45 : 0;
    return { 5: [0.40 + x, 0.5], 6: [0.42 + x, 0.5] };
  }
  var same = function () { return 1; };

  test('불러오기', async function () {
    F = await import('/js/motion/find-rules.js?v=1');
    ok(F && F.judge, 'find-rules.js');
  });

  test('상자 안 선수: 골반 가운데가 상자 안인 사람 중 가장 큰 사람 · 없으면 null', async function () {
    var inside = lm33(person(0)), outside = lm33(person(0.4));
    var picked = F.pickInBox([{ t: 0, people: [outside, inside] }, { t: 0.1, people: [outside] }], { x: 0.3, y: 0.3, w: 0.4, h: 0.6 });
    eq(picked[0].p[7][0], 0.48, '상자 안 사람');
    eq(picked[1].p, null, '상자 안에 없으면 null');
  });

  test('투구: 무릎 들기 뒤 2초 안에 빠른 팔 → 확실 1곳, 후보 없음', async function () {
    var r = F.judge(clip(0, 6, pitchAt), 1, same);
    eq(r.sure.length, 1, '확실 1곳'); eq(r.sure[0].kind, 'P', '투구');
    ok(r.sure[0].at > 2.9 && r.sure[0].at < 3.4, '손이 가장 빠른 때 ' + r.sure[0].at);
    ok(Math.abs(r.sure[0].at * 10 - Math.round(r.sure[0].at * 10)) < 1e-6, '두 장면의 가운데가 아니라 뒤 장면 시각');
    eq(r.cand.length, 0, '확실 근처의 빠른 팔은 후보로 또 나오지 않는다');
  });

  test('보여 줄 시각: 투구 뒤 손목을 한 장면 잘못 짚어 훨씬 빨라 보여도 던진 때를 고른다', async function () {
    var r = F.judge(clip(0, 6, function (t) { return Math.abs(t - 4.3) < 0.01 ? { 6: [0.6, 0.55] } : pitchAt(t); }), 1, same);
    eq(r.sure.length, 1, '확실 1곳');
    ok(r.sure[0].at > 2.9 && r.sure[0].at < 3.5, '던진 때(3.0~3.3) ' + r.sure[0].at);
  });

  test('보여 줄 시각: 스윙 뒤에 팔이 조금 더 빠르게 움직여도 앞의 스윙을 고른다', async function () {
    var r = F.judge(clip(0, 7, function (t) {
      if (t < 4.2) return swingAt(t);
      var x = 0.45 - Math.min(t - 4.2, 0.3) * 1.7;   // 방망이를 거두는 팔: 스윙 7.5 보다 빠른 8.5
      return { 5: [0.40 + x, 0.5], 6: [0.42 + x, 0.5] };
    }), 1, same);
    eq(r.sure.length, 1, '확실 1곳');
    ok(r.sure[0].at > 2.9 && r.sure[0].at < 3.5, '스윙한 때(3.0~3.3) ' + r.sure[0].at);
  });

  test('무릎을 안 들면 빠른 팔은 후보만 · 장면이 다르면(리플레이) 후보도 아님', async function () {
    var noLift = function (t) { return t >= 2 && t <= 2.5 ? null : pitchAt(t); };
    var r = F.judge(clip(0, 6, noLift), 1, same);
    eq([r.sure.length, r.cand.length], [0, 1], '확실 0 · 후보 1');
    var other = F.judge(clip(0, 6, noLift), 1, function () { return 0.05; });
    eq([other.sure.length, other.cand.length], [0, 0], '장면 같음 0.05 → 없음');
  });

  test('후보: 팔이 빠를 때 손목이 흐려도(보임 0.45) 찾고, 거의 안 보이면(0.3) 안 찾는다', async function () {
    var blurred = function (vis) {
      var frames = clip(0, 6, function (t) { return t >= 2 && t <= 2.5 ? null : pitchAt(t); });
      frames.forEach(function (f) { if (f.t >= 2.9 && f.t <= 3.4) f.p[5][2] = f.p[6][2] = vis; });
      return F.judge(frames, 1, same);
    };
    eq([blurred(0.45).sure.length, blurred(0.45).cand.length], [0, 1], '0.45 → 후보 1');
    eq([blurred(0.3).sure.length, blurred(0.3).cand.length], [0, 0], '0.3 → 없음');
  });

  test('확실에서 탈락한 투구(앞뒤로 선수가 거의 안 보임)는 후보로 남는다', async function () {
    var frames = clip(0, 6, pitchAt).map(function (f) { return { t: f.t, p: f.t >= 2 && f.t <= 3.35 ? f.p : null }; });
    var r = F.judge(frames, 1, same);
    eq([r.sure.length, r.cand.length], [0, 1], '확실 0 · 후보 1');
  });

  test('확실 바로 뒤의 빠른 팔: 앞쪽이 확실 2초 안에 걸쳐도 2초 밖의 팔은 후보로 남는다', async function () {
    // 확실 투구는 3.0~3.3. 4.6~4.8 · 5.6~5.9 의 팔은 한 묶음이다(1.5~1.7 의 팔이 앞 묶음을 열어 3.4 에서 끊기게 한다)
    var at = function (t) {
      if (t <= 1.7) return { 6: [t < 1.5 ? 0.25 : 0.25 + (t - 1.5) * 1.5, 0.55] };
      if (t < 4.6) return pitchAt(t);
      var x = t <= 4.8 ? 1.0 - (t - 4.6) * 1.5 : t < 5.6 ? 0.7 : t <= 5.9 ? 0.7 - (t - 5.6) * 1.5 : 0.25;
      return { 6: [x, 0.55] };
    };
    var r = F.judge(clip(0, 9, at), 1, same);
    eq([r.sure.length, r.cand.length], [1, 1], '확실 1 · 후보 1');
    ok(r.cand[0].start > 5.3, '후보는 뒤의 팔 ' + r.cand[0].start);
  });

  test('같은 사람으로 잇기: 0.3초까지는 안 보여도 잇고, 넘으면 끊는다', async function () {
    var hide = function (from, to) { return clip(0, 2).map(function (f) { return { t: f.t, p: f.t > from && f.t < to ? null : f.p }; }); };
    eq(F.tracksOf(hide(0.95, 1.15), 1).length, 1, '두 장면 안 보임 → 한 사람');
    eq(F.tracksOf(hide(0.95, 1.35), 1).length, 2, '네 장면 안 보임 → 끊음');
  });

  test('스윙: 두 손목을 붙여 함께 옆으로 빠르게 → 확실 S', async function () {
    var r = F.judge(clip(0, 6, swingAt), 1, same);
    eq(r.sure.length, 1, '확실 1곳'); eq(r.sure[0].kind, 'S', '스윙');
  });

  test('못 읽은 곳: 1초 넘게 빈 곳만 더한다(처음 · 가운데 · 끝)', async function () {
    var at = function (ts) { return ts.map(function (t) { return { t: t }; }); };
    eq(F.unreadOf(at([0, 0.5, 1]), 1.5), 0, '다 읽음');
    eq(F.unreadOf(at([0, 0.5, 20.5, 21]), 21), 20, '가운데 20초');
    eq(F.unreadOf(at([3, 3.5]), 10), 9.5, '처음 3초 + 끝 6.5초');
    eq(F.unreadOf([], 10), 10, '하나도 못 읽음');
  });

  test('묶기: 2초 안이면 한 묶음, 한 묶음은 2초까지', async function () {
    var ms = F.momentsOf([0, 1, 1.9, 2.5, 5].map(function (t) { return { t: t, speed: 7 }; }));
    eq(ms.map(function (m) { return m.length; }), [3, 1, 1], '0·1·1.9 / 2.5(첫 장면에서 2초 넘음) / 5');
  });

  test('같은 순간은 버튼 하나: 팔이 두 번 빠른 긴 투구', async function () {
    // 2.0~2.5초 무릎 들기 · 손이 first 에 0.2초, throwAt 부터 던지는 동안 빠르다
    var longPitch = function (first, throwAt, throwTo) {
      var moved = function (t, from, to) { return Math.min(Math.max(t - from, 0), to - from) * 1.5; };
      return clip(0, 8, function (t) {
        var m = { 6: [0.3 + moved(t, first, first + 0.2) + moved(t, throwAt, throwTo), 0.55] };
        if (t >= 2 && t <= 2.5) m[9] = [0.48, 0.62];
        return m;
      });
    };
    var times = function (frames) { var r = F.judge(frames, 1, same); return [r.sure, r.cand].map(function (l) { return l.map(function (m) { return m.at; }); }); };
    eq(times(longPitch(2.1, 3.7, 4.2)), [[4], []], '확실 묶음 둘이 같은 4.0초를 가리키면 하나만');
    eq(times(longPitch(2.5, 4.1, 4.6)), [[4.4], []], '확실이 가리킨 4.4초가 후보로 또 나오지 않는다');
  });

  test('아슬아슬: 손목 3.5~6 은 ±0.5초 다시 읽기, 6 넘으면 안 읽음, 겹치면 하나로', async function () {
    var slow = function (t) { return t >= 3 && t <= 3.3 ? { 6: [0.55 + (t - 3) * 1.0, 0.55] } : t > 3.3 ? { 6: [0.85, 0.55] } : null; };
    var w = F.nearWindows(clip(0, 6, slow), 1);
    eq(w.length, 1, '빠르기 5 → 한 곳'); ok(w[0].to - w[0].from > 0.99 && w[0].to - w[0].from < 1.01, '±0.5초');
    eq(F.nearWindows(clip(0, 6, pitchAt), 1).length, 0, '빠르기 7.5 → 다시 안 읽음');
  });

  test('다시 읽은 장면으로 바꾸기: 읽은 칸만 바꾸고, 다시 읽다 끊긴 칸은 처음 읽은 장면을 남긴다', async function () {
    var win = [{ from: 3, to: 3.4 }], at = function (ts) { return ts.map(function (t) { return { t: t, p: person(0) }; }); };
    var times = function (dense) {
      return F.spliceDense(clip(2, 4), at(dense), win).map(function (f) { return f.t; }).filter(function (t) { return t >= 3 && t <= 3.4; });
    };
    var all = [3, 3.04, 3.08, 3.12, 3.16, 3.2, 3.24, 3.28, 3.32, 3.36, 3.4];
    eq(times(all), all, '다 읽음 → 모두 다시 읽은 장면');
    eq(times([3, 3.04, 3.08]), [3, 3.04, 3.08, 3.2, 3.3, 3.4], '3.08 에서 끊김 → 뒤는 처음 읽은 장면');
    eq(times([]), [3, 3.1, 3.2, 3.3, 3.4], '하나도 못 읽음 → 그대로');
  });

  test('상자가 빌 때: 앞뒤 0.5초 비고 같은 장면만 화면 전체에서 평소 크기 사람으로 채운다', async function () {
    var gap = clip(1.1, 2.4).map(function (f) { return { t: f.t, p: null }; });
    var picked = clip(0, 1).concat(gap, clip(2.5, 3.5));
    eq(F.emptyTimes(picked, same), [1.6, 1.7, 1.8, 1.9], '1.1~2.4 가 비었으면 앞뒤 0.5초가 다 빈 1.6~1.9');
    eq(F.emptyTimes(picked, function () { return 0.3; }), [], '다른 장면(0.3)이면 안 읽음');
    eq(F.emptyTimes(gap, same), [], '영상 내내 상자가 비었으면 영상을 또 읽지 않음');
    eq(F.windowsOf([1.4, 1.5, 1.6, 3.0]), [{ from: 1.4, to: 1.6 }, { from: 3, to: 3 }], '이어진 시각끼리 구간');
    var tiny = person(0).map(function (q) { return [q[0], 0.5 + (q[1] - 0.5) * 0.3, 1]; });
    var full = [{ t: 1.7, people: [tiny, person(0.3)] }];
    var filled = F.fillEmpty(picked, full).filter(function (f) { return Math.abs(f.t - 1.7) < 1e-6; })[0];
    eq(filled.p[7][0], 0.78, '너무 작은 사람은 빼고 평소 크기 사람');
  });

  test('장면 같음: 같은 색 1 · 다른 색 0 · 기준이 없으면 1', async function () {
    var red = new Uint8ClampedArray(16), blue = new Uint8ClampedArray(16);
    for (var i = 0; i < 16; i += 4) { red[i] = 255; red[i + 3] = 255; blue[i + 2] = 255; blue[i + 3] = 255; }
    var hr = F.histOf(red), hb = F.histOf(blue);
    eq(hr[15], 1, '빨강 = 색 0 · 채도 3 · 밝기 3 칸');
    eq(F.sameScene(hr, hr), 1, '같은 장면'); eq(F.sameScene(hr, hb), 0, '다른 장면'); eq(F.sameScene(hr, null), 1, '기준 없음');
    var at = F.sceneTrack([{ t: 0, hist: hr }, { t: 0.5, hist: hb }], hr);
    eq([at(0.1), at(0.4), F.sceneTrack([], hr)(3)], [1, 0, 1], '가장 가까운 장면 · 장면이 없으면 1');
  });

  // 13관절 → MediaPipe 33개 모양(compact 가 되돌린다)
  function lm33(p) {
    var J = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28], out = [];
    for (var i = 0; i < 33; i++) out.push({ x: 0, y: 0, visibility: 0 });
    J.forEach(function (j, k) { out[j] = { x: p[k][0], y: p[k][1], visibility: p[k][2] }; });
    return F.compact(out);
  }
})();
