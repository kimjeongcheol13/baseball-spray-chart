// 동작 분석 — 엔진에 그림을 더 잘 보여 주는 요령 (js/motion/boost.js): 확대 · 거울 · 살살 다듬기
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var B, S;
  var near = function (v, want, tol, m) { ok(typeof v === 'number' && Math.abs(v - want) <= tol, m + ' — 기대 ' + want + ' ± ' + tol + ', 실제 ' + v); };
  // 골반 가운데 (cx, cy) · 몸통 길이 0.2 인 사람. 왼손목(15)만 x = wristX 로 둔다
  function person(cx, cy, wristX) {
    var p = [], i;
    for (i = 0; i < 33; i++) p.push({ x: cx, y: cy, z: 0, visibility: 1 });
    p[11] = { x: cx + 0.05, y: cy - 0.2, z: 0, visibility: 1 }; p[12] = { x: cx - 0.05, y: cy - 0.2, z: 0, visibility: 1 };
    p[23] = { x: cx + 0.03, y: cy, z: 0, visibility: 1 }; p[24] = { x: cx - 0.03, y: cy, z: 0, visibility: 1 };
    p[15] = { x: wristX, y: cy - 0.1, z: 0, visibility: 1 };
    return p;
  }
  // 원래 그림에서 사람 p 를 좌우로 뒤집어 그린 그림에서 엔진이 낼 답(왼쪽 · 오른쪽 번호도 바뀐다)
  function flippedAnswer(p) { return B.unmirrorImage(p); }   // 뒤집기는 두 번 하면 제자리 — 같은 함수로 만든다
  var answer = function (lm) { return { landmarks: [lm], worldLandmarks: [lm] }; };

  test('준비', async function () {
    B = await import('/js/motion/boost.js?v=1');
    S = await import('/js/motion/signal.js?v=7');
    ok(B && S, '불러옴');
  });

  test('① 확대: 지금 읽은 넓이의 60% 보다 작을 때만 다시 읽고, 선수를 덜 놓친 쪽을 쓴다', async function () {
    ok(B.worthZoom({ w: 0.3, h: 0.3 }, null), '화면 전체 → 작은 네모');
    ok(!B.worthZoom({ w: 0.9, h: 0.9 }, null), '거의 화면 전체면 다시 읽지 않는다');
    ok(!B.worthZoom({ w: 0.25, h: 0.25 }, { w: 0.3, h: 0.3 }), '이미 꼭 맞는 네모');
    ok(!B.worthZoom(null, null), '네모 없음');
    var read = function (missing, p) { return { missing: missing, frames: [{ image: p }, { image: p }, { image: null }] }; };
    var one = person(0.5, 0.6, 0.62), small = one.map(function (q) { return { x: 0.5 + (q.x - 0.5) / 2, y: 0.6 + (q.y - 0.6) / 2, z: 0, visibility: 1 }; });
    ok(B.keepZoomed(read(1, one), read(1, one)), '같은 사람을 같은 만큼 찾았으면 확대한 쪽');
    ok(!B.keepZoomed(read(2, one), read(1, one)), '더 놓쳤으면 처음 쪽');
    ok(!B.keepZoomed(read(0, person(0.8, 0.6, 0.9)), read(1, one)), '다른 사람이면 처음 쪽');
    ok(!B.keepZoomed(read(0, small), read(1, one)), '뼈대가 절반 크기면 처음 쪽');
    eq(B.clampTo({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }), { x: 0.25, y: 0.25, w: 0.25, h: 0.25 }, '감싼 네모 밖으로 나가지 않는다');
  });

  test('② 거울: 뒤집은 답을 되돌리면 왼쪽 · 오른쪽이 맞고, 두 답은 보이는 만큼 평균한다', async function () {
    var p = person(0.5, 0.6, 0.62), back = B.unmirrorImage(flippedAnswer(p));
    near(back[15].x, 0.62, 1e-12, '두 번 뒤집으면 제자리 — 왼손목');
    var f = flippedAnswer(p);
    near(f[16].x, 1 - 0.62, 1e-12, '뒤집은 그림에서는 왼손목이 오른손목 자리로');
    eq(B.unmirrorWorld([{ x: 0.3, y: 1 }].concat(p.slice(1)))[0].x, -0.3, 'world 는 x → -x');
    // 원래 답은 왼손목을 0.62, 뒤집은 답(되돌리면)은 0.66 으로 봄 → 평균 0.64
    var blended = B.blendResults(answer(p), answer(flippedAnswer(person(0.5, 0.6, 0.66))));
    near(blended.landmarks[0][15].x, 0.64, 1e-9, '같은 사람이면 평균');
    var shy = person(0.5, 0.6, 0.66); shy[15].visibility = 0.25;   // 뒤집은 쪽이 손목을 잘 못 봄 → 원래 쪽을 더 믿는다
    near(B.blendResults(answer(p), answer(flippedAnswer(shy))).landmarks[0][15].x, 0.62 + 0.04 * 0.2, 1e-9, '보이는 만큼 가중 평균');
  });

  test('② 거울: 한쪽만 찾았으면 찾은 쪽, 다른 사람을 잡았으면 원래 그림 쪽', async function () {
    var p = person(0.5, 0.6, 0.62), none = { landmarks: [], worldLandmarks: [] };
    eq(B.blendResults(answer(p), none).landmarks[0][15].x, 0.62, '뒤집은 쪽이 못 찾음');
    near(B.blendResults(none, answer(flippedAnswer(p))).landmarks[0][15].x, 0.62, 1e-12, '원래 쪽이 못 찾음 → 되돌린 뒤집은 답');
    var other = person(0.8, 0.6, 0.9);   // 골반이 0.3 떨어짐(몸통 0.2 의 1.5배) → 다른 사람
    eq(B.blendResults(answer(p), answer(flippedAnswer(other))).landmarks[0][15].x, 0.62, '다른 사람이면 원래 쪽');
  });

  test('② 거울: 왼쪽 · 오른쪽이 바뀐 답과는 평균하지 않는다(어깨 · 골반이 한 점이 되지 않게) · 겹친 옆모습은 바뀐 것이 아니다', async function () {
    var p = person(0.5, 0.6, 0.62), swapped = p.slice();
    [[11, 12], [23, 24]].forEach(function (s) { swapped[s[0]] = p[s[1]]; swapped[s[1]] = p[s[0]]; });
    ok(B.sidesSwapped(p, swapped), '바뀐 것을 알아챈다'); ok(!B.sidesSwapped(p, p), '같은 답은 아니다');
    var out = B.blendResults(answer(p), answer(flippedAnswer(swapped))).landmarks[0];
    near(out[23].x - out[24].x, 0.06, 1e-9, '골반 폭이 그대로');
    // 옆모습: 두 어깨가 겹쳐 있어 조금만 흔들려도 반대쪽과 더 가깝다 → 그대로 평균한다(장마다 평균했다 말았다 하면 값이 튄다)
    var side = p.slice(), shaken; side[11] = Object.assign({}, p[11], { x: 0.501 }); side[12] = Object.assign({}, p[12], { x: 0.499 });
    shaken = side.slice(); shaken[11] = side[12]; shaken[12] = side[11];
    ok(!B.sidesSwapped(side, shaken), '겹친 어깨가 조금 흔들린 것은 바뀐 것이 아니다');
  });

  // ── 읽는 순서(pose.js samplePoses) — 가짜 영상 · 가짜 엔진 ──
  // 화면은 cutFrom 초부터 가장자리만 하얗게 바뀐다(가운데 선수 둘레는 그대로) — 잘라 보면 화면이 바뀐 줄 모른다
  function fakeVideo(cutFrom) {
    var v = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }), c = v.getContext('2d'), t = 0;
    Object.defineProperty(v, 'currentTime', { get: function () { return t; }, set: function (x) {
      t = x; c.fillStyle = x >= cutFrom ? '#fff' : '#000'; c.fillRect(0, 0, 320, 180); c.fillStyle = '#080'; c.fillRect(100, 10, 120, 160);
      setTimeout(function () { v.dispatchEvent(new Event('seeked')); }, 2);
    } });
    v.videoWidth = 320; v.videoHeight = 180; v.pause = function () {};
    return v;
  }
  // 가짜 엔진: 빈 화면(64×36)이 아니면 몇 번째 그림인지 세고 onShot(n, 그림) 을 부른 뒤, 화면 가운데의 선수를 답한다(잘라 낸 그림이면 그만큼 크게)
  function fakeEngine(video, onShot) {
    var n = 0;
    return { setOptions: async function () {}, detectForVideo: function (img) {
      if (img.width === 64 && img.height === 36) return { landmarks: [], worldLandmarks: [] };
      if (onShot) onShot(++n, img);
      return answer(img === video ? person(0.5, 0.6, 0.55) : person(0.5, 0.6, 0.55).map(function (p) { return { x: 0.5 + (p.x - 0.5) * 3, y: 0.5 + (p.y - 0.5) * 3, z: 0, visibility: 1 }; }));
    } };
  }
  async function sample(video, engine, opts) {
    var P = await import('/js/motion/pose.js?v=60'), raf = window.requestAnimationFrame;
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 4); };
    try { return await P.samplePoses(video, engine, Object.assign({ start: 0, end: 0.35, hz: 30, loadTwin: async function () { return null; } }, opts)); } finally { window.requestAnimationFrame = raf; }
  }

  test('읽기: 확대해 다시 읽는 중에 중단하면 중단한 것이다(처음 읽은 것을 다 읽은 척 내놓지 않는다)', async function () {
    var video = fakeVideo(9), zooming = false;
    var out = await sample(video, fakeEngine(video), { onZoom: function () { zooming = true; }, shouldStop: function () { return zooming; } });
    ok(zooming, '확대 읽기를 시작했다'); eq(out.stopped, true, '중단');
  });

  test('선수 찾기: 조각마다 따로(IMAGE) 보고 화면 전체 자리로 되돌린다 · 뒤에 넘기는 시각은 그만큼 앞선다', async function () {
    var P = await import('/js/motion/pose.js?v=60'), video = fakeVideo(9), modes = [], shots = 0, seen = [], raf = window.requestAnimationFrame;
    var engine = { setOptions: async function (o) { modes.push(o.runningMode); }, detect: function () { shots++; return answer(person(0.5, 0.6, 0.55)); },
      detectForVideo: function (img, ts) { seen.push(ts); return { landmarks: [], worldLandmarks: [] }; } };
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 4); };
    var read = function () { return P.samplePoses(video, engine, { start: 0, end: 0.1, hz: 30, loadTwin: async function () { return null; } }); };
    var people;
    try { await read(); var before = seen[seen.length - 1]; seen = []; people = await P.findPeople(video, engine, 0, P.TINY_TILES); await read(); } finally { window.requestAnimationFrame = raf; }
    eq([shots, P.TINY_TILES.length, people.length], [25, 25, 25], '조각 수만큼'); eq(modes, ['VIDEO', 'IMAGE', 'VIDEO'], '읽을 때는 다시 VIDEO');
    ok(seen[0] >= before + 25, '찾기에 쓴 시각 뒤부터: ' + before + ' → ' + seen[0]);
    var first = P.TINY_TILES[0]; ok(Math.abs(people[0][23].y - (first.y + 0.6 * first.h)) < 0.02, '첫 조각 자리: ' + people[0][23].y);
  });

  test('읽기: 확대 읽기가 실패해도 처음 읽은 것을 쓰고, 기억하지 않게 표시한다', async function () {
    var video = fakeVideo(9), out = await sample(video, fakeEngine(video, function (n, img) { if (img !== video) throw new Error('엔진 깨짐'); }));
    eq([out.stopped, out.missing, out.degraded], [false, 0, true], '처음 읽은 것');
  });

  test('읽기: 거울 엔진이 도중에 깨지면 거울 없이 처음부터 다시 읽는다(본 엔진의 분석은 살린다)', async function () {
    var video = fakeVideo(9), shots = 0, broken = fakeEngine(video, function (n) { if (n === 3) throw new Error('거울 깨짐'); }), given = false;
    var out = await sample(video, fakeEngine(video, function () { shots++; }), { region: { x: 0.3, y: 0, w: 0.4, h: 1 }, loadTwin: async function () { if (given) return null; given = true; return broken; } });
    eq([out.stopped, out.missing, out.degraded], [false, 0, true], '끝까지 읽음');
    ok(shots >= 13, '깨진 뒤 열 칸을 처음부터 다시: ' + shots);
  });

  test('읽기: 화면이 바뀐 칸은 처음 읽은 것을 그대로 쓴다(잘라 낸 그림에서는 안 보인다)', async function () {
    var video = fakeVideo(0.2), zoomed = 0, out = await sample(video, fakeEngine(video, function (n, img) { if (img !== video) zoomed++; }));
    ok(zoomed > 0, '확대해 읽었다'); eq(out.cuts, 1, '바뀐 화면 하나'); eq(out.shot, { from: 0, to: 5 }, '긴 장면만');
  });

  // ── 버린 확대 읽기 살리기(rescue.js) ──
  // 처음 두 칸만 엉뚱한 뼈대로 잡고 그 뒤는 못 찾는 엔진. 확대한 그림에서는 선수를 끝까지 찾는다
  function strayFirst(video) {
    var full = fakeEngine(video), n = 0, less = person(0.5, 0.6, 0.55).map(function (q) { return { x: 0.5 + (q.x - 0.5) * 2, y: 0.5 + (q.y - 0.5) * 2, z: 0, visibility: 1 }; });
    return { setOptions: full.setOptions, detectForVideo: function (img) {
      if (img.width === 64 && img.height === 36) return { landmarks: [], worldLandmarks: [] };
      if (img !== video) return answer(less);   // 처음 잡은 뼈대보다 훨씬 작다 — 다른 사람으로 본다
      return ++n <= 2 ? answer(person(0.5, 0.6, 0.55)) : { landmarks: [], worldLandmarks: [] };
    } };
  }

  test('살리기: 버린 확대 읽기를 처음 읽은 것과 함께 넘긴다 · 확대한 쪽을 썼으면 넘기지 않는다', async function () {
    var R = await import('/js/motion/rescue.js?v=1'), video = fakeVideo(9), out = await sample(video, strayFirst(video));
    eq([out.frames.length, out.missing], [10, 8], '쓰는 것은 지금처럼 처음 읽은 것');
    eq(out.zoomed && out.zoomed.missing, 0, '버린 확대 읽기는 다 찾았다');
    ok(R.canRescue(out, out.zoomed, null), '살릴 수 있다');
    var fine = fakeVideo(9), good = await sample(fine, fakeEngine(fine));
    eq(good.zoomed, null, '확대한 쪽을 썼다');
  });

  test('살리기: 처음 읽은 것이 절반 미만 · 확대 읽기가 절반 이상일 때만 · 네모 안에 다른 사람만 있으면 안 한다', async function () {
    var R = await import('/js/motion/rescue.js?v=1');
    var clip = function (seen, others) { return { others: others || 0, frames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return { world: i < seen ? person(0.5, 0.6, 0.55) : null }; }) }; };
    eq([R.canRescue(clip(4), clip(5), null), R.canRescue(clip(5), clip(10), null), R.canRescue(clip(4), clip(4), null), R.canRescue(clip(4), null, null)], [true, false, false, false], '경계');
    var box = { x: 0, y: 0, w: 0.5, h: 1 };
    eq([R.canRescue(clip(4, 3), clip(9), box), R.canRescue(clip(4, 0), clip(9), box), R.canRescue(clip(4, 3), clip(9), null)], [false, true, true], '네모 안의 다른 사람');
    var high = { level: 'high', notes: ['a'] };
    eq([R.rescuedQuality(high, true), R.rescuedQuality(high, false)], [{ level: 'low', notes: ['rescued', 'a'] }, high], '살렸으면 「낮음」 + 안내');
    var M = await import('/js/motion/metrics.js?v=32');
    ok(M.noteText('rescued', high, '선수 다시 고르기').indexOf('다른 사람이면 「선수 다시 고르기」로 선수를') > 0, '버튼과 같은 이름으로 안내한다');
    var kept = { frames: [] }, out = { read: { clip: kept } }; R.markRescued(out);
    eq([out.read.clip.rescued, kept.rescued], [true, undefined], '읽어 둔 것에는 적지 않는다');
  });

  test('살리기: 실패했고 살릴 것이 있을 때만 한 번 더 읽는다 · 살려도 안 되거나 오류가 나면 처음 것으로', async function () {
    var R = await import('/js/motion/rescue.js?v=1');
    // reads = 차례로 나올 것('ok' | 'bad' | null(중단) | Error)
    var run = async function (reads, able) {
      var log = [], n = 0;
      var got = await R.withRescue({
        read: async function () { var r = reads[n++]; log.push('read'); if (r instanceof Error) throw r; return r; },
        failed: function (r) { return r === 'bad'; }, able: function () { return able; }, begin: function () { log.push('begin'); },
        fatal: function (e) { return e.message === '끊김'; }, giveUp: function (first) { log.push('back:' + first); },
      }).catch(function (e) { return '던짐:' + e.message; });
      return [got, log.join(' ')];
    };
    eq(await run(['ok'], true), ['ok', 'read'], '통과한 영상은 그대로');
    eq(await run(['bad'], false), ['bad', 'read'], '살릴 것이 없다');
    eq(await run([null], true), [null, 'read'], '중단');
    eq(await run(['bad', 'ok'], true), ['ok', 'read begin read'], '살렸다');
    eq(await run(['bad', null], true), [null, 'read begin read'], '살리다 중단');
    eq(await run(['bad', 'bad'], true), ['bad', 'read begin read back:bad'], '살려도 안 됨');
    eq(await run(['bad', new Error('상한')], true), ['bad', 'read begin read back:bad'], '상한 · 엔진 오류');
    eq(await run(['bad', new Error('끊김')], true), ['던짐:끊김', 'read begin read'], '다른 앱에 다녀옴');
  });

  test('③ 살살 다듬기: 30fps(sigma 1)에서도 잡음을 가우시안보다 더 남기지 않는다', async function () {
    var spike = []; for (var i = 0; i < 41; i++) spike.push(i === 20 ? 1 : 0);   // 한 칸짜리 튐의 응답 제곱합 = 남는 잡음
    var left = function (a) { return a.reduce(function (sum, x) { return sum + x * x; }, 0); };
    ok(left(B.smoothPeaks(spike, 1)) <= left(S.smooth(spike, 1)), left(B.smoothPeaks(spike, 1)).toFixed(3) + ' · ' + left(S.smooth(spike, 1)).toFixed(3));
  });

  test('③ 살살 다듬기: 잡음은 가우시안만큼 줄이고, 꼭대기는 덜 깎는다 · 곧은 선은 그대로', async function () {
    var peak = []; for (var i = 0; i < 41; i++) peak.push(Math.exp(-((i - 20) * (i - 20)) / (2 * 9)));   // 폭(표준편차) 3칸짜리 봉우리
    ok(B.smoothPeaks(peak, 1.2)[20] > S.smooth(peak, 1.2)[20], '꼭대기를 덜 깎음: ' + B.smoothPeaks(peak, 1.2)[20] + ' > ' + S.smooth(peak, 1.2)[20]);
    var seed = 7, noise = []; for (i = 0; i < 4000; i++) { seed = (seed * 16807) % 2147483647; noise.push(seed / 2147483647 - 0.5); }
    var v = function (a) { return a.reduce(function (s, x) { return s + x * x; }, 0) / a.length; };
    var ratio = v(B.smoothPeaks(noise, 1.2)) / v(noise), gauss = v(S.smooth(noise, 1.2)) / v(noise);
    ok(Math.abs(ratio - gauss) < 0.05, '잡음 줄이는 정도가 비슷: SG ' + ratio + ' · 가우시안 ' + gauss);
    var line = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], out = B.smoothPeaks(line, 1.2);
    near(out[6], 7, 1e-9, '곧은 선 가운데는 그대로');
    eq(B.smoothPeaks([1, 2, 3], 0), [1, 2, 3], 'sigma 0 이면 그대로');
  });
})();
