// 두 대 촬영 3D(js/motion/twocam.js) · 팔 세부 지표(js/motion/arm3d.js) — 정답을 아는 가상 선수를 두 카메라로 「찍어」 되찾은 값과 견준다
//  · 가상 선수: 팔꿈치 · 벌림 · 앞뒤 · 젖힘을 정해 둔 식으로 움직인다. 카메라마다 화각 · 높이 · 기울기가 다르고, 관절 자리에 떨림과 쏠림을 넣는다
//  · 엔진이 추정한 3D(world)는 깊이를 일부러 줄이고 크게 흔든다(실제 엔진도 그렇다) — 처음 짐작에만 쓰이는지 본다
//  · 여기 오차는 계산이 맞는지 보는 값이지 실제 정확도가 아니다. 실제 두 대 영상 + 몸에 붙인 센서(COMFI 공개 자료 · 한 사람의 느린 동작)와 견준 오차는 화면 안내 글에 적었다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var TC, AR, AN, LA, LM_;
  var rad = function (d) { return d * Math.PI / 180; };
  var near = function (v, want, tol, m) { ok(typeof v === 'number' && Math.abs(v - want) <= tol, m + ' — 기대 ' + want + ' ± ' + tol + ', 실제 ' + v); };
  var step = function (t, mid, len) { var u = Math.max(0, Math.min(1, (t - (mid - len / 2)) / len)); return u * u * (3 - 2 * u); };
  var FPS = 120, RELEASE = 0.80, PLANT = 0.62, HEIGHT_CM = 180;

  // 씨앗이 같으면 늘 같은 떨림
  function noise(seed) {
    var s = seed * 7919;
    var next = function () {   // mulberry32
      s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
    };
    return function () { return Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next()); };
  }

  // t 초의 팔 정답(°) — who = 'rear'(던지는 팔 · 뒤팔) | 'lead'
  function armTruth(t, who, mode) {
    if (who === 'lead') return { elbow: 95 + 45 * step(t, 0.74, 0.16), lift: 80, forward: 25 - 20 * step(t, 0.70, 0.2), layback: 60 };
    if (mode === 'bat') return { elbow: 70 + 75 * step(t, 0.76, 0.14), lift: 75 - 45 * step(t, 0.68, 0.16), forward: -15 + 40 * step(t, 0.72, 0.16), layback: 80 };
    return { elbow: 85 + 60 * step(t, 0.77, 0.08), lift: 75 + 18 * step(t, 0.60, 0.16), forward: -30 + 42 * step(t, 0.70, 0.16),
      layback: 55 + 110 * step(t, 0.68, 0.14) - 60 * step(t, 0.79, 0.07) };
  }

  // t 초의 선수(33칸 · m). 공은 +x 로 간다. 오른손이면 가슴이 -z 에서 +x 로 돈다(왼손은 z 를 뒤집는다)
  function body(t, mode, hand) {
    var L = LA, w = [], i, flip = hand === 'L' ? -1 : 1;
    for (i = 0; i < 33; i++) w.push(null);
    var go = 0.75 * step(t, 0.48, 0.30), hipAt = [go * 0.75, -0.88 + 0.06 * step(t, 0.6, 0.2), 0];
    var dir = function (deg) { return [Math.sin(rad(deg)), 0, -Math.cos(rad(deg)) * flip]; };   // 가슴이 보는 쪽
    var pelvis = dir(95 * step(t, 0.66, 0.18)), chestFlat = dir(-10 + 110 * step(t, 0.71, 0.16));
    var sideOf = function (f, up) { return hand === 'L' ? L.cross(up, f) : L.cross(f, up); };     // 던지는 손 쪽
    var hipSide = sideOf(pelvis, [0, -1, 0]);
    var lean = 28 * step(t, 0.78, 0.16), up = L.unit([Math.sin(rad(lean)), -Math.cos(rad(lean)), 0.12 * flip * step(t, 0.76, 0.16)]);
    var chest = L.unit(L.minus(chestFlat, L.times(up, L.dot(chestFlat, up)))), out = sideOf(chest, up);
    var neck = L.add(hipAt, L.times(up, 0.288 * 1.8));
    var S = LM_.sides(hand);
    var put = function (j, p) { w[j] = p; };
    put(S.rear.hip, L.add(hipAt, L.times(hipSide, 0.13))); put(S.lead.hip, L.add(hipAt, L.times(hipSide, -0.13)));
    put(S.rear.shoulder, L.add(neck, L.times(out, 0.19))); put(S.lead.shoulder, L.add(neck, L.times(out, -0.19)));
    putArm(w, S.rear, armTruth(t, 'rear', mode), up, out, chest, hand === 'R');
    putArm(w, S.lead, armTruth(t, 'lead', mode), up, L.times(out, -1), chest, hand !== 'R');
    putLeg(w, S.rear, [-0.15 + 0.15 * step(t, 0.75, 0.2), -0.05, 0.02]); putLeg(w, S.lead, [0.15 + go, -0.05 - 0.25 * step(t, 0.35, 0.2) + 0.25 * step(t, 0.55, 0.14), -0.03]);
    put(0, L.add(neck, L.add(L.times(up, 0.22), L.times(chest, 0.1))));
    for (i = 0; i < 33; i++) if (!w[i]) w[i] = w[0];
    return w;
  }
  // 정해 둔 각도로 위팔 · 아래팔을 놓는다
  function putArm(w, arm, a, up, out, chest, right) {
    var L = LA, c = function (d) { return Math.cos(rad(d)); }, s = function (d) { return Math.sin(rad(d)); };
    var upper = L.add(L.times(up, -c(a.lift)), L.times(L.add(L.times(out, c(a.forward)), L.times(chest, s(a.forward))), s(a.lift)));
    var upward = L.unit(L.minus(up, L.times(upper, L.dot(up, upper)))), ahead = right ? L.cross(upward, upper) : L.cross(upper, upward);
    var turn = L.add(L.times(ahead, c(a.layback)), L.times(upward, s(a.layback)));
    w[arm.elbow] = L.add(w[arm.shoulder], L.times(upper, 0.186 * 1.8));
    w[arm.wrist] = L.add(w[arm.elbow], L.times(L.add(L.times(upper, -c(a.elbow)), L.times(turn, s(a.elbow))), 0.146 * 1.8));
  }
  // 엉덩이와 발목 사이에 무릎을 놓는다(허벅지 0.245 · 정강이 0.246 × 키)
  function putLeg(w, leg, ankle) {
    var L = LA, thigh = 0.245 * 1.8, shin = 0.246 * 1.8, line = L.minus(ankle, w[leg.hip]), d = Math.min(L.norm(line), thigh + shin - 0.001), u = L.unit(line);
    var along = (thigh * thigh - shin * shin + d * d) / (2 * d), off = Math.sqrt(Math.max(0, thigh * thigh - along * along));
    var front = L.unit(L.minus([1, 0, -0.4], L.times(u, L.dot([1, 0, -0.4], u))));
    w[leg.ankle] = L.add(w[leg.hip], L.times(u, d));
    w[leg.knee] = L.add(w[leg.hip], L.add(L.times(u, along), L.times(front, off)));
  }

  // 팔꿈치를 어깨 쪽으로 절반 당긴다(위팔이 절반으로 짧아진 잘못 읽은 팔)
  function pullElbow(w, arm) {
    w[arm.elbow] = LA.times(LA.add(w[arm.shoulder], w[arm.elbow]), 0.5);
  }

  // 카메라: deg = 선수 둘레의 자리(0 = 가슴 쪽 옆), 거리 m, 높이 m, 옆 기울기 °, 초점거리(긴 변 대비)
  function camera(o) {
    var L = LA, at = [0.4 + o.far * Math.sin(rad(o.deg)), -o.high, -o.far * Math.cos(rad(o.deg))], look = [0.4, -0.95, 0];
    var z = L.unit(L.minus(look, at)), x = L.unit(L.cross([0, 1, 0], z)), y = L.cross(z, x);
    var r = rad(o.roll || 0), cx = L.add(L.times(x, Math.cos(r)), L.times(y, Math.sin(r))), cy = L.cross(z, cx);
    return { at: at, axes: [cx, cy, z], focal: o.focal, aspect: o.aspect || 16 / 9 };
  }
  // 카메라로 찍은 영상 → twocam.js 의 view. late = 이 폰이 늦게 시작한 시간(초) · still = 내내 멈춰 선 선수
  function film(cam, o) {
    var L = LA, rnd = noise(o.seed), n = Math.round(1.1 * o.fps), frames = [], times = [], i, f = cam.focal * Math.max(cam.aspect, 1);
    var lean = []; for (i = 0; i < 33; i++) lean.push([rnd() * o.bias, rnd() * o.bias]);   // 관절마다 늘 같은 쪽으로 쏠림
    for (i = 0; i < n; i++) {
      var t = o.still ? 0.3 : i / o.fps + o.late, who = body(t, o.mode, o.hand);
      if (o.shortArm) pullElbow(who, LM_.sides(o.hand).rear);
      var p = who.map(function (q) { return L.apply(cam.axes, L.minus(q, cam.at)); });
      var hip = L.times(L.add(p[23], p[24]), 0.5);
      times.push(i / o.fps);
      frames.push({
        image: p.map(function (q, j) { return { x: 0.5 + (f * q[0] / q[2] + rnd() * o.shake + lean[j][0]) / cam.aspect, y: 0.5 + f * q[1] / q[2] + rnd() * o.shake + lean[j][1], z: 0, visibility: 0.95 }; }),
        world: p.map(function (q) { return { x: q[0] - hip[0] + rnd() * 0.04, y: q[1] - hip[1] + rnd() * 0.04, z: (q[2] - hip[2]) * 0.7 + rnd() * 0.06, visibility: 0.95 }; }),
      });
    }
    return { frames: frames, times: times, aspect: cam.aspect };
  }
  // 정답 프레임(같은 시각 · 골반 중심)
  function truthFrames(times, late, mode, hand) {
    return times.map(function (t) {
      var b = body(t + late, mode, hand), hip = LA.times(LA.add(b[23], b[24]), 0.5);
      return { world: b.map(function (q) { return { x: q[0] - hip[0], y: q[1] - hip[1], z: q[2] - hip[2], visibility: 1 }; }), root: { x: hip[0], y: hip[1], z: hip[2] } };
    });
  }

  // 한 번 찍고 풀고 견준다 → { r(푼 결과), got · want(팔 값), jointCm(관절 오차 가운데 값), arm(분석 결과) }
  function trial(o) {
    o = Object.assign({ mode: 'pitch', hand: 'R', fps: FPS, shake: 0.002, bias: 0.002, seed: 7, between: 90, start: 0, miss: 0.03, lateB: 0.137 }, o);
    var a = film(camera({ deg: o.start, far: 5, high: 1.2, roll: 0.7, focal: 0.74 }), Object.assign({}, o, { late: 0 }));
    var b = film(camera({ deg: o.start + o.between, far: 6, high: 1.4, roll: -0.8, focal: 0.82 }), Object.assign({}, o, { seed: o.seed + 1000, late: o.lateB }));
    var r = TC.solveTwoCams({ a: a, b: b, eventA: RELEASE, eventB: RELEASE - o.lateB + o.miss, side: LM_.sides(o.hand), heightCm: HEIGHT_CM });
    if (!r.ok) return { r: r };
    var main = Math.round(RELEASE * o.fps), events = { main: main, plant: Math.round(PLANT * o.fps) }, want = truthFrames(a.times, 0, o.mode, o.hand);
    var arms = function (frames) { return AR.measureArms({ frames: frames, times: a.times, mode: o.mode, hand: o.hand, events: events }).values; };
    return { r: r, got: arms(r.frames), want: arms(want), jointCm: jointError(r.frames, want), a: a, b: b, main: main };
  }
  // 관절 사이 거리 오차(cm)의 가운데 값 — 축 방향과 무관하게 견준다
  function jointError(frames, want) {
    var list = [], js = [11, 12, 13, 14, 15, 16, 25, 26, 27, 28], d = function (w, p, q) { return Math.hypot(w[p].x - w[q].x, w[p].y - w[q].y, w[p].z - w[q].z); };
    frames.forEach(function (f, i) { if (f.world) js.forEach(function (j, k) { js.slice(k + 1).forEach(function (m) { list.push(100 * Math.abs(d(f.world, j, m) - d(want[i].world, j, m))); }); }); });
    list.sort(function (x, y) { return x - y; });
    return list[Math.floor(list.length / 2)];
  }

  async function load() {
    LA = await import('/js/motion/linalg.js?v=1'); LM_ = await import('/js/motion/landmarks.js?v=13');
    TC = await import('/js/motion/twocam.js?v=11'); AR = await import('/js/motion/arm3d.js?v=11'); AN = await import('/js/motion/analyze.js?v=52');
  }
  test('(준비) 두 대 촬영 모듈을 불러온다', async function () { await load(); ok(TC.solveTwoCams && AR.measureArms && AN.analyzeMotion, '모듈 로드'); });
  // 팔 값이 정답에서 tol(°) 안인지 — 손목 속도만 km/h
  function armsNear(x, tol, speedTol, m) {
    ok(x.r.ok, m + ' 실패: ' + x.r.reason);
    Object.keys(x.want).forEach(function (k) { near(x.got[k], x.want[k], k === 'wristSpeed' ? speedTol : tol, m + ' ' + k); });
  }

  test('떨림이 없으면 정답 그대로 되찾는다(투수 · 타자 · 왼손)', async function () {
    [{ mode: 'pitch', hand: 'R' }, { mode: 'bat', hand: 'R' }, { mode: 'pitch', hand: 'L' }, { mode: 'bat', hand: 'L' }].forEach(function (o) {
      var x = trial(Object.assign({ shake: 0, bias: 0 }, o)), m = o.mode + ' ' + o.hand;
      armsNear(x, 2, 2, m);
      near(x.r.angle, 90, 4, m + ' 카메라 사이 각');
      near(x.r.shift, -0.137, 0.002, m + ' 시작 시각 차이');
      ok(x.jointCm < 1, m + ' 관절 사이 거리 오차 ' + x.jointCm + 'cm');
    });
  });

  test('관절 자리가 1cm 남짓 떨리고 쏠려도 팔 각도는 20° 안, 관절 사이 거리는 3cm 안', async function () {
    [1, 2, 3].forEach(function (seed) {
      ['pitch', 'bat'].forEach(function (mode) {
        var x = trial({ mode: mode, seed: seed, shake: 0.002, bias: 0.004 });
        armsNear(x, 20, 6, mode + ' ' + seed);
        near(x.r.shift, -0.137, 0.008, '시작 시각 차이(한 프레임 안)');
        ok(x.jointCm < 3, '관절 오차 ' + x.jointCm);
      });
    });
  });

  test('한 대 분석(analyze.js)에 그대로 넣을 수 있다: 착지 · 무릎 · 몸통 기울기가 정답과 가깝다', async function () {
    ['pitch', 'bat'].forEach(function (mode) {
      var x = trial({ mode: mode, seed: 2, shake: 0.002, bias: 0.004 });
      var r = AN.analyzeMotion({ frames: x.r.frames, mode: mode, hand: 'R', fps: FPS, times: x.r.times, aspect: 1, eventIndex: x.main });
      ok(r.ok, mode + ' 분석 실패 ' + r.reason);
      near(r.events.plant / FPS, PLANT, 0.03, mode + ' 착지');
      near(r.metrics.trunkTilt, 20, 5, mode + ' 몸통 기울기');
      near(r.metrics.leadKnee, 153, 10, mode + ' 앞무릎');
    });
  });

  test('못 재는 촬영은 값을 내지 않는다: 같은 자리 · 나란히 · 거의 안 겹치는 영상', async function () {
    eq([trial({ between: 0 }).r.ok, trial({ between: 20 }).r.reason], [false, 'angle'], '두 카메라가 나란함');
    var a = film(camera({ deg: 0, far: 5, high: 1.2, focal: 0.74 }), { fps: FPS, mode: 'pitch', hand: 'R', shake: 0.002, bias: 0, seed: 1, late: 0 });
    var same = TC.solveTwoCams({ a: a, b: a, eventA: 0.8, eventB: 0.8, side: LM_.sides('R'), heightCm: 180 });
    eq([same.ok, same.reason], [false, 'angle'], '같은 영상 두 개');
    var r = TC.solveTwoCams({ a: a, b: a, eventA: 0.8, eventB: 9, side: LM_.sides('R'), heightCm: 180 });
    eq([r.ok, r.reason], [false, 'shared'], '겹치는 시간 없음');
  });

  test('거의 안 움직이는 장면도 시각 차이가 표시한 순간에서 멀리 달아나지 않는다', async function () {
    var shot = function (deg, focal, seed) {
      var how = { fps: 40, mode: 'pitch', hand: 'R', shake: 0.002, bias: 0.004, seed: seed, late: 0, still: true };
      return film(camera({ deg: deg, far: 5, high: 1.2, focal: focal }), how);
    };
    [1, 2, 3, 4, 5, 6].forEach(function (seed) {
      var r = TC.solveTwoCams({ a: shot(0, 0.74, seed), b: shot(90, 0.82, seed + 100), eventA: 0.6, eventB: 0.6, side: LM_.sides('R'), heightCm: HEIGHT_CM });
      ok(r.ok, seed + ' 풀기 실패 ' + r.reason);
      near(r.shift, 0, 0.1, seed + ' 시각 차이');
    });
  });

  test('위팔 길이가 사람 몸에 맞지 않게 나온 팔은 값을 비운다(가려진 팔꿈치를 엔진이 짐작한 경우)', async function () {
    var x = trial({ shake: 0, bias: 0, shortArm: true });
    ok(x.r.ok, '풀기 실패 ' + x.r.reason);
    eq([x.got.mainElbow, x.got.mainLift, x.got.mainForward, x.got.wristSpeed], [null, null, null, null], '던지는 팔');
    var lead = AR.measureArms({ frames: x.r.frames, times: x.a.times, mode: 'bat', hand: 'R', events: { main: x.main, plant: null } }).values;
    ok(lead.mainLeadElbow !== null, '멀쩡한 앞팔은 그대로 잰다');
    var whole = AN.analyzeMotion({ frames: x.r.frames, mode: 'pitch', hand: 'R', fps: FPS, times: x.r.times, aspect: 1, eventIndex: x.main });
    ok(whole.ok, '온몸 분석 실패 ' + whole.reason);
    ok(whole.metrics.releaseHeight !== null, '손목은 멀쩡하니 릴리스 높이는 그대로 잰다');
  });

  test('팔 각도 정의: 옆으로 벌려 직각으로 세운 팔 = 벌림 90 · 앞뒤 0 · 젖힘 90, 왼팔도 같다. 다 편 팔은 젖힘을 비운다', async function () {
    var v = function (x, y, z) { return { x: x, y: y, z: z, visibility: 1 }; }, w = [], i;
    for (i = 0; i < 33; i++) w.push(v(0, 0, 0));
    // 카메라에 등을 보인 사람(오른쪽 = +x, 가슴 = +z)
    w[24] = v(0.13, 0, 0); w[23] = v(-0.13, 0, 0); w[12] = v(0.2, -0.5, 0); w[11] = v(-0.2, -0.5, 0);
    w[14] = v(0.5, -0.5, 0); w[16] = v(0.5, -0.8, 0); w[13] = v(-0.5, -0.5, 0); w[15] = v(-0.5, -0.5, 0.3);
    var round = function (a) { return [a.elbow, a.lift, a.forward, a.layback].map(function (n) { return n === null ? null : Math.round(n) + 0; }); };
    var S = LM_.sides('R');
    eq(round(AR.armAngles(w, S.rear, S.lead.shoulder)), [90, 90, 0, 90], '오른팔 — 아래팔이 위');
    eq(round(AR.armAngles(w, S.lead, S.rear.shoulder)), [90, 90, 0, 0], '왼팔 — 아래팔이 앞');
    w[16] = v(0.5, -0.5, -0.3);
    eq(round(AR.armAngles(w, S.rear, S.lead.shoulder))[3], 180, '아래팔이 뒤로 누움');
    w[16] = v(0.8, -0.5, 0);
    eq(round(AR.armAngles(w, S.rear, S.lead.shoulder)), [180, 90, 0, null], '다 편 팔');
    w[16].visibility = 0;
    eq(AR.armAngles(w, S.rear, S.lead.shoulder).elbow, null, '손목이 안 보임');
  });
  /*SIM*/
})();
