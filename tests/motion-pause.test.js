// 동작 분석 — 화면이 가려지면 쉬고 돌아오면 이어서 한다 (js/motion/pause.js)
(function () {
  var T = window.__T, eq = T.eq, test = T.test;
  // 가려짐 · 얼음을 마음대로 바꾸는 가짜 문서 + 시계. chrome = 얼면 알려 주는 브라우저(크롬). skip(ms) = 시계 한 번이 ms 뒤에 울린다
  function fake(chrome) {
    var on = {}, beat = null, f = { at: 0, doc: { hidden: false, addEventListener: function (name, fn) { on[name] = fn; } } };
    if (chrome) f.doc.onfreeze = null;
    f.now = function () { return f.at; };
    f.tell = function (name) { on[name](); };
    f.set = function (hidden) { f.doc.hidden = hidden; f.tell('visibilitychange'); };
    f.skip = function (ms) { f.at += ms; beat(); };
    f.make = function (P) { return P.makePause(f.doc, f.now, function (fn) { beat = fn; return 1; }, function () { beat = null; }); };
    return f;
  }

  test('보이면 바로, 가려지면 돌아올 때까지 기다린다', async function () {
    var P = await import('/js/motion/pause.js?v=2'), f = fake(), p = f.make(P), log = [];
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
    var P = await import('/js/motion/pause.js?v=2'), f = fake(), p = f.make(P), told = [];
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

  test('가려져도 계속 읽으면 멈춘 것이 아니다 — 멈춘 횟수 0, 상한 시계는 계속 간다', async function () {
    var P = await import('/js/motion/pause.js?v=2'), f = fake(true), p = f.make(P);
    f.at = 1000; f.set(true);
    f.set(true);   // 같은 알림이 두 번 와도 한 번
    for (var i = 0; i < 60; i++) f.skip(1000);
    eq([p.flips(), p.stops(), p.stoppedMs(), p.runningNow()], [1, 0, 0, 61000], '가려진 채 1분');
    f.skip(60000);   // 크롬은 오래 가려진 탭의 시계를 1분에 한 번만 울린다
    f.set(false);
    eq([p.flips(), p.stops(), p.stoppedMs(), p.runningNow()], [2, 0, 0, 121000], '돌아온 뒤');
  });

  test('기다린 동안만 멈춘 시간이다 — 한 번 내렸다 돌아오면 1번', async function () {
    var P = await import('/js/motion/pause.js?v=2'), f = fake(true), p = f.make(P);
    f.at = 1000; f.set(true);
    f.at = 3000;   // 2초는 더 읽다가 기다리기 시작
    var waits = [p.untilVisible(), p.untilVisible()];
    f.at = 8000;
    eq([p.stops(), p.stoppedMs(), p.runningNow()], [1, 5000, 3000], '기다리는 동안');
    f.set(false);
    await Promise.all(waits);
    f.at = 9000;
    eq([p.stops(), p.stoppedMs(), p.runningNow()], [1, 5000, 4000], '돌아온 뒤');
  });

  test('언 시간도 뺀다 — 기다리다 얼면 겹친 시간을 두 번 빼지 않는다', async function () {
    var P = await import('/js/motion/pause.js?v=2'), f = fake(true), p = f.make(P);
    f.set(true); f.at = 1000; f.tell('freeze');
    f.at = 121000; f.tell('resume'); f.skip(0); f.set(false);
    eq([p.stops(), p.stoppedMs()], [1, 120000], '읽다가 얼었다');
    f.set(true); var wait = p.untilVisible();
    f.at += 1000; f.tell('freeze'); f.at += 100000; f.tell('resume'); f.at += 1000; f.set(false);
    await wait;
    eq([p.stops(), p.stoppedMs()], [2, 222000], '기다리다 얼었다');
    f.set(true); f.at += 200000; f.tell('freeze'); f.tell('resume'); f.set(false);
    eq([p.stops(), p.stoppedMs()], [3, 422000], '신호가 풀릴 때에야 왔다');
  });

  test('말없이 멈추는 브라우저(아이폰) · 절전: 시계가 크게 건너뛰면 언 것으로 본다', async function () {
    var P = await import('/js/motion/pause.js?v=2'), f = fake(false), p = f.make(P);
    f.set(true); f.skip(1000); f.skip(3000);
    eq([p.stops(), p.stoppedMs()], [0, 0], '조금 늦은 것은 아니다');
    f.at += 600000; f.set(false);
    eq([p.stops(), p.stoppedMs()], [1, 600000], '시계가 울리기 전에 돌아왔다');
    var g = fake(true), q = g.make(P);
    g.set(true); g.skip(600000); g.set(false);
    eq([q.stops(), q.stoppedMs()], [1, 600000], '크롬도 90초보다 길게 건너뛰면(절전)');
  });
})();
