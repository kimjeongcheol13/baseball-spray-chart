// 동작 분석 — 숫자 칸 설명 접기 (js/motion/tile-fold.js): 칸마다 버튼 하나 · 넓은 칸 제외 · 다시 그려도 하나 · 누르면 펼침
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var F;
  var tileHtml = function (wide) {
    return '<div class="mo-tile' + (wide ? ' wide' : '') + '"><div class="mo-tile-label"><span>골반 회전 피크</span></div>' +
      '<div class="mo-tile-value">645<small> °/s</small></div><div class="mo-tile-help">설명</div></div>';
  };
  var fill = function (box) { box.innerHTML = tileHtml(false) + tileHtml(false) + tileHtml(true); };
  var tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };

  test('(준비) 접기 모듈을 불러온다', async function () {
    F = await import('/js/motion/tile-fold.js?v=1');
    ok(typeof F.startTileFold === 'function', '모듈 로드');
  });

  test('보통 칸에만 버튼 하나씩 · 다시 그려도 하나 · 누르면 펼치고 다시 누르면 접는다', async function () {
    var box = document.createElement('div');
    document.body.append(box);
    fill(box);
    F.startTileFold(box);
    eq(box.querySelectorAll('.mo-tile-more').length, 2, '보통 칸 2개에 버튼 2개');
    eq(box.querySelectorAll('.wide .mo-tile-more').length, 0, '넓은 칸엔 버튼 없음');
    fill(box);
    await tick();
    eq(box.querySelectorAll('.mo-tile-more').length, 2, '다시 그린 뒤에도 칸마다 하나');
    var b = box.querySelector('.mo-tile-more'), t = b.closest('.mo-tile');
    eq(b.previousElementSibling.className, 'mo-tile-label', '버튼은 이름 바로 뒤');
    ok(/골반 회전 피크 645/.test(b.getAttribute('aria-label')), '버튼 이름에 지표 이름과 숫자');
    b.click();
    ok(t.classList.contains('open') && b.getAttribute('aria-expanded') === 'true', '펼침');
    b.click();
    ok(!t.classList.contains('open') && b.getAttribute('aria-expanded') === 'false', '접힘');
    box.remove();
  });
})();
