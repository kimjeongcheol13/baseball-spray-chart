// 선수용 화면 · 리포트의 현장 말: js/motion/fieldtalk.js — 숫자 · 단위 없이 무슨 일이 있었는지만 말한다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var F, R;
  function result(mode, metrics, quality) {
    var m = Object.assign({ pelvisPeak: 640, trunkPeak: 905, maxSeparation: 31, stride: 84, leadKnee: 152, trunkTilt: 21, elbowAtPlant: 92, armAngle: 41, releaseFront: 15, releaseHeight: 179,
      headMove: 3, contactFront: 8, contactHeight: 120,
      sequence: { order: ['pelvis', 'trunk', 'hand'], proximalToDistal: true, pelvisToTrunkMs: 42, resolutionMs: 8.3 } }, metrics || {});
    return { mode: mode, hand: 'R', events: { main: 0, plant: 0, auto: true }, quality: quality || { level: 'mid', notes: [] }, metrics: m };
  }
  var byLabel = function (rows) { var o = {}; rows.forEach(function (r) { o[r.label] = r.text; }); return o; };

  test('(준비) 현장 말 모듈을 불러온다', async function () {
    F = await import('/js/motion/fieldtalk.js?v=27');
    R = await import('/js/motion/report.js?v=53');
    ok(F.headline && F.talkRows, '모듈 로드');
  });

  test('맨 위 한 줄: 순서대로 · 손이 일찍 · 상체가 먼저 · 가릴 수 없음 (투수는 팔, 타자는 손)', async function () {
    eq(F.headline(result('pitch')), { tone: 'good', text: '하체 → 상체 → 팔, 순서대로 나왔어요.' }, '투수 순서대로');
    eq(F.headline(result('bat', { sequence: { proximalToDistal: false, pelvisToTrunkMs: 30 } })).text, '하체 → 상체까지는 순서대로, 손이 조금 일찍 나왔어요.', '타자 손이 일찍');
    eq(F.headline(result('bat', { sequence: { proximalToDistal: false, pelvisToTrunkMs: -20 } })).tone, 'warn', '상체가 먼저');
    eq(F.headline(result('bat', { sequence: { proximalToDistal: null, pelvisToTrunkMs: 0 } })).tone, 'info', '같은 프레임');
    eq(F.headline(result('pitch', { sequence: { proximalToDistal: null, pelvisToTrunkMs: 40 } })), { tone: 'info', text: '하체 → 상체 순서였어요. 팔은 언제 가장 빨랐는지 잡지 못했어요.' }, '팔 피크를 못 찾음 — 순서대로라고 하지 않는다');
    eq(F.headline(result('pitch', {}, { level: 'low', notes: ['noRotation'] })).tone, 'warn', '회전을 못 찾으면 순서를 말하지 않는다');
  });

  test('꼬임 · 빠르기: 전력분석용 풀이(insight.js)와 같은 경계 — 두 화면이 엇갈리지 않는다', async function () {
    var I = await import('/js/motion/insight.js?v=31');
    var twist = function (sep) { return byLabel(F.talkRows(result('pitch', { maxSeparation: sep }), null))['꼬임']; };
    var line = function (sep) { return I.summaryLines(result('pitch', { maxSeparation: sep }), null).map(function (l) { return l.text; }).join(' '); };
    [[0.7, '거의 같이', '한 덩어리'], [14.6, '늦게 따라왔어요', '뒤따라'], [35, '늦게 따라왔어요', '뒤따라'], [35.6, '크게 먼저', '크게 먼저']].forEach(function (c) {
      ok(twist(c[0]).indexOf(c[1]) >= 0 && line(c[0]).indexOf(c[2]) >= 0, '분리각 ' + c[0] + ': ' + twist(c[0]));
    });
    eq(twist(0.4), '꼬임을 잡지 못했어요. 다시 분석하면 달라질 수 있어요.', '0 으로 반올림되면 잡지 못함');
    eq(I.changeList({}, null), { found: [], hidden: 0, compared: 0 }, '지난 기록이 없으면 빈 결과');
  });

  test('투수 줄: 팔 각도 이름 · 앞다리 · 공 놓는 곳 · 단위 없음', async function () {
    var rows = F.talkRows(result('pitch'), null), t = byLabel(rows);
    eq(rows.map(function (r) { return r.label; }), ['꼬임', '힘 전달', '보폭', '앞다리', '상체', '팔 각도', '공 놓는 곳', '지난번과', '이번 영상'], '줄 순서');
    eq([t['팔 각도'], t['앞다리'], t['공 놓는 곳'], t['보폭']], ['스리쿼터', '조금 굽힌 채 버텼어요.', '앞발보다 앞에서 놓았어요.', '다리 길이의 0.8배만큼 내디뎠어요.'], '몸 모양');
    ok(rows.every(function (r) { return !/°|ms|±|%/.test(r.text); }), '단위 · ± 가 없다');
    eq([70, 50, -10, -45].map(function (a) { return byLabel(F.talkRows(result('pitch', { armAngle: a }), null))['팔 각도']; }), ['오버핸드', '스리쿼터', '사이드암', '언더핸드'], '팔 각도 이름 (-13 · -22° 투수도 사이드암)');
    var arm = function (fps) { var r = result('pitch', { armAngle: null }); r.fps = fps; return byLabel(F.talkRows(r, null))['팔 각도']; };
    eq([arm(30), arm(120)], ['이 영상(초당 50프레임 미만)으로는 잴 수 없어요.', '공 놓는 순간 팔 모양을 믿을 만큼 잡지 못했어요.'], '못 재면 이름을 대지 않고 까닭을 말한다');
  });

  test('타자 줄: 머리 · 맞히는 포인트(앞 · 근처 · 뒤)', async function () {
    var t = byLabel(F.talkRows(result('bat'), null));
    eq([t['머리'], t['맞히는 포인트']], ['거의 제자리였어요.', '앞발보다 앞에서 맞혔어요.'], '기본');
    eq(byLabel(F.talkRows(result('bat', { contactFront: -7, headMove: 14 }), null))['맞히는 포인트'], '앞발보다 뒤에서 맞혔어요.', '뒤');
    eq(byLabel(F.talkRows(result('bat', { contactFront: 2 }), null))['맞히는 포인트'], '앞발 근처에서 맞혔어요.', '근처');
    ok(!('팔 각도' in t), '타자에는 팔 각도 없음');
  });

  test('지난번과 · 이번 영상 · 꼬임 주의 · 회전을 못 찾으면 영상 줄만', async function () {
    var said = function (change) { return byLabel(F.talkRows(result('pitch'), change))['지난번과']; };
    eq(said({ found: [{ name: '상체 회전', up: true }], hidden: 0, compared: 3 }), '상체 회전 ↑. 회전 · 꼬임의 나머지는 비슷해요.', '달라진 것');
    eq(said({ found: [], hidden: 0, compared: 3 }), '회전 · 꼬임이 거의 같아요.', '같음');
    eq(said({ found: [], hidden: 1, compared: 3 }), '회전 · 꼬임이 조금 다르지만 같다고 봐도 되는 만큼이에요.', '흔들림 폭 안');
    eq(said({ found: [], hidden: 0, compared: 0 }), '지난 기록에 견줄 숫자가 없어요.', '견줄 것 없음 — 같다고 말하지 않는다');
    var low = byLabel(F.talkRows(result('bat', {}, { level: 'low', notes: ['lowFps'] }), null))['이번 영상'];
    eq(low, '영상 상태가 좋지 않아 참고만 해 주세요. 다음엔 초당 60프레임 이상으로 찍어 주세요.', '낮음 + 다시 찍을 때 하나');
    var two = F.talkRows(result('pitch'), null, { rivals: [1.2, 1.6] }).filter(function (r) { return r.label === '이번 영상'; })[0];
    eq([two.tone, two.text], ['warn', '영상 상태가 보통이에요. 공 놓는 순간이 두 곳으로 보여서 몸 모양은 다를 수 있어요.'], '순간 후보가 둘');
    eq(byLabel(F.talkRows(result('pitch'), null, { still: { from: 20, to: 22 } }))['꼬임'], '카메라 각도 때문에 이번 영상의 꼬임은 믿기 어려워요.', '분리각 그대로');
    var empty = F.talkRows(result('bat', {}, { level: 'low', notes: ['noSwing'] }), null);
    eq(empty.map(function (r) { return r.label; }), ['이번 영상'], '스윙이 없으면 몸 이야기를 하지 않는다');
    ok(F.headline(result('bat', {}, { level: 'low', notes: ['noSwing'] })).text.indexOf('직접 골라') > 0, '스윙이 없으면 직접 고르라고 안내');
    var split = byLabel(F.talkRows(result('bat', {}, { level: 'low', notes: ['momentSplit'] }), null, { rivals: [1, 2] }))['이번 영상'];
    ok(split.indexOf('맞히는 순간이 한 곳으로 정해지지 않았어요') > 0 && split.indexOf('두 곳으로') < 0, '읽을 때마다 순간이 다르면 직접 고르라고 한 번만: ' + split);
    var saved = byLabel(F.talkRows(result('bat', {}, { level: 'low', notes: ['rescued', 'noSwing'] }), null, { pickName: '선수 다시 고르기' }))['이번 영상'];
    ok(saved.indexOf('확대해서 다시 분석했어요') > 0 && saved.indexOf('「선수 다시 고르기」로 선수를') > 0, '확대해 살린 읽기는 선수용에서도 확인해 달라고 한다: ' + saved);
    var gap = byLabel(F.talkRows(result('bat', {}, { level: 'low', notes: ['sightGap'], gap: { from: 1, to: 1.2, seconds: 0.2, mode: 'bat' } }), null))['이번 영상'];
    ok(gap.indexOf('중간에 선수가 0.20초 동안 안 보였어요(1.00~1.20초)') > 0, '중간에 안 보였으면 선수용에서도 알린다: ' + gap);
    var none = F.talkRows(result('pitch', {}, { level: 'low', notes: ['noRotation'] }), null);
    eq(none.map(function (r) { return r.label; }), ['이번 영상'], '회전 없음');
  });

  test('선수용 리포트: 현장 말 줄 · 숫자 칸 없음 · 파일 이름', async function () {
    var m = R.reportModel({ result: result('pitch'), spread: null, name: '박투수', side: '우투', at: new Date(2026, 11, 3), audience: 'player' });
    eq([m.audience, m.title, m.who], ['player', '투수 동작 리포트 · 선수용', '박투수 · 우투'], '머리');
    eq(m.talk.head.text, '하체 → 상체 → 팔, 순서대로 나왔어요.', '맨 위 한 줄');
    ok(m.talk.rows.length > 5 && !m.rows && !m.lines, '숫자 칸 · 풀이 줄 없음');
    eq(R.reportFileName('pitch', new Date(2026, 11, 3), 'player'), 'spraylab-pitch-player-report-2026-12-03.png', '선수용 파일');
    eq(R.reportFileName('bat', new Date(2026, 11, 3)), 'spraylab-bat-report-2026-12-03.png', '전력분석용은 예전 이름 그대로');
    var D = await import('/js/motion/report-draw.js?v=2'), cv = await D.drawReport(m, null);
    ok(cv.width === 1080 && cv.height > 600, '선수용 리포트를 그린다: ' + cv.width + '×' + cv.height);
  });
})();
