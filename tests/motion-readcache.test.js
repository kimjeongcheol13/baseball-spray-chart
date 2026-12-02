// 동작 분석 — 읽어 둔 포즈 기억하기 (js/motion/readcache.js): 다시 읽어야 하는 것만 열쇠에 · 오래 안 쓴 것부터 버림
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var R;
  var base = { src: 'blob:a', start: 1, end: 4, region: null, model: 'full', hz: 60 };
  var key = function (o) { return R.readKey(Object.assign({}, base, o)); };

  test('(준비) 기억 모듈을 불러온다', async function () {
    R = await import('/js/motion/readcache.js?v=1');
    ok(R.makeReadCache && R.readKey && R.READ_KEEP > 0, '모듈 로드');
  });

  test('열쇠: 영상 · 구간 · 선수 네모 · 엔진 · fps 중 하나라도 다르면 다른 열쇠', async function () {
    eq(key({}), key({}), '같으면 같다');
    [{ src: 'blob:b' }, { start: 1.5 }, { end: 3 }, { region: { x: 0.1, y: 0.1, w: 0.5, h: 0.8 } }, { model: 'heavy' }, { hz: 30 }].forEach(function (o) {
      ok(key(o) !== key({}), '다름 ' + JSON.stringify(o));
    });
  });

  test('기억: 넣은 것을 돌려주고, 가득 차면 가장 오래 안 쓴 것부터 버린다', async function () {
    var c = R.makeReadCache(2);
    c.put('a', 1); c.put('b', 2);
    eq(c.get('a'), 1, '넣은 것');
    c.put('c', 3);   // a 는 방금 썼으니 b 가 버려진다
    eq([c.get('a'), c.get('b'), c.get('c')], [1, undefined, 3], '오래 안 쓴 b 를 버림');
    c.put('a', 9);
    eq(c.get('a'), 9, '같은 열쇠는 새 값으로');
  });
})();
