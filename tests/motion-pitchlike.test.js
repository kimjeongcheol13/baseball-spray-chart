// 동작 분석 — 「타자」로 둔 투구 영상 알아보기 (js/motion/pitchlike.js)
(function () {
  var T = window.__T, ok = T.ok, test = T.test;
  var P, ASPECT = 16 / 9, HZ = 30;
  // 관절 33개(화면 비율). h = 키(화면 높이 비율) · gap = 두 손목 사이(몸통 길이 배)
  function pose(h, gap) {
    var top = 0.5 - h / 2, torso = 0.3 * h, lm = [], i;
    for (i = 0; i < 33; i++) lm.push({ x: 0.5, y: top + 0.18 * h, z: 0, visibility: 1 });
    lm[0] = { x: 0.5, y: top, z: 0, visibility: 1 };
    [[11, 12, 0.18], [23, 24, 0.48], [25, 26, 0.74], [27, 28, 1]].forEach(function (p) {
      lm[p[0]] = { x: 0.48, y: top + p[2] * h, z: 0, visibility: 1 };
      lm[p[1]] = { x: 0.52, y: top + p[2] * h, z: 0, visibility: 1 };
    });
    var half = gap * torso / 2 / ASPECT;
    lm[15] = { x: 0.5 - half, y: top + 0.25 * h, z: 0, visibility: 1 };
    lm[16] = { x: 0.5 + half, y: top + 0.25 * h, z: 0, visibility: 1 };
    return lm;
  }
  // 1초 영상 · impact = 타격으로 찾은 임팩트(초) · gapAt(t) = 그때 두 손 사이
  function clipOf(h, gapAt) {
    var frames = [], times = [], i;
    for (i = 0; i < HZ; i++) { times.push(i / HZ); frames.push({ image: pose(h, gapAt(i / HZ)), world: [] }); }
    return { frames: frames, times: times, aspect: ASPECT };
  }
  var batAt = function (t) { return { ok: true, events: { main: Math.round(t * HZ) } }; };
  var throwing = function (t) { return t > 0.4 && t < 0.75 ? 2.5 : 0.3; };   // 팔을 뒤로 뺐다가 던진다
  // 칸 몫(share)만큼 발목이 화면 아래로 나갔다 — 카메라 바로 앞 심판 · 포수
  function feetCut(clip, share) {
    clip.frames.slice(0, Math.round(share * clip.frames.length)).forEach(function (f) { f.image[27].y = f.image[28].y = 1.05; });
    return clip;
  }

  test('(준비) 모듈을 불러온다', async function () {
    P = await import('/js/motion/pitchlike.js?v=3');
  });

  test('가까이 찍은 투수 — 임팩트 앞에 두 손이 벌어졌다 → 투구', function () {
    ok(P.pitchClue(clipOf(0.6, throwing), batAt(0.7)) === 'yes', '투구');
  });

  test('방망이를 쥔 타자 · 친 뒤에만 손을 놓은 타자 → 그대로', function () {
    ok(P.pitchClue(clipOf(0.6, function () { return 0.3; }), batAt(0.7)) === 'no', '두 손이 늘 모임');
    ok(P.pitchClue(clipOf(0.6, function (t) { return t > 0.75 ? 2.5 : 0.3; }), batAt(0.7)) === 'no', '친 뒤에 한 손을 놓음');
    ok(P.pitchClue(clipOf(0.6, function () { return 1; }), batAt(0.7)) === 'no', '두 손이 조금 벌어진 채(번트 · 한 손 미끄러짐) — 크게 벌린 적 없음');
  });

  test('관절이 튄 칸은 세지 않는다', function () {
    var c = clipOf(0.6, function () { return 0.3; });
    [12, 13, 14, 15, 16, 17, 18, 19].forEach(function (i) { c.frames[i].image = pose(0.15, 6); });   // 임팩트 앞 칸마다 몸통이 작게 튀며 손이 벌어졌다
    ok(P.pitchClue(c, batAt(0.7)) === 'no', '타자 그대로');
  });

  test('발이 화면 밖인 칸이 절반 넘는 사람(카메라 앞 심판) → 그대로 · 가끔 잘린 가까운 투수는 투구', function () {
    ok(P.pitchClue(feetCut(clipOf(0.6, throwing), 0.64), batAt(0.7)) === 'no', '심판(64%)');
    ok(P.pitchClue(feetCut(clipOf(0.6, throwing), 0.33), batAt(0.7)) === 'yes', '가까이 찍은 투수(33%)');
    ok(!P.confirmsPitch(feetCut(clipOf(0.6, throwing), 0.9), { ok: true, quality: { notes: [] } }), '투수로 읽어도 심판');
  });

  test('작게 잡힌 사람 · 타격으로 못 잰 영상 → 투수로 읽어 본다(maybe) · 시각이 없으면 그대로', function () {
    ok(P.pitchClue(clipOf(0.28, throwing), batAt(0.7)) === 'maybe', '작게 잡힌 사람(멀리 찍힌 투수 · 심판 · 포수)');
    ok(P.pitchClue(clipOf(0.28, function () { return 0.3; }), batAt(0.7)) === 'no', '작게 잡힌 타자');
    ok(P.pitchClue(clipOf(0.6, throwing), { ok: false }) === 'maybe', '타격 계산 실패');
    ok(P.pitchClue({ frames: [], times: null }, { ok: false }) === 'no', '읽은 시각 없음');
    ok(P.pitchClue(clipOf(0.6, throwing), { ok: false, reason: 'short' }) === 'no', '읽은 칸이 너무 적음 — 투수로 읽어도 같다');
    ok(P.pitchClue({ frames: [{ image: null }], times: [0], aspect: ASPECT }, batAt(0)) === 'maybe', '잡힌 사람이 없음');
  });

  test('투수로 읽어 본 것 — 팔을 뒤로 뺐고 포수가 아니면 투구', function () {
    var pitch = function (notes) { return { ok: true, quality: { notes: notes } }; };
    ok(P.confirmsPitch(clipOf(0.2, throwing), pitch(['tiny'])), '멀리 찍힌 투수');
    ok(!P.confirmsPitch(clipOf(0.2, function () { return 0.3; }), pitch([])), '손을 크게 벌린 적 없음');
    ok(!P.confirmsPitch(clipOf(0.2, throwing), pitch(['squat'])), '쪼그려 앉은 포수');
    ok(!P.confirmsPitch(clipOf(0.2, throwing), { ok: false }), '투수로도 못 잼');
    ok(!P.confirmsPitch({ frames: [{ image: null }], times: [0], aspect: ASPECT }, pitch([])), '잡힌 사람이 없음');
  });
})();
