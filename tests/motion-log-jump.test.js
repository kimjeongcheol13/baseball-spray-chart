// 동작 분석 — 「저장한 기록 N개 보기 ↓」 바로가기 (js/motion/log-jump.js): 기록 수 · 없으면 숨김 · 목록을 다시 그리면 따라감
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var J;
  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
  var fill = function (box, n) {
    box.innerHTML = n ? '<h3 class="mo-log-group">투수 (투구) · ' + n + '개</h3><ul class="mo-log">' + '<li><div class="mo-log-main"><b>기록</b></div></li>'.repeat(n) + '</ul>' : '';
  };

  test('(준비) 바로가기 모듈을 불러온다', async function () {
    J = await import('/js/motion/log-jump.js?v=1');
    ok(typeof J.startLogJump === 'function', '모듈 로드');
  });

  test('기록이 없으면 숨고, 있으면 개수를 적고, 목록을 다시 그리면 따라간다', async function () {
    var list = document.createElement('div'), link = document.createElement('a');
    link.hidden = true;
    document.body.append(list, link);
    J.startLogJump(list, link);
    ok(link.hidden, '기록 0개 → 숨김');
    fill(list, 2);
    await tick();
    ok(!link.hidden && /저장한 기록 2개/.test(link.textContent), '기록 2개 → 보이고 2개');
    fill(list, 3);
    await tick();
    ok(/저장한 기록 3개/.test(link.textContent), '다시 그리면 3개');
    fill(list, 0);
    await tick();
    eq(link.hidden, true, '다 지우면 다시 숨김');
    list.remove(); link.remove();
  });
})();
