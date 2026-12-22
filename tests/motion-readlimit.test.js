// 동작 분석 — 다시 읽기 횟수 · 시간 상한 (js/motion/readlimit.js)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var thrown = function (fn) { try { fn(); return null; } catch (e) { return e; } };

  test('처음 읽기는 세지 않는다 · 시간도 처음 읽기가 끝난 때부터 잰다', async function () {
    var L = await import('/js/motion/readlimit.js?v=1'), at = 0, m = L.makeLimit(function () { return at; });
    m.begin();
    at = L.MAX_REREAD_MS * 3;   // 처음 읽기가 아주 오래 걸려도 안 걸린다
    eq([m.rereads, m.timeUp()], [0, false], '처음 읽는 중');
    m.end();
    at += 1000;
    m.begin();
    eq([m.rereads, m.current, m.seconds, m.why], [1, 1, 1, null], '첫 다시 읽기');
    m.end();
    eq([m.rereads, m.current], [1, 2], '다음 읽을 선수를 찾는 동안은 다음 번호');
  });

  test('횟수: MAX_REREADS 번까지 읽고 그다음은 LimitError', async function () {
    var L = await import('/js/motion/readlimit.js?v=1'), m = L.makeLimit(function () { return 0; });
    for (var i = 0; i <= L.MAX_REREADS; i++) { m.begin(); m.end(); }
    eq([m.rereads, m.why], [L.MAX_REREADS, null], '상한까지는 읽는다');
    ok(thrown(function () { m.begin(); }) instanceof L.LimitError, '하나 더면 던진다');
    eq([m.rereads, m.why], [L.MAX_REREADS, 'count'], '센 횟수는 그대로');
  });

  test('시간: 읽는 도중에도 timeUp 으로 멈추고, 그 뒤로는 계속 걸린다', async function () {
    var L = await import('/js/motion/readlimit.js?v=1'), at = 0, m = L.makeLimit(function () { return at; });
    m.begin(); m.end(); m.begin();
    at = L.MAX_REREAD_MS - 1;
    eq(m.timeUp(), false, '1ms 전');
    at = L.MAX_REREAD_MS;
    eq([m.timeUp(), m.why], [true, 'time'], '상한');
    ok(thrown(function () { m.check(); }) instanceof L.LimitError, '던진다');
  });

  test('상한에 걸린 결과는 「높음」이 되지 않는다', async function () {
    var L = await import('/js/motion/readlimit.js?v=1'), q = function (level) { return { level: level, notes: ['a'] }; };
    eq(['high', 'mid', 'low'].map(function (l) { return L.capQuality(q(l), true).level; }), ['mid', 'mid', 'low'], '걸림');
    eq(['high', 'mid', 'low'].map(function (l) { return L.capQuality(q(l), false).level; }), ['high', 'mid', 'low'], '안 걸림');
    eq(L.capQuality(q('high'), true).notes, ['a'], '안내는 그대로');
  });
})();
