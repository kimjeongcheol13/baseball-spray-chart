// 동작 분석 화면 상태(js/motion/page.js state) — 칸마다 바꾸는 파일은 하나다
//  · 다른 파일은 주인 파일의 함수(setRange · useVideo · setClip · clearViews · clearRestore · requestStop …)를 불러 바꾼다
//  · 소스 글자를 읽어 「state.칸 =」 · 「state.칸.push(」 같은 쓰기를 찾고, 주인이 아닌 파일이 쓰면 실패한다
//  · 새 page-*.js 가 state 를 쓰기 시작하면 FILES 에 넣는다
//  · 못 보는 쓰기: 세 단계 넘게 깊은 칸(state.a.b.c =) · 대괄호(state.a[i] =) · Object.assign · delete · ??= ||= &&= ·
//    sort · reverse 같은 다른 메서드 · 다른 이름에 담아 쓰기(const r = state.range; r.start = …). 그렇게 쓰지 않는다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;

  // 칸 → 바꾸는 파일 (page.js state 선언의 묶음과 같다)
  var OWNER = {
    file: 'page-input.js', url: 'page-input.js', capture: 'page-input.js', range: 'page-input.js', autoRun: 'page-input.js',
    region: 'page-core.js', picking: 'page-core.js', drag: 'page-core.js', clip: 'page-core.js', still: 'page-core.js',
    result: 'page-core.js', spread: 'page-core.js', readStart: 'page-core.js', loop: 'page-core.js',
    busy: 'page.js', stopping: 'page.js', liveFrame: 'page.js',
    chart: 'page-results.js', view3d: 'page-results.js', framing: 'page-results.js',
    restore: 'page-records.js', loadedId: 'page-records.js', attaching: 'page-records.js', compare: 'page-records.js',
    duel: 'page-records.js', duelToken: 'page-records.js',
  };
  // page.js 의 state 를 부르는 파일들
  var FILES = ['page.js', 'app.js', 'mirror-still.js', 'page-coach.js', 'page-core.js', 'page-export.js',
    'page-find.js', 'page-input.js', 'page-records.js', 'page-results.js', 'page-sync.js'];
  // state.칸 = · state.칸.속 = · state.칸++ · ++state.칸 · state.칸 += · state.칸.push( 등 (== · === · => 는 쓰기가 아니다)
  var WRITE = /state\.([A-Za-z0-9_]+)(?:\.[A-Za-z0-9_]+)?\s*(?:=(?![=>])|\+\+|--|[+\-*/]=)|state\.([A-Za-z0-9_]+)\.(?:push|pop|shift|unshift|splice)\(|(?:\+\+|--)\s*state\.([A-Za-z0-9_]+)/g;

  function writesIn(text) {
    var out = [], m;
    WRITE.lastIndex = 0;
    while ((m = WRITE.exec(text))) out.push(m[1] || m[2] || m[3]);
    return out;
  }

  test('찾는 규칙: 대입 · 속 칸 대입 · push · 앞에 붙은 ++ 는 쓰기, 비교 · 화살표는 아니다', async function () {
    eq(writesIn('state.a = 1; state.b.c = 2; state.d.push(3); state.e += 1; const t = ++state.f;'), ['a', 'b', 'd', 'e', 'f'], '쓰기');
    eq(writesIn('if (state.a === 1 || state.b == 2) f(() => state.c); const x = state.d;'), [], '읽기');
  });

  test('state 칸마다 바꾸는 파일은 하나다(주인 파일만 쓴다)', async function () {
    var bad = [], seen = {};
    for (var i = 0; i < FILES.length; i++) {
      var name = FILES[i], res = await fetch('/js/motion/' + name + '?t=' + Date.now());
      ok(res.ok, name + ' 를 읽지 못했어요');
      var keys = writesIn(await res.text());
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        seen[k] = true;
        if (!OWNER[k]) bad.push(name + ': 주인이 정해지지 않은 칸 state.' + k + ' (page.js 선언과 이 시험의 OWNER 에 넣어 주세요)');
        else if (OWNER[k] !== name) bad.push(name + ': state.' + k + ' 는 ' + OWNER[k] + ' 만 바꿔요');
      }
    }
    eq(bad, [], '주인이 아닌 파일의 쓰기');
    ok(Object.keys(seen).length >= 20, '쓰기를 거의 못 찾았어요 — 찾는 규칙이 깨졌을 수 있어요 (' + Object.keys(seen).length + '칸)');
  });
})();
