// 동작 분석 계산 (js/motion/ — motion.html 이 쓰는 순수 함수. 앱 index.html 과는 무관하고 여기서는 모듈만 불러 계산을 본다)
//  · 가짜 골격: 골반이 0.50초에 최고 675°/s, 어깨가 0.54초에 최고 1031°/s 로 돌고 손이 0.60초에 가장 빠르다 → 피크 값 · 순서 · 분리각이 그대로 나오는지
//  · 좌타 · 반대 방향 회전 · 사람이 안 잡힌 프레임 · 30fps 에서도 같은 결론인지, 저장(sl_motion_log)은 가짜 저장소로 확인한다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var A, G, S, M, ST, TA;
  var near = function (v, want, tol, m) { ok(typeof v === 'number' && Math.abs(v - want) <= tol, m + ' — 기대 ' + want + ' ± ' + tol + ', 실제 ' + v); };
  var step = function (t, mid, len) { var u = Math.max(0, Math.min(1, (t - (mid - len / 2)) / len)); return u * u * (3 - 2 * u); };
  var rad = function (d) { return d * Math.PI / 180; };
  var P = { pelvis: { deg: 90, mid: 0.50, len: 0.20 }, trunk: { deg: 110, mid: 0.54, len: 0.16 }, hand: { mid: 0.60, len: 0.12 },
    load: { pelvis: 0, trunk: 0, mid: 0.30, len: 0.20 } };   // load = 스윙 전에 반대로 감는 각도(기본 0 — 감지 않음)

  // t 초의 골격(33칸). hand = 앞 다리 · 던지는 팔을 정한다, turn = 회전 방향(+1 | -1)
  function pose(t, hand, turn) {
    var w = [], i;
    for (i = 0; i < 33; i++) w.push({ x: 0, y: 0, z: 0, visibility: 1 });
    var put = function (k, x, y, z) { w[k] = { x: x, y: y, z: z, visibility: 1 }; };
    var back = step(t, P.load.mid, P.load.len);
    var th = rad(turn * (P.pelvis.deg * step(t, P.pelvis.mid, P.pelvis.len) - P.load.pelvis * back));
    var ts = rad(turn * (P.trunk.deg * step(t, P.trunk.mid, P.trunk.len) - P.load.trunk * back));
    var L = hand === 'L' ? { lead: [12, 14, 16, 24, 26, 28], rear: [11, 13, 15, 23, 25, 27] } : { lead: [11, 13, 15, 23, 25, 27], rear: [12, 14, 16, 24, 26, 28] };
    put(23, 0.15 * Math.cos(th), 0, 0.15 * Math.sin(th)); put(24, -0.15 * Math.cos(th), 0, -0.15 * Math.sin(th));
    put(11, 0.2 * Math.cos(ts), -0.5, 0.2 * Math.sin(ts)); put(12, -0.2 * Math.cos(ts), -0.5, -0.2 * Math.sin(ts));
    put(0, 0.02 * step(t, 0.4, 0.2), -0.7, 0);
    var stride = 0.2 + 0.5 * step(t, 0.30, 0.20);                       // 앞발이 0.2~0.4초에 내딛고 멈춘다
    put(L.lead[5], stride, 0.9, 0); put(L.lead[4], stride / 2, 0.45, 0);
    put(L.rear[5], -0.2, 0.9, 0); put(L.rear[4], -0.15, 0.45, 0);
    var ph = rad(180 * step(t, P.hand.mid, P.hand.len));                 // 던지는 손이 0.60초에 가장 빠르다
    put(L.rear[2], 0.6 * Math.cos(ph), -0.5 - 0.6 * Math.sin(ph), 0.1); put(L.rear[1], 0.3 * Math.cos(ph), -0.5 - 0.3 * Math.sin(ph), 0.05);
    put(L.lead[2], 0.3, -0.3, 0); put(L.lead[1], 0.25, -0.4, 0);
    return { world: w, image: w.map(function (p) { return { x: 0.5 + p.x * 0.3, y: 0.6 + p.y * 0.3, z: 0, visibility: 1 }; }) };
  }
  function clip(fps, hand, turn) {
    var out = [], n = Math.round(fps), i;
    for (i = 0; i < n; i++) out.push(pose((i + 0.5) / fps, hand || 'R', turn || 1));
    return out;
  }
  // 두 손목을 모은다(방망이를 쥔 타자) — 다른 안내만 보는 타격 시험이 noGrip 에 가리지 않게
  function gripped(frames) {
    return frames.map(function (f) { var im = f.image.map(function (p) { return Object.assign({}, p); }); im[16] = Object.assign({}, im[15]); return { world: f.world, image: im }; });
  }
  var run = function (o) { return A.analyzeMotion(Object.assign({ frames: clip(o.fps, o.hand, o.turn), mode: 'pitch', hand: 'R', fps: o.fps, aspect: 1 }, o)); };

  test('(준비) 동작 분석 모듈을 불러온다', async function () {
    A = await import('/js/motion/analyze.js?v=56'); G = await import('/js/motion/geometry.js?v=3'); S = await import('/js/motion/signal.js?v=7');
    M = await import('/js/motion/metrics.js?v=35'); ST = await import('/js/motion/store.js?v=4');
    TA = await import('/js/motion/timeaxis.js?v=1');
    ok(A.analyzeMotion && G.jointAngle && S.smooth && M.metricList && ST.loadLog && TA.timeAxis, '모듈 로드');
  });

  test('각도: 팔꿈치 직각 90° · 편 팔 180° · ±180 접기 · 수직 기울기 · 팔 높이', async function () {
    near(G.jointAngle({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), 90, 1e-9, '직각');
    near(G.jointAngle({ x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }), 180, 1e-6, '편 팔');
    eq(G.jointAngle({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }), null, '길이 0');
    eq([G.wrapDeg(190), G.wrapDeg(-190), G.wrapDeg(-180), G.wrapDeg(540)], [-170, 170, 180, 180], '접기');
    near(G.tiltFromVertical({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }), 45, 1e-9, '기울기');
    near(G.elevationDeg({ x: 0, y: 0, z: 0 }, { x: 1, y: -1, z: 0 }), 45, 1e-9, '팔 높이');
    // 포수 시점 팔 각도: 손이 어깨보다 0.6 앞(던지는 쪽 = x) · 0.15 옆 · 0.3 위 → 앞 거리를 빼면 약 63°(오버핸드).
    //  앞 거리까지 넣으면 약 25°라 사이드암으로 나왔다(오승환 사이드암 오판)
    var hand = { x: 0.6, y: -0.3, z: 0.15 }, o = { x: 0, y: 0, z: 0 };
    near(G.slotDeg(o, hand, { x: 2, z: 0 }), Math.atan2(0.3, 0.15) * 180 / Math.PI, 1e-9, '포수 시점 팔 각도');
    near(G.slotDeg(o, { x: 0.15, y: -0.3, z: 0.6 }, { x: 0, z: -1 }), 63.43, 0.01, '던지는 쪽이 z 여도 같다');
    near(G.slotDeg(o, { x: 0.3, y: 0.1, z: 0 }, { x: 0, z: 1 }), -18.43, 0.01, '어깨보다 아래 = 음수(언더핸드)');
    ok(G.elevationDeg(o, hand) < 30, '예전 식은 같은 팔을 낮게 잰다 ' + G.elevationDeg(o, hand));
    eq(G.slotDeg(o, hand, { x: 0, z: 0 }), null, '방향 없음');
  });

  test('시계열: 빈 프레임 잇기 · 각도 이어 붙이기 · 평활은 합을 지키고 피크 자리를 옮기지 않는다 · fps 추정', async function () {
    eq(S.fillGaps([null, 1, null, 3, null]), [1, 1, 2, 3, 3], '잇기');
    eq(S.fillGaps([null, null]), null, '값 없음');
    eq(S.unwrapDeg([170, -170, -150]), [170, 190, 210], '이어 붙이기');
    var sm = S.smooth([0, 0, 0, 10, 0, 0, 0], 1);
    near(sm.reduce(function (a, b) { return a + b; }, 0), 10, 0.2, '합');
    eq(S.argMax(sm), 3, '피크 자리');
    eq(S.derivative([0, 1, 2, 3], 0.5), [2, 2, 2, 2], '미분');
    var times = function (f) { var a = [], i; for (i = 0; i < 12; i++) a.push(i / f); return a; };
    var fps = function (list) { var f = S.fpsFromMediaTimes(list); return f && Math.round(f * 100) / 100; };
    eq([fps(times(30)), fps(times(29.97)), fps(times(60)), fps(times(240)), fps([0, 0])], [30, 29.97, 60, 240, null], 'fps — 60 을 넘어도 그대로');
    // 바빠서 프레임을 건너뛰어도(간격이 두 배인 것이 절반 넘어도) 가장 짧은 간격 근처로 잰다
    var t = 0, skipped = [0].concat([1, 2, 2, 2, 1, 2, 2, 2, 1, 2].map(function (k) { t += k / 60; return t; }));
    eq(fps(skipped), 60, '건너뛴 60fps');
    var u = 0, odd = [0].concat([0.033, 0.033, 0.017, 0.033, 0.033, 0.033, 0.033].map(function (g) { u += g; return u; }));
    eq(S.snapFps(fps(odd)), 30, '혼자 짧은 간격 하나는 무시');
    var w = 0, jitter = [0].concat([0.033, 0.017, 0.050, 0.033, 0.017, 0.050, 0.033, 0.033, 0.033, 0.033, 0.033].map(function (g) { w += g; return w; }));
    eq(S.snapFps(fps(jitter)), 30, '일찍 · 늦게 흔들린 30fps 는 60 이 아님');
  });

  test('120fps: 골반 675 · 몸통 1031°/s 가 ±10% 안, 순서는 골반 › 몸통 › 손, 간격 40ms', async function () {
    var r = run({ fps: 120 });
    ok(r.ok, '분석 실패 ' + r.reason);
    near(r.metrics.pelvisPeak, 675, 67, '골반 피크');
    near(r.metrics.trunkPeak, 1031, 103, '몸통 피크');
    ok(r.metrics.pelvisPeak <= 675 && r.metrics.trunkPeak <= 1031, '평활은 피크를 키우지 않는다');
    eq(r.metrics.sequence.order, ['pelvis', 'trunk', 'hand'], '순서');
    eq(r.metrics.sequence.proximalToDistal, true, '몸 중심 → 바깥');
    near(r.metrics.sequence.pelvisToTrunkMs, 40, 9, '골반 → 몸통 간격');
    near(r.events.main / 120, 0.60, 0.02, '릴리스(손 최고 속도) 시점');
    near(r.events.plant / 120, 0.40, 0.04, '앞발 착지 시점');
    eq(r.quality.level, 'high', '신뢰도');
  });

  test('분리각 · 자세: 골격에서 직접 잰 값과 같다', async function () {
    var r = run({ fps: 120 }), best = 0, t, d;
    for (t = 0; t <= 0.6; t += 0.001) { d = P.pelvis.deg * step(t, P.pelvis.mid, P.pelvis.len) - P.trunk.deg * step(t, P.trunk.mid, P.trunk.len); if (d > best) best = d; }
    near(r.metrics.maxSeparation, best, 3, '최대 분리각');
    near(r.metrics.stride, 0.7 / 0.9 * 100, 6, '스트라이드(다리 길이 대비 %)');
    near(r.metrics.trunkTilt, 0, 1, '몸통 기울기');
    ok(r.metrics.leadKnee > 150 && r.metrics.leadKnee <= 180, '앞무릎 ' + r.metrics.leadKnee);
    // 포수 쪽에서 보면 40° 로 고정된 팔이 앞으로만 휘두르는 골격(던지는 쪽 = x) → 0.05초 가운데 값 ≈ 40°
    var slot40 = clip(120), s40, sh;
    slot40.forEach(function (f, i) { sh = f.world[12]; s40 = rad(40); f.world[16] = { x: 0.6 * Math.cos(rad(180 * step((i + 0.5) / 120, P.hand.mid, P.hand.len))), y: sh.y - 0.5 * Math.sin(s40), z: sh.z - 0.5 * Math.cos(s40), visibility: 1 }; });
    near(A.analyzeMotion({ frames: slot40, mode: 'pitch', hand: 'R', fps: 120, aspect: 1 }).metrics.armAngle, 40, 1, '릴리스 팔 각도(포수 시점)');
    eq(run({ fps: 30 }).metrics.armAngle, null, '50fps 미만은 팔 각도를 비운다(한 프레임 차이로 30~60° 바뀜)');
    // 같은 골격에서 손목 각만 바꾼다(포수 시점 deg(i) 로). 절반 미만이 튀면 가운데 값이 버티고, 프레임마다 제각각이면 비운다
    var bent = function (deg) { return slot40.map(function (f, i) { var w = f.world.slice(), a = rad(deg(i)); w[16] = Object.assign({}, w[16], { y: w[12].y - 0.5 * Math.sin(a), z: w[12].z - 0.5 * Math.cos(a) }); return { world: w, image: f.image }; }); };
    var armOf = function (deg) { return A.analyzeMotion({ frames: bent(deg), mode: 'pitch', hand: 'R', fps: 120, aspect: 1 }).metrics.armAngle; };
    near(armOf(function (i) { return i % 3 ? 40 : -40; }), 40, 1, '셋 중 하나만 튀면 가운데 값 40°');
    eq(armOf(function (i) { return -60 + (i * 47) % 130; }), null, '프레임마다 제각각이면 잴 수 없음');
    eq(armOf(function () { return 85; }), null, '사람 팔로 안 나오는 각(75° 넘음)은 인식 오류로 빼서 잴 수 없음');
    // 59.94fps 도 60fps 처럼 0.05초 안 4프레임을 쓴다 — 그중 한 프레임(릴리스)이 튀어도 남은 3개로 잰다
    [60, 59.94].forEach(function (fps) {
      var fr = clip(fps), rel = A.analyzeMotion({ frames: fr, mode: 'pitch', hand: 'R', fps: fps, aspect: 1 }).events.main;
      fr.forEach(function (f, i) { var w = f.world, a = rad(i === rel ? 85 : 40); w[16] = { x: 0.6 * Math.cos(rad(180 * step((i + 0.5) / fps, P.hand.mid, P.hand.len))), y: w[12].y - 0.5 * Math.sin(a), z: w[12].z - 0.5 * Math.cos(a), visibility: 1 }; });
      near(A.analyzeMotion({ frames: fr, mode: 'pitch', hand: 'R', fps: fps, aspect: 1 }).metrics.armAngle, 40, 1, fps + 'fps 한 프레임이 튀어도');
    });
    ok(typeof r.metrics.elbowAtPlant === 'number', '착지 팔꿈치');
    eq('headMove' in r.metrics, false, '투구에는 머리 이동이 없다');
    ok(typeof run({ fps: 120, mode: 'bat' }).metrics.headMove === 'number', '타격에는 머리 이동이 있다');
  });

  // 손 위치(analyze.js handSpot): 가짜 골격의 릴리스 손목 ≈ (0, −1.1) · 앞 발목 (0.7, 0.9) · 뒤 발목 (−0.2, 0.9)
  //  → 앞 거리 ≈ −0.7 · 높이 ≈ 2.0 (다리 길이로 나눈 값이라 비율로 본다). 타격은 두 손목 가운데 ≈ (0.05, −0.7) → −0.65 · 1.6
  test('손 위치: 릴리스 · 컨택의 앞 거리 · 높이(앞 발목 기준), 두 발이 붙어 앞쪽을 모르면 앞 거리만 비운다', async function () {
    var p = run({ fps: 120 }).metrics, b = run({ fps: 120, mode: 'bat', eventIndex: run({ fps: 120, mode: 'bat' }).events.unshifted }).metrics;   // 타격은 손이 가장 빠른 칸에서 잰다
    ok(p.releaseHeight > 0 && p.releaseFront < 0, '릴리스 ' + [p.releaseFront, p.releaseHeight]);
    near(p.releaseFront / p.releaseHeight, -0.35, 0.06, '릴리스 앞 거리 / 높이');
    near(b.contactFront / b.contactHeight, -0.41, 0.06, '컨택 앞 거리 / 높이');
    eq(['releaseFront' in b, 'contactFront' in p], [false, false], '투구 · 타격 키가 섞이지 않는다');
    var l = run({ fps: 120, hand: 'L', turn: -1 }).metrics;
    near(l.releaseFront / l.releaseHeight, p.releaseFront / p.releaseHeight, 0.02, '좌투도 같은 비율(다리 길이는 골반 방향 따라 조금 다르다)');
    ok(l.releaseHeight > 0 && l.releaseFront < 0, '좌투 부호');
    var together = clip(120).map(function (f) { var w = f.world.slice(); w[28] = Object.assign({}, w[27]); return { world: w, image: f.image }; });
    var t = A.analyzeMotion({ frames: together, mode: 'pitch', hand: 'R', fps: 120, aspect: 1 }).metrics;
    eq(t.releaseFront, null, '두 발목이 같은 자리면 앞 거리 없음');
    ok(typeof t.releaseHeight === 'number', '높이는 있다');
  });

  test('좌투 · 반대 방향으로 돌아도 값과 순서가 같다 (타깃 쪽 회전이 +)', async function () {
    var a = run({ fps: 120 }), b = run({ fps: 120, hand: 'L', turn: -1 });
    ok(b.ok, '분석 실패');
    near(b.metrics.pelvisPeak, a.metrics.pelvisPeak, 1, '골반 피크');
    near(b.metrics.maxSeparation, a.metrics.maxSeparation, 1, '분리각');
    eq(b.metrics.sequence.order, ['pelvis', 'trunk', 'hand'], '순서');
    ok(Math.min.apply(null, b.series.pelvisVel) > -30, '타깃 쪽 회전이 + 여야 한다');
  });

  test('한 손이 거의 안 움직이면 빠르기로 가린다: 안 움직인 손을 골랐으면 좌우가 바뀐 것 — 신뢰도 「낮음」 + otherHand (투구만)', async function () {
    var right = run({ fps: 120 });
    ok(right.quality.notes.indexOf('otherHand') < 0, '바르게 고르면 안 붙는다 ' + JSON.stringify(right.quality));
    // 좌투 골격을 우투로 분석 = 중견수 화면에서 엔진이 좌우를 바꿔 잡은 것과 같다
    var swapped = A.analyzeMotion({ frames: clip(120, 'L'), mode: 'pitch', hand: 'R', fps: 120, aspect: 1 });
    eq([swapped.quality.level, swapped.quality.notes.indexOf('otherHand') >= 0], ['low', true], '바뀌면 낮음 ' + JSON.stringify(swapped.quality));
    var bat = A.analyzeMotion({ frames: clip(120, 'L'), mode: 'bat', hand: 'R', fps: 120, aspect: 1 });
    ok(bat.quality.notes.indexOf('otherHand') < 0, '타격은 보지 않는다');
    ok(M.NOTE_TEXT.otherHand && M.NOTE_TEXT.wobbly, '안내 문장이 있다');
  });

  // 가짜 골격은 준비 자세에서 두 손이 어깨 11(왼쪽) 가까이 있다 = 좌타 모양. 옆에서 찍은 영상(view side)이다
  test('타격 좌 · 우(batSide): 준비 자세에서 손이 뒤 어깨 쪽 — 반대로 고르면 otherSide · 신뢰도 「낮음」, 준비 자세가 짧으면 보지 않는다', async function () {
    var base = gripped(clip(120)), long = [], i;
    for (i = 0; i < 72; i++) long.push(base[0]);   // 준비 자세 0.6초를 앞에 붙인다(임팩트 0.3초 전까지 0.9초)
    long = long.concat(base);
    var bat = function (frames, hand) { return A.analyzeMotion({ frames: frames, mode: 'bat', hand: hand, fps: 120, aspect: 1 }); };
    var wrong = bat(long, 'R'), right = bat(long, 'L');
    eq([wrong.view, wrong.quality.level, wrong.quality.notes.indexOf('otherSide') >= 0], ['side', 'low', true], '우타로 고르면 안내 ' + JSON.stringify(wrong.quality));
    eq(right.quality.notes.indexOf('otherSide'), -1, '좌타로 고르면 없다');
    eq(bat(base, 'R').quality.notes.indexOf('otherSide'), -1, '준비 자세 0.3초는 짧아 보지 않는다');
    eq(A.analyzeMotion({ frames: long, mode: 'pitch', hand: 'R', fps: 120, aspect: 1 }).quality.notes.indexOf('otherSide'), -1, '투구는 보지 않는다');
    ok(M.NOTE_TEXT.otherSide, '안내 문장이 있다');
  });

  // 앞 · 뒤에서 찍은 타자: 화면에서 두 발이 겹치고(view depth) 쥔 두 손이 골반보다 홈플레이트 쪽(plate = +1 오른쪽 | -1 왼쪽)
  //  · away = 얼굴이 카메라 반대쪽(포수 뒤에서 찍었다: 코가 귀보다 멀고 두 귀가 겹친다) · 아니면 정면(코가 가깝고 귀가 벌어진다)
  function depthView(frames, plate, away) {
    return frames.map(function (f) {
      var im = f.image.map(function (p) { return Object.assign({}, p); }), hipX = (im[23].x + im[24].x) / 2;
      im[27].x = im[28].x = hipX;
      im[15] = Object.assign({}, im[15], { x: hipX + 0.05 * plate, y: im[11].y }); im[16] = Object.assign({}, im[15]);
      im[0] = Object.assign({}, im[0], { z: away ? 0.02 : -0.02 });
      im[7] = Object.assign({}, im[0], { z: 0 }); im[8] = Object.assign({}, im[0], { x: im[0].x + (away ? 0 : 0.03), z: 0 });
      return { world: f.world, image: im };
    });
  }
  test('타격 좌 · 우(앞 · 뒤 영상): 포수 뒤에서 찍었으면 손이 오른쪽 = 우타 — 정면(투수 쪽) 영상은 고른 대로 둔다', async function () {
    var base = gripped(clip(120)), long = [], i;
    for (i = 0; i < 72; i++) long.push(base[0]);
    long = long.concat(base);
    var side = function (frames, hand) { var r = A.analyzeMotion({ frames: frames, mode: 'bat', hand: hand, fps: 120, aspect: 1 }); return [r.view, r.quality.notes.indexOf('otherSide') >= 0]; };
    eq(side(depthView(long, 1, true), 'L'), ['depth', true], '손이 오른쪽 · 포수 뒤 → 좌타로 고르면 안내');
    eq(side(depthView(long, 1, true), 'R'), ['depth', false], '우타로 고르면 없다');
    eq(side(depthView(long, -1, true), 'R'), ['depth', true], '손이 왼쪽 · 포수 뒤 → 우타로 고르면 안내');
    eq(side(depthView(long, 1, false), 'L'), ['depth', false], '정면이면 보지 않는다');
    eq(side(depthView(long, 1, false), 'R'), ['depth', false], '정면이면 보지 않는다(반대 손)');
  });

  // 우투(던지는 손 0.60초)의 글러브 손목(15)을 mid 초에 size 배 크기로 휘두른다(from = 시작 각도, -90 이면 아래 → 위) → hand 로 골랐을 때 otherHand 경고가 붙나
  var gloveWarns = function (mid, size, hand, fps, from) {
    var frames = clip(fps || 60).map(function (f, i) {
      var a = rad((from || 0) + 180 * step((i + 0.5) / (fps || 60), mid, 0.12)), w = f.world.slice();
      w[15] = { x: 0.6 * size * Math.cos(a), y: -0.5 - 0.6 * size * Math.sin(a), z: -0.1, visibility: 1 };
      return { world: w, image: f.image };
    });
    return A.analyzeMotion({ frames: frames, mode: 'pitch', hand: hand, fps: fps || 60, aspect: 1 }).quality.notes.indexOf('otherHand') >= 0;
  };
  var bothHands = function (mid, size, fps) { return [gloveWarns(mid, size, 'R', fps), gloveWarns(mid, size, 'L', fps)]; };

  test('던지는 손은 빠르기가 아니라 순서로 가린다 — 글러브 팔이 더 빨라도 먼저 움직였으면 바르게 고른 것', async function () {
    [0.9, 1, 1.4].forEach(function (size) {
      eq(bothHands(0.50, size), [false, true], '글러브 팔 ' + size + '배: 우투는 그대로 · 좌투로 고르면 알린다');
    });
  });

  test('살살 다듬기(boost.js)는 회전에만 쓴다 — 켜고 꺼도 손 속도 · 릴리스는 같고 회전 피크만 달라진다', async function () {
    var B = (await import('/js/motion/boost.js?v=1')).BOOST, on = run({ fps: 60 }), off;
    B.gentle = false;
    try { off = run({ fps: 60 }); } finally { B.gentle = true; }
    eq([on.events.main, on.series.handSpeed], [off.events.main, off.series.handSpeed], '손은 그대로');
    ok(on.metrics.trunkPeak > off.metrics.trunkPeak, '회전 꼭대기는 덜 깎는다: ' + [on.metrics.trunkPeak, off.metrics.trunkPeak]);
  });

  test('순서로 모를 때는 빠르기로 가린다: 두 손이 같은 때 · 한 손이 훨씬 빠름 · 0.5초 넘게 떨어짐', async function () {
    [60, 120].forEach(function (fps) {
      eq(gloveWarns(0.62, 0.8, 'R', fps), false, fps + 'fps: 거의 같은 때(0.02초)면 글러브가 조금 늦어도 경고 없음');
      eq(gloveWarns(0.70, 0.6, 'R', fps), false, fps + 'fps: 던지는 손이 훨씬 빠르면 글러브가 늦게 움직여도 경고 없음');
    });
    eq(bothHands(0.60, 1.4), [true, false], '같은 때인데 글러브 손이 1.4배 빠르면 좌우가 바뀐 것');
    eq(gloveWarns(0.75, 1, 'R', 60, -90), false, '공을 놓은 뒤 글러브를 위로 들면 늦어도 경고 없음');
    eq(gloveWarns(1.20, 0.9, 'R'), false, '글러브가 0.6초 뒤에 움직인 것은 다른 동작');
  });

  test('30fps: 회전 속도는 비우고(실제보다 낮게 나온다) 순서는 유지 · 「느린 영상」 안내가 붙는다', async function () {
    var r = run({ fps: 30 });
    ok(r.ok, '분석 실패');
    eq([r.metrics.pelvisPeak, r.metrics.trunkPeak], [null, null], '30fps 는 골반 · 몸통 회전 속도를 보여 주지 않는다');
    var inner = r.series.pelvisVel[r.events.pelvisPeak];
    ok(inner > 337 && inner < 675, '안에서 잰 골반 피크(낮게 나오지만 절반 이상) ' + inner);
    ok(run({ fps: 50 }).metrics.pelvisPeak > 0, '50fps 부터는 보여 준다(rules.js MIN_FPS)');
    ok(r.events.pelvisPeak <= r.events.trunkPeak && r.events.trunkPeak <= r.events.handPeak, '순서');
    eq([r.quality.level, r.quality.notes], ['mid', ['lowFps']], '신뢰도');
    near(r.metrics.sequence.resolutionMs, 33.3, 0.1, '한 프레임 간격');
  });

  test('사람이 안 잡힌 프레임 몇 개는 이어서 계산하고, 절반 넘게 없으면 분석하지 않는다', async function () {
    var f = clip(120), full = run({ fps: 120 });
    [40, 41, 55, 70].forEach(function (i) { f[i] = { world: null, image: null }; });
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 120 });
    ok(r.ok, '분석 실패');
    near(r.metrics.pelvisPeak, full.metrics.pelvisPeak, 40, '골반 피크');
    eq(r.metrics.sequence.order, ['pelvis', 'trunk', 'hand'], '순서');
    var gone = clip(120).map(function (x, i) { return i % 3 ? { world: null, image: null } : x; });
    eq(A.analyzeMotion({ frames: gone, mode: 'pitch', hand: 'R', fps: 120 }).reason, 'noPose', '사람 없음');
    eq(A.analyzeMotion({ frames: clip(120).slice(0, 5), mode: 'pitch', hand: 'R', fps: 120 }).reason, 'short', '너무 짧음');
  });

  test('던지는 손목이 한두 프레임만 보이면 손 속도 · 릴리스와 손목 숫자는 「측정 불가」, 회전 · 보폭은 그대로 · 신뢰도 「낮음」 + wristHidden', async function () {
    var full = run({ fps: 120 });
    eq(full.quality.wristSeen, 1, '다 보이면 1');
    ok(full.quality.notes.indexOf('wristHidden') < 0, '다 보이면 안내 없음');
    var hide = function (f, i) { return i === 30 || i === 90 ? f : { world: f.world.map(function (p, k) { return k === 16 ? Object.assign({}, p, { visibility: 0 }) : p; }), image: f.image }; };
    var r = A.analyzeMotion({ frames: clip(120).map(hide), mode: 'pitch', hand: 'R', fps: 120 });
    ok(r.ok && r.quality.wristSeen < 0.05, '손목 보인 비율 ' + r.quality.wristSeen);
    ok(r.quality.notes.indexOf('wristHidden') >= 0 && r.quality.level === 'low', '안내 · 낮음');
    ok(r.events.byTrunk && r.events.handPeak === null, '순간은 몸통 기준 · 손 피크 없음');
    eq(r.metrics.sequence.order, ['pelvis', 'trunk'], '회전 순서에서 손은 뺀다');
    ['releaseFront', 'releaseHeight', 'armAngle', 'elbowAtPlant', 'leadKnee', 'trunkTilt'].forEach(function (k) { eq(r.metrics[k], null, k + ' 비움'); });
    near(r.metrics.pelvisPeak, full.metrics.pelvisPeak, 40, '골반 피크 그대로');
    near(r.metrics.trunkPeak, full.metrics.trunkPeak, 60, '몸통 피크 그대로');
    near(r.metrics.stride, full.metrics.stride, 5, '보폭 그대로');
    ok(M.noteText('wristHidden', r.quality).indexOf('의 1%에서만') >= 0, '안내에 실제 비율(내림): ' + M.noteText('wristHidden', r.quality));
    var set = A.analyzeMotion({ frames: clip(120).map(hide), mode: 'pitch', hand: 'R', fps: 120, eventIndex: full.events.main });
    ok(!set.events.byTrunk && set.metrics.leadKnee !== null && set.metrics.releaseFront === null, '순간을 직접 정하면 그 순간 자세는 재고 손목 숫자만 비운다');
    ok(M.noteText('wristHidden', set.quality).indexOf('직접 고른 순간') >= 0 && M.noteText('wristHidden', set.quality).indexOf('앞 무릎') < 0, '직접 정했으면 순간 자세를 비웠다고 말하지 않는다');
    eq(M.momentName(r), '몸통 회전 최고', '몸통으로 어림한 순간은 릴리스라 부르지 않는다');
    // 글러브 손(15)이 크게 움직여 메운 던지는 손보다 빠르게 → 예전엔 「반대 손」 안내가 같이 떴다. 판별 값(gloveFaster)은 자동 좌우 바꾸기에 그대로 넘긴다
    var swing = clip(120).map(hide).map(function (f, i) { var a = rad(180 * step((i + 0.5) / 120, 0.5, 0.12)), w = f.world.slice(); w[15] = { x: 0.6 * Math.cos(a), y: -0.5 - 0.6 * Math.sin(a), z: -0.1, visibility: 1 }; return { world: w, image: f.image }; });
    var g = A.analyzeMotion({ frames: swing, mode: 'pitch', hand: 'R', fps: 120, aspect: 1 });
    eq([g.quality.notes.indexOf('wristHidden') >= 0, g.quality.notes.indexOf('otherHand') < 0, g.quality.gloveFaster], [true, true, true], '손목이 가려졌으면 「반대 손이 던진 것처럼」 안내는 없고 판별 값만 남긴다');
    var SP = await import('/js/motion/spread.js?v=53');
    eq(SP.rivalEvents(r), null, '메운 손 속도로 「후보가 둘」을 말하지 않는다');
    // 타격: 두 손목이 다 가려야 해당 — 한 손이라도 보이면 그대로
    var both = function (f, i) { return i === 30 || i === 90 ? f : { world: f.world.map(function (p, k) { return k === 15 || k === 16 ? Object.assign({}, p, { visibility: 0 }) : p; }), image: f.image }; };
    var bat = A.analyzeMotion({ frames: clip(120).map(both), mode: 'bat', hand: 'R', fps: 120 });
    ok(bat.ok && bat.quality.notes.indexOf('wristHidden') >= 0 && bat.events.byTrunk, '타격도 두 손목이 가려지면 측정 불가');
    ['contactFront', 'contactHeight', 'headMove', 'leadKnee'].forEach(function (k) { eq(bat.metrics[k], null, '타격 ' + k + ' 비움'); });
    var one = A.analyzeMotion({ frames: clip(120).map(hide), mode: 'bat', hand: 'R', fps: 120 });
    ok(one.ok && one.quality.wristSeen === 1 && one.quality.notes.indexOf('wristHidden') < 0, '타격은 한 손목만 보여도 그대로');
  });

  test('타격인데 손이 스윙만큼 빠르지 않으면(rules.js SWING_HAND_MIN) 임팩트를 고르지 않고 숫자를 비운다 — 직접 고르면 잰다 · 투구는 그대로', async function () {
    var X = await import('/js/motion/export.js?v=38'), R = await import('/js/motion/rules.js?v=22');
    var slow = function (o) { return A.analyzeMotion(Object.assign({ frames: gripped(clip(960)), mode: 'bat', hand: 'R', fps: 60 }, o)); };   // 16배 느린 몸짓
    var fast = A.analyzeMotion({ frames: gripped(clip(120)), mode: 'bat', hand: 'R', fps: 120 }), r = slow();
    ok(fast.series.handSpeed[fast.events.unshifted] > R.SWING_HAND_MIN && !fast.events.noSwing && fast.quality.notes.indexOf('noSwing') < 0, '스윙은 그대로');
    ok(r.series.handSpeed[r.events.main] < R.SWING_HAND_MIN, '손 속도 ' + r.series.handSpeed[r.events.main]);
    eq([r.ok, r.events.noSwing, r.quality.level, r.quality.notes[0], r.quality.momentLost], [true, true, 'low', 'noSwing', true], '막지 않고 알린다');
    M.metricList('bat').forEach(function (m) { eq(r.metrics[m.key], null, m.key + ' 비움'); });
    eq([M.sequenceLabel(r.metrics.sequence), M.momentName(r)], ['–', '움직임이 가장 빨랐던 때'], '순서 없음 · 임팩트라 부르지 않는다');
    var phases = X.sessionOf({ id: 1, at: '', mode: 'bat', hand: 'R', metrics: {} }, { result: r, n: 960 }).phases;
    ok(phases.every(function (p) { return p.time_s === null; }), '내보내기에도 순간이 없다');
    var set = slow({ eventIndex: r.events.main });
    ok(!set.events.noSwing && set.quality.notes.indexOf('noSwing') < 0 && typeof set.metrics.leadKnee === 'number', '직접 고르면 잰다');
    ok(!slow({ mode: 'pitch' }).events.noSwing, '투구는 보지 않는다');
  });

  test('읽을 때마다 순간이 0.3초 넘게 다르면(rules.js MOMENT_SPLIT_S) 신뢰도 「낮음」 + 그 순간들을 알린다', async function () {
    var SP = await import('/js/motion/spread.js?v=53'), q = { level: 'high', notes: ['oblique'] };
    eq(SP.momentQuality(q, 2, [2, 2.29, 1.75]), q, '0.3초 안이면 그대로');
    eq(SP.momentQuality(q, 2, []), q, '한 번만 읽었으면 그대로');
    var far = SP.momentQuality(q, 2, [2.05, 3.1, 3.15, 1]);
    eq([far.level, far.notes, far.splitAt], ['low', ['momentSplit', 'oblique'], [1, 2, 3.1]], '다른 순간들만 · 시간 순');
    ok(M.noteText('momentSplit', far).indexOf('순간이 한 곳으로 정해지지 않아서(1.00초 · 2.00초 · 3.10초) 신뢰도를') === 0, M.noteText('momentSplit', far));
    eq(SP.momentQuality(q, 2, [3], 8), q, '슬로모션은 실제 시간으로 본다');
    var RP = await import('/js/motion/report.js?v=55'), I = await import('/js/motion/insight.js?v=33');
    var log = [{ id: 2, mode: 'bat', hand: 'R', calc: A.ANALYSIS_V, metrics: { pelvisPeak: null } }, { id: 1, mode: 'bat', hand: 'R', calc: A.ANALYSIS_V, metrics: { pelvisPeak: 700 } }];
    eq(RP.pickRecords(log, { mode: 'bat', hand: 'R', range: null, metrics: { pelvisPeak: 650 } }, '', {}).prev.id, 1, '숫자가 없는 기록(스윙 없음)은 지난 기록으로 쓰지 않는다');
  });

  test('구간 가운데에서 선수가 0.1초 이상 안 보이면(rules.js SIGHT_GAP_S) 신뢰도 「낮음」 + 언제였는지 알린다', async function () {
    var SP = await import('/js/motion/spread.js?v=53'), q = { level: 'high', notes: ['oblique'] };
    // seen = 칸마다 보였나('1' · '0')
    var clip = function (seen, hz, times) { return { start: 1, hz: hz, times: times || null, frames: seen.split('').map(function (c) { return { world: c === '1' ? [] : null }; }) }; };
    var rule = function (seen, hz, slow, mode) { return SP.sightGapQuality(q, SP.sightGap(clip(seen, hz), 0, slow), mode || 'bat'); };
    eq([rule('1100011', 30).level, rule('110011', 30), rule('11111', 30)], ['low', q, q], '30fps 세 칸 = 0.1초부터');
    eq([rule('0000111', 30), rule('0000', 30)], [q, q], '맨 앞 빈칸은 세지 않는다');
    eq([rule('1100011', 30, 8), rule('1' + '0'.repeat(24) + '1', 30, 8).level], [q, 'low'], '슬로모션은 실제 시간으로 본다');
    var low = rule('10001100000011', 30);
    eq([low.notes, M.noteText('sightGap', low)], [['sightGap', 'oblique'], '중간에 선수가 0.20초 동안 안 보였어요(1.20~1.40초). 그 사이에 공이 맞았을 수 있으니 「순간 맞추기」에서 확인해 주세요. 지금 순간이 맞으면 가운데 그림을 눌러 주세요.'], '가장 긴 빈칸');
    eq(M.noteText('sightGap', { notes: ['sightGap'] }), '중간에 선수가 안 보였어요. 「순간 맞추기」에서 확인해 주세요. 지금 순간이 맞으면 가운데 그림을 눌러 주세요.', '시각을 모를 때');
    ok(M.noteText('sightGap', rule('1100011', 30, 1, 'pitch')).indexOf('그 사이에 공을 놓았을 수 있으니 「순간 맞추기」에서 확인해 주세요. 지금 순간이 맞으면 가운데 그림을 눌러 주세요.') > 0, '투구 문구');
    // 맨 뒤 빈칸: 30fps · 0번 장이 순간. 12장 뒤 = 0.4초(rules.js TAIL_GAP_AFTER_S)
    var tail = function (shown, hidden, main, slow, mode) { return SP.sightGapQuality(q, SP.sightGap(clip('1'.repeat(shown) + '0'.repeat(hidden), 30), main, slow), mode || 'bat'); };
    eq([tail(12, 3, 0).level, tail(13, 3, 0), tail(12, 2, 0), tail(13, 3, 1).level], ['low', q, q, 'low'], '순간 뒤 0.4초 안에서 시작해 끝까지 0.1초 이상이면 낮음');
    eq([tail(96, 24, 0, 8).level, tail(97, 24, 0, 8), tail(96, 23, 0, 8)], ['low', q, q], '맨 뒤 빈칸도 실제 시간으로');
    eq([M.noteText('sightGap', tail(12, 3, 0)), M.noteText('sightGap', tail(12, 3, 0, 1, 'pitch'))], ['bat', 'pitch'].map(function (m) {
      return '1.40초부터 끝까지 선수가 안 보였어요. 그 사이에 ' + (m === 'bat' ? '공이 맞았을' : '공을 놓았을') + ' 수 있으니 「순간 맞추기」에서 확인해 주세요. 지금 순간이 맞으면 가운데 그림을 눌러 주세요.'; }), '맨 뒤 문구');
    var uneven = SP.sightGap(clip('1100', 30, [1, 1.5, 2.25, 3.25]), 1, 2);
    eq([uneven.toEnd, uneven.from, uneven.seconds.toFixed(3)], [true, 2.25, '0.517'], '장마다의 시각과 느린 배율이 함께 있어도 맨 뒤 빈칸을 잰다');
    var both = clip('1100011111000', 30), which = function (main) { var r = SP.sightGapQuality(q, SP.sightGap(both, main), 'bat'); return [r.notes.length, Boolean(r.gap.toEnd)]; };
    eq([which(1), which(9)], [[2, false], [2, true]], '둘 다 걸리면 순간에 더 가까운 쪽 하나만');
    eq(SP.longestGap(clip('101', 30, [1, 1.5, 2.25])), { from: 1.5, to: 2.25, seconds: 0.75 }, '칸마다의 시각으로 잰다');
  });

  test('순간 찾기 채점(tests/bench/moment-report.mjs): 정답 파일 모양 · 허용 오차 · 앱의 시각을 장이 시작하는 시각으로', async function () {
    var B = await import('/tests/bench/moment-report.mjs'), key = await (await fetch('/tests/bench/moment-answers.json')).json();
    var clips = Object.keys(key.clips);
    eq([clips.length, key.tolerance], [70, 0.15], '정답 70개');
    ok(clips.every(function (k) { var c = key.clips[k]; return (c.mode === 'bat' || c.mode === 'pitch') && Array.isArray(c.at) && c.at.every(function (t) { return t > 0 && t < 10; }); }), '칸마다 mode · at');
    var row = function (at, notes) { return { clip: 'C:/v/am/x.mp4', mode: 'bat', hz: 25, quality: { level: 'low', notes: notes || [] }, diag: 'start: s=0 · clip=5\nmoment: s=207.1 · at=' + at + ' · picked=자동' }; };
    var off = function (at, answers) { return Math.round(B.judge(row(at), { mode: 'bat', at: answers }, 0.15).off * 1000); };
    eq([off(2.02, [2]), off(1.98, [2]), off(2.1, [1, 2.2, 3])], [0, -40, -120], '반 칸(0.02초)을 빼고 견준다 · 음수 = 앱이 이름 · 가장 가까운 정답');
    eq([B.judge(row(2.16), { mode: 'bat', at: [2] }, 0.15).verdict, B.judge(row(2.18), { mode: 'bat', at: [2] }, 0.15).verdict], ['맞음', '틀림'], '0.14초 · 0.16초');
    eq([B.judge(row(2), { mode: 'bat', at: [] }, 0.15).verdict, B.judge(row(2), { mode: 'pitch', at: [2] }, 0.15).verdict], ['없음', '틀림'], '스윙 없음 · 투수를 타자로 읽음');
    eq(B.score([Object.assign(row(2), { diag: '' })], { tolerance: 0.15, clips: { 'am/x': { mode: 'bat', at: [2] } } }).missing, ['am/x'], '순간이 안 적힌 옛 결과는 세지 않는다');
    eq(B.score([row(2, ['noSwing'])], { tolerance: 0.15, clips: { 'am/x': { mode: 'bat', at: [] }, 'am/y': { mode: 'bat', at: [] } } }), { list: [{ key: 'am/x', mode: 'bat', verdict: '없음', off: null, level: 'low', rules: ['noSwing'] }], apart: [], missing: ['am/y'] }, '못 잰 영상을 따로 센다');
    var apart = B.score([row(2)], { tolerance: 0.15, clips: { 'am/x': { mode: 'bat', at: [2], apart: '까닭' } } });
    eq([apart.list.length, apart.apart[0].why, apart.apart[0].verdict], [0, '까닭', '맞음'], '순간이 하나로 정해지지 않는 영상은 세지 않는다');
  });

  test('선수가 너무 작게 찍혔으면 숫자는 그대로 · 신뢰도 「낮음」 + tiny — 세로 영상은 짧은 변으로 · 순간을 직접 정하면 안 붙는다', async function () {
    var shrink = function (k) {
      return clip(120).map(function (f) {
        return { world: f.world, image: f.image.map(function (p) { return Object.assign({}, p, { x: 0.5 + (p.x - 0.5) * k, y: 0.5 + (p.y - 0.5) * k }); }) };
      });
    };
    var of = function (k, more) { return A.analyzeMotion(Object.assign({ frames: shrink(k), mode: 'pitch', hand: 'R', fps: 120, aspect: 1 }, more)); };
    var tiny = function (r) { return r.quality.notes.indexOf('tiny') >= 0; };
    var big = of(1), far = of(0.3);   // 몸통 길이 = 화면 높이의 0.15 · 0.045
    eq([big, of(0.5), far].map(tiny), [false, false, true], '몸통 0.15 · 0.075 · 0.045');
    eq([big.quality.level, far.quality.level], ['high', 'low'], '신뢰도');
    eq(far.metrics.trunkPeak, big.metrics.trunkPeak, '숫자는 그대로');
    ok(tiny(of(0.3, { mode: 'bat' })), '타격도');
    eq(tiny(of(0.3, { aspect: 9 / 16 })), false, '세로 영상: 같은 화소 크기면 안 붙는다');
    eq(tiny(of(0.3, { eventIndex: far.events.main })), false, '직접 정한 순간');
    ok(M.NOTE_TEXT.tiny, '안내 문구');
  });

  test('쪼그려 앉은 사람(포수)을 읽었으면 숫자는 그대로 · 신뢰도 「낮음」 + squat (타격 · 투구 모두, 한쪽 다리만 들면 아니다)', async function () {
    var lift = function (knees) { return clip(120).map(function (f) { var im = f.image.map(function (p) { return Object.assign({}, p); }); knees.forEach(function (k) { im[k].y = im[k - 2].y + 0.02; }); return { world: f.world, image: im }; }); };
    var bat = function (frames, mode) { return A.analyzeMotion({ frames: frames, mode: mode || 'bat', hand: 'R', fps: 120, aspect: 1 }); };
    var stand = bat(clip(120)), squat = bat(lift([25, 26]));
    ok(stand.quality.notes.indexOf('squat') < 0, '서 있으면 아니다');
    eq([squat.quality.level, squat.quality.notes.indexOf('squat') >= 0], ['low', true], '쪼그림');
    eq(squat.metrics.trunkPeak, stand.metrics.trunkPeak, '숫자는 그대로');
    ok(bat(lift([25])).quality.notes.indexOf('squat') < 0, '한쪽 다리만');
    ok(bat(lift([25, 26]), 'pitch').quality.notes.indexOf('squat') >= 0, '투구도 — 포수를 읽은 것');
    ok(M.NOTE_TEXT.squat, '안내 문구');
  });

  test('타격인데 스윙 전 발목이 거의 안 보이면(가려짐 · 화면 밖 — 일어선 포수 · 카메라 앞 심판) 숫자는 그대로 · 신뢰도 「낮음」 + legsHidden (한쪽만 보여도 · 투구면 아니다)', async function () {
    var hide = function (ankles, vis) { return gripped(clip(120)).map(function (f) { var im = f.image.map(function (p) { return Object.assign({}, p); }); ankles.forEach(function (k) { im[k].visibility = vis; }); return { world: f.world, image: im }; }); };
    var bat = function (frames, mode) { return A.analyzeMotion({ frames: frames, mode: mode || 'bat', hand: 'R', fps: 120, aspect: 1 }); };
    var stand = bat(gripped(clip(120))), hidden = bat(hide([27, 28], 0.3));
    eq([hidden.quality.level, hidden.quality.notes.indexOf('legsHidden') >= 0], ['low', true], '다리 가림');
    eq(hidden.metrics.trunkPeak, stand.metrics.trunkPeak, '숫자는 그대로');
    ok(bat(hide([27, 28], 0.6)).quality.notes.indexOf('legsHidden') < 0, '0.6 이면 보임(시연 영상 0.82~0.85)');
    ok(bat(hide([27], 0.1)).quality.notes.indexOf('legsHidden') < 0, '한쪽 발목만 가림');
    ok(bat(hide([27, 28], 0.1), 'pitch').quality.notes.indexOf('legsHidden') < 0, '투구');
    ok(M.NOTE_TEXT.legsHidden, '안내 문구');
  });

  test('타격인데 읽는 내내 방망이를 거의 안 쥐었으면(옆 심판 · 포수) 숫자는 그대로 · 신뢰도 「낮음」 + noGrip (20% 넘게 쥐었거나 · 투구면 아니다)', async function () {
    // share = 두 손목을 모은 프레임 비율(앞쪽부터), 나머지 프레임은 손목을 어깨 넓이 두 배로 벌린다
    var hands = function (share) { var all = clip(120); return all.map(function (f, i) { var im = f.image.map(function (p) { return Object.assign({}, p); }); var together = i < share * all.length; var cx = (im[11].x + im[12].x) / 2, w = Math.abs(im[11].x - im[12].x) * 2 + 0.2; im[15].x = together ? cx : cx - w; im[16].x = together ? cx + 0.005 : cx + w; im[16].y = im[15].y; return { world: f.world, image: im }; }); };
    var bat = function (frames, mode) { return A.analyzeMotion({ frames: frames, mode: mode || 'bat', hand: 'R', fps: 120, aspect: 1 }); };
    var none = bat(hands(0)), some = bat(hands(0.3));
    eq([none.quality.level, none.quality.notes.indexOf('noGrip') >= 0], ['low', true], '한 번도 안 쥠(심판)');
    eq(none.metrics.trunkPeak, some.metrics.trunkPeak, '숫자는 그대로');
    ok(some.quality.notes.indexOf('noGrip') < 0, '30% 쥠 = 타자(가장 적은 타자 0.28)');
    ok(bat(hands(0.1)).quality.notes.indexOf('noGrip') >= 0, '10% 쥠 = 심판 · 포수(0.01~0.12)');
    ok(bat(hands(0), 'pitch').quality.notes.indexOf('noGrip') < 0, '투구');
    // 스윙이 맨 앞인 영상: 임팩트는 0.2초, 0.6초까지만 쥐고 그 뒤 4초 넘게 손을 벌린다 — 전체로 세면 12% 다
    var early = hands(0.6).concat(hands(0), hands(0), hands(0), hands(0));
    var hit = A.analyzeMotion({ frames: early, mode: 'bat', hand: 'R', fps: 120, aspect: 1, eventIndex: 24 });
    ok(hit.quality.notes.indexOf('noGrip') < 0, '친 뒤의 손은 안 센다');
    ok(M.NOTE_TEXT.noGrip, '안내 문구');
  });

  test('방망이를 안 쥔 사람의 발이 읽은 내내 거의 화면 밖이면(카메라 바로 앞 심판) noGrip 대신 blocked — 감싸도 못 읽는다고 알린다', async function () {
    // share = 발끝이 화면 아래로 나간 프레임 비율(앞쪽부터), 손은 늘 벌린다. 발목을 내리면 쪼그려 앉은 사람(squat)이 된다
    var hands = function (share) { var all = clip(120); return all.map(function (f, i) { var im = f.image.map(function (p) { return Object.assign({}, p); }); var cx = (im[11].x + im[12].x) / 2, w = Math.abs(im[11].x - im[12].x); im[15].x = cx - w; im[16].x = cx + w; if (i < share * all.length) im[31].y = im[32].y = 1.05; return { image: im, world: f.world }; }); };
    var bat = function (frames) { return A.analyzeMotion({ frames: frames, mode: 'bat', hand: 'R', fps: 120, aspect: 1 }); };
    var near = bat(hands(0.64)), far = bat(hands(0.33));
    eq([near.quality.level, near.quality.notes.indexOf('blocked') >= 0, near.quality.notes.indexOf('noGrip') < 0], ['low', true, true], '발이 64% 화면 밖(back_20 심판)');
    ok(far.quality.notes.indexOf('noGrip') >= 0 && far.quality.notes.indexOf('blocked') < 0, '33% 면 여느 noGrip');
    ok(A.NOT_BATTER.indexOf('blocked') >= 0, '타자를 다시 찾는다');
    ok(M.NOTE_TEXT.blocked, '안내 문구');
  });

  test('방망이를 안 쥔 뼈대가 읽은 내내 거의 거꾸로 서 있으면(카메라 앞 심판과 엉킨 뼈대 · 폰 back_20) noGrip 대신 blocked', async function () {
    // share = 어깨를 골반 아래로 내린 프레임 비율(앞쪽부터), 손은 늘 벌린다
    var flip = function (share) { var all = clip(120); return all.map(function (f, i) { var im = f.image.map(function (p) { return Object.assign({}, p); }); var cx = (im[11].x + im[12].x) / 2, w = Math.abs(im[11].x - im[12].x); im[15].x = cx - w; im[16].x = cx + w; if (i < share * all.length) im[11].y = im[12].y = Math.max(im[23].y, im[24].y) + 0.05; return { image: im, world: f.world }; }); };
    var bat = function (frames) { return A.analyzeMotion({ frames: frames, mode: 'bat', hand: 'R', fps: 120, aspect: 1 }); };
    var tangled = bat(flip(0.75)), few = bat(flip(0.45));
    ok(tangled.quality.notes.indexOf('blocked') >= 0 && tangled.quality.notes.indexOf('noGrip') < 0, '거꾸로 75%(폰 back_20)');
    ok(few.quality.notes.indexOf('noGrip') >= 0 && few.quality.notes.indexOf('blocked') < 0, '45% 면 여느 noGrip');
    ok(M.NOTE_TEXT.blocked.indexOf('선수 고르기') >= 0, '타자가 보이면 감싸라고도 알린다(가렸는지는 모른다)');
  });

  test('가만히 선 영상: 회전이 없다고 알리고 신뢰도를 낮춘다 (순서를 믿으라고 하지 않는다)', async function () {
    var still = [], i;
    for (i = 0; i < 60; i++) still.push(pose(0, 'R', 1));
    var r = A.analyzeMotion({ frames: gripped(still), mode: 'bat', hand: 'R', fps: 60 });
    ok(r.ok, '분석 실패');
    eq([r.quality.level, r.quality.notes], ['low', ['noSwing', 'noRotation']], '신뢰도');
    ok(M.NOTE_TEXT.noRotation, '안내 문구');
  });

  test('관절이 순간 뒤집힌 프레임(좌우 엉덩이 · 어깨가 바뀜)은 빼고 계산해 피크가 부풀지 않는다', async function () {
    var f = clip(120), clean = run({ fps: 120 }), swap = function (w, a, b) { var t = w[a]; w[a] = w[b]; w[b] = t; };
    [50, 58, 59, 66].forEach(function (i) { swap(f[i].world, 23, 24); swap(f[i].world, 11, 12); });
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 120 });
    ok(r.ok, '분석 실패');
    near(r.metrics.pelvisPeak, clean.metrics.pelvisPeak, clean.metrics.pelvisPeak * 0.1, '골반 피크');
    near(r.metrics.trunkPeak, clean.metrics.trunkPeak, clean.metrics.trunkPeak * 0.1, '몸통 피크');
    ok(r.metrics.trunkPeak < 2500, '한계를 넘는 피크 ' + r.metrics.trunkPeak);
    eq(clean.quality.jumpRatio, 0, '깨끗한 영상은 뺀 프레임이 없다');
    ok(r.quality.jumpRatio > 0 && r.quality.jumpRatio < 0.1, '뺀 비율 ' + r.quality.jumpRatio);
    var d = A.dropJumps([0, 2, 181, 4, null, 6], 120);
    eq([d.values, d.jump], [[0, 2, null, 4, null, 6], [false, false, true, false, false, false]], 'dropJumps');
    var many = A.dropJumps([0, 180, 180, 180, 180, 180, 180, 180], 120);
    eq(many.values[6], 180, '연달아 튀면 실제 자세로 받아들인다');
    // 몇 프레임 뒤집혔다 돌아오면 통째로 뺀다(k1.mp4 골반 · 30fps). 앞 값과만 견주면 -12 부터는 두 칸 사이로 나눠 재서 남았다
    var flip = A.dropJumps([-148, -149, -150, -152, -23, -12, -11, -10, -104, -113, -120, -125], 30);
    eq(flip.values, [-148, -149, -150, -152, null, null, null, null, -104, -113, -120, -125], '튀었다 돌아온 네 프레임');
    eq(flip.jump.filter(Boolean).length, 4, '뺀 표시');
    var gapFlip = A.dropJumps([-148, -149, -150, -152, null, -23, null, -12, -104, -113, -120, -125], 30);
    eq(gapFlip.values, [-148, -149, -150, -152, null, null, null, null, -104, -113, -120, -125], '빈 프레임 바로 뒤 튐도');
    var before = [-140, -141, -142, -143, -144, -145, -146, -147, -148, -150];
    var longFlip = A.dropJumps(before.concat([-23, -12, -11, -10, -9, -8], [-104, -113, -120, -125]), 30);
    eq(longFlip.values, before.concat([null, null, null, null, null, null], [-104, -113, -120, -125]), '5프레임보다 긴 뒤집힘도');
    // 뒤집힌 쪽이 양옆을 합친 것보다 길면 어느 쪽이 맞는지 모르므로 빼지 않는다
    var major = A.dropJumps([-150, -152, -23, -12, -11, -10, -9, -104], 30);
    eq(major.values.slice(3, 7), [-12, -11, -10, -9], '뒤집힌 쪽이 더 길면 그대로');
    var drop = A.dropJumps([0, 30, null, 90, 120, null, 180, 210], 30);
    eq(drop.values, [0, 30, null, 90, 120, null, 180, 210], '빈칸을 건넌 빠른(900°/s) 실제 회전은 그대로');
    var turn = A.dropJumps([0, 30, 60, 90, 115, 140, 160, 175, 170], 30);
    eq(turn.values, [0, 30, 60, 90, 115, 140, 160, 175, 170], '빠르지만(900°/s) 이어지는 회전은 그대로');
    ok(M.noteText('jumpy', { jumpRatio: 0.2, windowValid: 1 }).indexOf('20%') >= 0, '안내 문구');
  });

  test('빠르게 도는 중 · 구간 처음과 끝 · 긴 빈칸 너머의 뒤집힘도 빼고, 구간 처음 · 끝 옆의 실제 스윙은 남긴다', async function () {
    var wrap = function (d) { return ((d + 540) % 360) - 180; };
    var ramp = function (n, v0, per) { var out = []; for (var i = 0; i < n; i++) out.push(wrap(v0 + per * i)); return out; };
    var flip = function (v, a, b) { return v.map(function (x, i) { return i >= a && i < b && x !== null ? wrap(x + 180) : x; }); };
    var blank = function (v, a, b) { return v.map(function (x, i) { return i >= a && i < b ? null : x; }); };
    var fps = 30;
    // 1000°/s 로 도는 중 4프레임 뒤집힘: 돌아온 값이 처음 값과 멀어져(165°) 「돌아왔다」로 못 봤다
    var spin = ramp(40, -170, 33.3);
    eq(A.dropJumps(flip(spin, 20, 24), fps).values, blank(spin, 20, 24), '빠르게 도는 중');
    // 처음 · 끝에 붙은 3프레임 뒤집힘(돌아올 곳이 없다)
    var slow = ramp(40, -100, 3);
    eq(A.dropJumps(flip(slow, 0, 3), fps).values, blank(slow, 0, 3), '처음');
    eq(A.dropJumps(flip(slow, 37, 40), fps).values, blank(slow, 37, 40), '끝');
    // 빈 프레임 5개 너머 4프레임 뒤집힘
    var gap = blank(slow, 15, 20);
    eq(A.dropJumps(flip(gap, 20, 24), fps).values, blank(gap, 20, 24), '긴 빈칸 너머');
    // 구간 처음 바로 뒤의 실제 스윙(k2.mp4 몸통): 처음 12프레임을 뒤집힘으로 보고 지우면 안 된다 · 거꾸로 두면 끝 쪽
    var k2 = [-133, -130, -130, -135, -135, -137, -138, -137, -132, -125, -120, -118, -20, -12, -16, -17, -9, -6, -8];
    eq(A.dropJumps(k2, fps).values.slice(0, 12), k2.slice(0, 12), '처음 옆 스윙');
    var k2r = k2.slice().reverse();
    eq(A.dropJumps(k2r, fps).values.slice(8), k2r.slice(8), '끝 옆 스윙(튄 첫 프레임 하나는 원래대로 뺀다)');
    // 빈칸 하나를 건넌 실제 회전(1500°/s · 60fps)은 처음 · 끝에서도 그대로
    var fast = ramp(40, -100, 25);
    eq(A.dropJumps(blank(fast, 3, 4), 60).values, blank(fast, 3, 4), '처음 쪽 빈칸 너머 실제 회전');
    eq(A.dropJumps(blank(fast, 36, 37), 60).values, blank(fast, 36, 37), '끝 쪽 빈칸 너머 실제 회전');
  });

  test('회전 속도가 사람 몸으로 나오기 어려운 값이면(rules.js SPIN_MAX) 두 회전 속도를 비우고 알린다', async function () {
    var keep = P.pelvis.len, keepT = P.trunk.len;
    P.pelvis.len = 0.03; P.trunk.len = 0.03;
    var r;
    try { r = run({ fps: 240 }); } finally { P.pelvis.len = keep; P.trunk.len = keepT; }
    ok(r.ok, '분석 실패');
    ok(r.quality.notes.indexOf('tooFast') >= 0, '안내 ' + JSON.stringify(r.quality.notes));
    eq([r.metrics.pelvisPeak, r.metrics.trunkPeak], [null, null], '골반 · 몸통 회전 속도');
    ok(r.series.pelvisVel[r.events.pelvisPeak] > 1000, '시계열에는 그대로 남는다(그래프는 chart.js 가 막는다)');
    ok(M.NOTE_TEXT.tooFast, '안내 문구');
    eq(run({ fps: 120 }).quality.notes.indexOf('tooFast'), -1, '정상 속도에는 붙지 않는다');
  });

  test('자동 임팩트 · 릴리스는 사람을 못 찾은 프레임을 고르지 않는다', async function () {
    var f = clip(120), full = run({ fps: 120 }), m = full.events.main;
    f[m] = { world: null, image: null };
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 120 });
    ok(r.ok, '분석 실패');
    ok(r.events.main !== m && f[r.events.main].world, '빈 프레임(' + m + ')을 골랐다: ' + r.events.main);
    ok(Math.abs(r.events.main - m) <= 2, '원래 자리 근처여야 한다: ' + r.events.main + ' vs ' + m);
  });

  // 손목(16)을 a~b-1 프레임 동안 놓치게 한다 · at 부터 2프레임 손목을 d 만큼 옮긴다(다시 잡은 직후 위치가 흔들림)
  var hideWrist = function (f, a, b) { for (var i = a; i < b; i++) f[i].world[16] = Object.assign({}, f[i].world[16], { visibility: 0.2 }); };
  var joltWrist = function (f, at, d) { for (var i = at; i < at + 2; i++) f[i].world[16] = Object.assign({}, f[i].world[16], { x: f[i].world[16].x + d }); };

  test('손목을 0.2초 이상 놓쳤다 다시 잡은 직후 튄 속도는 릴리스로 고르지 않고, 릴리스 직전에 손이 나타난 경우는 그대로 고른다', async function () {
    var m = run({ fps: 120 }).events.main;
    var a = clip(120); hideWrist(a, 80, 106); joltWrist(a, 107, 2.5);           // 팔로스루에서 놓침 → 다시 잡은 자리의 속도가 릴리스보다 빠르다
    var ra = A.analyzeMotion({ frames: a, mode: 'pitch', hand: 'R', fps: 120 });
    ok(Math.max.apply(null, ra.series.handSpeed.slice(100, 112)) > ra.series.handSpeed[m], '준비: 다시 잡은 자리가 더 빨라야 한다');
    eq(ra.events.main, m, '다시 잡은 직후가 아니라 실제 릴리스');
    var b = clip(120); hideWrist(b, 36, 68);                                    // 팔이 가려졌다 릴리스 직전에 나타남 — 다른 봉우리가 없다
    near(A.analyzeMotion({ frames: b, mode: 'pitch', hand: 'R', fps: 120 }).events.main, m, 1, '릴리스 직전에 나타나도 릴리스(메운 칸 때문에 한 프레임은 밀릴 수 있다)');
    var c = clip(120); hideWrist(c, 30, 56);                                    // 릴리스 0.13초 전에 나타남 — 흔들린 칸 바로 뒤는 봉우리의 내리막
    near(A.analyzeMotion({ frames: c, mode: 'pitch', hand: 'R', fps: 120 }).events.main, m, 1, '내리막을 릴리스로 고르지 않는다');
  });

  // 손목(16)을 c 프레임 가운데로 잠깐 x 로 d 만큼 튕긴다(와인드업 · 다리 들 때 손이 한 번 휙 움직인 것처럼)
  var flickWrist = function (f, c, d) {
    for (var i = c - 8; i <= c + 8; i++) {
      var g = Math.exp(-Math.pow((i - c) / 3, 2) / 2);
      f[i].world[16] = Object.assign({}, f[i].world[16], { x: f[i].world[16].x + d * g });
    }
  };

  test('손 속도 봉우리가 둘(비율 0.8↑ · 0.3초↑ 떨어짐)인지 가린다', async function () {
    var h = [0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 4.5, 0, 0];                        // 10fps: 0.2초 · 1.0초 봉우리
    eq(A.handPeaks(h).slice(0, 2), [2, 10], '높은 순서');
    eq(A.rivalOf(h, 2, 10), 10, '0.9배 · 0.8초 떨어짐 → 후보 둘');
    eq(A.rivalOf(h.map(function (v, i) { return i === 10 ? 3.5 : v; }), 2, 10), -1, '0.7배면 후보 하나');
    eq(A.rivalOf([0, 0, 5, 0, 0, 0, 4.9, 0, 0], 2, 20), -1, '0.2초만 떨어지면 같은 동작');
  });

  test('투구 릴리스는 뒤 봉우리로 차례로 옮긴다: 봉우리 셋 · 0.7배 · 쓸 수 없는 칸 · 동률', async function () {
    var three = [0, 0, 8, 0, 0, 0, 0, 7.9, 0, 0, 0, 0, 7.7, 0, 0];             // 10fps: 와인드업 0.2초 · 다리 들기 0.7초 · 릴리스 1.2초
    eq(A.laterPeak(three, 2, 10), 12, '봉우리 셋이어도 릴리스까지');
    eq(A.laterPeak(three, 7, 10), 12, '다리 들기에서 시작해도 릴리스');
    eq(A.laterPeak(three.map(function (v, i) { return i === 12 ? 5 : v; }), 2, 10), 7, '0.7배 이하 봉우리로는 안 옮긴다');
    eq(A.laterPeak(three, 2, 10, function (k) { return k !== 12; }), 7, '흔들린 칸은 건너뛴다');
    eq(A.laterPeak([0, 0, 8, 0, 0, 0, 0, 7, 7, 0, 0, 0], 2, 10), 7, '같은 값 두 프레임이면 앞 프레임');
    eq(A.laterPeak(three, -1, 10), -1, '못 고른 경우 그대로');
    eq(A.laterPeak([0, 0, 8, 0, 0, 0, 0, 6.5, 0, 0, 0, 0, 5.2, 0, 0], 2, 10), 7, '기준은 처음 봉우리의 0.8배 — 점점 느린 봉우리로 계속 가지 않는다');
  });

  test('투구: 릴리스 0.3초 넘게 앞에 더 빠른 손 봉우리(와인드업)가 있어도 뒤 봉우리를 고른다 · 타격은 몸통이 돈 쪽(swingImpact)', async function () {
    var m = run({ fps: 120 }).events.main, f = clip(120);
    flickWrist(f, 24, 1.3);
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 120 }), h = r.series.handSpeed;
    var early = A.handPeaks(h).filter(function (k) { return Math.abs(k - 24) <= 4; })[0];
    ok(early !== undefined && h[early] > h[m] && h[m] >= 0.8 * h[early], '준비: 앞 봉우리가 조금 더 빠르다 — ' + [early, h[early], m, h[m]].join(' / '));
    eq(r.events.main, m, '투구는 뒤 봉우리 = 릴리스');
    var bat = A.analyzeMotion({ frames: f, mode: 'bat', hand: 'R', fps: 120 });
    near(bat.events.unshifted, m, 1, '타격도 몸통이 돌지 않은 손목 튐이 아니라 스윙(2026-12-13 전에는 가장 빠른 곳 = ' + early + ')');
    near(bat.events.handPeak, m, 1, '손 피크도 스윙 — 손목 튐이면 순서가 「손이 먼저」가 된다');
    eq(bat.metrics.sequence.proximalToDistal, true, '순서는 골반 › 몸통 › 손');
    var late = clip(120); flickWrist(late, 110, 1.15);                  // 스윙보다 조금 느린 손목 튐이 몸통이 멈춘 뒤 0.3초 넘어
    var lr = A.analyzeMotion({ frames: late, mode: 'bat', hand: 'R', fps: 120 });
    near(A.rivalOf(lr.series.handSpeed, lr.events.unshifted, 120), 110, 4, '준비: 뒤 손목 튐이 겨루는 후보');
    near(lr.events.unshifted, m, 1, '겨루는 후보가 있어도 몸통이 돈 스윙을 그대로 둔다');
  });

  // 옆 30fps 실내 스윙(2026-12-14): 스윙 뒤 마무리 손이 더 빨라(스윙이 0.76배) 후보 기준 0.8 에 못 들었고 꼬임이 0 이 됐다
  //  · 뒤 절반은 보수적으로 두는 동작을 고정한다(가짜 영상의 스윙은 72 지만, 몸통이 SWING_TURN_MIN 보다 덜 돌면 느린 후보로 옮기지 않는다)
  test('타격: 스윙보다 빠른 마무리 손 — 스윙이 0.6배 이상이고 몸통이 크게 돌았으면 스윙, 몸통이 조금만 돌았으면 그대로', async function () {
    var long = function () { var out = [], i; for (i = 0; i < 156; i++) out.push(pose((i + 0.5) / 120, 'R', 1)); return out; };   // 1.3초
    var m = run({ fps: 120 }).events.main, f = long();
    flickWrist(f, 130, 1.65);                                            // 스윙이 마무리 손의 약 0.7배
    var r = A.analyzeMotion({ frames: f, mode: 'bat', hand: 'R', fps: 120 }), h = r.series.handSpeed, top = A.handPeaks(h)[0];
    ok(Math.abs(top - 130) <= 8 && h[m] < 0.8 * h[top] && h[m] >= 0.6 * h[top], '준비: 마무리 손이 가장 빠르고 스윙은 0.6~0.8배 — ' + [top, (h[m] / h[top]).toFixed(2)]);
    near(r.events.unshifted, m, 1, '몸통이 크게 돈 스윙');
    near(r.events.handPeak, m, 1, '손 피크도 스윙');
    ok(r.metrics.maxSeparation > 0, '꼬임을 스윙 앞에서 잰다(예전에는 0) — ' + r.metrics.maxSeparation);
    var keep = P.trunk, keepP = P.pelvis, small;
    P.trunk = { deg: 30, mid: 0.54, len: 0.16 }; P.pelvis = { deg: 20, mid: 0.50, len: 0.20 };
    try { small = long(); } finally { P.trunk = keep; P.pelvis = keepP; }
    flickWrist(small, 130, 1.65);
    var rs = A.analyzeMotion({ frames: small, mode: 'bat', hand: 'R', fps: 120 });
    eq(rs.events.unshifted, A.handPeaks(rs.series.handSpeed)[0], '몸통이 조금만 돌았으면(흔들린 영상) 가장 빠른 곳 그대로');
  });

  // 철망 너머 30fps 스윙(2026-12-18): 스윙 전 한쪽 손목이 튀어 가장 빠르고, 진짜 스윙은 손목을 놓쳐 느렸다 → 0.4초 일찍 골랐다
  //  · 120fps 로 만든다 — 30fps 는 몸통 꼭대기가 깎여(730°/s) 문턱 SWING_TRUNK 아래라 이 가짜 스윙으로는 규칙이 안 걸린다
  test('타격: 몸통이 거의 안 돈 손목 튐을 골랐으면 몸통이 가장 빨리 돈 순간으로', async function () {
    var f = clip(120), trunkTop = Math.round(P.trunk.mid * 120 - 0.5), i;
    flickWrist(f, 24, 3);                                                // 0.2초: 몸통이 멈춰 있을 때 손목이 크게 튄다
    for (i = 50; i <= 100; i++) { f[i].world[15].visibility = 0; f[i].world[16].visibility = 0; }   // 스윙 동안 손목을 놓쳤다
    var r = A.analyzeMotion({ frames: f, mode: 'bat', hand: 'R', fps: 120 });
    ok(A.handPeaks(r.series.handSpeed)[0] <= 30, '준비: 손목 튐이 가장 빠른 손 봉우리 — ' + A.handPeaks(r.series.handSpeed)[0]);
    near(r.events.main, trunkTop, 4, '임팩트 = 몸통이 가장 빨리 돈 순간');
    ok(r.events.noSwing, '손목을 놓쳐 손이 느리게 나왔으니 그 순간을 임팩트라고 하지는 않는다(실제 영상의 이런 읽기 2개는 모두 틀렸거나 스윙이 없었다)');
    var set = A.analyzeMotion({ frames: f, mode: 'bat', hand: 'R', fps: 120, eventIndex: r.events.main });
    eq(set.events.handPeak, r.events.main, '그 순간을 직접 고르면 손 피크도 그 순간(손목을 놓친 자리)');
    var keep = P.trunk, still;
    P.trunk = { deg: 60, mid: 0.54, len: 0.16 };                         // 몸통이 약 560°/s 로만 돈다 — SWING_TRUNK 를 600 으로 낮추면 걸린다
    try { still = clip(120); } finally { P.trunk = keep; }
    flickWrist(still, 24, 3);
    for (i = 50; i <= 100; i++) { still[i].world[15].visibility = 0; still[i].world[16].visibility = 0; }
    var rs = A.analyzeMotion({ frames: still, mode: 'bat', hand: 'R', fps: 120 });
    eq(rs.events.unshifted, A.handPeaks(rs.series.handSpeed)[0], '빨리 돈 곳이 없으면 가장 빠른 손 봉우리 그대로');
  });

  test('투구: 팔을 올리는 봉우리를 골랐으면 바로 뒤 내려오는 봉우리로 옮긴다', async function () {
    var h = [0, 0, 9, 0, 0, 6, 0, 0, 7, 0, 0, 0, 0], rise = h.map(function () { return 0; });   // 10fps: 올리기 0.2초 · 0.5초 · 0.8초
    rise[2] = 0.8; rise[5] = -0.6; rise[8] = -0.6;
    eq(A.afterRaise(h, rise, 2, 10), 5, '0.5초 안의 내려오는 봉우리(0.8초 것은 너무 멀다)');
    eq(A.afterRaise(h, rise, 5, 10), 5, '이미 내려오는 중이면 그대로');
    eq(A.afterRaise(h, rise.map(function (v, i) { return i === 5 ? 0.2 : v; }), 2, 10), 2, '뒤 봉우리도 올라가는 중이면 그대로');
    eq(A.afterRaise(h.map(function (v, i) { return i === 5 ? 4 : v; }), rise, 2, 10), 2, '절반보다 느린 봉우리로는 안 옮긴다');
    eq(A.afterRaise(h, rise, 2, 10, function (k) { return k !== 5; }), 2, '쓸 수 없는 칸은 건너뛴다');
    eq(A.afterRaise(h, rise, -1, 10), -1, '못 고른 경우 그대로');
    var close = h.map(function (v, i) { return i === 8 ? 0 : v; });                               // 30fps 로 보면 다음 봉우리가 0.1초 뒤
    eq(A.afterRaise(close, rise, 2, 30), 2, '0.1초 뒤 봉우리는 같은 릴리스의 팔로스루 — 안 옮긴다');
  });

  test('투구: 공을 놓은 뒤 팔이 다시 올라오는 봉우리를 골랐으면 바로 앞 봉우리로 되돌린다', async function () {
    var h = [0, 0, 8, 0, 0, 0, 0, 7.5, 0, 0, 8, 0, 0], rise = h.map(function () { return 0; });    // 10fps: 0.2초 · 릴리스 0.7초 · 다시 올라옴 1.0초
    rise[7] = -0.8; rise[10] = 0.6;
    eq(A.beforeRaise(h, rise, 10, 10), 7, '0.5초 안의 봉우리(0.2초 것은 너무 멀다)');
    eq(A.beforeRaise(h, rise, 7, 10), 7, '올라가는 중이 아니면 그대로');
    eq(A.beforeRaise(h.map(function (v, i) { return i === 7 ? 6 : v; }), rise, 10, 10), 10, '0.8배보다 느린 봉우리로는 안 되돌린다');
    eq(A.beforeRaise(h, rise, -1, 10), -1, '못 고른 경우 그대로');
  });

  test('투구: 손이 크게 떨어지는 봉우리를 골랐으면 떨어지기 시작한 순간으로 되돌린다', async function () {
    var rise = [0, 0.5, 0.2, -0.3, -0.8, -0.9, -0.9, 0];
    eq(A.backToTop(rise, 5, 30), 3, '떨어지기 시작한 칸');
    eq(A.backToTop(rise.map(function (v, i) { return i === 5 ? -0.5 : v; }), 5, 30), 5, '앞으로도 움직이는 봉우리(옆에서 찍음)는 그대로');
    eq(A.backToTop([-1, -1, -1, -1, -1, -1, -1, -1, -1], 8, 20), 5, '0.15초까지만 되돌린다(20fps 3칸)');
    eq(A.backToTop(rise, -1, 30), -1, '못 고른 경우 그대로');
  });

  test('투구: 공을 놓고 팔이 떨어질 때 손이 가장 빨라도 릴리스는 떨어지기 시작한 순간, 회전 순서의 손은 가장 빠른 순간', async function () {
    var fps = 60, f = clip(fps);
    f.forEach(function (one, i) {                                        // 뒤에서 찍은 투구처럼: 0.6초까지 머리 위로 천천히 올렸다가 0.15초 만에 곧게 떨어진다
      var t = (i + 0.5) / fps, y = -1.1 + 1.1 * step(t, 0.675, 0.15) + 0.3 * (1 - Math.min(1, t / 0.6));
      one.world[16] = Object.assign({}, one.world[16], { x: -0.3, y: y, z: 0.1 });
    });
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: fps }), e = r.events;
    near(e.handPeak / fps, 0.675, 0.02, '손이 가장 빠른 순간');
    near(e.main / fps, 0.6, 0.03, '릴리스');
  });

  // 옆에서 찍은 30fps 스윙(2026-12-13): 스윙 전에 골반 · 어깨를 뒤로 감는데, 임팩트가 한두 칸 이르게 잡히면
  //  구간 시작 ~ 임팩트가 거의 감는 동작이라 회전 방향이 거꾸로 잡혀 최대 분리각이 0 이 됐다
  test('30fps 타격: 임팩트가 이르게 잡혀도 회전 방향은 임팩트 뒤까지 보고 정해 감은 꼬임을 잰다', async function () {
    var keep = P.load, keepP = P.pelvis, keepT = P.trunk;
    P.load = { pelvis: 40, trunk: 60, mid: 0.30, len: 0.20 }; P.pelvis = { deg: 130, mid: 0.55, len: 0.20 }; P.trunk = { deg: 150, mid: 0.58, len: 0.16 };
    var early, at = Math.round(0.47 * 30);
    try {
      early = A.analyzeMotion({ frames: clip(30), mode: 'bat', hand: 'R', fps: 30, aspect: 1, eventIndex: at });
    } finally { P.load = keep; P.pelvis = keepP; P.trunk = keepT; }
    ok(early.ok, '분석');
    ok(early.metrics.maxSeparation >= 15 && early.metrics.maxSeparation <= 45, '감은 꼬임이 잡힌다(어깨 60° − 골반 40° + 스윙 시작) — ' + early.metrics.maxSeparation + ' (예전 규칙은 방향이 거꾸로라 0)');
  });

  // 옆에서 찍은 30fps 스윙(2026-12-13): 스윙을 마치고 배트를 내리는 손이 스윙만큼 빨랐고 임팩트가 그리로 잡혔다
  test('타격: 손이 가장 빠른 순간이 둘이면 몸통이 크게 돈 쪽을 임팩트로 고른다(배트를 내리는 손은 아님)', async function () {
    var fps = 60, frames = [], i;
    for (i = 0; i < Math.round(1.3 * fps); i++) {
      var t = (i + 0.5) / fps, f = pose(t, 'R', 1), drop = 0.7 * step(t, 1.05, 0.08);
      [15, 16].forEach(function (k) { f.world[k] = Object.assign({}, f.world[k], { y: f.world[k].y + drop }); });
      frames.push(f);
    }
    var r = A.analyzeMotion({ frames: frames, mode: 'bat', hand: 'R', fps: fps, aspect: 1 });
    ok(r.ok, '분석');
    ok(A.handPeaks(r.series.handSpeed)[0] > 0.9 * fps, '가장 빠른 손은 배트를 내리는 순간(1.05초) — ' + A.handPeaks(r.series.handSpeed)[0]);
    near(r.events.unshifted / fps, 0.60, 0.05, '손이 가장 빠른 때는 스윙(0.60초)');
  });

  test('예전 계산: 투구는 판 13 부터(읽는 방법 · 다듬기가 바뀜) · 타격은 판 14 부터(옆 타격 임팩트를 뒤로)', async function () {
    var old = function (e) { return A.oldCalc(e); };
    eq([old({ mode: 'pitch', calc: 10 }), old({ mode: 'pitch', calc: 13 }), old({ mode: 'pitch', calc: A.ANALYSIS_V })], [true, false, false], '투구 기록');
    eq([old({ mode: 'bat', calc: 5 }), old({ mode: 'bat', calc: 13 }), old({ mode: 'bat', calc: 14 }), old({ mode: 'bat' })], [true, true, false, true], '타격 기록');
    eq([old({ motion_type: 'pitching', calc: 5 }), old({ motion_type: 'batting', calc: 13 }), old({ motion_type: 'batting', calc: 14 })], [true, true, false], '남긴 처방');
  });
  test('어깨 좌우를 오래 바꿔 잡아 분리각이 90° 를 넘는 프레임이 구간에 있으면 최대 분리각은 잴 수 없음(null)', async function () {
    var clean = run({ fps: 120 });
    ok(clean.metrics.maxSeparation >= 0 && clean.metrics.maxSeparation <= 90, '깨끗한 영상은 잰다 — ' + clean.metrics.maxSeparation);
    var f = clip(120), i;
    for (i = 40; i < 120; i++) { var t = f[i].world[11]; f[i].world[11] = f[i].world[12]; f[i].world[12] = t; }   // 양옆보다 길어 dropJumps 가 남긴다
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 120 });
    ok(r.ok, '분석은 한다');
    eq(r.metrics.maxSeparation, null, '최대 분리각');
    var CH = await import('/js/motion/chart.js?v=29'), big = r.series.separation.findIndex(function (v) { return Math.abs(v) > 90; });
    ok(big >= 0 && CH.separationAt(r, big) === null && CH.separationAt(r, 0) === null, '그래프 표 · 가리킨 값도 숫자 대신 「—」');
    var mid = clean.series.separation.findIndex(function (v) { return Math.abs(v) < 90; });
    eq(CH.separationAt(clean, mid), Math.round(clean.series.separation[mid]), '잰 기록은 숫자 그대로');
    var oneOff = Object.assign({}, clean, { series: Object.assign({}, clean.series, { separation: clean.series.separation.map(function (v, k) { return k === mid ? 170 : v; }) }) });
    var other = clean.series.separation.findIndex(function (v, k) { return k !== mid && Math.abs(v) < 90; });
    eq([CH.separationAt(oneOff, mid), CH.separationAt(oneOff, other)], [null, Math.round(clean.series.separation[other])], '잰 기록에서 한 프레임만 90° 넘으면 그 프레임만 「—」');
  });

  // c 프레임을 가운데로 손목(16)이 d 만큼 아래에서 제자리로 올라온다(팔을 머리 쪽으로 올리는 것처럼)
  var raiseWrist = function (f, c, d) {
    for (var i = 0; i < c + 16; i++) {
      var low = d / (1 + Math.exp((i - c) / 2));
      f[i].world[16] = Object.assign({}, f[i].world[16], { y: f[i].world[16].y + low });
    }
  };

  test('투구: 릴리스 바로 앞에서 손이 더 빨리 올라가도 릴리스를 고르고, 올라가는 봉우리만 있으면 raising 으로 알린다', async function () {
    var m = run({ fps: 120 }).events.main, up = m - 40, f = clip(120);            // 릴리스 0.33초 앞
    raiseWrist(f, up, 2.2);
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 120 }), h = r.series.handSpeed;
    ok(h[m] < 0.8 * h[up] && h[m] > 0.5 * h[up], '준비: 올라가는 봉우리가 laterPeak 로는 못 넘는 만큼 빠르다 — ' + [h[up], h[m]].join(' / '));
    near(r.events.main, m, 1, '릴리스');
    eq(r.metrics.sequence.order, run({ fps: 120 }).metrics.sequence.order, '회전 순서의 손도 릴리스 봉우리(버린 봉우리가 아니다)');
    eq(r.raising, false, '릴리스를 찾았으면 raising 아님');
    var cut = A.analyzeMotion({ frames: f.slice(0, up + 12), mode: 'pitch', hand: 'R', fps: 120 });   // 릴리스 앞에서 끝난 구간
    eq(cut.ok && cut.raising, true, '올라가는 봉우리만 보였다');
    eq(A.analyzeMotion({ frames: f, mode: 'bat', hand: 'R', fps: 120 }).raising, false, '타격은 보지 않는다');
  });

  test('투구: 와인드업에서 두 손을 머리 위로 올렸다 내려도(올리기 → 내리기 → 1초 뒤 릴리스) 실제 릴리스를 고른다', async function () {
    var fps = 60, releaseAt = 1.9;
    var ease = function (t, mid, len) { var u = Math.max(0, Math.min(1, (t - mid) / len + 0.5)); return u * u * (3 - 2 * u); };
    var f = Array.from({ length: 144 }, function (_, i) {
      var t = (i + 0.5) / fps, one = pose(t - (releaseAt - 0.6), 'R', 1);          // pose 의 릴리스는 0.6초
      var lift = 1.7 * (ease(t, 0.4, 0.13) - ease(t, 0.75, 0.22));                 // 0.4초에 올리고 0.75초에 내린다
      one.world[16] = Object.assign({}, one.world[16], { y: one.world[16].y - lift });
      return one;
    });
    var r = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: fps }), h = r.series.handSpeed;
    ok(A.handPeaks(h)[0] < 0.5 * fps, '준비: 손을 올리는 봉우리가 가장 빠르다');
    near(r.events.main / fps, releaseAt, 0.05, '릴리스');
  });

  test('임팩트 · 릴리스를 직접 정하면 그 프레임 기준으로 다시 잰다', async function () {
    var r = run({ fps: 120, eventIndex: 66 });
    eq([r.events.main, r.events.auto], [66, false], '직접 정한 프레임');
    eq(r.metrics.sequence.order, ['pelvis', 'trunk', 'hand'], '순서');
    eq(run({ fps: 120, eventIndex: 9999 }).events.main, 119, '범위를 넘으면 마지막 프레임');
  });
  test('직접 정한 순간이 앞발 착지보다 앞이면, 앱이 고른 릴리스 기준으로 착지를 찾는다(타격 머리 이동에는 안 씀)', async function () {
    var own = run({ fps: 120, eventIndex: 66 });
    eq(own.events.plantByAuto, false, '착지 뒤를 고르면 그 순간 기준 착지');
    near(own.events.plant / 120, 0.40, 0.04, '그 착지 시점');
    var early = run({ fps: 120, eventIndex: 40 });   // 0.33초 = 아직 내딛는 중
    eq(early.events.plantByAuto, true, '앱 릴리스 기준으로 다시 찾음');
    near(early.events.plant / 120, 0.40, 0.04, '같은 착지 시점');
    ok(early.events.plant > early.events.main, '착지가 고른 순간 뒤');
    ok(typeof early.metrics.elbowAtPlant === 'number', '착지 때 팔꿈치는 잰다');
    var bat = run({ fps: 120, eventIndex: 40, mode: 'bat' });
    eq(bat.events.plantByAuto, true, '타격도 착지 버튼용으로는 찾는다');
    // 머리 이동은 예전처럼 구간 처음(0프레임) → 40프레임: 머리는 0.3초부터 움직여 아주 작다. 착지(48) 기준이면 4배쯤 크다
    ok(bat.metrics.headMove < 0.5, '머리 이동은 착지 대신 구간 처음 기준 — ' + bat.metrics.headMove);
  });

  test('지표 정의: 타격 9개 · 투구 10개, 저장용 요약은 반올림한 숫자만', async function () {
    eq([M.metricList('bat').length, M.metricList('pitch').length], [9, 10], '지표 수');
    eq(M.sequenceText(['pelvis', 'trunk', 'hand']), '골반 › 몸통 › 손(추정)', '순서 문구');
    eq(M.sequenceText(['hand', 'pelvis', 'trunk'], 0), '손(추정) › 골반 = 몸통', '같은 프레임이면 묶는다');
    eq(M.sequenceText(['pelvis', 'trunk', 'hand'], 8), '골반 › 몸통 › 손(추정)', '간격이 있으면 그대로');
    ok(M.sequenceNote({ pelvisToTrunkMs: 0, proximalToDistal: true, resolutionMs: 8 }).includes('가릴 수 없어요'), '같은 프레임 풀이');
    eq([M.formatValue(785.6), M.formatValue(null), M.formatValue(NaN)], ['786', '–', '–'], '값 표시');
    var s = M.summarize(run({ fps: 120 }));
    eq(Object.keys(s), M.metricList('pitch').map(function (m) { return m.key; }), '요약 키');
    ok(Object.keys(s).every(function (k) { return s[k] === null || Number.isInteger(s[k]); }), '정수 아님');
  });

  test('뼈대 선: 앞 팔다리 Teal · 뒤 Amber · 몸통 옆선 흰색, 반쯤 가려지면 점선, 거의 안 보이면 그리지 않는다', async function () {
    var O = await import('/js/motion/overlay.js?v=25'), lm = pose(0.5, 'R', 1).image;
    eq(O.boneStyle(11, 13, 'R', lm), { color: O.COLOR.lead, dashed: false }, '우타 왼팔 = 앞');
    eq(O.boneStyle(12, 14, 'R', lm), { color: O.COLOR.rear, dashed: false }, '우타 오른팔 = 뒤');
    eq(O.boneStyle(11, 13, 'L', lm).color, O.COLOR.rear, '좌타 왼팔 = 뒤');
    eq(O.boneStyle(25, 27, 'R', lm).color, O.COLOR.lead, '우타 왼다리 = 앞');
    eq(O.boneStyle(11, 23, 'R', lm).color, O.COLOR.bone, '몸통 옆선');
    lm[13] = Object.assign({}, lm[13], { visibility: 0.4 });
    eq(O.boneStyle(11, 13, 'R', lm).dashed, true, '반쯤 가려진 팔꿈치 → 점선');
    lm[13] = Object.assign({}, lm[13], { visibility: 0.05 });
    eq(O.boneStyle(11, 13, 'R', lm), null, '거의 안 보이는 팔꿈치 → 그리지 않는다');
    ok(O.COLOR.casing && O.COLOR.bone === '#ffffff', '선 아래 어두운 테두리 색');
  });

  test('신뢰도 안내: 사람을 놓친 비율을 실제 숫자로 알려 준다', async function () {
    var t = M.noteText('lowVisibility', { windowValid: 0.62 });
    ok(t.indexOf('38%') >= 0, '비율이 없다: ' + t);
    eq(M.noteText('lowFps', { windowValid: 1 }), M.NOTE_TEXT.lowFps, '다른 안내는 그대로');
  });

  test('저장: 최신이 앞 · 200개까지 · 지우기 · 같은 종류의 앞 기록 찾기 · 깨진 값은 빈 목록', async function () {
    var mem = {}, box = { getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = v; } }, i;
    var e = function (id, mode) { return { id: id, at: id, mode: mode, hand: 'R', metrics: { pelvisPeak: id } }; };
    eq(ST.loadLog(box), [], '처음엔 비어 있다');
    for (i = 1; i <= 202; i++) ok(ST.addEntry(e(i, i % 2 ? 'bat' : 'pitch'), box), '저장 실패');
    eq(Object.keys(mem), ['sl_motion_log'], '쓰는 키');
    var list = ST.loadLog(box);
    eq([list.length, list[0].id, list[199].id], [200, 202, 3], '200개 · 최신이 앞');
    eq(ST.previousEntry(list, list[0]).id, 200, '같은 종류의 앞 기록');
    ST.removeEntry(202, box);
    eq(ST.loadLog(box)[0].id, 201, '지우기');
    mem.sl_motion_log = '{깨짐';
    eq(ST.loadLog(box), [], '깨진 값');
    eq(ST.addEntry(e(1, 'bat'), { getItem: function () { return null; }, setItem: function () { throw new Error('quota'); } }), false, '저장 실패는 false');
  });

  test('흔들림 폭(±): 매끈한 영상은 작고, 피크 근처가 흔들리면 커진다 · 계산이 실패하면 모두 null', async function () {
    var SP = await import('/js/motion/spread.js?v=53');
    var input = { frames: clip(60), mode: 'pitch', hand: 'R', fps: 60, aspect: 1 }, base = A.analyzeMotion(input), sp = SP.estimateSpread(input, base);
    eq(Object.keys(sp), ['pelvisPeak', 'trunkPeak', 'maxSeparation'], '재는 지표');
    ok(SP.SPREAD_KEYS.every(function (k) { return typeof sp[k] === 'number' && sp[k] >= 0; }), '세 지표 모두 0 이상의 폭: ' + JSON.stringify(sp));
    ok(sp.pelvisPeak < base.metrics.pelvisPeak * 0.1 && sp.trunkPeak < base.metrics.trunkPeak * 0.1, '매끈하면 값의 10% 미만: ' + JSON.stringify(sp) + ' / ' + [base.metrics.pelvisPeak, base.metrics.trunkPeak]);
    // 골반 피크 앞뒤 프레임의 골반 좌표를 흔든다(인식이 흔들린 것처럼)
    var noisy = clip(60), at = base.events.pelvisPeak;
    [-2, -1, 1, 2].forEach(function (d, j) { var f = noisy[at + d], w = f.world.slice(), k = j % 2 ? 0.04 : -0.04;
      w[23] = Object.assign({}, w[23], { z: w[23].z + k }); w[24] = Object.assign({}, w[24], { z: w[24].z - k }); noisy[at + d] = { world: w, image: f.image }; });
    var nIn = Object.assign({}, input, { frames: noisy }), nBase = A.analyzeMotion(nIn), nSp = SP.estimateSpread(nIn, nBase);
    ok(nSp.pelvisPeak > sp.pelvisPeak * 2, '흔들린 영상의 골반 폭이 더 크다: ' + nSp.pelvisPeak + ' > ' + sp.pelvisPeak);
    eq(A.analyzeMotion(input).metrics.pelvisPeak, base.metrics.pelvisPeak, '폭을 재도 원래 결과는 그대로');
    eq(SP.estimateSpread(input, { ok: false }), { pelvisPeak: null, trunkPeak: null, maxSeparation: null }, '실패한 결과');
    eq(SP.roundSpread({ pelvisPeak: 12.4, trunkPeak: null, maxSeparation: 2.6 }), { pelvisPeak: 12, trunkPeak: null, maxSeparation: 3 }, '저장용 반올림');
    eq(SP.roundSpread(null), { pelvisPeak: null, trunkPeak: null, maxSeparation: null }, '폭이 없을 때');
    eq([SP.spreadOf(40, [38, 45]), SP.spreadOf(40, [38, null]), SP.spreadOf(null, [38]), SP.spreadOf(40, [])], [5, 40, null, null],
      '다시 잰 값 하나라도 못 쟀으면 폭 = 값 전체(비교에서 빠짐) · 기본값을 못 쟀으면 null');
  });

  // 실제 투구(2026-12-12)의 골반선(°): 빨리 돌며 한 번 뒤집혔고, 피크 바로 뒤로 골반이 안 보인다.
  //  피크 프레임을 비워 다시 재면 빈칸 너머 두 칸(-54 → 30°)이 「뒤집힘」으로 걸려 실제 회전까지 지워졌다 → 가운데 값으로 바꿔 잰다
  test('흔들림 폭(±): 피크 프레임을 빼 볼 때 빠른 실제 회전을 뒤집힘으로 지우지 않는다', async function () {
    var SP = await import('/js/motion/spread.js?v=53');
    var turn = [-63, -101, -99, -146, -54, 6, 30, 37, 43, 42, 46], at = 27;
    var frames = clip(60).map(function (f, i) {
      var gone = i >= at + turn.length, th = rad(i < at ? -62 : gone ? 46 : turn[i - at]), w = f.world.slice();
      w[23] = { x: 0.15 * Math.cos(th), y: 0, z: 0.15 * Math.sin(th), visibility: gone ? 0 : 1 };
      w[24] = { x: -0.15 * Math.cos(th), y: 0, z: -0.15 * Math.sin(th), visibility: gone ? 0 : 1 };
      return { world: w, image: f.image };
    });
    var input = { frames: frames, mode: 'pitch', hand: 'R', fps: 60, aspect: 1 }, RU = await import('/js/motion/rules.js?v=22');
    eq(A.analyzeMotion(input).metrics.pelvisPeak, null, '이 회전은 상한(rules.js SPIN_MAX)을 넘어 화면에서는 비운다');
    var keepCap = Object.assign({}, RU.SPIN_MAX); RU.SPIN_MAX.pelvis = RU.SPIN_MAX.trunk = Infinity;   // 아래는 흔들림 폭 계산만 본다
    try {
    var base = A.analyzeMotion(input), sp = SP.estimateSpread(input, base);
    ok(base.ok && base.metrics.pelvisPeak > 1500, '골반 피크: ' + base.metrics.pelvisPeak);
    ok(sp.pelvisPeak < base.metrics.pelvisPeak * 0.5, '폭이 값의 절반 미만(흔들림 낮음 아님): ' + sp.pelvisPeak + ' / ' + base.metrics.pelvisPeak);
    } finally { Object.assign(RU.SPIN_MAX, keepCap); }
    var capped = A.analyzeMotion(input);
    eq(SP.estimateSpread(input, capped).pelvisPeak, sp.pelvisPeak, '상한으로 비운 회전도 비우기 전 값으로 폭을 잰다(값 전체로 부풀지 않는다)');
  });

  // 다른 실제 투구(2026-12-12): 빠르게 도는 사이 앞 · 뒤 칸(-133 · 5°)이 튀어 처음 계산이 뺐다.
  //  그 사이 프레임을 바로 옆 두 칸의 가운데 값으로 바꾸면 튄 값끼리의 가운데(-64°)가 들어가 실제 회전이 지워졌다 → 가까운 깨끗한 프레임 사이 값으로
  test('흔들림 폭(±): 바꿔 볼 프레임의 양옆이 모두 튄 프레임이면 그 너머 깨끗한 프레임으로 채운다', async function () {
    var SP = await import('/js/motion/spread.js?v=53');
    var turn = [-89, -87, -133, -47, 5, 30, 32, 42, 42, 46], at = 26;
    var frames = clip(60).map(function (f, i) {
      var gone = i >= at + turn.length, th = rad(i < at ? -62 : gone ? 46 : turn[i - at]), w = f.world.slice();
      w[23] = { x: 0.15 * Math.cos(th), y: 0, z: 0.15 * Math.sin(th), visibility: gone ? 0 : 1 };
      w[24] = { x: -0.15 * Math.cos(th), y: 0, z: -0.15 * Math.sin(th), visibility: gone ? 0 : 1 };
      return { world: w, image: f.image };
    });
    var input = { frames: frames, mode: 'pitch', hand: 'R', fps: 60, aspect: 1 }, RU = await import('/js/motion/rules.js?v=22');
    eq(A.analyzeMotion(input).metrics.pelvisPeak, null, '이 회전은 상한(rules.js SPIN_MAX)을 넘어 화면에서는 비운다');
    var keepCap = Object.assign({}, RU.SPIN_MAX); RU.SPIN_MAX.pelvis = RU.SPIN_MAX.trunk = Infinity;   // 아래는 흔들림 폭 계산만 본다
    try {
    var base = A.analyzeMotion(input), sp = SP.estimateSpread(input, base);
    eq([base.jumps.pelvis[at + 2], base.jumps.pelvis[at + 4]], [true, true], '튄 두 칸(-133 · 5°)은 처음 계산이 뺐다');
    ok(base.metrics.pelvisPeak > 1500, '골반 피크: ' + base.metrics.pelvisPeak);
    ok(sp.pelvisPeak < base.metrics.pelvisPeak * 0.5, '폭이 값의 절반 미만: ' + sp.pelvisPeak + ' / ' + base.metrics.pelvisPeak);
    var again = A.analyzeMotion(Object.assign({}, input, { eventIndex: base.events.main, jumps: base.jumps }));
    eq(again.metrics.pelvisPeak, base.metrics.pelvisPeak, '처음 계산의 jumps 를 그대로 주면 숫자가 같다');
    } finally { Object.assign(RU.SPIN_MAX, keepCap); }
  });

  test('평활 배수: 기본(1)은 예전과 같고, 배수를 바꾸면 피크가 달라진다', async function () {
    var spin = function (r) { return r.series.pelvisVel[r.events.pelvisPeak]; };   // 30fps 는 metrics 를 비우므로 시계열에서 읽는다
    var a = run({ fps: 30 }), b = run({ fps: 30, smoothScale: 1 }), c = run({ fps: 30, smoothScale: 1.6 });
    eq(spin(b), spin(a), '기본값');
    ok(spin(c) < spin(a), '더 다듬으면 피크가 낮아진다(30fps 에서도 배수가 먹는다): ' + [spin(c), spin(a)]);
  });

  test('빈 프레임 메우기: ±180° 근처의 빈 칸을 먼 길(340°)로 메우지 않는다 · 그 때문에 피크가 수천 °/s 로 튀지 않는다', async function () {
    var SG = await import('/js/motion/signal.js?v=7');
    eq(SG.unwrapGaps([170, null, -170, null, null, 175]), [170, null, 190, null, null, 175], '값이 있는 칸끼리 짧은 쪽으로 잇는다');
    eq(SG.fillGaps(SG.unwrapGaps([170, null, -170])), [170, 180, 190], '메우면 180 을 지난다(0 을 지나지 않는다)');
    eq(SG.unwrapGaps([null, 10, null]), [null, 10, null], '앞뒤 빈 칸');
    // 골반선이 ±180° 를 지나는 순간에 한 프레임을 놓친 영상: 사람이 실제로 돈 속도(최고 약 700°/s)에서 크게 벗어나면 안 된다
    // 몸 전체를 세로축 둘레로 돌려 놓아, 스윙 중에 골반선 방향이 ±180° 를 지나게 만든다
    var turned = function (phi) { var c = Math.cos(rad(phi)), sn = Math.sin(rad(phi)); return clip(60).map(function (fr) {
      return { world: fr.world.map(function (p) { return { x: p.x * c - p.z * sn, y: p.y, z: p.x * sn + p.z * c, visibility: 1 }; }), image: fr.image }; }); };
    var f = null, cross = -1;
    for (var phi = 0; phi < 360 && cross < 0; phi += 10) {
      f = turned(phi);
      for (var i = 20; i < 40; i++) { var a = G.yawDeg(f[i - 1].world[23], f[i - 1].world[24]), b = G.yawDeg(f[i].world[23], f[i].world[24]); if (Math.abs(a - b) > 180) { cross = i; break; } }
    }
    var base = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 60 });
    ok(cross > 0, '시험 영상에서 골반선이 ±180° 를 지나는 프레임이 있어야 한다');
    var gap = f.slice(); gap[cross] = { world: null, image: null };
    var r = A.analyzeMotion({ frames: gap, mode: 'pitch', hand: 'R', fps: 60 });
    ok(r.ok && Math.abs(r.metrics.pelvisPeak - base.metrics.pelvisPeak) < 100, '한 프레임을 놓쳐도 골반 피크가 비슷하다: ' + [Math.round(base.metrics.pelvisPeak), r.ok && Math.round(r.metrics.pelvisPeak)]);
  });

  test('믿기 어려운 경우 알아채기: 분리각이 내내 그대로 · 손이 빠른 순간 후보가 둘 — 정상 스윙에서는 아무것도 뜨지 않는다', async function () {
    var SP = await import('/js/motion/spread.js?v=53');
    var input = { frames: clip(60), mode: 'pitch', hand: 'R', fps: 60 }, r = A.analyzeMotion(input);
    eq([SP.separationStill(r), SP.rivalEvents(r)], [null, null], '정상 스윙');
    // 어깨선을 골반선보다 늘 27° 앞에 두고 같이만 돌린 영상: 분리각이 그대로다
    var still = clip(60).map(function (fr) { var w = fr.world.slice(), th = Math.atan2(w[23].z, w[23].x) + rad(27);
      w[11] = Object.assign({}, w[11], { x: 0.2 * Math.cos(th), z: 0.2 * Math.sin(th) }); w[12] = Object.assign({}, w[12], { x: -0.2 * Math.cos(th), z: -0.2 * Math.sin(th) }); return { world: w, image: fr.image }; });
    var sIn = { frames: still, mode: 'pitch', hand: 'R', fps: 60 }, sr = A.analyzeMotion(sIn), st = SP.separationStill(sr), sp = SP.estimateSpread(sIn, sr);
    ok(st && st.to - st.from < 8 && Math.abs(st.offset - 27) < 3, '그대로인 분리각: ' + JSON.stringify(st));
    ok(sp.maxSeparation >= st.offset - 0.5, '폭을 어긋남만큼 넓힌다(값과 0 을 구분할 수 없다): ' + sp.maxSeparation);
    // 손이 0.25초 · 0.75초에 거의 같은 빠르기로 두 번 움직인 영상
    var twice = clip(60).map(function (fr, i) { var t = (i + 0.5) / 60, w = fr.world.slice(), ph = rad(180 * (step(t, 0.25, 0.1) + step(t, 0.75, 0.1)) / 2 * 2);
      w[16] = Object.assign({}, w[16], { x: 0.6 * Math.cos(ph), y: -0.5 - 0.6 * Math.sin(ph) }); w[14] = Object.assign({}, w[14], { x: 0.3 * Math.cos(ph), y: -0.5 - 0.3 * Math.sin(ph) }); return { world: w, image: fr.image }; });
    var rv = SP.rivalEvents(A.analyzeMotion({ frames: twice, mode: 'pitch', hand: 'R', fps: 60 }));
    ok(rv && rv.length === 2 && rv[1] - rv[0] >= 18, '후보 둘(0.3초 이상 떨어짐): ' + JSON.stringify(rv));
    eq([SP.separationStill({ ok: false }), SP.rivalEvents(null)], [null, null], '실패한 결과');
  });

  test('고정 구간: 0.25초 칸 안에서는 같은 구간 · 슬로는 배수만큼 · 0 과 영상 끝에서 자른다', async function () {
    var R = A.fixedReadRange;
    eq(R(6.65), { start: 4.5, end: 7 }, '6.65초 → 0.25초 칸에 맞춘 시작(릴리스 앞 2.15초 · 뒤 0.35초)');
    eq([R(6.65 - 1 / 30), R(6.65 + 1 / 30), R(6.5001)], [R(6.65), R(6.65), R(6.65)], '같은 칸이면 같은 구간');
    eq(R(6.75), { start: 4.75, end: 7.25 }, '칸을 넘으면 다음 칸');
    eq(R(12, { slow: 4 }), { start: 4, end: 14 }, '슬로 4배: 1초 칸, 10초 길이');
    eq(R(0.3), { start: 0, end: 2.5 }, '영상 앞쪽은 0 에서');
    eq(R(6.65, { duration: 6.9 }), { start: 4.5, end: 6.9 }, '영상 끝에서 자름');
    eq(R(20, { slow: 8, maxLen: 12 }), { start: 9.6, end: 21.6 }, '슬로 8배라도 12초까지만(배수 4.8)');
  });
  test('시간 축: 시각이 없으면 예전 식과 같고, 주면 실제 간격을 쓴다', function () {
    var u = TA.timeAxis({ times: null, fps: 30, n: 10 });
    eq([u.uniform, u.fps], [true, 30], '시각이 없으면 고른 간격');
    near(u.span(2, 5), 3 / 30, 1e-9, '간격 = (b - a) / fps');
    near(u.step(4), 1 / 30, 1e-9, '한 칸 = 1 / fps');
    eq([u.steps(0.2), u.after(4, 0.1), u.before(4, 0.1)], [6, 7, 1], '0.2초 = 6칸 · 0.1초는 3칸(올림)');
    var t = [0, 0.1, 0.2, 0.5, 0.6];                                  // 가운데가 벌어진 영상
    var v = TA.timeAxis({ times: t, fps: 60, n: 5 });
    eq(v.uniform, false, '시각을 주면 fps 를 무시하고 실제 간격');
    near(v.fps, 4 / 0.6, 1e-9, '대표 초당 프레임 = (칸 수 - 1) / 전체 시간');
    near(v.span(1, 3), 0.4, 1e-9, '벌어진 구간은 길게 잡는다');
    near(v.step(2), 0.3, 1e-9, '그 자리 한 칸의 시간');
    eq([v.after(1, 0.3), v.before(3, 0.3)], [3, 2], '0.3초 이상 떨어진 가장 가까운 칸');
    near(v.at(99), 0.6, 1e-9, '구간 밖은 끝에서 자른다');
    eq(TA.asAxis(30, 10).uniform, true, '숫자를 주면 초당 프레임으로 본다');
    eq(TA.asAxis(v, 5), v, '축을 주면 그대로');
  });

  test('같은 그림 두 장: 겹친 칸을 빼고 실제 시각으로 재면 진짜 30fps 와 같다', function () {
    var f30 = clip(30), dbl = [], times = [], i;
    for (i = 0; i < f30.length; i++) { dbl.push(f30[i], f30[i]); times.push(i / 30, i / 30); }
    var spin = function (r) { return r.series.pelvisVel[r.events.pelvisPeak]; };   // 30fps 는 metrics 를 비우므로 시계열에서 읽는다
    var real = spin(run({ fps: 30 }));                                // 진짜 30fps
    // 겹친 칸을 그대로 두고 60 으로 읽으면 값이 흔들린다. 프레임 시각은 맞으므로 2배가 되는 것은 아니고,
    //   잡음 없는 이 가짜 골격에서는 10%대다 — 실제 중계 영상에서는 훨씬 크다(2026-12-07 pitch1: 겹침 포함 1646 · 빼면 540)
    var kept = A.analyzeMotion({ frames: dbl, mode: 'pitch', hand: 'R', fps: 60, aspect: 1 }).metrics.pelvisPeak;
    var off = Math.abs(kept - real) / real;
    ok(off > 0.05, '겹친 칸을 두면 값이 달라진다 — 기대 5% 넘게, 실제 ' + Math.round(off * 100) + '%');
    // 겹친 칸을 빼고 남은 칸의 실제 시각을 주면, fps 를 60 으로 줘도 진짜 30fps 와 같다
    var odd = times.filter(function (_, k) { return k % 2 === 0; });
    var fixed = A.analyzeMotion({ frames: f30, mode: 'pitch', hand: 'R', fps: 60, times: odd, aspect: 1 });
    near(spin(fixed), real, 2, '실제 시각을 쓰면 진짜 30fps 와 같다');
    near(fixed.fps, 30, 0.01, '화면 · 저장에 쓰는 대표 초당 프레임도 30');
  });
  // ── 옆 타격의 임팩트 = 손이 가장 빠른 칸(events.unshifted)에서 0.067초 뒤(rules.js IMPACT_AFTER_HAND_S) ──
  var bat = function (frames, o) { return A.analyzeMotion(Object.assign({ frames: frames, mode: 'bat', hand: 'R', fps: 120, aspect: 1 }, o)); };
  var moved = function (r) { return r.events.main - r.events.unshifted; };
  // 화면 속 관절만 바꾼 영상
  var seen = function (frames, change) { return frames.map(function (f) { return { world: f.world, image: f.image.map(change) }; }); };

  test('옆 타격: 임팩트를 손이 가장 빠른 칸에서 0.067초 뒤로 — 실제 시간으로 재고, 딱 절반이면 덜 옮긴다', async function () {
    var r = bat(clip(120));
    eq([r.view, moved(r), r.events.handPeak], ['side', 8, r.events.unshifted], '120장: 8칸 · 손 피크는 그대로');
    near(r.events.unshifted / 120, 0.60, 0.02, '손은 0.60초에 가장 빠르다');
    eq([moved(bat(clip(60), { fps: 60 })), moved(bat(clip(30), { fps: 30 }))], [4, 2], '60장 4칸 · 30장 2칸');
    eq(moved(bat(clip(120), { fps: null, times: clip(120).map(function (_, i) { return i / 120; }) })), 8, '칸마다 시각을 줘도 같다');
    var half = 1.5 / 0.067;
    eq(moved(bat(clip(half), { fps: half })), 1, '1.5칸이면 1칸');
    var again = bat(clip(120), { eventIndex: r.events.main, handIndex: r.events.unshifted });
    eq([again.events.unshifted, again.events.handPeak, again.metrics.pelvisPeak, again.metrics.maxSeparation], [r.events.unshifted, r.events.handPeak, r.metrics.pelvisPeak, r.metrics.maxSeparation], '흔들림 폭을 잴 때(spread.js)도 같은 칸이 기준');
  });

  test('임팩트를 옮겨도 신뢰도 · 회전 피크 · 분리각 · 착지 · 보폭은 옮기기 전 칸 기준이고, 그 순간의 자세만 달라진다', async function () {
    // 옮긴 칸 기준 구간(0.5초 앞 ~)에서는 빠지고 옮기기 전 칸 기준 구간에는 드는 칸의 몸통을 가린다 → 구간이 옮겨지면 신뢰도가 달라진다
    var hand = bat(clip(120)).events.unshifted, f = clip(120).map(function (x, i) {
      return i < hand - 60 || i > hand - 35 ? x : { world: x.world.map(function (p, k) { return k === 11 ? Object.assign({}, p, { visibility: 0 }) : p; }), image: x.image };
    });
    var r = bat(f), before = bat(f, { eventIndex: r.events.unshifted });   // 옮기기 전 칸을 직접 고른 것 = 예전 계산
    eq([r.events.unshifted, moved(r), moved(before)], [hand, 8, 0], '준비');
    eq([r.quality, r.window], [before.quality, before.window], '신뢰도 · 구간');
    ['pelvisPeak', 'trunkPeak', 'maxSeparation', 'stride', 'sequence'].forEach(function (k) { eq(r.metrics[k], before.metrics[k], k); });
    eq(r.events.plant, before.events.plant, '착지');
    ok(r.metrics.contactFront !== before.metrics.contactFront, '컨택 위치는 옮긴 칸에서 잰다');
  });

  test('임팩트를 옮겨도 손 피크(회전 순서)는 예전 계산 그대로 — 몸통이 가려 못 고른 가장 빠른 칸이 옆에 있을 때', async function () {
    var hand = bat(clip(120)).events.unshifted, f = clip(120).map(function (x, i) {
      return i !== hand ? x : { world: x.world.map(function (p, k) { return k === 11 ? Object.assign({}, p, { visibility: 0 }) : p; }), image: x.image };
    });
    var r = bat(f), before = bat(f, { eventIndex: r.events.unshifted });
    eq([Math.abs(r.events.unshifted - hand), moved(r)], [1, 8], '준비 — 옆 칸을 고르고 옮긴다');
    eq([r.events.handPeak, before.events.handPeak], [hand, hand], '손 피크는 구간에서 가장 빠른 칸');
    eq(r.metrics.sequence, before.metrics.sequence, '회전 순서');
  });

  test('앱이 고른 옆 타격 임팩트를 그대로 확인하면 숫자 · 방향 · 손 피크가 바뀌지 않는다', async function () {
    // 임팩트 직전부터 두 발이 화면에서 겹쳐 보인다 → 옮긴 칸을 기준으로 다시 보면 방향이 앞뒤로 뒤집힌다
    var hand = bat(clip(120)).events.unshifted, f = clip(120).map(function (x, i) {
      return i <= hand - 6 ? x : { world: x.world, image: x.image.map(function (p, k) { return k === 27 || k === 28 ? Object.assign({}, p, { x: 0.5 }) : p; }) };
    });
    var r = bat(f), set = bat(f, { eventIndex: r.events.main });
    eq([r.view, moved(r), bat(f, { eventIndex: r.events.main + 1 }).view], ['side', 8, 'depth'], '준비');
    eq([set.view, set.events.unshifted, set.events.handPeak, set.metrics], [r.view, r.events.unshifted, r.events.handPeak, r.metrics], '확인해도 같다');
    eq(set.events.auto, false, '직접 정한 것으로 남긴다');
  });

  test('임팩트를 옮기지 않는다: 앞뒤에서 찍음 · 방향 모름 · 직접 고름 · 투구 · 영상 끝 · 몸통이 안 보이는 칸', async function () {
    var f = clip(120), r = bat(f), hand = r.events.unshifted;
    var deep = bat(seen(f, function (p) { return { x: 0.5 + (p.x - 0.5) / 6, y: p.y, z: 0, visibility: 1 }; }));
    eq([deep.view, moved(deep), deep.events.main], ['depth', 0, hand], '앞뒤');
    var none = bat(seen(f, function (p, k) { return k === 11 ? Object.assign({}, p, { visibility: 0 }) : p; }));
    eq([none.view, moved(none), none.events.main], [null, 0, hand], '방향 모름');
    eq([bat(f, { eventIndex: 70 }).events.main, moved(bat(f, { eventIndex: 70 }))], [70, 0], '직접 고른 칸 그대로');
    var pitch = run({ fps: 120 });
    eq([pitch.view, moved(pitch)], ['side', 0], '투구');
    var cut = bat(f.slice(0, hand + 6));
    eq([cut.view, moved(cut)], ['side', 0], '0.067초 뒤가 영상 끝을 넘음');
    var hidden = f.slice();
    hidden[r.events.main] = { world: f[r.events.main].world.map(function (p, k) { return k === 11 ? Object.assign({}, p, { visibility: 0 }) : p; }), image: f[r.events.main].image };
    var gone = bat(hidden);
    eq([gone.view, gone.events.unshifted, moved(gone)], ['side', hand, 0], '옮길 칸에 몸통이 안 보임');
  });

  test('스윙이 없는지는 옮긴 칸이 아니라 손이 가장 빠른 칸의 손 속도로 판정한다', async function () {
    var R = await import('/js/motion/rules.js?v=22');
    // 두 손이 짧게만 움직인 스윙: 가장 빠를 때는 기준을 넘고 0.067초 뒤에는 기준 아래
    var short = function (k) {
      return clip(120).map(function (f) {
        var w = f.world.slice(), h = w[16];
        w[15] = w[16] = { x: h.x * k, y: -0.5 + (h.y + 0.5) * k, z: h.z, visibility: 1 };
        return { world: w, image: f.image };
      });
    };
    var r = bat(short(0.2)), h = r.series.handSpeed;
    ok(h[r.events.unshifted] >= R.SWING_HAND_MIN && h[r.events.main] < R.SWING_HAND_MIN, '준비 — ' + [h[r.events.unshifted], h[r.events.main]]);
    eq([moved(r), Boolean(r.events.noSwing), typeof r.metrics.leadKnee], [8, false, 'number'], '스윙으로 보고 숫자를 낸다');
    var still = bat(short(0.05));
    eq([still.events.noSwing, moved(still)], [true, 0], '스윙이 없으면 옮기지 않는다 — 「움직임이 가장 빨랐던 때」');
  });

  test('촬영 방향: 옆에서 찍은 영상은 깊이 숫자를 재고, 앞 · 뒤(화면 속 두 발 간격이 몸통보다 좁음)면 비운다', async function () {
    var side = run({ fps: 120 });
    eq(side.view, 'side', '옆 — 화면 속 두 발 간격이 몸통의 약 1.8배');
    ok(typeof side.metrics.maxSeparation === 'number' && typeof side.metrics.stride === 'number', '옆이면 분리각 · 보폭을 잰다');
    var f = clip(120), i;
    for (i = 0; i < f.length; i++) f[i].image = f[i].image.map(function (p) { return { x: 0.5 + (p.x - 0.5) / 6, y: p.y, z: 0, visibility: 1 }; });
    var deep = A.analyzeMotion({ frames: f, mode: 'pitch', hand: 'R', fps: 120, aspect: 1 });
    eq(deep.view, 'depth', '두 발이 화면에서 겹쳐 보이면 앞 · 뒤');
    eq([deep.metrics.maxSeparation, deep.metrics.stride], [null, null], '깊이에 기대는 숫자는 비움');
    ok(typeof deep.metrics.pelvisPeak === 'number', '회전 속도는 그대로');
    var g = clip(120);
    for (i = 0; i < g.length; i++) g[i].image = g[i].image.map(function (p) { return { x: 0.5 + (p.x - 0.5) / 1.5, y: p.y, z: 0, visibility: 1 }; });
    var tilt = A.analyzeMotion({ frames: g, mode: 'pitch', hand: 'R', fps: 120, aspect: 1 });
    eq([tilt.view, tilt.quality.notes.indexOf('oblique') >= 0, side.quality.notes.indexOf('oblique')], ['side', true, -1], '두 발이 덜 벌어진(1.0~1.4) 옆 영상은 숫자를 두고 「비스듬」 안내만');
    eq([tilt.quality.level, typeof tilt.metrics.maxSeparation], [side.quality.level, 'number'], '안내는 신뢰도를 깎지 않는다');
    ok(M.NOTE_TEXT.oblique, '안내 문구');
  });

  test('회전 순서를 가리지 않는 경우: 피크 없음 · 120fps 미만(rules.js SEQ_MIN_FPS) · 2프레임 안 — 화면 · 목록 · 그래프가 같은 규칙', async function () {
    var seq = function (ms, res) { return { order: ['pelvis', 'trunk', 'hand'], proximalToDistal: true, pelvisToTrunkMs: ms, resolutionMs: res }; };
    eq([M.orderDoubt(seq(null, 8.3)), M.orderDoubt(seq(33, 33.3)), M.orderDoubt(seq(8, 8.3)), M.orderDoubt(seq(-8, 8.3)), M.orderDoubt(seq(17, 8.3))], ['none', 'slow', 'close', 'close', null], 'orderDoubt');
    var line = M.entryLine({ mode: 'pitch', fps: 30, metrics: { pelvisPeak: null, armAngle: 40, sequence: seq(33, 33.3) } });
    ok(line.indexOf('회전 속도는 재지 않았어요') > 0, '30fps 기록 목록 줄: ' + line);
    eq(M.entryLine({ mode: 'pitch', metrics: {} }), '잰 숫자가 없어요', '빈 기록도 빈칸이 아니다');
    eq([M.entrySequenceText({ order: ['pelvis', 'trunk', 'hand'], gapMs: 17, fps: 120 }), M.sequenceLabel(seq(16.67, 8.33))], ['골반 › 몸통 › 손(추정)', '골반 › 몸통 › 손(추정)'], '저장한 기록(17ms · 120fps 로 반올림)도 결과 화면과 같은 판정 — 2프레임');
    eq([M.orderDoubt(seq(50, 16.67)), M.orderDoubt(seq(50, 8.33)), M.orderDoubt(seq(50, 1000 / 119.88))], ['slow', null, null], '60fps 는 코치와 같이 순서를 말하지 않는다(rules.js SEQ_MIN_FPS 120) · 119.88fps 는 120 으로 본다');
    ok(M.entryLine({ mode: 'pitch', fps: 30, metrics: { pelvisPeak: 733, trunkPeak: 882 } }).indexOf('733') < 0, '느린 영상 기록에 예전에 저장된 회전 속도는 목록에 보이지 않는다');
    eq([M.sequenceText(['trunk', 'hand', 'pelvis'], 0), M.sequenceText(['hand', 'pelvis', 'trunk'], 0), M.sequenceText(['pelvis', 'trunk', 'hand'], 0), M.sequenceText(['pelvis', 'hand', 'trunk'], 30)], ['골반 = 몸통 › 손(추정)', '손(추정) › 골반 = 몸통', '골반 = 몸통 › 손(추정)', '골반 › 손(추정) › 몸통'], '묶을 때 손이 사이에 있어도 이름이 두 번 나오지 않는다');
    var C = await import('/js/motion/chart.js?v=29'), box = document.createElement('div');
    C.createChart(box, { result: run({ fps: 30 }), eventLabel: '릴리스', onSeek: function () {} });
    ok(box.textContent.indexOf('그리지 않아요') >= 0 && !box.querySelector('svg'), '30fps 는 회전 속도 그래프 대신 까닭 한 줄');
    var O = await import('/js/motion/overlay.js?v=25');
    eq([O.limbTooLong({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.6 }, 100, 100, 10), O.limbTooLong({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.7 }, 100, 100, 10), O.limbTooLong({ x: 0, y: 0 }, { x: 1, y: 1 }, 100, 100, 0)], [false, true, false], '팔 · 다리 한 마디가 몸통의 1.2배를 넘으면 그리지 않는다(몸통을 모르면 거르지 않음)');
  });
})();
