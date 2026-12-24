// 한 장 리포트: 내용(js/motion/report.js) · 그리기(js/motion/report-draw.js) — 투수판 · 타자판
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var R, D, G, CALC;
  // 분석 결과 한 건(투수 · 우투): 골반 → 몸통 → 손, 골반 700°/s
  function result(mode, over) {
    var r = { mode: mode, hand: 'R', quality: { level: 'mid', notes: [] }, events: { main: 0, plant: 0, auto: true },
      metrics: { pelvisPeak: 700, trunkPeak: 1000, maxSeparation: 30, stride: 80, leadKnee: 160, trunkTilt: 30, elbowAtPlant: 90, armAngle: 40, releaseFront: 20, releaseHeight: 140,
        headMove: 5, contactFront: 10, contactHeight: 60,
        sequence: { order: ['pelvis', 'trunk', 'hand'], proximalToDistal: true, pelvisToTrunkMs: 33, resolutionMs: 8.3 } } };
    return Object.assign(r, over || {});
  }
  var at = new Date(2026, 11, 1, 15, 30);

  test('(준비) 리포트 모듈을 불러온다', async function () {
    R = await import('/js/motion/report.js?v=53');
    CALC = (await import('/js/motion/analyze.js?v=54')).ANALYSIS_V;   // 지금 계산 규칙의 판 — 견줄 수 있는 기록
    D = await import('/js/motion/report-draw.js?v=2');
    G = await import('/js/motion/metrics.js?v=31');
    ok(R.reportModel && R.reportFileName && D.drawReport && D.wrap && G.metricList, '모듈 로드');
  });

  test('투수판: 제목 · 선수 줄 · 날짜 · 투수 지표 전부 · 참고 범위 · ± · 지난 기록 대비', async function () {
    var prev = { metrics: { pelvisPeak: 650, armAngle: 45 } };
    var m = R.reportModel({ result: result('pitch'), spread: { pelvisPeak: 20, armAngle: 0.2 }, prev: prev, name: ' 김투수 ', side: '우투', at: at });
    eq([m.title, m.who, m.date, m.event], ['투수 동작 리포트 · 전력분석용', '김투수 · 우투 · 신뢰도 보통', '2026.12.01', '릴리스'], '머리');
    eq(m.rows.map(function (r) { return r.key; }), G.metricList('pitch').map(function (x) { return x.key; }), '투수 지표 순서 그대로');
    var pelvis = m.rows[0], arm = m.rows.filter(function (r) { return r.key === 'armAngle'; })[0];
    eq([pelvis.value, pelvis.unit, pelvis.spread, pelvis.delta], ['700', '°/s', '± 20', '지난 기록 650 · +50'], '골반');
    eq(pelvis.ref, { text: '참고 범위 580~766°/s · 범위 안', position: 'within' }, '참고 범위(화면 숫자 칸과 같은 글)');
    eq([arm.spread, arm.ref, arm.delta], ['', null, '지난 기록 45 · -5'], '± 0.5 미만은 빼고, 범위가 없으면 null');
    ok(m.lines.length >= 1 && m.lines.length <= 3, '한눈에 보기 세 줄까지: ' + m.lines.length);
    eq(m.sequence, { text: '골반 › 몸통 › 손(추정)', note: '골반 → 몸통 33ms · 골반부터 차례로 나왔어요 · 이 영상은 8ms 간격까지만 구분돼요' }, '회전 순서');
    eq(m.game, null, '기록 앱 성적이 없으면 칸 없음');
  });

  test('타자판: 타자 지표 · 이름 없음 · 기록 앱 성적 칸(기록 앱 글자 그대로)', async function () {
    var stats = { games: 2, pa: 3, avg: 0.5, obp: 0.667, slg: 0.5, ops: 1.167, h: 1, s2: 0, s3: 0, hr: 0, kRate: 1 / 3, bbRate: 1 / 3 };
    var m = R.reportModel({ result: result('bat'), spread: null, name: '', side: '우타', at: at, stats: stats });
    eq([m.title, m.who, m.event], ['타자 동작 리포트 · 전력분석용', '이름 없음 · 우타 · 신뢰도 보통', '임팩트'], '머리');
    eq(m.rows.length, G.metricList('bat').length, '타자 지표 수');
    eq(m.game.rows.map(function (r) { return r.value; }), ['2경기 · 3타석', '.500 / .667 / .500', '1.167', '1 · 0 · 0', '33% · 33%'], '성적');
    eq(m.game.warnings, [], '타자는 경고 없음');
    eq(R.reportFileName('bat', at), 'spraylab-bat-report-2026-12-01.png', '파일 이름');
    eq(R.reportFileName('pitch', at), 'spraylab-pitch-report-2026-12-01.png', '투수 파일 이름');
  });

  test('회전을 못 찾은 영상: 한눈에 보기는 주의 한 줄만', async function () {
    var r = result('pitch', { quality: { level: 'low', notes: ['noRotation'] } });
    var m = R.reportModel({ result: r, spread: {}, at: at });
    eq(m.lines.map(function (l) { return l.tone; }), ['warn'], '주의 한 줄');
    eq(m.rows[0].ref, { text: '참고 범위 580~766°/s', position: null }, '신뢰도 낮음이면 위치는 말하지 않는다');
  });

  test('지난 기록 고르기: 방금 저장한 · 다시 연 기록은 자기 자신과 견주지 않는다 · 같은 선수만', async function () {
    var rec = function (id, name, pelvis, start) { return { id: id, name: name, mode: 'pitch', hand: 'R', range: { start: start, end: start + 2 }, metrics: { pelvisPeak: pelvis }, calc: CALC }; };
    var log = [rec(4, '김투수', 700, 4), rec(3, '이투수', 690, 3), rec(2, '김투수', 650, 2), rec(1, '김투수', 600, 1)];   // 최신이 앞
    var cur = function (pelvis, start) { return { mode: 'pitch', hand: 'R', range: { start: start, end: start + 2 }, metrics: { pelvisPeak: pelvis, armAngle: 40 } }; };
    var pick = function (c, name) { var p = R.pickRecords(log, c, name, {}); return [p.self && p.self.id, p.prev && p.prev.id]; };
    eq(pick(cur(700, 4), '김투수'), [4, 2], '방금 저장한 기록(4) → 지난 기록은 그 앞의 김투수(2), 이투수(3)는 건너뜀');
    eq(pick(cur(650, 2), '김투수'), [2, 1], '다시 연 예전 기록(2) → 그보다 앞선 기록(1)');
    eq(pick(cur(710, 9), '김투수'), [null, 4], '아직 저장 안 한 분석 → 가장 최근 김투수');
    eq(pick(cur(710, 9), ''), [null, 4], '이름이 비면 아무 선수');
    eq(pick(cur(710, 9), '박투수'), [null, null], '기록 없는 선수');
    eq([R.olderThan(log, cur(650, 2)).self.id, R.olderThan(log, cur(650, 2)).older.map(function (e) { return e.id; })], [2, [1]], '다시 연 기록보다 앞선 기록만 견준다(자기 자신 · 뒤 기록 빼고)');
    eq(R.pickRecords(log, cur(700, 4), '김 투수', { '김 투수': '김투수', '김투수': '김투수' }).prev.id, 2, '묶은 다른 이름도 같은 선수');
    // 계산 규칙이 바뀌기 전 숫자(calc 없음)는 지난 기록으로 쓰지 않는다
    var old = { id: 5, name: '김투수', mode: 'pitch', hand: 'R', range: { start: 3, end: 5 }, metrics: { pelvisPeak: 978 } };
    eq(R.pickRecords([log[0], old].concat(log.slice(2)), cur(700, 4), '김투수', {}).prev.id, 2, '예전 계산 기록은 건너뜀');
  });

  test('줄 나누기: 폭 안에 들어오고, 글자는 하나도 빠지지 않는다', async function () {
    var c = document.createElement('canvas').getContext('2d');
    c.font = '500 22px sans-serif';
    var text = '휴대폰 카메라 한 대로 찍은 영상에서 추정한 값이에요. 아주긴낱말아주긴낱말아주긴낱말아주긴낱말아주긴낱말 끝';
    var lines = D.wrap(c, text, 200);
    ok(lines.length > 2, '여러 줄: ' + lines.length);
    ok(lines.every(function (l) { return c.measureText(l).width <= 200; }), '모든 줄이 폭 안');
    eq(lines.join('').replace(/\s/g, ''), text.replace(/\s/g, ''), '글자 그대로');
  });

  test('그리기: 폭 1080 · 사진이 있으면 더 길다 · 바탕과 카드가 보인다', async function () {
    var m = R.reportModel({ result: result('pitch'), spread: {}, name: '김투수', side: '우투', at: at });
    var plain = await D.drawReport(m, null);
    var photo = Object.assign(document.createElement('canvas'), { width: 360, height: 640 });
    var withPhoto = await D.drawReport(m, photo);
    eq(plain.width, 1080, '폭');
    ok(plain.height > 1200 && plain.height < 3000, '높이: ' + plain.height);
    eq(withPhoto.height - plain.height, 640 + 24, '사진 칸(높이 제한 640) + 칸 사이');
    var c = plain.getContext('2d');
    var bg = Array.from(c.getImageData(4, 4, 1, 1).data), card = Array.from(c.getImageData(60, 300, 1, 1).data);
    eq(bg, [10, 12, 17, 255], '맨 뒤 페이지 바탕(DARK.bg)');
    ok(card.join() !== bg.join() && card[3] === 255, '글 카드 바탕이 페이지 바탕 위에 보인다: ' + card);
  });

  test('기록 앱 이미지와 같은 imgkit 버전을 부른다', async function () {
    var text = async function (u) { return (await fetch(u + '?t=' + Date.now())).text(); };
    var v = function (src) { var m = /imgkit\.js\?v=(\d+)/.exec(src); ok(m, 'imgkit 주소를 못 찾음'); return m[1]; };
    eq(v(await text('/js/motion/report-draw.js')), v(await text('/js/features/pitcher.js')), 'imgkit ?v=');
  });
})();
