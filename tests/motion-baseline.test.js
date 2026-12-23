// 160개 비교 도구의 판정 (tests/bench/motion-diff.mjs)
//  · 영상이 빠졌는데 「다름 0개」로 통과한 일(2026-12-23)이 다시 없게 한다. 영상을 재는 쪽은 저장소 밖 영상이 있어야 해서 여기서 안 본다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var load = function () { return import('/tests/bench/motion-diff.mjs'); };

  // 영상 n 개를 잰 것. change(i, 잰 것) 로 몇 개를 바꾼다
  function run(D, n, change) {
    var lines = [];
    for (var i = 0; i < n; i++) {
      var r = { mode: 'bat', clip: 'C:/v/am/c' + i + '.mp4', over: false, print: 'p' + i, hz: 30, metrics: { knee: 100 + i }, diag: '' };
      if (change) r = change(i, r) || r;
      lines.push(JSON.stringify(r));
    }
    return D.parseRun(lines.join('\n') + '\n');
  }

  test('기준 비교: 160개가 모두 끝나고 같을 때만 통과한다', async function () {
    var D = await load();
    eq(D.CLIPS, 160, '기준 영상 수');
    ok(D.judge([['기준', run(D, 160)], ['새것', run(D, 160)]]).ok, '같으면 통과');
    var short = D.judge([['기준', run(D, 160)], ['새것', run(D, 144)]]);
    ok(!short.ok, '16개가 빠지면 실패');
    ok(short.lines.some(function (l) { return l.includes('끝난 영상이 160개가 아니다'); }), '이유를 적는다');
    ok(!D.judge([['기준', run(D, 144)], ['새것', run(D, 144)]]).ok, '둘 다 똑같이 빠져도 실패');
  });

  test('기준 비교: 시간 초과 · 관절 지문 없음은 끝난 것으로 세지 않는다', async function () {
    var D = await load();
    [{ over: true }, { print: null }].forEach(function (bad) {
      var one = run(D, 160, function (i, r) { return i === 7 ? Object.assign(r, bad) : r; });
      eq(D.summarize(one).done, 159, JSON.stringify(bad));
      ok(!D.judge([['기준', one], ['새것', one]]).ok, '같아도 실패: ' + JSON.stringify(bad));
    });
  });

  test('기준 비교: 다른 값을 찾고, 소수점 끝자리만 다르면 그렇게 적는다', async function () {
    var D = await load(), base = run(D, 160);
    var other = run(D, 160, function (i, r) { if (i === 3) r.metrics.knee += 1; if (i === 5) r.hz = 30.000000000000004; });
    var diffs = D.diffRuns(base, other);
    eq(diffs.map(function (d) { return [d.key, d.fields, d.tail]; }), [['bat|C:/v/am/c3.mp4', ['metrics'], false], ['bat|C:/v/am/c5.mp4', ['hz'], true]], '두 개');
    ok(!D.judge([['기준', base], ['새것', other]]).ok, '끝자리만 달라도 다른 것이다');
    ok(!D.judge([['기준', base], ['a', base], ['b', other]]).ok, '둘째가 다르면 실패');
  });

  test('기준 비교: 다시 잰 것이 앞 것을 대신하고, 진단 줄에서 횟수를 센다', async function () {
    var D = await load();
    var again = D.parseRun('{"mode":"bat","clip":"a","over":true}\n{"mode":"bat","clip":"a","over":false,"print":"x"}\n{"mode":"bat","cl');
    eq([again.size, D.summarize(again).done], [1, 1], '나중 것만, 쓰다 만 줄은 버린다');
    var diag = 'seek: s=1 · t=2 · old=2 · ok=true\nseek: s=3 · t=4 · old=1 · ok=false\ndecodeFail: s=5 · error=Error: 디코더가 멈췄다\nfps: file=(못 읽음) · read=60 · from=재생';
    var s = D.summarize(run(D, 1, function (i, r) { r.diag = diag; }));
    eq([s.old, s.late, s.stalls, s.noFps], [3, 1, 1, 1], '옛 신호 · 시간 초과 · 디코더 실패 · 초당 장수 못 읽음');
  });
})();
