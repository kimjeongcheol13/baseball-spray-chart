// 동작 분석 — 읽는 동안 「약 N초 남음」 (js/motion/eta.js)
//  · 시계는 WARM_FRAMES 장째에 맞춘다 → 느린 첫 장들 · 다시 읽기의 앞 읽기 시간이 안 들어간다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;

  test('남은 초: 시계를 맞춘 뒤 5장을 더 읽어야 보이고, 그 뒤 빠르기로 잰다', async function () {
    var E = await import('/js/motion/eta.js?v=1');
    var W = E.WARM_FRAMES, at = 1000;   // W 장째를 1000ms 에 읽음 · 그 뒤로 장당 20ms
    var now = function (done) { return at + (done - W) * 20; };
    eq([E.secondsLeft(W, 205, at, now(W)), E.secondsLeft(W + 4, 205, at, now(W + 4))], [null, null], '아직 모름');
    eq(E.secondsLeft(W + 50, 205, at, now(W + 50)), 3, '남은 150장 × 20ms = 3초');
  });

  test('다시 읽기(1장째부터 다시): 앞 읽기 시간이 안 들어간다 — 「16 / 193 · 약 583초」 였던 경우', async function () {
    var E = await import('/js/motion/eta.js?v=1');
    // 첫 읽기 173장에 50초를 쓴 뒤, 다시 읽기는 장당 300ms. 다시 읽기의 W 장째에 시계를 다시 맞췄다
    var warmAgain = 50000 + E.WARM_FRAMES * 300, now = 50000 + 16 * 300;
    var left = E.secondsLeft(16, 193, warmAgain, now);
    ok(left >= 50 && left <= 56, '남은 177장 × 0.3초 ≈ 53초: ' + left);
    var old = Math.round((now / 16) * (193 - 16) / 1000);   // 예전 식: 첫 읽기 시작부터 ÷ 16장
    ok(old > 500, '예전 식이면 ' + old + '초');
  });
})();
