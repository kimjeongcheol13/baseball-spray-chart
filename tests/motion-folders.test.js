// 동작 분석 — 폴더 탭 (js/motion/folders.js): 한 칸만 보임 · 바깥 칸까지 열기 · 접는 상자 같이 닫기 · 화살표 키
//  + motion.html 의 탭과 칸이 짝이 맞는지(이름만 있고 열 칸이 없는 탭이 없게)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var F, box;
  var at = function (id) { return box.querySelector('#' + id); };
  var tab = function (id) { return box.querySelector('[data-folder="' + id + '"]'); };
  var seen = function () { return [].filter.call(box.querySelectorAll('.mo-folder'), function (p) { return !p.hidden; }).map(function (p) { return p.id; }); };

  test('(준비) 폴더 모듈과 작은 화면', async function () {
    F = await import('/js/motion/folders.js?v=1');
    box = document.createElement('div');
    box.innerHTML = '<div class="mo-tabs"><button role="tab" data-folder="tA">가</button><button role="tab" data-folder="tB">나</button><button role="tab" data-folder="tC" hidden>다</button></div>'
      + '<div class="mo-folder" id="tA"><div class="mo-tabs"><button role="tab" data-folder="tA1">가1</button><button role="tab" data-folder="tA2">가2</button></div>'
      + '<div class="mo-folder" id="tA1"></div><div class="mo-folder" id="tA2" hidden><p id="tDeep">안쪽</p></div></div>'
      + '<div class="mo-folder" id="tB" hidden><details id="tCam" data-with-folder><summary>카메라</summary></details><details id="tMore"><summary>더 보기</summary></details></div>'
      + '<div class="mo-folder" id="tC" hidden></div>';
    document.body.append(box);
    F.startFolders(box);
    eq(seen(), ['tA', 'tA1'], '처음');
    eq(at('tB').getAttribute('aria-labelledby'), tab('tB').id, '칸의 이름 = 탭');
  });

  test('탭을 누르면 그 칸만 보이고, 칸에 묶인 상자만 같이 열리고 닫힌다', async function () {
    var closed = 0;
    at('tB').addEventListener('folderclose', function () { closed++; });
    tab('tB').click();
    eq([seen(), tab('tB').getAttribute('aria-selected'), tab('tA').getAttribute('aria-selected')], [['tA1', 'tB'], 'true', 'false'], '나');
    eq([at('tCam').open, at('tMore').open], [true, false], '묶인 상자만 열림');
    tab('tA').click();
    eq([at('tCam').open, closed], [false, 1], '떠나면 닫히고 한 번 알린다');
  });

  test('reveal 은 바깥 칸까지 모두 연다', async function () {
    tab('tB').click();
    F.reveal(at('tDeep'), { block: 'nearest' });
    eq(seen(), ['tA', 'tA2'], '안쪽 글이 보인다');
  });

  test('화살표 키는 숨긴 탭을 건너뛰고 돈다', async function () {
    var key = function (el, k) { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); };
    key(tab('tA'), 'ArrowLeft');
    ok(!at('tB').hidden && document.activeElement === tab('tB'), '맨 앞에서 왼쪽 → 마지막(나)');
    key(tab('tB'), 'ArrowRight');
    ok(!at('tA').hidden, '다시 처음');
    box.remove();
  });

  test('motion.html: 탭마다 열 칸이 하나씩 있고, 묶음마다 처음 보이는 칸은 첫째 하나다', async function () {
    var doc = new DOMParser().parseFromString(await (await fetch('/motion.html')).text(), 'text/html'), bars = doc.querySelectorAll('.mo-tabs'), used = [];
    ok(bars.length >= 5, '탭 묶음 ' + bars.length);
    bars.forEach(function (bar) {
      var panels = [].map.call(bar.querySelectorAll('[role="tab"]'), function (t) { used.push(t.dataset.folder); return doc.getElementById(t.dataset.folder); });
      ok(panels.every(function (p) { return p && p.classList.contains('mo-folder'); }), bar.getAttribute('aria-label') + ': 열 칸이 없다');
      eq(panels.map(function (p) { return p.hidden; }), panels.map(function (p, i) { return i > 0; }), bar.getAttribute('aria-label') + ': 첫 칸만 보임');
    });
    eq(used.slice().sort(), [].map.call(doc.querySelectorAll('.mo-folder'), function (p) { return p.id; }).sort(), '탭 없는 칸 · 겹친 탭이 없다');
  });
})();
