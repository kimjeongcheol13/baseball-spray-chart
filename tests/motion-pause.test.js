// 동작 분석 — 화면이 가려지면 쉬고 돌아오면 이어서 한다 (js/motion/pause.js)
(function () {
  var T = window.__T, eq = T.eq, test = T.test;
  // 가려짐을 마음대로 바꾸는 가짜 문서 + 시계
  function fake() {
    var listener = null, f = { at: 0, doc: { hidden: false, addEventListener: function (_, fn) { listener = fn; } } };
    f.now = function () { return f.at; };
    f.set = function (hidden) { f.doc.hidden = hidden; listener(); };
    return f;
  }

  test('보이면 바로, 가려지면 돌아올 때까지 기다린다', async function () {
    var P = await import('/js/motion/pause.js?v=1'), f = fake(), p = P.makePause(f.doc, f.now), log = [];
    await p.untilVisible().then(function () { log.push('바로'); });
    f.set(true);
    var waits = [p.untilVisible(), p.untilVisible()].map(function (w) { return w.then(function () { log.push('이어서'); }); });
    await Promise.resolve();
    eq(log, ['바로'], '가려진 동안');
    f.set(false);
    await Promise.all(waits);
    eq(log, ['바로', '이어서', '이어서'], '돌아오면 기다리던 것 모두');
  });

  test('쉬는 일이 있을 때만 일시정지를 알린다 — 가려져도 계속 읽는 중이면 조용하다', async function () {
    var P = await import('/js/motion/pause.js?v=1'), f = fake(), p = P.makePause(f.doc, f.now), told = [];
    p.onPause(function (paused) { told.push(paused); });
    f.set(true); f.set(false);
    eq(told, [], '기다린 것이 없다');
    f.set(true);
    var waits = [p.untilVisible(), p.untilVisible()];
    eq(told, [true], '여럿이 기다려도 한 번');
    f.set(false);
    await Promise.all(waits);
    eq(told, [true, false], '돌아오면 이어서');
  });

  test('바뀐 횟수 · 화면이 보인 시간만 가는 시계(seenNow)', async function () {
    var P = await import('/js/motion/pause.js?v=1'), f = fake(), p = P.makePause(f.doc, f.now);
    f.at = 1000; f.set(true);
    f.at = 6000;
    eq([p.flips(), p.hiddenMs(), p.seenNow()], [1, 5000, 1000], '가려진 동안');
    f.set(true);   // 같은 알림이 두 번 와도 한 번
    f.set(false);
    f.at = 7000;
    eq([p.flips(), p.hiddenMs(), p.seenNow()], [2, 5000, 2000], '돌아온 뒤');
  });
})();
