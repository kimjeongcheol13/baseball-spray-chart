// 공 숫자 기록: js/motion/ballbook.js — 실험 측정으로 잰 구속 · 회전수 · 무브먼트 · 타구를 이 기기에 저장
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var B;
  var box = function () {
    var mem = {};
    return { mem: mem, getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = v; } };
  };

  test('(준비) 공 기록 모듈을 불러온다', async function () {
    B = await import('/js/motion/ballbook.js?v=2');
    ok(B.loadBalls && B.addBall && B.removeBall && B.ballsOf && B.latestByKind, '모듈 로드');
  });

  test('저장: 최신이 앞 · 이름 앞뒤 공백 정리 · 형식이 틀리면 저장하지 않는다', async function () {
    var s = box();
    var a = B.addBall({ name: ' 김투수 ', mode: 'pitch', kind: 'speed', hand: 'R', value: { kmh: 120, low: 118, high: 122 } }, s, new Date('2026-12-01T00:00:00Z'));
    var b = B.addBall({ name: '김투수', mode: 'pitch', kind: 'spin', hand: 'R', value: { rpm: 2100, low: 1900, high: 2300 } }, s, new Date('2026-12-02T00:00:00Z'));
    eq([a.name, a.at], ['김투수', '2026-12-01T00:00:00.000Z'], '이름 · 시각');
    eq(B.loadBalls(s).map(function (e) { return e.kind; }), ['spin', 'speed'], '최신이 앞');
    eq(B.addBall({ name: 'x', mode: 'pitch', kind: 'weird', value: {} }, s), null, '모르는 종류');
    eq(B.addBall({ name: 'x', mode: 'pitch', kind: 'speed' }, s), null, '값 없음');
    ok(B.removeBall(b.id, s) && B.loadBalls(s).length === 1, '지우기');
  });

  test('구속의 계산 방식 표시(basis · how)는 저장하고 다시 읽어도, 다른 기록을 더하고 지워도 남는다', async function () {
    var s = box(), entry = { name: '김투수', mode: 'pitch', kind: 'speed', hand: 'R', value: { kmh: 143, low: 130, high: 157 }, basis: 'release', how: 'ai' };
    B.addBall(entry, s);
    var spin = B.addBall({ name: '김투수', mode: 'pitch', kind: 'spin', hand: 'R', value: { rpm: 2100 } }, s);
    B.removeBall(spin.id, s);
    var got = B.loadBalls(s)[0];
    eq([got.basis, got.how, got.value], ['release', 'ai', entry.value], '표시 · 값');
  });

  test('공 기록은 경기 클라우드 동기화를 지나지 않는다(이 기기에만 있다)', async function () {
    eq(window._isSaveKey('sl_motion_balls'), false, '클라우드가 덮어쓰거나 올리는 저장 키가 아니다');
  });

  test('읽기: 비었거나 깨진 저장소 · 못 읽는 저장소는 빈 목록', async function () {
    eq(B.loadBalls(box()), [], '빈 저장소');
    var s = box(); s.mem.sl_motion_balls = '{깨짐';
    eq(B.loadBalls(s), [], '깨진 JSON');
    s.mem.sl_motion_balls = JSON.stringify([{ id: 'x', kind: 'speed', value: { kmh: 1 } }, null, { id: 'y', kind: 'nope', value: {} }]);
    eq(B.loadBalls(s).length, 1, '틀린 항목만 뺀다');
    eq(B.loadBalls({ getItem: function () { throw new Error('막힘'); } }), [], '못 읽음');
  });

  test('선수 · 종류로 고르고, 잰 것마다 가장 최근 하나', async function () {
    var list = [
      { id: '3', name: '김투수', mode: 'pitch', kind: 'speed', value: { kmh: 125 } },
      { id: '2', name: '이타자', mode: 'bat', kind: 'launch', value: { deg: 20 } },
      { id: '1', name: '김투수', mode: 'pitch', kind: 'speed', value: { kmh: 120 } },
      { id: '0', name: '김투수', mode: 'pitch', kind: 'spin', value: { rpm: 2000 } },
    ];
    var mine = B.ballsOf(list, ' 김투수', 'pitch');
    eq(mine.map(function (e) { return e.id; }), ['3', '1', '0'], '김투수 투구');
    var last = B.latestByKind(mine);
    eq([last.speed.id, last.spin.id, last.move], ['3', '0', undefined], '최근 하나씩');
  });
})();
