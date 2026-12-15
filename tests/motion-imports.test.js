// 동작 분석 모듈(js/motion)의 import
//  · 서로 부르는 고리가 없다 — 고리가 있으면 한 파일만 고쳐도 고리 안 모든 파일의 ?v= 를 올려야 한다
//  · 같은 모듈은 어디서나 같은 ?v= 로 부른다 — 다르면 브라우저가 두 벌을 만들어 상태(page.js state)가 둘로 갈린다
//  · 같은 폴더(./)의 모듈은 언제나 ?v= 를 붙인다 — './x.js' 와 './x.js?v=2' 도 서로 다른 두 벌이다
//  · 화면 입구(motion.html 의 app.js · motion-cards.html 의 cards-print.js · motion-pc.html 의 page-pc.js)에서 시작해 import 를 따라간다
//  · 주석은 지우고 읽는다. . 으로 시작하지 않는 주소(CDN · ${…} 로 만든 주소)는 이 폴더 모듈이 아니라 보지 않는다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var ENTRIES = ['app.js', 'cards-print.js', 'page-pc.js'];
  // from '…' · import '…' · import('…') — 따옴표는 ' " ` 모두
  var IMPORT = /\bfrom\s*(['"`])([^'"`]+)\1|\bimport\s*\(?\s*(['"`])([^'"`]+)\3/g;
  var LOCAL = /^\.\/([A-Za-z0-9_.-]+\.js)(?:\?v=(\d+))?$/;
  // 기록 앱과 잇는 곳(gamelink.js)만 기록 앱의 계산 모듈(js/features, ?v= 필수)을 부를 수 있다 — 숫자를 기록 앱과 똑같이 내려고
  // 한 장 리포트 그리기(report-draw.js)는 기록 앱 이미지와 같은 카드 · 글꼴 · 로고(imgkit.js)를 쓴다
  // 한꺼번에 분석(batch.js)은 기록 앱과 같은 구종 이름을, 엑셀 저장(xlsx.js)은 기록 앱의 엑셀 묶기를 쓴다. constants.js 는 기록 앱도 ?v= 없이 부른다
  var SHARED = { 'batch.js': /^\.\.\/constants\.js$/, 'xlsx.js': /^\.\.\/features\/xlsxreport\.js\?v=\d+$/, 'gamelink.js': /^\.\.\/features\/(games|batdata|pitchcalc)\.js\?v=\d+$/, 'report-draw.js': /^\.\.\/features\/imgkit\.js\?v=\d+$/ };

  var dropComments = function (text) { return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1'); };

  // 글자 안의 import → { list: [{ name, v }], odd: [같은 폴더가 아니거나 ?v= 가 없는 주소] }
  function importsIn(text) {
    var list = [], odd = [], m;
    var src = dropComments(text);
    IMPORT.lastIndex = 0;
    while ((m = IMPORT.exec(src))) {
      var path = m[2] || m[4];
      if (path.charAt(0) !== '.') continue;
      var local = LOCAL.exec(path);
      if (local && local[2]) list.push({ name: local[1], v: local[2] });
      else odd.push(path);
    }
    return { list: list, odd: odd };
  }

  // 입구에서 닿는 모든 모듈 → graph: { 파일: [부르는 모듈] } · versions: { 모듈: { v: [부르는 파일] } } · odd: ['파일: 주소']
  async function loadGraph() {
    var graph = {}, versions = {}, odd = [], todo = ENTRIES.slice();
    while (todo.length) {
      var name = todo.pop();
      if (graph[name]) continue;
      var res = await fetch('/js/motion/' + name + '?t=' + Date.now());
      ok(res.ok, name + ' 를 읽지 못했어요');
      var found = importsIn(await res.text());
      graph[name] = found.list.map(function (x) { return x.name; });
      found.odd.forEach(function (p) { if (!(SHARED[name] && SHARED[name].test(p))) odd.push(name + ': ' + p); });
      found.list.forEach(function (x) {
        var byV = versions[x.name] = versions[x.name] || {};
        (byV[x.v] = byV[x.v] || []).push(name);
        todo.push(x.name);
      });
    }
    return { graph: graph, versions: versions, odd: odd };
  }

  // 고리 하나를 찾아 「a → b → a」 글자로. 없으면 ''
  function findCycle(graph) {
    var mark = {}, path = [];
    function visit(n) {
      mark[n] = 'open';
      path.push(n);
      var next = graph[n] || [];
      for (var i = 0; i < next.length; i++) {
        var m = next[i];
        if (mark[m] === 'open') return path.slice(path.indexOf(m)).concat(m).join(' → ');
        if (!mark[m]) { var c = visit(m); if (c) return c; }
      }
      mark[n] = 'done';
      path.pop();
      return '';
    }
    for (var n in graph) { if (!mark[n]) { var c = visit(n); if (c) return c; } }
    return '';
  }

  // { v: [부르는 파일] } → '?v=1(a.js · b.js) / ?v=2(c.js)'
  function versionText(byV) {
    return Object.keys(byV).map(function (v) { return '?v=' + v + '(' + byV[v].join(' · ') + ')'; }).join(' / ');
  }

  test('찾는 규칙: 정적 · 동적 · 부수 효과 import 를 읽고, 주석 · CDN 은 빼고, ?v= 없는 주소는 따로 모은다', async function () {
    var text = [
      "import { a } from './x.js?v=2';",
      "const m = await import('./y.js?v=3');",
      "import \"./z.js?v=1\";",
      "// import { q } from './old.js?v=9';",
      "import { c } from 'https://cdn.example/c.js';",
      'const v = await import(`${VISION}/vision_bundle.mjs`);',
      "import { d } from './d.js';",
      "import { e } from '../e.js?v=1';",
    ].join('\n');
    var got = importsIn(text);
    eq(got.list, [{ name: 'x.js', v: '2' }, { name: 'y.js', v: '3' }, { name: 'z.js', v: '1' }], '읽은 import');
    eq(got.odd, ['./d.js', '../e.js?v=1'], '?v= 가 없거나 다른 폴더');
  });

  test('찾는 규칙: 고리를 찾는다', async function () {
    eq(findCycle({ 'a.js': ['b.js'], 'b.js': ['c.js'], 'c.js': ['a.js'] }), 'a.js → b.js → c.js → a.js', '고리');
    eq(findCycle({ 'a.js': ['b.js', 'c.js'], 'b.js': ['c.js'], 'c.js': [] }), '', '고리 없음');
  });

  test('동작 분석 모듈끼리 서로 부르는 고리가 없다', async function () {
    var g = await loadGraph(), count = Object.keys(g.graph).length;
    ok(count >= 30, '모듈을 거의 못 찾았어요 — 찾는 규칙이 깨졌을 수 있어요 (' + count + '개)');
    eq(findCycle(g.graph), '', '고리');
  });

  // AI 코치는 web-llm 을 두 곳에서 부른다(coach-llm.js 가 불러오는 판 · coach-worker.js 가 Worker 안에서 쓰는 판).
  //  판이 다르면 엔진과 핸들러가 어긋나 조용히 실패한다 — 0.2.79 로 고정한 이유는 coach-llm.js 주석에
  test('web-llm 은 0.2.79 로 고정 — coach-llm.js · coach-worker.js 두 곳이 같다', async function () {
    var ver = async function (name) {
      var t = await (await fetch('/js/motion/' + name)).text();
      return (t.match(/@mlc-ai\/web-llm@([0-9.]+)/) || [])[1] || '(없음)';
    };
    var a = await ver('coach-llm.js'), b = await ver('coach-worker.js');
    eq([a, b], ['0.2.79', '0.2.79'], '0.2.79 로 고정 — 0.2.88 은 폰(Adreno)에서 크롬 GPU 프로세스를 죽였다(2026-12-10 실측)');
  });

  // 기다리는 한도는 coach.js 한 곳(COACH_RULES.timeoutMs)에만 있어야 한다 — 화면에 숫자를 박아 두면 바꿀 때 어긋난다
  test('화면의 「최대 ○초」는 coach.js 의 한도에서 가져온다', async function () {
    var t = await (await fetch('/js/motion/page-coach.js')).text();
    ok(!/최대 \d+초/.test(t), '숫자를 박아 두지 않는다');
    ok(/최대 \$\{WAIT_S\}초/.test(t) && /WAIT_S = Math\.round\(COACH_RULES\.timeoutMs/.test(t), 'COACH_RULES.timeoutMs 에서 가져온다');
  });

  test('같은 폴더 모듈은 언제나 ?v= 를 붙이고, 같은 모듈은 어디서나 같은 ?v= 로 부른다', async function () {
    var g = await loadGraph(), bad = [];
    for (var name in g.versions) {
      if (Object.keys(g.versions[name]).length > 1) bad.push(name + ': ' + versionText(g.versions[name]));
    }
    eq(g.odd, [], '?v= 없는 주소 · 다른 폴더 import');
    eq(bad, [], '?v= 가 다른 곳');
  });
})();
