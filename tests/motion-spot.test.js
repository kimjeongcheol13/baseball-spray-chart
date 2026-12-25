// 동작 분석 — 릴리스 지점 · 컨택 포인트 흩어짐 (js/motion/spot.js): 묶음의 점 · 평균 ± 흩어짐 요약 · 같은 눈금 그림
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var S;
  var entry = function (o) { return Object.assign({ id: Math.random(), at: '2026-12-01T00:00:00Z', name: '박투수', mode: 'pitch', hand: 'R', quality: 'mid', metrics: { releaseFront: 10, releaseHeight: 180 } }, o); };

  test('(준비) 흩어짐 모듈을 불러온다', async function () {
    S = await import('/js/motion/spot.js?v=18');
    ok(S.spotPoints && S.spotSummary && S.drawSpot && S.SPOT.pitch && S.SPOT.bat, '모듈 로드');
  });

  test('점: 같은 묶음 · 날짜순 · 손 위치가 없는 예전 기록은 뺀다 · 타격은 컨택 키', async function () {
    var list = [entry({ at: '2026-12-03T00:00:00Z', metrics: { releaseFront: 14, releaseHeight: 176 } }), entry({}),
      entry({ metrics: { pelvisPeak: 600 } }), entry({ hand: 'L' }), entry({ mode: 'bat', metrics: { contactFront: -5, contactHeight: 120 } })];
    eq(S.spotPoints(list, 'pitch|R|박투수', 'pitch').map(function (p) { return [p.x, p.y]; }), [[10, 180], [14, 176]], '투구');
    eq(S.spotPoints(list, 'bat|R|박투수', 'bat').map(function (p) { return [p.x, p.y]; }), [[-5, 120]], '타격');
    eq(S.spotPoints(list, 'pitch|R|박투수', 'nope'), [], '모르는 종류');
  });

  test('요약: 신뢰도 낮은 기록은 빼고 평균 ± 표준편차, 2개 미만이면 안내만', async function () {
    var pts = [{ x: 10, y: 180, quality: 'mid' }, { x: 14, y: 176, quality: 'high' }, { x: 90, y: 90, quality: 'low' }];
    var t = S.spotSummary(pts, 'pitch');
    ok(t.indexOf('2개 기록') === 0 && t.indexOf('평균 12% (흩어짐 ±2)') > 0 && t.indexOf('평균 178% (흩어짐 ±2)') > 0, t);
    ok(S.spotSummary(pts.slice(0, 1), 'bat').indexOf('컨택 포인트') > 0, '1개면 안내');
  });

  test('그림: 가로 · 세로 같은 눈금 · 앞발 선(0)이 범위 안 · 점 개수만큼 원', async function () {
    var pts = [{ x: 20, y: 150, at: '2026-12-01T00:00:00Z' }, { x: 30, y: 200, at: '2026-12-02T00:00:00Z' }];
    var r = S.spotRange(pts, 400, 200);
    ok(Math.abs((r.x1 - r.x0) / 400 - (r.y1 - r.y0) / 200) < 1e-9, '같은 눈금');
    ok(r.x0 < 0 && r.x1 > 30 && r.y0 < 150 && r.y1 > 200, '점과 앞발 선을 담는다 ' + JSON.stringify(r));
    var svg = S.drawSpot(pts, 'bat', 360);
    eq([svg.querySelectorAll('circle').length, svg.getAttribute('width')], [2, '360'], '원 · 폭');
    ok(svg.textContent.indexOf('투수 쪽') >= 0 && S.drawSpot(pts, 'pitch').textContent.indexOf('타자 쪽') >= 0, '앞쪽 글자');
    eq(S.drawSpot([], 'pitch').querySelectorAll('circle').length, 0, '빈 그림');
  });
})();
