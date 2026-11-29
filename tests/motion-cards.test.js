// 훈련 카드 검토지(motion-cards.html · js/motion/cards-print.js) — iframe 으로 띄워 카드 10장이 다 그려지는지 본다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;

  test('검토지: 카드 파일의 카드를 타격 → 투구 순서로 전부 그리고, 카드마다 체크칸 3개 · 메모 줄 2줄', async function () {
    var f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-9999px;top:0;width:800px;height:600px;border:0';
    f.src = '/motion-cards.html';
    document.body.appendChild(f);
    var root = null;
    for (var i = 0; i < 100; i++) {
      await T.sleep(50);
      var d = f.contentDocument, r = d && d.getElementById('cards');
      if (r && r.dataset.count) { root = r; break; }
    }
    ok(root, '5초 안에 다 그리지 못함');
    var bat = (await (await fetch('/assets/motion/drills_batting.json?v=2')).json()).cards, pitch = (await (await fetch('/assets/motion/drills_pitching.json?v=2')).json()).cards;
    var ids = bat.concat(pitch).map(function (c) { return c.id; }), cards = root.querySelectorAll('.mc-card');
    eq(root.dataset.count, '10', '카드 10장');
    eq([].map.call(cards, function (c) { return c.dataset.id; }).join(','), ids.join(','), '타격 5장 → 투구 5장, 파일 순서');
    ok([].every.call(cards, function (c) { return c.querySelectorAll('.mc-checks input[type=checkbox]').length === 3 && c.querySelectorAll('.mc-line').length === 2; }), '체크칸 3개 · 메모 줄 2줄');
    ok([].every.call(cards, function (c, k) { var card = bat.concat(pitch)[k]; return c.textContent.indexOf(card.why) >= 0 && c.textContent.indexOf(card.caution) >= 0 && c.textContent.indexOf(card.evidence.summary) >= 0; }), '왜 · 주의 · 근거 요약을 카드 파일에서 그대로');
    ok(/골반 회전 속도가 지난 기록보다 줄었을 때/.test(cards[0].textContent) && /회전 순서\(골반 → 몸통 → 팔\)가 어긋났을 때/.test(root.textContent), '언제 권하나 — 쉬운 말');
    f.remove();
  });
})();
