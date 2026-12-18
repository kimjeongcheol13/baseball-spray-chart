// 한꺼번에 분석 · 여러 선수 비교: js/motion/batch.js(줄 · 평균 · 묶기 · 엑셀 칸) · setbook.js(저장) · xlsx.js(파일)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var B, S, X;
  var box = function () {
    var mem = {};
    return { mem: mem, getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = v; } };
  };
  // 골반 회전 피크만 다른 줄 하나
  var row = function (pelvis, more) {
    return Object.assign({ foundAt: 1, at: 1, range: { start: 0, end: 2 }, sure: true, type: '', skip: false, fail: null, quality: 'mid', order: ['pelvis', 'trunk', 'hand'], gapMs: 40,
      metrics: { pelvisPeak: pelvis, trunkPeak: 900 }, spread: { pelvisPeak: 10, trunkPeak: 20, maxSeparation: null } }, more);
  };
  var setOf = function (name, rows, more) { return Object.assign({ id: 1, at: '2026-12-09T00:00:00Z', name: name, mode: 'pitch', hand: 'R', fps: 60, calc: 99, rows: rows }, more); };
  var same = function (n) { return n; };

  test('(준비) 모듈을 불러온다', async function () {
    B = await import('/js/motion/batch.js?v=24');
    S = await import('/js/motion/setbook.js?v=1');
    X = await import('/js/motion/xlsx.js?v=1');
    ok(B.rowOf && B.averageOf && B.groupRows && S.putSet && X.xlsxBlob, '모듈 로드');
  });

  test('분석하지 못한 순간도 줄로 남고 이유가 붙는다', async function () {
    var m = { at: 3, range: { start: 1, end: 4 }, sure: false };
    var lost = B.rowOf(m, { at: null, other: false, result: { ok: false, reason: 'noPose' } });
    eq([lost.fail, lost.foundAt, lost.sure, B.counts(lost)], ['noPose', 3, false, false], '못 찾음');
    eq(B.rowOf(m, { at: null, other: true, result: { ok: false, reason: 'noPose' } }).fail, 'other', '다른 사람만');
    ok(B.ROW_FAIL.noPose && B.ROW_FAIL.short && B.ROW_FAIL.other && B.ROW_FAIL.twin, '이유 글자');
    eq(B.rowOf({ at: 3, range: m.range }, { at: null, other: false, result: { ok: false, reason: 'noPose' } }).sure, null, '확실 · 후보를 나누지 않은 찾기');
    var miss = { at: null, other: false, result: { ok: false, reason: 'noPose' } };
    eq([B.rowOf(m, miss, true).skip, B.rowOf(m, miss).skip, B.rowOf({ at: 3, range: m.range, sure: true }, miss, true).skip], [true, false, false], '확실이 있으면 후보만 처음부터 빼기');
  });

  test('같은 릴리스로 모인 두 순간은 가까운 쪽만 센다', async function () {
    var rows = [row(500, { foundAt: 10, at: 10.1 }), row(500, { foundAt: 11.4, at: 10.2 }), row(600, { foundAt: 20, at: 20 })];
    eq(B.markTwins(rows).map(function (r) { return r.fail; }), [null, 'twin', null], '먼 쪽이 빠진다');
    eq(B.markTwins([row(1, { foundAt: 5, at: 5 }), row(1, { foundAt: 5, at: 5 })]).map(function (r) { return r.fail; }), [null, 'twin'], '똑같으면 앞의 것');
    var slow = [row(1, { foundAt: 10, at: 10 }), row(1, { foundAt: 11.5, at: 11 })];
    eq([B.markTwins(slow)[1].fail, B.markTwins(slow, 4)[1].fail], [null, 'twin'], '4배 슬로면 1초도 실제 0.25초');
  });

  test('평균 · 편차: 낮은 신뢰도 · 뺀 줄 · 분석 못 한 줄은 넣지 않는다', async function () {
    var rows = [row(500), row(600), row(700), row(5000, { quality: 'low' }), row(9000, { skip: true }), { fail: 'noPose' }];
    var a = B.averageOf(rows, 'pitch');
    eq([a.n, a.low, a.weak, a.cells.pelvisPeak], [3, 1, false, { n: 3, mean: 600, sd: 100, shaky: false }], '평균 600 · 표본 편차 100');
    eq(a.cells.stride, { n: 0, mean: null, sd: null, shaky: false }, '값이 없는 지표');
    eq(B.averageOf(rows.slice(0, 2), 'pitch').cells.pelvisPeak, { n: 2, mean: 550, sd: null, shaky: false }, '2개면 편차를 내지 않는다');
    var weak = B.averageOf([row(500, { quality: 'low' })], 'pitch');
    eq([weak.n, weak.low, weak.weak, weak.cells.pelvisPeak.mean], [1, 0, true, 500], '낮은 것뿐이면 그것으로 내고 표시한다');
  });

  test('믿기 어려운 숫자: 신뢰도 낮은 줄 전부 · 흔들림 폭이 값의 절반 이상인 칸', async function () {
    eq([B.shaky(row(500, { quality: 'low' }), 'trunkPeak'), B.shaky(row(500), 'pelvisPeak')], [true, false], '줄');
    eq(B.shaky(row(20), 'pelvisPeak'), true, '20 ± 10');
    eq(B.shaky(row(21), 'pelvisPeak'), false, '21 ± 10');
    var avgShaky = function (rows) { return B.averageOf(rows, 'pitch').cells.pelvisPeak.shaky; };
    eq([avgShaky([row(10), row(20)]), avgShaky([row(10), row(500)])], [true, false], '평균은 쓴 값이 모두 그럴 때만');
  });

  test('비교: 이름 없는 것 · 예전 계산은 빼고, 표의 줄을 기록으로도 저장했으면 표의 줄만', async function () {
    var sets = [setOf('김', [row(500, { type: '직구' }), row(600), row(700, { skip: true })]), setOf('', [row(1)]), setOf('박', [row(2)], { calc: 1 })];
    var log = [{ name: '김', mode: 'pitch', hand: 'R', fps: 60, calc: 99, quality: 'mid', metrics: { pelvisPeak: 500, trunkPeak: 900 } },
      { name: '이', mode: 'bat', hand: 'L', fps: 30, calc: 99, quality: 'mid', metrics: { pelvisPeak: 400 } }];
    var pool = B.poolRows(sets, log, same);
    eq(pool.map(function (r) { return [r.name, r.type, r.metrics.pelvisPeak]; }), [['김', '직구', 500], ['김', '', 600], ['이', '', 400]], '견줄 줄');
    var linked = B.poolRows(sets, log, function (n) { return n === '이' ? '김' : n; });
    eq([...new Set(linked.map(function (r) { return r.name; }))], ['김'], '묶은 이름은 한 선수');
  });

  test('비교: 같은 영상을 다시 분석했으면 최근 표의 줄만, 「빼기」 한 공은 예전 표 · 기록에 남아 있어도 뺀다', async function () {
    var video = { sig: 'a' }, pool = function (sets, log) { return B.poolRows(sets, log || [], same).map(function (r) { return r.metrics.pelvisPeak; }); };
    var recent = setOf('김', [row(510, { at: 10.05 })], { id: 2, video: video }), old = setOf('김', [row(500, { at: 10 }), row(600, { at: 20 })], { video: video });
    eq(pool([recent, old]), [510, 600], '10초 공은 최근 것만');
    eq(pool([recent, setOf('김', [row(500, { at: 10 })], { video: { sig: 'b' } })]), [510, 500], '다른 영상이면 둘 다');
    eq(pool([recent, setOf('박', [row(500, { at: 10 })], { video: video })]), [510, 500], '다른 선수면 둘 다');
    var off = setOf('김', [row(510, { at: 10, skip: true })], { id: 2, video: video });
    var saved = { name: '김', mode: 'pitch', hand: 'R', fps: 60, calc: 99, quality: 'mid', metrics: { pelvisPeak: 510, trunkPeak: 900 } };
    eq(pool([off, old], [saved]), [600], '뺀 공');
  });

  test('비교: 선수마다 · 구종마다 묶고, 좌우는 따로', async function () {
    var pool = B.poolRows([setOf('나', [row(1, { type: '커브' }), row(2, { type: '직구' }), row(3)]), setOf('가', [row(4)], { fps: 30 }), setOf('가', [row(5)], { hand: 'L' })], [], same);
    var brief = function (split) { return B.groupRows(pool, 'pitch', split).map(function (g) { return [g.name, g.hand, g.type, g.n]; }); };
    eq(brief(false), [['가', 'L', null, 1], ['가', 'R', null, 1], ['나', 'R', null, 3]], '선수마다');
    eq(brief(true).slice(2), [['나', 'R', '직구', 1], ['나', 'R', '커브', 1], ['나', 'R', '', 1]], '구종마다 — 목록 차례, 안 적은 것은 뒤');
    eq(B.groupRows(pool, 'pitch', false)[1].fps, [30, 30], '초당 프레임');
    eq(B.groupRows(pool, 'bat', false), [], '다른 동작');
    eq(B.typesIn(pool), ['직구', '커브', ''], '쓴 구종');
  });

  test('저장: 최신이 앞 · 줄의 구종만 바꾸기 · 지우기 · 깨진 값은 빈 목록 · 꽉 차면 false', async function () {
    var s = box();
    ok(S.putSet(setOf('김', [row(1)]), s) && S.putSet(setOf('이', [], { id: 2 }), s) && S.putSet(setOf('김', [row(1), row(2)]), s), '넣기 · 같은 표 다시 넣기');
    eq(S.loadSets(s).map(function (x) { return x.name; }), ['이', '김'], '차례');
    ok(S.updateRow(1, 1, { type: '커브' }, s), '구종');
    eq(S.loadSets(s)[1].rows.map(function (r) { return r.type; }), ['', '커브'], '그 줄만');
    eq([S.updateRow(77, 0, { type: '커브' }, s), S.updateSet(77, { name: '박' }, s)], [false, false], '없는 표');
    ok(S.removeSet(2, s) && S.loadSets(s).length === 1, '지우기');
    s.mem.sl_motion_sets = '{깨짐';
    eq(S.loadSets(s), [], '깨진 값');
    eq(S.putSet(setOf('김', []), { getItem: function () { return null; }, setItem: function () { throw new Error('꽉 참'); } }), false, '저장 공간 없음');
    var many = box();
    for (var i = 0; i < S.MAX_SETS + 3; i++) S.putSet(setOf('x', [], { id: i + 1 }), many);
    eq([S.loadSets(many).length, S.loadSets(many)[0].id], [S.MAX_SETS, S.MAX_SETS + 3], '오래된 것부터 빠진다');
  });

  test('엑셀 칸: 모든 줄의 칸 수가 머리글을 넘지 않고, 숫자는 숫자로', async function () {
    var cells = B.listCells(setOf('김', [row(500, { type: '직구' }), { foundAt: 9.876, at: null, sure: false, fail: 'noPose' }]));
    ok(cells.every(function (r) { return r.length <= cells[0].length; }), '칸 수');
    var used = B.listCells(setOf('김', [row(1), row(2, { quality: 'low' }), row(3, { skip: true })]));
    eq(used.slice(1).map(function (r) { return r[used[0].indexOf('전체 평균에 씀')]; }), ['예', '아니요', '아니요'], '평균에서 빠진 낮은 줄도 아니요');
    var at = cells[0].indexOf('골반 회전 피크(°/s)');
    eq([cells[1].length, cells[1][3], cells[1][at], cells[2][1], cells[2][4]], [cells[0].length, '직구', 500, 9.88, '분석 못 함 · 선수를 못 찾음'], '내용');
    var avg = B.averageCells([Object.assign({ label: '전체' }, B.averageOf([row(1), row(2), row(4)], 'pitch'))], 'pitch', [{ label: '초당 프레임', of: function () { return '60'; } }]);
    eq([avg[1].length, avg[1].slice(0, 3)], [avg[0].length, ['전체', '60', 3]], '평균');
    eq(avg[1][avg[0].indexOf('골반 회전 피크(°/s) 평균')], 2.3, '소수 첫째 자리');
    eq([avg[0][0], B.averageCells([], 'pitch', [], '구분')[0][0]], ['이름', '구분'], '첫 칸 머리글');
  });

  test('엑셀 파일: XML 이 깨지지 않고 이름의 & < 도 그대로 들어간다', async function () {
    var blob = X.xlsxBlob([['목록', [['이름', '값'], ['김 & <이>', 1.5], ['', null]]]]);
    var text = new TextDecoder().decode(await blob.arrayBuffer());
    ok(text.slice(0, 2) === 'PK', '압축 파일');
    var xml = text.slice(text.indexOf('<worksheet'), text.indexOf('</worksheet>') + 12);
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    ok(!doc.querySelector('parsererror'), '시트 XML');
    eq([doc.querySelectorAll('row').length, doc.querySelectorAll('t')[2].textContent, doc.querySelector('v').textContent], [3, '김 & <이>', '1.5'], '내용');
  });
})();
