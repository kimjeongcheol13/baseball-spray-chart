// 동작 분석 — 구속 칸 「미트 프레임 고르기」 화면 흐름 (js/motion/page-experiments.js + motion.html)
//  · 폰 폭 iframe 에 motion.html 화면을 그대로 넣고 page-experiments.js 를 돌린다
//  · 가짜는 둘뿐이다: 공 찾기(page-autoball.js — 찾은 공을 정해 준다)와 영상 요소(시각만 옮겨지고 그림은 없다)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var FPS = 60, DURATION = 3, RELEASE = 1, LAST_BALL = 1.5;
  var frame, win;
  var $ = function (id) { return win.document.getElementById(id); };
  var text = function (id) { return $(id).textContent; };
  var marks = function () { return [].map.call(win.document.querySelectorAll('#expSteps .mo-exp-got'), function (x) { return x.textContent; }); };
  var settle = function () { return T.sleep(60); };   // 옮기기(seeked) · 다시 그리기가 끝나게
  var press = async function (id) { $(id).click(); await settle(); };
  var source = async function (path) { return (await fetch(path)).text(); };
  var urlIn = function (code, name) { return '/js/motion/' + code.match(new RegExp(name.replace('.', '\\.') + '\\?v=\\d+'))[0]; };

  var STUB = 'const none = () => null;'
    + 'export { none as startAutoBall, none as showAutoBall, none as autoLaunch, none as autoSpeed, none as autoSpin, none as dropAuto, none as retryAfterFps };'
    + 'export const autoPoints = () => [];'
    + 'export const autoThrow = () => window.__found;';

  // 놓는 순간 1초 · 마지막 공 1.5초, 공은 1/30초마다 본다
  function foundBalls() {
    var ball = function (t) { var u = (t - RELEASE) / (LAST_BALL - RELEASE); return { t: t, x: 0.4 + 0.1 * u, y: 0.2 + 0.2 * u, sx: 0, sy: 0, rw: 0.003, auto: true, snapped: true, err: 3 }; };
    var mid = [];
    for (var k = 1; k < 15; k++) mid.push(ball(RELEASE + k / 30));
    return { start: ball(RELEASE), mid: mid, end: Object.assign(ball(LAST_BALL), { tailCut: false }), stepS: 1 / 30, from: {} };
  }

  // 시각만 있는 영상: 옮기면 잠시 뒤 seeked 를 알린다
  function fakeVideo(video) {
    var now = 0, seeking = false;
    var fixed = { videoWidth: 1920, videoHeight: 1080, duration: DURATION, readyState: 4, paused: true };
    Object.keys(fixed).forEach(function (k) { Object.defineProperty(video, k, { value: fixed[k] }); });
    Object.defineProperty(video, 'seeking', { get: function () { return seeking; } });
    Object.defineProperty(video, 'currentTime', {
      get: function () { return now; },
      set: function (t) { now = t; seeking = true; setTimeout(function () { seeking = false; video.dispatchEvent(new win.Event('seeked')); }, 5); },
    });
  }

  function pageHtml(html, stubbed) {
    var imports = {};
    imports[location.origin + stubbed] = 'data:text/javascript,' + encodeURIComponent(STUB);
    var map = '<base href="/"><script type="importmap">' + JSON.stringify({ imports: imports }) + '</' + 'script>';
    return html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<head[^>]*>/, function (head) { return head + map; });
  }

  async function openPage(html) {
    frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:844px;border:0';
    var loaded = new Promise(function (r) { frame.addEventListener('load', r); });
    frame.srcdoc = html;
    document.body.append(frame);
    await loaded;
    win = frame.contentWindow;
  }

  test('(준비) 앞 · 뒤 투구 영상을 분석한 화면에서 구속 칸을 연다', async function () {
    var experiments = urlIn(await source('/js/motion/app.js'), 'page-experiments.js'), code = await source(experiments);
    await openPage(pageHtml(await source('/motion.html'), urlIn(code, 'page-autoball.js')));
    for (var box = $('expBox'); box; box = box.parentElement) box.hidden = false;
    win.document.querySelector('input[name=mode][value=pitch]').click();
    var page = await win.eval('import("' + urlIn(code, 'page.js') + '")'), app = await win.eval('import("' + experiments + '")');
    fakeVideo(page.el.video);
    page.state.result = { view: 'depth', mode: 'pitch', hand: 'R', events: { main: 60 } };
    app.startExperiments();
    [].find.call(win.document.querySelectorAll('#expKinds button'), function (b) { return b.textContent.includes('구속'); }).click();
    $('expFps').value = String(FPS);
    win.__found = foundBalls();
    $('expBox').open = true;
    await settle();
    ok(!$('expMittAsk').hidden, '확대 화면이 열린다');
  });

  function expectAsking(why) {
    ok(!$('expMittAsk').hidden, why + ': 확대 화면이 보인다');
    ok(!/km\/h/.test(text('expResult')), why + ': 숫자가 없다 — ' + text('expResult'));
    ok($('stuffSave').disabled, why + ': 저장을 못 한다');
    ok(/^추천 /.test(marks()[1]), why + ': 끝 칸은 추천일 뿐이다 — ' + marks()[1]);
  }

  test('고르기 전에는 숫자도 저장도 없다 · 넘겨 봐도 그대로다 · 누르는 곳은 44px', async function () {
    expectAsking('처음');
    ok(/^앱이 추천한 프레임/.test(text('mittCap')), text('mittCap'));
    await press('btnMittPrev');
    ok(/^추천보다 1장 앞/.test(text('mittCap')), text('mittCap'));
    expectAsking('한 장 앞');
    await press('btnMittNext');
    ok([].every.call($('expMittAsk').querySelectorAll('button'), function (b) { return b.getBoundingClientRect().height >= 44; }), '버튼 높이');
  });

  test('고르면 보이는 프레임이 손으로 찍은 끝 칸이 되고, 숫자와 저장이 열린다', async function () {
    await press('btnMittNext');
    var shown = text('mittCap').match(/\d+번째 프레임/)[0];
    await press('btnMittHere');
    ok(marks()[1].indexOf('✓ ' + shown) === 0, '보이던 ' + shown + ' → ' + marks()[1]);
    ok(/추정 · 약 \d+ km\/h/.test(text('expResult')), text('expResult'));
    ok(!$('stuffSave').disabled, '저장할 수 있다');
  });

  test('고른 구속이 150km/h 를 넘으면 숫자와 저장을 막고 다시 확인하라고 한다', async function () {
    for (var k = 0; k < 10; k++) await press('btnMittPrev');
    await press('btnMittHere');
    ok(/끝 프레임이나 놓는 순간을 다시 확인해 주세요/.test(text('expResult')), text('expResult'));
    ok(!/약 \d+/.test(text('expResult')), '숫자가 없다');
    ok($('stuffSave').disabled, '저장을 못 한다');
    ok(!$('expMittAsk').hidden, '확대 화면에서 바로 다시 고를 수 있다');
  });

  test('같은 프레임을 손 칸에서 직접 찍으면 예전처럼 막지 않는다', async function () {
    win.document.querySelectorAll('#expSteps li')[1].querySelector('button').click();
    await settle();
    ok(/추정 · 약 1[5-9]\d km\/h/.test(text('expResult')), text('expResult'));
  });

  test('「공이 안 보여요」 → 손 칸 → 「확대 화면에서 다시 고르기」 → 추천 프레임부터 다시', async function () {
    ok($('btnMittBack').hidden, '확대 화면이 있을 때는 돌아가는 버튼이 없다');
    var release = marks()[0];
    await press('btnMittNo');
    eq([$('expMittAsk').hidden, $('expHand').open, $('btnMittBack').hidden], [true, true, false], '손 칸');
    eq(marks(), [release, ''], '끝 칸만 비운다');
    ok($('btnMittBack').getBoundingClientRect().height >= 44, '돌아가는 버튼 높이');
    await press('btnMittBack');
    expectAsking('돌아온 뒤');
    ok(/^앱이 추천한 프레임/.test(text('mittCap')), text('mittCap'));
    eq([marks()[0], $('btnMittBack').hidden], [release, true], '놓는 순간은 그대로');
  });

  test('fps 를 바꾸면 고른 것이 풀리고 다시 고르게 한다', async function () {
    await press('btnMittHere');
    ok(/추정 · 약 \d+ km\/h/.test(text('expResult')), '먼저 고른다');
    $('expFps').value = '30';
    $('expFps').dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();
    expectAsking('30fps 로 바꾼 뒤');
    frame.remove();
  });
})();
