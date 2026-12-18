// 동작 분석 화면 상태(js/motion/page.js state) — 칸마다 바꾸는 파일은 하나다
//  · 다른 파일은 주인 파일의 함수(setRange · useVideo · setClip · clearViews · clearRestore · requestStop …)를 불러 바꾼다
//  · 소스 글자를 읽어 「state.칸 =」 · 「state.칸[i] =」 · 「state.칸 ??=」 · 「state.칸.push(」 · 「delete state.칸」 ·
//    「Object.assign(state.칸」 같은 쓰기를 찾고, 주인이 아닌 파일이 쓰면 실패한다
//  · 새 page-*.js 가 state 를 쓰기 시작하면 FILES 에 넣는다
//  · 못 보는 쓰기: 다른 이름에 담아 쓰기(const r = state.range; r.start = …) · 나눠 받기([state.a, state.b] = …) ·
//    다른 파일에 state 를 넘겨 그 안에서 쓰기 · 대괄호 안의 대괄호(state.a[b[0]] =) · 문자열 칸(state['a'] =) ·
//    ?. 를 거친 쓰기(state.a?.b.push(…)) · 호출 뒤의 메서드(state.a.at(-1).sort()). 그렇게 쓰지 않는다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;

  // 칸 → 바꾸는 파일 (page.js state 선언의 묶음과 같다)
  var OWNER = {
    file: 'page.js', url: 'page.js', range: 'page.js',
    capture: 'page-input.js', autoRun: 'page-input.js',
    region: 'page-core.js', regionAuto: 'page-core.js', picking: 'page-core.js', drag: 'page-core.js', clip: 'page-core.js', still: 'page-core.js',
    loop: 'page-core.js',
    result: 'page-analyze.js', spread: 'page-analyze.js', readStart: 'page-analyze.js', handPicked: 'page-analyze.js', modePicked: 'page-analyze.js', modeAuto: 'page-analyze.js',
    busy: 'page.js', stopping: 'page.js', liveFrame: 'page.js',
    chart: 'page-results.js', view3d: 'page-results.js', framing: 'page-results.js',
    restore: 'page-records.js', loadedId: 'page-records.js', attaching: 'page-records.js', compare: 'page-records.js',
    duel: 'page-records.js', duelToken: 'page-records.js', trendMetric: 'page-records.js',
  };
  // page.js 의 state 를 부르는 파일들
  var FILES = ['page.js', 'app.js', 'mirror-still.js', 'page-analyze.js', 'page-coach.js', 'page-core.js', 'page-export.js',
    'page-find.js', 'page-input.js', 'page-records.js', 'page-results.js', 'page-sync.js', 'page-report.js', 'page-experiments.js', 'page-batch.js', 'page-group.js'];

  var FIELD = 'state\\.([A-Za-z0-9_]+)';
  var TAIL = '(?:\\.[A-Za-z0-9_]+|\\[[^\\]]*\\])*';   // 속 칸 · 대괄호를 몇 단계든
  var OP = '(?:=(?![=>])|\\+\\+|--|(?:\\*\\*|<<|>>>?|\\?\\?|\\|\\||&&|[-+*/%&|^])=)';   // = · ++ · += · ??= … (== · === · => · <= 는 아니다)
  var WRITES = [
    new RegExp(FIELD + TAIL + '\\s*' + OP, 'g'),
    new RegExp(FIELD + TAIL + '\\.(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)\\(', 'g'),
    new RegExp('(?:\\+\\+|--)\\s*' + FIELD, 'g'),
    new RegExp('\\bdelete\\s+' + FIELD, 'g'),
    new RegExp('Object\\.assign\\(\\s*' + FIELD, 'g'),
  ];
  var WHOLE = /Object\.assign\(\s*state\s*[,)]/g;   // state 통째로 덮어쓰기 — 어느 칸인지 몰라 언제나 실패

  // 글자 안의 쓰기 → 칸 이름들(나온 차례)
  function writesIn(text) {
    var found = [];
    WRITES.forEach(function (re) {
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(text))) found.push({ at: m.index, key: m[1] });
    });
    WHOLE.lastIndex = 0;
    var w;
    while ((w = WHOLE.exec(text))) found.push({ at: w.index, key: '(state 통째로)' });
    found.sort(function (a, b) { return a.at - b.at; });
    return found.map(function (f) { return f.key; });
  }

  test('찾는 규칙: 대입 · 깊은 칸 · 대괄호 · 논리 대입 · 메서드 · delete · Object.assign 은 쓰기', async function () {
    eq(writesIn('state.a = 1; state.b.c = 2; state.d.push(3); state.e += 1; const t = ++state.f;'), ['a', 'b', 'd', 'e', 'f'], '쓰기');
    eq(writesIn('state.a.b.c = 1; state.b[i] = 2; state.c ??= 3; state.d ||= 4; delete state.e; Object.assign(state.f, x); state.g.sort();'),
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'], '더 숨은 쓰기');
    eq(writesIn('Object.assign(state, { a: 1 });'), ['(state 통째로)'], '통째로');
  });

  test('찾는 규칙: 비교 · 화살표 · 읽기 · 사본 정렬은 쓰기가 아니다', async function () {
    eq(writesIn('if (state.a === 1 || state.b == 2) f(() => state.c); const x = state.d;'), [], '읽기');
    eq(writesIn('if (state.a <= 1 && state.b >= 2 && state.c !== 3) g(state.d.slice().sort(), state.e[0]);'), [], '읽기 2');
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
