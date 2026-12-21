// 동작 분석 — 구속 칸 「놓는 프레임 → 미트 프레임 고르기」 화면 흐름 (js/motion/page-experiments.js + motion.html)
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
  var pick = async function () { await T.sleep(600); await press('btnZoomHere'); };   // 차례가 바뀐 바로 뒤에는 안 받는다(두 번 톡톡)
  var go = async function (step) { win.document.querySelector('#zoomSteps [data-step="' + step + '"]').click(); await settle(); };
  var turn = async function (key) { win.document.querySelector('#zoomTurns [data-turn="' + key + '"]').click(); await settle(); };
  var handMark = async function (n) { win.document.querySelectorAll('#expSteps li')[n].querySelector('button').click(); await settle(); };
  var NUMBER = /추정 · 약 \d+ km\/h/;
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
    ok(!$('expZoomAsk').hidden, '확대 화면이 열린다');
  });

  // 숫자 · 저장이 없고, step(① | ②) 을 고르라고 한다. suggested = 아직 추천인 칸 번호
  function expectAsking(step, suggested, why) {
    ok(!$('expZoomAsk').hidden, why + ': 확대 화면이 보인다');
    eq(text('expResult').charAt(0), step, why + ': 지금 차례');
    ok(!NUMBER.test(text('expResult')), why + ': 숫자가 없다 — ' + text('expResult'));
    ok($('stuffSave').disabled, why + ': 저장을 못 한다');
    eq(marks().map(function (m) { return /^추천 /.test(m); }), suggested, why + ': 추천인 칸 — ' + marks().join(' / '));
  }
  // 보이던 프레임이 n 번째 칸에 손으로 찍은 것(✓)으로 들어간다
  async function pickShown(n) {
    var shown = text('zoomCap').match(/\d+번째 프레임/)[0];
    await pick();
    eq(marks()[n].indexOf('✓ ' + shown), 0, '보이던 ' + shown + ' → ' + marks()[n]);
  }

  test('처음은 ① 놓는 프레임 — 숫자도 저장도 없고 ② 는 아직 못 연다 · 누르는 곳은 44px', async function () {
    expectAsking('①', [true, true], '처음');
    eq(text('zoomCap').indexOf('앱이 추천한 프레임 · 61번째 프레임'), 0, text('zoomCap'));
    ok($('btnTurnMitt').disabled, '② 는 ① 다음이다');
    ok([].every.call($('expZoomAsk').querySelectorAll('button'), function (b) { return b.getBoundingClientRect().height >= 44; }), '버튼 높이');
    ok(win.document.documentElement.scrollWidth <= 390, '가로로 넘치지 않는다');
  });

  test('1장 · 5장씩 넘긴다', async function () {
    await go(5);
    eq(text('zoomCap').indexOf('추천보다 5장 뒤'), 0, text('zoomCap'));
    await go(-5); await go(-1);
    eq(text('zoomCap').indexOf('추천보다 1장 앞'), 0, text('zoomCap'));
    expectAsking('①', [true, true], '넘겨 봐도');
  });

  test('① 을 고르면 놓는 칸이 손으로 찍은 칸이 되고 ② 로 넘어간다 — 아직 숫자는 없다', async function () {
    await go(1);
    await pickShown(0);
    await press('btnZoomHere');
    expectAsking('②', [false, true], '① 만 고름(바로 한 번 더 눌러도 ② 는 안 골라진다)');
    eq(text('zoomCap').indexOf('앱이 추천한 프레임'), 0, '미트 추천 프레임부터: ' + text('zoomCap'));
    eq($('btnZoomHere').textContent, '이 프레임에서 닿았어요', '버튼 글');
  });

  test('② 까지 고르면 숫자와 저장이 열린다 · ① 로 돌아가면 고른 프레임을 다시 보여 준다', async function () {
    await go(1);
    await pickShown(1);
    ok(NUMBER.test(text('expResult')), text('expResult'));
    ok(!$('stuffSave').disabled, '저장할 수 있다');
    await turn('a');
    ok(/✓ 고름$/.test(text('zoomCap')), text('zoomCap'));
    ok(NUMBER.test(text('expResult')), '보기만 하면 숫자는 그대로');
  });

  test('150km/h 를 넘으면 숫자와 저장을 막는다 — 놓는 프레임을 늦게 골라도', async function () {
    await go(5); await go(5);
    await pick();
    ok(/끝 프레임이나 놓는 순간을 다시 확인해 주세요/.test(text('expResult')), text('expResult'));
    ok(!NUMBER.test(text('expResult')) && $('stuffSave').disabled, '숫자 · 저장이 없다');
    ok(!$('expZoomAsk').hidden, '확대 화면에서 바로 다시 고를 수 있다');
  });

  test('한 칸이라도 확대 화면에서 골랐으면 막고, 두 칸 다 손 칸에서 찍으면 막지 않는다', async function () {
    await turn('b');
    await handMark(1);
    ok(/150km\/h/.test(text('expResult')), '놓는 칸은 확대 화면에서 골랐다: ' + text('expResult'));
    await turn('a');
    await handMark(0);
    ok(/추정 · 약 1[5-9]\d km\/h/.test(text('expResult')), '둘 다 손 칸: ' + text('expResult'));
  });

  test('「공이 안 보여요」 → 손 칸 → 다시 확대 화면: 미트만 추천부터 다시, 놓는 칸은 그대로', async function () {
    await turn('b');
    ok($('btnZoomBack').hidden, '확대 화면이 있을 때는 돌아가는 버튼이 없다');
    var release = marks()[0];
    await press('btnZoomNo');
    eq([$('expZoomAsk').hidden, $('expHand').open, $('btnZoomBack').hidden], [true, true, false], '손 칸');
    eq(marks(), [release, ''], '미트 칸만 비운다');
    ok($('btnZoomBack').getBoundingClientRect().height >= 44, '돌아가는 버튼 높이');
    await press('btnZoomBack');
    expectAsking('②', [false, true], '돌아온 뒤');
    eq([marks()[0], $('btnZoomBack').hidden], [release, true], '놓는 칸은 그대로');
  });

  test('「손이 안 보여요」 → 손 칸 → 다시 확대 화면 ① · 손 칸에서 놓는 순간을 찍으면 ② 로 이어진다', async function () {
    await turn('a');
    await press('btnZoomNo');
    eq([$('expZoomAsk').hidden, marks()[0], $('stuffSave').disabled], [true, '', true], '손 칸');
    ok(/손을 떠나는 프레임으로 옮기고/.test(text('expResult')), text('expResult'));
    await press('btnZoomBack');
    expectAsking('①', [true, true], '돌아온 뒤');
    await press('btnZoomNo');
    await handMark(0);
    expectAsking('②', [false, true], '손 칸에서 놓는 순간을 찍은 뒤');
  });

  test('미트를 골랐어도 놓는 칸이 다시 추천이 되면 숫자와 저장이 닫힌다', async function () {
    await pick();
    ok(NUMBER.test(text('expResult')), '둘 다 고름: ' + text('expResult'));
    await turn('a');
    await press('btnZoomNo');
    await press('btnZoomBack');
    expectAsking('①', [true, false], '놓는 칸만 추천');
  });

  test('fps 를 바꾸면 고른 것이 풀리고 ① 부터 다시 고르게 한다', async function () {
    await pick();
    ok(NUMBER.test(text('expResult')), '먼저 고른다: ' + text('expResult'));
    $('expFps').value = '30';
    $('expFps').dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();
    expectAsking('①', [true, true], '30fps 로 바꾼 뒤');
    frame.remove();
  });
})();
