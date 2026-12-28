// 동작 분석 — 구속 칸 「놓는 프레임 → 미트 프레임 고르기」 화면 흐름 (js/motion/page-experiments.js + motion.html)
//  · 폰 폭 iframe 에 motion.html 화면을 그대로 넣고 page-experiments.js 를 돌린다
//  · 가짜는 둘뿐이다: 공 찾기(page-autoball.js — 찾은 공을 정해 준다)와 영상 요소(시각만 옮겨지고 그림은 없다)
//  · 맨 아래 「못 찾았나」 판정만은 진짜 page-autoball.js 로 본다 — 가짜는 그 밑의 프레임 읽기 · 공 찾기(PARTS)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var FPS = 60, DURATION = 3, RELEASE = 1, LAST_BALL = 1.5;
  var frame, win;
  var $ = function (id) { return win.document.getElementById(id); };
  var text = function (id) { return $(id).textContent.replace(/\u00a0/g, ' '); };   // 버튼 이름 안의 줄이 안 바뀌는 빈칸도 빈칸으로
  var marks = function () { return [].map.call(win.document.querySelectorAll('#expSteps .mo-exp-got'), function (x) { return x.textContent; }); };
  var settle = function () { return T.sleep(60); };   // 옮기기(seeked) · 다시 그리기가 끝나게
  var tap = async function (b, name) {   // 화면에서 누를 수 있는 것만 누른다
    ok(b.checkVisibility() && !b.disabled, '누를 수 있다: ' + name);
    b.click();
    await settle();
  };
  var press = function (id) { return tap($(id), id); };
  var pick = async function () { await T.sleep(600); await press('btnZoomHere'); };   // 차례가 바뀐 바로 뒤에는 안 받는다(두 번 톡톡)
  var cantSee = async function () { await T.sleep(600); await press('btnZoomNo'); };   // 고른 바로 뒤에는 안 받는다
  var go = function (step) { return tap(win.document.querySelector('#zoomSteps [data-step="' + step + '"]'), step + '장'); };
  var turn = function (key) { return tap(win.document.querySelector('#zoomTurns [data-turn="' + key + '"]'), '차례 ' + key); };
  var handMark = function (n) { return tap(win.document.querySelectorAll('#expSteps li')[n].querySelector('button'), '손 칸 ' + n); };
  var openHand = async function () { if (!$('expHand').open) await press('expHandTitle'); };   // 접힌 손 칸을 편다
  var kind = function (name) { return tap([].find.call(win.document.querySelectorAll('#expKinds button'), function (b) { return b.textContent.includes(name); }), name); };
  var near = function (got, want, why) { ok(Math.abs(got - want) < 0.6, why + ': ' + got + ' ≈ ' + want); };   // 화면 1px 안
  var tapZoom = async function (u, v) {   // 확대 그림의 (u, v) 자리(0~1)를 누른다
    var c = $('zoomView'), r = c.getBoundingClientRect();
    c.dispatchEvent(new win.MouseEvent('click', { bubbles: true, clientX: r.left + c.clientLeft + u * c.clientWidth, clientY: r.top + c.clientTop + v * c.clientHeight }));
    await settle();
  };
  // 영상을 통째로 그렸다: 16:9 영상이 정사각형 한가운데 비율 그대로 놓였으면 'whole'
  function wholeAt(c, x, y, w, h) {
    var gap = (c.height - c.width * 9 / 16) / 2, right = [[x, 0], [y, gap], [w, c.width], [h, c.width * 9 / 16]].every(function (p) { return Math.abs(p[0] - p[1]) < 0.01; });
    return right ? 'whole' : 'whole 어긋남 ' + [x, y, w, h].join(' ');
  }
  // 확대 화면에 마지막으로 그린 영상 네모(px)
  var crop = null;
  function watchZoom() {
    var proto = win.CanvasRenderingContext2D.prototype, draw = proto.drawImage;
    proto.drawImage = function (src, x, y, w, h) {
      if (this.canvas.id === 'zoomView') crop = arguments.length === 5 ? wholeAt(this.canvas, x, y, w, h) : { cx: x + w / 2, cy: y + h / 2, x: x, y: y, w: w };   // 5개 = 영상을 통째로
      return draw.apply(this, arguments);
    };
  }
  // 글에서 「버튼 이름」마다 몇 줄에 걸쳐 있나
  function nameLines(small) {
    var words = small.firstChild, range = win.document.createRange();
    return Array.from(words.data.matchAll(/「[^」]*」/g), function (m) {
      range.setStart(words, m.index); range.setEnd(words, m.index + m[0].length);
      return range.getClientRects().length;
    });
  }
  // 작은 글씨(안내 · 알림)는 두 줄 안(maxLines 를 주면 그 줄 수까지) · 「버튼 이름」은 한 줄에 — 보통 폰(390px)과 작은 폰(360px)에서
  function expectShortGuide(why, maxLines) {
    var small = $('expResult').querySelector('small'), css = win.getComputedStyle(small);
    [360, 390].forEach(function (width) {
      frame.style.width = width + 'px';
      var at = why + ' ' + width + 'px: ';
      eq(win.document.documentElement.clientWidth, width, at + '화면 폭');
      var lines = Math.round(small.getBoundingClientRect().height / parseFloat(css.lineHeight));
      ok(lines <= (maxLines || 2), at + lines + '줄 — ' + small.textContent);
      ok(nameLines(small).every(function (n) { return n === 1; }), at + '버튼 이름이 안 끊긴다 — ' + small.textContent);
      ok(small.scrollWidth <= small.clientWidth && small.getBoundingClientRect().right <= width, at + '옆으로 안 잘린다');
    });
    ok(parseFloat(css.fontSize) < parseFloat(win.getComputedStyle($('expResult')).fontSize), why + ': 작은 글씨');
  }
  var NUMBER = /추정 · 약 \d+ km\/h/;
  var source = async function (path) { return (await fetch(path)).text(); };
  var urlIn = function (code, name) { return '/js/motion/' + code.match(new RegExp(name.replace('.', '\\.') + '\\?v=\\d+'))[0]; };

  var STUB = 'const none = () => null;'
    + 'export { none as autoLaunch, none as autoSpin, none as retryAfterFps };'
    + 'export const showAutoBall = (on, mayStart) => { window.__mayStart = mayStart; };'   // 저절로 다시 찾아도 된다고 했나
    + 'export const startAutoBall = (hooks) => { window.__hooks = hooks; };'
    + 'export const dropAuto = () => { window.__dropped = true; window.__found = null; };'   // 진짜처럼 찾은 공도 버린다
    + 'export const restartAuto = () => { window.__dropped = !window.__missed; window.__found = null; };'
    + 'export const autoMissed = () => Boolean(window.__missed) && !window.__dropped;'
    + 'export const autoNoPlayer = () => false; export const autoTooShort = () => false;'
    + 'export const autoSpeed = () => window.__speed || null;'
    + 'export const autoPoints = () => window.__points || [];'
    + 'export const autoThrow = () => window.__found;';

  // 놓는 순간 1초 · 마지막 공 last(없으면 1.5초), 공은 1/30초마다 본다
  function foundBalls(last) {
    last = last || LAST_BALL;
    var ball = function (t) { var u = (t - RELEASE) / (last - RELEASE); return { t: t, x: 0.4 + 0.1 * u, y: 0.2 + 0.2 * u, sx: 0, sy: 0, rw: 0.003, auto: true, snapped: true, err: 3 }; };
    var mid = [];
    for (var k = 1; RELEASE + k / 30 < last - 1e-6; k++) mid.push(ball(RELEASE + k / 30));
    return { start: ball(RELEASE), mid: mid, end: Object.assign(ball(last), { tailCut: false }), stepS: 1 / 30, from: {} };
  }

  // 저장을 눌러 계산 방식 표시가 남는지 보고, 지워서 앞 상태로 되돌린다
  async function expectSaved(how, why) {
    await press('stuffSave');
    var e = JSON.parse(win.localStorage.getItem('sl_motion_balls'))[0];
    eq([e.kind, e.basis, e.how], ['speed', 'release', how], why + ': 저장한 표시');
    ok(!/이전 계산|미확인/.test(text('stuffRecent')), why + ': 새 기록에는 알림이 없다 — ' + text('stuffRecent'));
    $('stuffRecent').querySelector('button').click();
    $('video').dispatchEvent(new win.Event('seeked'));   // 저장 버튼은 결과를 다시 그릴 때 켜진다
    await settle();
    ok(!$('stuffRecent').children.length, why + ': 지웠다');
  }

  // 「자동으로 재기」를 눌러 found 를 찾았다(null = 못 찾았다)
  async function search(found) {
    win.__hooks.onStart();
    win.__found = found;
    win.__missed = !found;
    win.__dropped = false;
    win.__hooks.onChange();
    await settle();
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

  // stubs = { 파일 주소: 대신 쓸 코드 }
  function pageHtml(html, stubs) {
    var imports = {};
    Object.keys(stubs).forEach(function (url) { imports[location.origin + url] = 'data:text/javascript,' + encodeURIComponent(stubs[url]); });
    var map = '<base href="/"><script type="importmap">' + JSON.stringify({ imports: imports }) + '</' + 'script>';
    var phone = '<style>html { scrollbar-width: none; }</style>';   // 폰은 스크롤바가 자리를 안 차지한다
    return html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<head[^>]*>/, function (head) { return head + map + phone; });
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

  // 앞 · 뒤 투구 영상을 분석한 화면에서 구속 칸을 고른다. stubsFor(page-autoball.js 주소) → pageHtml 의 stubs
  //  → { state(화면 상태), auto(page-autoball.js) }
  async function openSpeed(stubsFor) {
    var experiments = urlIn(await source('/js/motion/app.js'), 'page-experiments.js'), code = await source(experiments), autoball = urlIn(code, 'page-autoball.js');
    await openPage(pageHtml(await source('/motion.html'), await stubsFor(autoball)));
    for (var box = $('expBox'); box; box = box.parentElement) box.hidden = false;
    win.document.querySelector('input[name=mode][value=pitch]').click();
    var load = function (url) { return win.eval('import("' + url + '")'); };
    var page = await load(urlIn(code, 'page.js')), app = await load(experiments);
    fakeVideo(page.el.video);
    page.state.result = { view: 'depth', mode: 'pitch', hand: 'R', events: { main: 60, unshifted: 60 } };
    app.startExperiments();
    [].find.call(win.document.querySelectorAll('#expKinds button'), function (b) { return b.textContent.includes('구속'); }).click();
    $('expFps').value = String(FPS);
    return { state: page.state, auto: await load(autoball) };
  }

  test('(준비) 앞 · 뒤 투구 영상을 분석한 화면에서 구속 칸을 연다', async function () {
    await openSpeed(function (autoball) { var stubs = {}; stubs[autoball] = STUB; return stubs; });
    watchZoom();
    win.__found = foundBalls();
    $('expBox').open = true;
    await settle();
    ok(!$('expZoomAsk').hidden, '확대 화면이 열린다');
  });

  // 숫자 · 저장이 없고, step(① | ②) 을 고르라고 한다. suggested = 아직 추천인 칸 번호
  function expectAsking(step, suggested, why) {
    ok(!$('expZoomAsk').hidden, why + ': 확대 화면이 보인다');
    eq(text('expResult').charAt(0), step, why + ': 지금 차례');
    expectShortGuide(why, step === '①' ? 3 : 2);   // ① 은 「손끝에 닿아 보이면…」까지 세 줄
    ok($('btnZoomSave').hidden && $('btnZoomHere').classList.contains('primary'), why + ': 주황 버튼은 고르기');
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

  test('처음은 ① 놓는 프레임, 앱이 본 놓는 순간부터 — 숫자도 저장도 없고 ② 는 아직 못 연다 · 누르는 곳은 44px', async function () {
    expectAsking('①', [true, true], '처음');
    eq(text('zoomCap').indexOf('앱이 본 놓는 순간 · 61번째 프레임'), 0, text('zoomCap'));
    ok(/공이 아직 손에 있으면 ▶, 이미 떠났으면 ◀로 넘겨 처음 떠난 장을 찾아요\. 공이 손끝에 닿아 보이면 아직 떠나지 않은 장이에요\.$/.test(text('expResult')), text('expResult'));
    ok($('btnTurnMitt').disabled, '② 는 ① 다음이다');
    ok($('zoomSeek').hidden && $('btnZoomWhole').hidden, '추천이 있으면 재생 막대 · 「영상 전체」는 없다');
    ok(win.__mayStart, '고르기 전에 분석이 바뀌면 처음부터 다시 찾는다');
    ok([].every.call($('expZoomAsk').querySelectorAll('button:not([hidden])'), function (b) { return b.getBoundingClientRect().height >= 44; }), '버튼 높이');
    ok(win.document.documentElement.scrollWidth <= 390, '가로로 넘치지 않는다');
    var names = [].map.call($('expBox').querySelectorAll('[data-step], #expPrev, #expNext'), function (x) { return x.getAttribute('aria-label'); });
    eq(names, ['5장 이전', '한 장 이전', '한 장 다음', '5장 다음', '한 프레임 이전', '한 프레임 다음'], '화면 읽기용 이름도 「앞으로 · 뒤로」를 안 쓴다');
  });

  test('1장 · 5장씩 넘긴다 — 앱이 본 놓는 순간에서 몇 장 전 · 후인지 그림 밑에 알린다', async function () {
    await go(5);
    eq(text('zoomCap').indexOf('앱이 본 놓는 순간보다 5장 후'), 0, text('zoomCap'));
    await go(-5); await go(-1);
    eq(text('zoomCap').indexOf('앱이 본 놓는 순간보다 1장 전'), 0, text('zoomCap'));
    expectAsking('①', [true, true], '넘겨 봐도');
  });

  test('① 확대 화면을 누르면 그 자리가 가운데로 오고, 「더 크게」는 2배 — 넘겨도 그대로', async function () {
    var before = crop;
    await tapZoom(0.75, 0.6);
    near(crop.cx, before.x + 0.75 * before.w, '가로 가운데'); near(crop.cy, before.y + 0.6 * before.w, '세로 가운데'); near(crop.w, before.w, '배율은 그대로');
    var moved = crop;
    await press('btnZoomBig');
    near(crop.w, before.w / 2, '2배'); near(crop.cx, moved.cx, '가운데 그대로');
    eq(text('btnZoomBig'), '원래 크기로', '버튼 글');
    await go(5); await go(-5);
    near(crop.cx, moved.cx, '넘긴 뒤 가로'); near(crop.cy, moved.cy, '넘긴 뒤 세로'); near(crop.w, before.w / 2, '넘긴 뒤 배율');
    await press('btnZoomBig');
    near(crop.w, before.w, '원래 크기'); near(crop.cx, before.cx, '앱이 잡은 가운데로'); near(crop.cy, before.cy, '앱이 잡은 가운데로');
    eq(text('btnZoomBig'), '더 크게', '버튼 글도 처음으로');
    expectAsking('①', [true, true], '눌러 봐도 고른 것은 아니다');
  });

  test('① 을 고르면 놓는 칸이 손으로 찍은 칸이 되고 ② 로 넘어간다 — 아직 숫자는 없다', async function () {
    await go(1);
    await pickShown(0);
    eq($('btnZoomHere').getAttribute('aria-disabled'), 'true', '바로 뒤에는 흐리다');
    ok(Number(win.getComputedStyle($('btnZoomHere')).opacity) < 0.6, '흐리게 보인다');
    await press('btnZoomHere');
    expectAsking('②', [false, true], '① 만 고름(0.5초 안에 한 번 더 눌러도 ② 는 안 골라진다)');
    await T.sleep(600);
    eq([$('btnZoomHere').getAttribute('aria-disabled'), win.getComputedStyle($('btnZoomHere')).opacity], ['false', '1'], '0.5초 뒤에는 또렷하다');
    eq(text('zoomCap').indexOf('앱이 추천한 프레임'), 0, '미트 추천 프레임부터: ' + text('zoomCap'));
    eq($('btnZoomHere').textContent, '이 프레임에서 닿았어요', '버튼 글');
    ok(/와요\. 안 보이면 「닿는 순간이 안 보여요」를 눌러요/.test(text('expResult')), '안 보이는 영상 안내: ' + text('expResult'));
    eq(['옆에서 찍을 때', '투수 뒤에서 찍을 때'].map(function (w) { return text('expNotes').split(w).length - 1; }), [1, 1], '찍는 자리 안내는 한 줄씩');
  });

  test('② 도 누른 자리 · 배율을 따로 기억한다 — 누르기 전에는 공을 따라간다', async function () {
    var first = crop;
    eq(text('btnZoomBig'), '더 크게', '① 의 배율이 넘어오지 않는다');
    await go(1);
    ok(crop.cy > first.cy, '공을 따라간다');
    await tapZoom(0.3, 0.7);
    await press('btnZoomBig');
    var mine = crop;
    near(crop.w, first.w / 2, '2배');
    await go(-1);
    near(crop.cx, mine.cx, '넘긴 뒤 가로'); near(crop.cy, mine.cy, '넘긴 뒤 세로');
    await turn('a'); await turn('b');
    near(crop.cx, mine.cx, '① 에 다녀온 뒤'); near(crop.w, first.w / 2, '① 에 다녀온 뒤 배율');
  });

  test('영상을 틀었다 멈춘 뒤에도 고르기 버튼이 또렷하다', async function () {
    await T.sleep(600);
    $('video').dispatchEvent(new win.Event('pause'));
    await settle();
    eq($('btnZoomHere').getAttribute('aria-disabled'), 'false', '누를 수 있다');
  });

  test('② 까지 고르면 숫자와 저장이 열린다 · ① 로 돌아가면 고른 프레임을 다시 보여 준다', async function () {
    await go(1);
    await pickShown(1);
    ok(NUMBER.test(text('expResult')), text('expResult'));
    ok(!$('stuffSave').disabled, '저장할 수 있다');
    await expectSaved('hand', '사람이 고른 두 프레임');
    ok(!$('btnZoomSave').hidden && $('btnZoomSave').classList.contains('primary') && !$('btnZoomHere').classList.contains('primary'), '주황 버튼은 저장, 고르기는 보조 모양');
    ok($('btnZoomSave').getBoundingClientRect().height >= 44, '저장하기 버튼 높이');
    var tops = ['btnZoomSave', 'btnZoomHere', 'btnZoomNo'].map(function (id) { return $(id).getBoundingClientRect().top; });
    ok(tops[0] < tops[1] && tops[1] < tops[2], '저장하기가 맨 위: ' + tops);
    await press('btnZoomSave');
    ok(win.document.activeElement !== $('stuffSave'), '② 를 두 번 톡톡 눌러도 저장 칸으로 튀지 않는다');
    await T.sleep(600);
    await press('btnZoomSave');
    var save = $('stuffSave').getBoundingClientRect();
    ok(save.top >= 0 && save.bottom <= win.innerHeight && win.document.activeElement === $('stuffSave'), '저장 칸으로 간다: ' + save.top);
    await turn('a');
    ok(/✓ 고름$/.test(text('zoomCap')), text('zoomCap'));
    ok(NUMBER.test(text('expResult')), '보기만 하면 숫자는 그대로');
  });

  // 결과 밑 알림의 글(없으면 빈 글자)
  var farNote = function () { var n = $('expResult').querySelector('small.warn'); return n ? n.textContent : ''; };
  // 앱이 본 놓는 순간에서 gap 장 떨어진 프레임을 ① 로 고른다
  async function pickRelease(gap) {
    $('video').currentTime = (61 + gap + 0.5) / FPS;
    await settle();
    await pick();
  }

  test('① 을 앱이 본 놓는 순간과 많이 다르게 고르면 결과 밑에 알린다 — 숫자와 저장은 그대로', async function () {
    for (var gap of [-4, 0, 2]) {
      await pickRelease(gap);
      eq([NUMBER.test(text('expResult')), farNote()], [true, ''], gap + '장: 알리지 않는다');
    }
    for (var far of [[-5, '5장 일찍'], [3, '3장 늦게']]) {
      await pickRelease(far[0]);
      eq(farNote(), '앱이 본 놓는 순간보다 ' + far[1] + ' 골랐어요. 공이 손을 떠난 첫 프레임이 맞는지 한 번 더 봐 주세요.', far[0] + '장');
      expectShortGuide('알림 ' + far[1]);
      ok(NUMBER.test(text('expResult')) && !$('stuffSave').disabled && !$('btnZoomSave').hidden, '막지 않는다: ' + text('expResult'));
    }
    await handMark(0);
    ok(/3장 늦게 골랐어요/.test(farNote()), '손 칸에서 찍은 ① 도 알린다: ' + farNote());
    await pickRelease(1);
    eq(farNote(), '', '다시 고르면 사라진다');
  });

  test('느리게 재생되는 파일은 실제 시간으로 센다 — 4배면 알림은 9장 늦게부터', async function () {
    var slow = win.document.querySelector('[name=slow]'), before = slow.value;
    var flight = win.document.querySelector('#expInputs [data-key=flight]'), meters = flight.value;
    var setSlowTo = async function (value, distance) {   // 거리도 줄인다 — 4배 빨라진 구속이 158km/h 에 막히지 않게
      flight.value = distance;
      slow.value = value;
      slow.dispatchEvent(new win.Event('change', { bubbles: true }));
      await settle();
    };
    await setSlowTo('4', '3');
    eq(slow.value, '4', '4배 칸이 있다');
    await pickRelease(8);
    eq(farNote(), '', '8장 후는 1/30초');
    await pickRelease(9);
    ok(/9장 늦게 골랐어요/.test(farNote()), '9장 후: ' + text('expResult'));
    await cantSee(); await press('btnZoomBack');
    eq(text('zoomCap').indexOf('앱이 본 놓는 순간 · 61번째 프레임'), 0, '4배여도 추천에서 열린다: ' + text('zoomCap'));
    await setSlowTo(before, meters);
    await pickRelease(1);
    await turn('a');
  });

  test('숫자가 나온 뒤 「닿는 순간이 안 보여요」를 누르면 숫자와 저장이 닫히고, 돌아가면 다시 열린다', async function () {
    var number = text('expResult');
    await turn('b');
    ok(NUMBER.test(number) && !$('stuffSave').disabled, '누르기 전에는 저장할 수 있다');
    await cantSee();
    eq([NUMBER.test(text('expResult')), $('stuffSave').disabled], [false, true], '숫자 · 저장이 닫힌다');
    await press('btnBlindBack');
    eq([text('expResult'), $('stuffSave').disabled], [number, false], '돌아가면 그대로');
    await turn('a');
  });

  // 결과 줄의 [구속, 범위 아래, 범위 위] · 두 프레임 사이가 n 장일 때 나와야 할 같은 세 숫자
  var speeds = function () { return text('expResult').match(/약 (\d+) km\/h \(범위 (\d+)~(\d+)\)/).slice(1).map(Number); };
  //  · 보이는 값 = 놓는 순간 속도: 날아간 평균 ÷ 0.95, 범위는 6% 더 넓게(experiments.js releaseSpeed — AI 가 찾은 공과 같은 계산)
  var speedsAt = function (meters, n, fps) {
    return [[n, 1], [n + 1, 0.94], [n - 1, 1.06]].map(function (x) { return Math.round(Math.round(meters * 3.6 * fps / x[0]) * x[1] / 0.95); });
  };
  var gapFrames = function () { return Number(text('expResult').match(/(\d+)프레임 사이/)[1]); };
  var setFlight = async function (meters) {
    var box = win.document.querySelector('#expInputs [data-key=flight]');
    box.value = meters;
    box.dispatchEvent(new win.Event('input', { bubbles: true }));
    await settle();
  };
  var pickBat = async function () { await T.sleep(600); await press('btnZoomBat'); };

  test('타자가 친 공: 배트에 맞은 프레임으로 고르면 거리에서 0.43m 를 빼고 결과 줄에 알린다 · 미트는 그대로', async function () {
    ok($('btnZoomBat').hidden, '① 에는 배트 버튼이 없다');
    await turn('b');
    ok($('btnZoomBat').getBoundingClientRect().height >= 44, '버튼 높이');
    var mitt = text('expResult'), n = gapFrames();
    eq([speeds(), /배트/.test(mitt)], [speedsAt(16.94, n, FPS), false], '미트까지는 16.94m');
    await pickBat();
    await press('btnZoomHere');   // 저장하기가 나타나 밀려 온 미트 버튼을 두 번 톡톡의 둘째가 눌러도
    eq([speeds(), gapFrames()], [speedsAt(16.51, n, FPS), n], '배트까지는 16.51m');
    ok(/ · 배트에 맞은 순간까지 · /.test(text('expResult')) && / · 배트에 맞음$/.test(marks()[1]), text('expResult') + ' / ' + marks()[1]);
    ok(!$('stuffSave').disabled && !$('btnZoomSave').hidden, '저장할 수 있다');
    await setFlight('12.52');
    eq(speeds(), speedsAt(12.09, n, FPS), '고쳐 적은 거리에서도 0.43m 를 뺀다');
    await pick();
    eq([speeds(), marks()[1].includes('배트')], [speedsAt(12.52, n, FPS), false], '미트로 다시 고르면 적은 거리 그대로');
    await setFlight('16.94');
    eq(text('expResult'), mitt, '처음과 같은 미트 숫자');
  });

  test('손 칸에서도 배트에 맞은 프레임으로 찍는다 · 「지금 프레임」은 미트 그대로', async function () {
    var mitt = text('expResult'), n = gapFrames(), rows = win.document.querySelectorAll('#expSteps li');
    eq([rows[0].querySelectorAll('button').length, rows[1].querySelectorAll('button').length], [1, 2], '배트 버튼은 닿은 순간 줄에만');
    var hit = rows[1].querySelectorAll('button')[1];
    ok(hit.getBoundingClientRect().height >= 44, '버튼 높이');
    await tap(hit, '손 칸 배트');
    eq(speeds(), speedsAt(16.51, n, FPS), text('expResult'));
    ok(/배트에 맞은 순간까지/.test(text('expResult')) && !$('stuffSave').disabled, '알리고 저장된다: ' + text('expResult'));
    ok(win.document.documentElement.scrollWidth <= 390, '가로로 넘치지 않는다');
    await handMark(1);
    eq(text('expResult'), mitt, '미트 숫자는 그대로');
    await turn('a');
  });

  test('한 장 틀린 몫을 빼도 158km/h(평균 150)를 넘으면 숫자와 저장을 막는다 — 놓는 프레임을 늦게 골라도', async function () {
    await go(5); await go(5);
    await pick();
    await press('btnZoomNo');
    ok(!$('expZoomAsk').hidden, '저장하기가 사라져 올라온 「안 보여요」는 두 번 톡톡에 안 눌린다');
    ok(/끝 프레임이나 놓는 순간을 다시 확인해 주세요/.test(text('expResult')), text('expResult'));
    ok(!NUMBER.test(text('expResult')) && $('stuffSave').disabled, '숫자 · 저장이 없다');
    ok(!$('expZoomAsk').hidden, '확대 화면에서 바로 다시 고를 수 있다');
    ok($('btnZoomSave').hidden && $('btnZoomHere').classList.contains('primary'), '저장하기 버튼도 없다');
    expectShortGuide('158 막기');
  });

  test('한 칸이라도 확대 화면에서 골랐으면 막고, 두 칸 다 손 칸에서 찍으면 막지 않는다', async function () {
    await turn('b');
    await handMark(1);
    ok(/158km\/h/.test(text('expResult')), '놓는 칸은 확대 화면에서 골랐다: ' + text('expResult'));
    await turn('a');
    await handMark(0);
    ok(/추정 · 약 1[5-9]\d km\/h/.test(text('expResult')), '둘 다 손 칸: ' + text('expResult'));
  });

  test('「닿는 순간이 안 보여요」 → 잴 수 없다고 먼저 알리고 숫자 · 저장을 닫는다 · 돌아가면 고른 것 그대로', async function () {
    await turn('b');
    var before = marks(), number = text('expResult');
    eq(text('btnZoomNo'), '닿는 순간이 안 보여요', '버튼 글');
    await cantSee();
    eq(text('expResult'), '닿는 순간이 가려진 영상은 구속을 잴 수 없어요. 포수 미트가 끝까지 보이게 찍은 영상으로 다시 해 보세요.', '안내');
    expectShortGuide('안내');
    eq([$('zoomBlind').hidden, $('expZoomAsk').hidden, $('stuffSave').disabled], [false, true, true], '안내만 보인다');
    ok(['btnBlindBack', 'btnBlindHand'].every(function (id) { return $(id).getBoundingClientRect().height >= 44; }), '버튼 높이');
    await press('btnBlindBack');
    eq([$('zoomBlind').hidden, $('expZoomAsk').hidden, text('expResult')], [true, false, number], '돌아온 뒤');
    await press('btnZoomHere');
    eq([marks(), text('expResult')], [before, number], '돌아온 바로 뒤에 눌러도 바뀌지 않는다');
  });

  test('안내에서 손 칸으로 바로 찍어도 된다', async function () {
    await cantSee();
    await handMark(1);
    eq([$('zoomBlind').hidden, $('btnZoomBack').hidden], [true, false], '안내가 닫힌다');
    ok(NUMBER.test(text('expResult')), text('expResult'));
    await press('btnZoomBack');
  });

  test('안내를 둔 채 놓는 칸을 손으로 찍어도 안 보인다던 미트 프레임으로 숫자를 내지 않는다', async function () {
    await cantSee();
    await handMark(0);
    eq([marks()[1], $('stuffSave').disabled, NUMBER.test(text('expResult'))], ['', true, false], '미트 칸은 비어 있다: ' + text('expResult'));
    await press('btnZoomBack');
  });

  test('「그래도 직접 찍기」 → 손 칸 → 다시 확대 화면: 미트만 추천부터 다시, 놓는 칸은 그대로', async function () {
    await turn('b');
    ok($('btnZoomBack').hidden, '확대 화면이 있을 때는 돌아가는 버튼이 없다');
    var release = marks()[0];
    await cantSee();
    await press('btnBlindHand');
    eq([$('expZoomAsk').hidden, $('zoomBlind').hidden, $('expHand').open, $('btnZoomBack').hidden], [true, true, true, false], '손 칸');
    expectShortGuide('② 손 칸');
    eq(marks(), [release, ''], '미트 칸만 비운다');
    eq(win.__mayStart, false, '고른 놓는 칸이 있으면 저절로 다시 찾지 않는다');
    ok($('btnZoomBack').getBoundingClientRect().height >= 44, '돌아가는 버튼 높이');
    await press('btnZoomBack');
    expectAsking('②', [false, true], '돌아온 뒤');
    eq([marks()[0], $('btnZoomBack').hidden], [release, true], '놓는 칸은 그대로');
  });

  test('「손이 안 보여요」 → 손 칸 → 다시 확대 화면 ① · 손 칸에서 놓는 순간을 찍으면 ② 로 이어진다', async function () {
    await turn('a');
    await cantSee();
    eq([$('expZoomAsk').hidden, marks()[0], $('stuffSave').disabled], [true, '', true], '손 칸');
    ok(/손을 떠나는 프레임으로 옮겨/.test(text('expResult')), text('expResult'));
    expectShortGuide('① 손 칸');
    await press('btnZoomBack');
    expectAsking('①', [true, true], '돌아온 뒤');
    await cantSee();
    await handMark(0);
    expectAsking('②', [false, true], '손 칸에서 놓는 순간을 찍은 뒤');
  });

  test('미트를 골랐어도 놓는 칸이 다시 추천이 되면 숫자와 저장이 닫힌다', async function () {
    await pick();
    ok(NUMBER.test(text('expResult')), '둘 다 고름: ' + text('expResult'));
    await turn('a');
    await cantSee();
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
    eq(text('btnZoomBig'), '더 크게', '보기도 처음으로');
  });

  test('30fps: 12장은 숫자 · 저장이 열리고 한 번 더 확인하라고 알린다 · 11장은 아래쪽도 넘어 막힌다 · 13장은 알림이 없다', async function () {
    var at = async function (frameNo, choose) { $('video').currentTime = (frameNo + 0.5) / 30; await settle(); await choose(); };
    await at(30, pick);
    await at(42, pick);
    eq([gapFrames(), speeds()], [12, [160, 140, 185]], '12장: 평균 152(141~166)');
    ok(/^158km\/h를 넘게 나왔어요\. .*한 번 더 확인해 주세요\.$/.test(farNote()), farNote());
    expectShortGuide('158 알림');
    ok(!$('stuffSave').disabled && !$('btnZoomSave').hidden, '저장할 수 있다');
    await at(41, pick);
    ok(!NUMBER.test(text('expResult')) && /다시 확인해 주세요/.test(text('expResult')) && $('stuffSave').disabled, '11장: 평균이 152~183 이라 막는다: ' + text('expResult'));
    await at(43, pick);
    eq([speeds(), farNote()], [[148, 130, 170], ''], '13장: 평균 141(131~152)');
    await at(41, pickBat);
    eq([speeds(), $('stuffSave').disabled], [[171, 147, 199], true], '배트까지 11장은 안 숨기지만, 170 을 넘어 저장은 못 한다(SANE.pitchKmh — AI 와 같은 잣대)');
  });

  test('초당 50장 미만 영상은 숫자 밑에 한 장 차이가 몇 % 인지 알린다 — 숫자 · 저장은 그대로, 50장부터 · 슬로 배수로 채운 영상은 없다 · AI 구속은 촬영 속도만', async function () {
    var note = function () { return [].map.call(win.document.querySelectorAll('#expResult small'), function (s) { return s.textContent.replace(/\u00a0/g, ' '); }).filter(function (s) { return /초당/.test(s); }).join('|'); };
    var says = function (n, percent) { return '이 영상은 초당 ' + n + '장이라 한 장 차이가 약 ' + percent + '%예요. 슬로모션이 아닌 일반 촬영 60fps로 찍으면 더 정확해요. 슬로모션 영상이면 위 「촬영 속도」를 먼저 골라 주세요.'; };
    var slow = win.document.querySelector('[name=slow]'), flight = win.document.querySelector('#expInputs [data-key=flight]'), meters = flight.value;
    var setTo = async function (box, value) { box.value = String(value); box.dispatchEvent(new win.Event('change', { bubbles: true })); await settle(); };
    // 1초(① )부터 frames 장 뒤(② )까지 고른다
    var measure = async function (fps, frames) {
      if ($('expFps').value !== String(fps)) await setTo($('expFps'), fps);
      for (var one of [['a', fps], ['b', fps + frames]]) {
        await turn(one[0]);
        $('video').currentTime = (one[1] + 0.5) / fps;
        await settle(); await pick();
      }
      ok(NUMBER.test(text('expResult')), fps + 'fps 숫자: ' + text('expResult'));
      return note();
    };
    eq(await measure(30, 14), says(30, 7), '30fps 14장');
    eq([speeds(), $('stuffSave').disabled], [speedsAt(16.94, 14, 30), false], '숫자는 그대로 · 저장할 수 있다');
    expectShortGuide('초당 장 수 안내', 4);
    eq(await measure(30, 20), says(30, 5), '느린 공은 한 장의 몫이 작다');
    eq(await measure(24, 12), says(24, 8), '24fps');
    eq([await measure(50, 24), await measure(60, 28)], ['', ''], '50장부터는 없다');
    flight.value = '8';   // 2배 빨라진 구속이 막히지 않게
    await setTo(slow, 2);
    eq([await measure(30, 14), await measure(24, 12)], ['', says(48, 8)], '2배 느린 영상은 실제 60 · 48장');
    flight.value = meters;
    await setTo(slow, 1);
    await setTo($('expFps'), 30);
    await search(Object.assign(foundBalls(), { byAi: true }));
    ok(/AI가 찾은 공/.test(text('expResult')), '30fps AI 숫자: ' + text('expResult'));
    var smalls = function () { return [].map.call(win.document.querySelectorAll('#expResult small'), function (s) { return s.textContent.replace(/\u00a0/g, ' '); }); };
    eq(smalls(), ['슬로모션 영상이면 위 「촬영 속도」를 먼저 골라 주세요.'], 'AI 가 찾은 공은 사람이 장을 고르지 않아 촬영 속도만 알린다');
    ok(!$('stuffSave').disabled, 'AI 구속도 그대로 저장할 수 있다');
    expectShortGuide('AI 촬영 속도 안내');
    await setTo($('expFps'), 60);
    await search(Object.assign(foundBalls(), { byAi: true }));
    ok(/AI가 찾은 공/.test(text('expResult')), '60fps AI 숫자: ' + text('expResult'));
    eq(smalls(), [], '60fps AI 구속에는 없다');
    await setTo($('expFps'), 30);
  });

  test('공이 일찍 끊긴 영상은 ② 에서 ▶로 넘겨 보라고 알린다', async function () {
    await press('expClear');
    ok($('expZoomAsk').hidden, '「처음부터 다시」 뒤에는 다시 잴 때까지 확대 화면이 없다');
    await search(foundBalls(1.35));
    eq(text('zoomCap').indexOf('앱이 본 놓는 순간 · '), 0, text('zoomCap'));
    await pick();
    ok(/끝까지 못 따라간/.test(text('expResult')), text('expResult'));
    ok(/▶로 넘기며 미트에 닿은 첫 프레임을 찾아요\. 안 보이면 「닿는 순간이 안 보여요」를 눌러요/.test(text('expResult')), '무엇을 찾는지 · 안 보이는 영상 안내');
    expectAsking('②', [false, true], '일찍 끊긴 영상');
  });

  // 끝에서 두 번째 공 앞의 n 장을 못 봤다
  function lostBefore(n) {
    var got = foundBalls();
    got.mid.splice(got.mid.length - 1 - n, n);
    return got;
  }

  test('끝 무렵에 공을 놓친 영상은 ② 에서 추천이 불확실하다고 알린다 — 확대 화면은 바로 열려 있고 추천 프레임은 그대로다', async function () {
    var turnB = async function (found) {
      await press('expClear');
      await search(found);
      ok(!$('expZoomAsk').hidden, '찾자마자 확대 화면이 열려 있다');
      ok(!/불확실/.test(text('expResult')), '① 안내는 그대로: ' + text('expResult'));
      await pick();
      ok(!$('expZoomAsk').hidden, '② 확대 화면으로 바로 이어진다');
      return [text('expResult'), text('zoomCap')];
    };
    var sure = await turnB(foundBalls()), one = await turnB(lostBefore(1));
    ok(/^② 공이 미트에 닿은 첫 프레임을 골라 주세요\./.test(sure[0]), '알림이 없을 때 안내: ' + sure[0]);
    eq(one, sure, '한 장 놓친 것은 전과 같다');
    var unsure = await turnB(lostBefore(2));
    ok(/^② 추천이 불확실해요\.\s*미트에 닿은 첫 프레임을 직접 확인해 주세요\.$/.test(unsure[0]), unsure[0]);
    eq(unsure[1], sure[1], '추천 프레임');
    expectAsking('②', [false, true], '불확실한 영상');
    // 추천 그대로 고르면 숫자 바로 밑에서 다시 확인하라고 한다 — 다른 프레임으로 옮겨 고르거나 배트로 고르면 없다
    var again = function () { return [].map.call(win.document.querySelectorAll('#expResult small'), function (s) { return s.textContent.replace(/\u00a0/g, ' '); }).filter(function (s) { return /불확실/.test(s); }); };
    var kept = ['추천이 불확실했어요. 미트에 닿은 장면이 맞는지 다시 확인해 주세요.'];
    await pick();
    ok(NUMBER.test(text('expResult')) && !/추천이 불확실해요/.test(text('expResult')), '고르면 숫자가 나온다: ' + text('expResult'));
    eq([again(), text('expResult').indexOf(kept[0]) > 0, $('stuffSave').disabled], [kept, true, false], '추천 그대로 · 저장은 그대로 할 수 있다');
    eq(win.document.querySelector('#expResult small').textContent.replace(/\u00a0/g, ' '), kept[0], '숫자 바로 밑 첫 글');
    expectShortGuide('불확실한 추천을 그대로 고름');
    var number = speeds();
    await go(1);
    eq(again(), kept, '넘겨 보기만 하면 그대로 있다');
    await pick();
    ok(speeds()[0] < number[0], '한 장 뒤로 옮겨 골랐다: ' + speeds());
    eq(again(), [], '다른 프레임을 골랐다');
    await go(-1);
    await pick();
    eq([again(), speeds()], [kept, number], '추천으로 되돌려 골랐다');
    await pickBat();
    eq(again(), [], '배트에 맞은 순간');
    await turnB(foundBalls());
    await pick();
    eq(again(), [], '알림이 없던 추천은 그대로 골라도 없다');
    ok(!/불확실/.test((await turnB(Object.assign(lostBefore(2), { byAi: true })))[0]), 'AI 가 찾은 공은 따지지 않는다');
  });

  // ── 공을 못 찾은 영상: 손 칸에서 확대 화면을 연다 ──
  var frameNo = function () { return Number(text('zoomCap').match(/(\d+)번째 프레임/)[1]); };
  var nearTap = function (got, want, why) { ok(Math.abs(got - want) <= 6, why + ': ' + got + ' ≈ ' + want); };   // 영상 전체를 볼 때 화면 1px = 영상 6px
  var drag = async function (n) { $('zoomSeek').value = String(n); $('zoomSeek').dispatchEvent(new win.Event('input', { bubbles: true })); await settle(); };

  test('AI 가 끝까지 본 공: 고르지 않아도 구속 · 노란 길이 바로 나온다 — 두 프레임을 고르면 고른 값이 이긴다', async function () {
    var path = function () { return win.document.querySelectorAll('#expMarks line.ball').length; };
    await search(foundBalls());
    eq(path(), 0, '움직임으로 찾은 공은 예전 그대로');
    win.__points = foundBalls().mid;   // 진짜처럼 찾은 공 자리도 다 알려 준다
    await search(Object.assign(foundBalls(), { byAi: true }));
    ok(/^추정 · 구속 약 \d+ km\/h \(범위 \d+~\d+\) · AI가 찾은 공 16개/.test(text('expResult')), text('expResult'));
    eq(path(), 15, '공 16개를 잇는 길');
    eq(win.document.querySelectorAll('#expMarks ellipse.ball').length, 2, '동그라미는 양 끝만 — 공마다 치면 덩어리가 된다');
    win.__points = null;
    ok(!$('stuffSave').disabled, '바로 저장할 수 있다');
    await expectSaved('ai', 'AI 가 찾은 공');
    ok(!$('expZoomAsk').hidden, '고칠 수 있게 확대 화면도 있다');
    var ai = Number(text('expResult').match(/약 (\d+)/)[1]);
    await pick(); await pick();
    ok(NUMBER.test(text('expResult')) && !/AI가 찾은/.test(text('expResult')), '고르면 고른 값: ' + text('expResult'));
    eq(speeds(), speedsAt(16.94, gapFrames(), Number($('expFps').value)), 'AI 와 같은 놓는 순간 속도');
    ok(Math.abs(speeds()[0] - ai) <= 8, '같은 공이면 AI 값과 한 프레임 안에서 같다: ' + ai + ' / ' + speeds()[0]);
  });

  test('AI 가 본 공이 너무 빠르게 끊기면 숫자 대신 고르라고 한다', async function () {
    await search(Object.assign(foundBalls(1.3), { byAi: true }));
    ok(!/km\/h/.test(text('expResult')) && $('stuffSave').disabled, text('expResult'));
  });

  test('자동으로 못 찾은 바로 뒤: 안내 글 바로 아래 「확대 화면으로 고르기」가 주황, 「자동으로 재기」는 보조', async function () {
    ok($('btnZoomOpen').hidden && $('btnAutoBall').classList.contains('primary'), '못 찾기 전에는 그대로다');
    await search(null);
    var b = $('btnZoomOpen');
    eq([b.hidden, b.classList.contains('primary'), $('btnAutoBall').classList.contains('primary'), b.previousElementSibling.id], [false, true, false, 'autoMsg'], '버튼');
    ok($('btnZoomBack').hidden, '손 칸에는 같은 버튼을 또 두지 않는다');
    $('autoBall').hidden = false;
    ok(b.getBoundingClientRect().height >= 44, '버튼 높이');
    await press('expClear');
    ok(!b.hidden && !$('btnAutoBall').classList.contains('primary'), '「처음부터 다시」를 눌러도 그대로다');
    await kind('회전수');
    eq([b.hidden, $('btnZoomBack').hidden, $('btnAutoBall').classList.contains('primary')], [true, true, true], '회전수 칸에는 없다');
    await kind('구속');
    await openHand();
    await handMark(0);
    eq([b.hidden, $('btnZoomBack').hidden, $('btnAutoBall').classList.contains('primary')], [true, false, false], '손으로 찍기 시작하면 찍은 것을 지우는 주황 버튼은 접는다');
    await press('expClear');
    eq([b.hidden, $('btnZoomBack').hidden, marks()], [false, true, ['', '']], '「처음부터 다시」를 누르면 찍은 것을 지우고 못 찾은 바로 뒤로');
    await press('btnZoomOpen');
    expectAsking('①', [false, false], '자동을 다시 돌리지 않고 바로 연 뒤');
    ok(b.hidden && !$('btnAutoBall').classList.contains('primary'), '고르는 동안 주황 버튼은 고르기 하나다');
  });

  test('공을 못 찾으면 손 칸에 「확대 화면으로 고르기」 — 지금 영상 위치에서 ① 이 영상 전체로 열린다', async function () {
    $('expFps').value = String(FPS);
    await press('expClear');
    eq([$('expZoomAsk').hidden, $('btnZoomOpen').hidden], [true, false], '고르던 중에 「처음부터 다시」를 눌러도 못 찾은 바로 뒤로');
    await openHand();
    $('video').currentTime = 0.8;
    await settle();
    await handMark(1);
    eq([$('expZoomAsk').hidden, $('btnZoomBack').hidden, text('btnZoomBack')], [true, false, '확대 화면으로 고르기'], '손 칸의 버튼');
    ok($('btnZoomBack').getBoundingClientRect().height >= 44, '버튼 높이');
    await press('btnZoomBack');
    expectAsking('①', [false, false], '연 뒤');
    eq([win.__dropped, win.__mayStart], [true, false], '찾던 것은 그만두고, 저절로 다시 찾아 지우지 않는다');
    eq([marks(), frameNo(), crop], [['', ''], 48, 'whole'], '손 칸에서 찍은 것은 버리고 지금 프레임 · 영상 전체');
    ok(!/추천|앱이 본/.test(text('zoomCap') + text('expResult')), '추천이라는 말이 없다: ' + text('zoomCap'));
    ok(/투수 손을 누르면 그곳이 가운데로 와요\. .*공이 손끝에 닿아 보이면 아직 떠나지 않은 장이에요\.$/.test(text('expResult')), '직접 찾을 때 안내: ' + text('expResult'));
    ok($('btnZoomBack').hidden && $('btnTurnMitt').disabled && $('btnZoomBig').disabled, '② · 「더 크게」는 아직 못 누른다');
    ok(!$('zoomSeek').hidden && $('zoomSeek').getBoundingClientRect().height >= 44, '재생 막대');
    ok(win.document.documentElement.scrollWidth <= 390, '가로로 넘치지 않는다');
  });

  test('막대 · 5장 버튼으로 찾아가고, 누른 손이 가운데로 온다 · 「영상 전체」로 한 번에 돌아간다', async function () {
    await drag(54);
    eq([frameNo(), $('zoomSeek').max], [54, String(FPS * DURATION - 1)], '막대로 옮긴 프레임');
    await go(5);
    eq([frameNo(), $('zoomSeek').value], [59, '59'], '5장 버튼 · 막대도 따라온다');
    await tapZoom(0.25, 0.5);
    nearTap(crop.cx, 480, '가로 가운데'); nearTap(crop.cy, 540, '세로 가운데'); near(crop.w, 216, '짧은 변의 1/5');
    frame.style.width = '360px';
    await settle();
    ok($('zoomCap').getBoundingClientRect().height <= 44 && win.document.documentElement.scrollWidth <= 360, '작은 폰에서도 글이 버튼을 밀지 않는다: ' + $('zoomCap').getBoundingClientRect().height);
    frame.style.width = '390px';
    await settle();
    await press('btnZoomBig');
    near(crop.w, 108, '2배'); nearTap(crop.cx, 480, '가운데 그대로');
    await press('btnZoomBig');
    near(crop.w, 216, '원래 크기로 = 누른 자리 그대로 1배'); nearTap(crop.cx, 480, '가운데 그대로');
    ok(!$('btnZoomWhole').hidden && $('btnZoomWhole').getBoundingClientRect().height >= 44, '「영상 전체」 버튼');
    await press('btnZoomBig'); await press('btnZoomWhole');
    eq([crop, $('btnZoomBig').disabled, $('btnZoomWhole').hidden, text('btnZoomBig')], ['whole', true, true, '더 크게'], '2배에서도 한 번에 영상 전체로');
    await tapZoom(0.25, 0.5);
    await go(1);
    nearTap(crop.cx, 480, '넘겨도 그대로');
  });

  test('① 을 고르면 ② 도 영상 전체부터 · 0.5초 안에 또 눌러도 안 골라진다 · 둘 다 골라야 숫자와 저장', async function () {
    await pickShown(0);
    await press('btnZoomHere');
    expectAsking('②', [false, false], '① 만 고름');
    eq(win.__mayStart, false, '한 칸만 골랐을 때도 저절로 다시 찾지 않는다');
    eq([marks()[1], crop, frameNo()], ['', 'whole', 60], '② 는 비어 있고 같은 프레임 · 영상 전체에서 시작');
    await drag(88);
    await tapZoom(0.6, 0.5);
    await go(1);
    await pickShown(1);
    ok(NUMBER.test(text('expResult')) && !$('stuffSave').disabled && !$('btnZoomSave').hidden, '숫자 · 저장: ' + text('expResult'));
    ok(!$('btnZoomWhole').hidden, '고른 뒤에도 영상 전체로 갈 수 있다');
    eq(farNote(), '', '앱이 본 놓는 순간이 없으니 알림도 없다');
  });

  test('손으로 연 화면에서도 「닿는 순간이 안 보여요」 안내 · 158km/h 막기가 같다', async function () {
    var number = text('expResult');
    await cantSee();
    eq([$('zoomBlind').hidden, NUMBER.test(text('expResult')), $('stuffSave').disabled], [false, false, true], '안내');
    await press('btnBlindBack');
    eq(text('expResult'), number, '돌아오면 그대로');
    await drag(80);
    await pick();
    ok(/158km\/h/.test(text('expResult')) && $('stuffSave').disabled, '너무 빠르다: ' + text('expResult'));
  });

  test('손으로 연 화면에서 손 칸으로 갔다 와도 그 차례만 비운다 · 손 칸에서 놓는 순간을 찍으면 ② 로 이어진다', async function () {
    var release = marks()[0];
    await cantSee();
    await press('btnBlindHand');
    eq([marks(), text('btnZoomBack')], [[release, ''], '확대 화면에서 다시 고르기'], '미트 칸만 비운다');
    await handMark(0);
    ok($('expZoomAsk').hidden, '미트를 손 칸에서 찍는 중이면 확대 화면이 끼어들지 않는다');
    await press('btnZoomBack');
    expectAsking('②', [false, false], '돌아온 뒤');
    await turn('a');
    await cantSee();
    await handMark(0);
    expectAsking('②', [false, false], '① 을 손 칸에서 찍은 뒤');
    await press('expClear');
    eq([$('expZoomAsk').hidden, $('btnZoomOpen').hidden, marks()], [true, false, ['', '']], '처음부터 다시');
    win.__missed = false;
    win.__speed = { auto: true, kmh: 120, low: 115, high: 125, deg: 0, balls: 6, cm: 180, sane: true };
    $('video').dispatchEvent(new win.Event('seeked'));
    ok($('btnZoomBack').hidden, '옆 영상에서 자동으로 잰 구속이 있으면 버튼이 없다');
    await expectSaved('auto', '저절로 잰 구속');
    frame.remove();
  });

  // ── 「못 찾았나」 판정(autoMissed): 진짜 page-autoball.js ──
  //  · 가짜는 그 밑의 파일에서 프레임 읽기 · 선수 키와 투수 장면 · 공 찾기 · fps 를 물을지뿐이고(PARTS), 나머지 함수는 진짜를 그대로 내보낸다
  //  · __scene(투수 장면) · __ball(찾은 공) · __read(프레임 읽기 — true 다 읽음 | false 못 읽음) · __askFps(fps 를 물어야 하나)
  var PARTS = {
    'autoball.js': 'export const staturePx = () => 500; export const ballWatch = () => ({ add() {}, find: () => window.__ball });',
    'automove.js': 'export const throwScene = () => window.__scene;',
    'autopitch.js': 'export const pitcherScene = ({ depth }) => (depth ? null : { forward: 1 });',
    'decode.js': 'export const decodeAt = async () => window.__read;',
    'page-kino.js': 'export const seekHidden = null; export const withHiddenVideo = async () => { window.__sought = true; throw new Error("(시험) 영상을 못 읽음"); };',
    'fpsask.js': 'export const needsFps = async () => Boolean(window.__askFps);',
    // AI 가 도는 기기지만 AI 준비가 실패한다(움직임으로 찾는 길로 간다)
    'aiball.js': 'export const canFind = async () => true; export const isSaved = async () => false; export const isHandheld = () => false;'
      + 'export const loadFinder = async () => { throw new Error("(시험) AI 준비 실패"); };',
  };
  var partStubs = async function (autoball) {
    var code = await source(autoball), stubs = {};
    Object.keys(PARTS).forEach(function (name) {
      var url = urlIn(code, name);
      stubs[url] = 'export * from "' + location.origin + url + '&real";' + PARTS[name];
    });
    return stubs;
  };
  var BALLS = [1, 1.1, 1.2, 1.3, 1.4, 1.5].map(function (t, i) { var p = { x: 500 + 20 * i, y: 300 + 20 * i }; return { t: t, x: p.x, y: p.y, on: p, r: 0 }; });
  var FOUND = { balls: BALLS, meet: { t: 1, p: { x: 500, y: 300 } } };
  var clip = function () { return { frames: Array(120).fill(null), times: null, start: 0, hz: FPS }; };   // 분석할 때마다 새로 생긴다
  var real;
  // 따로 말하지 않으면: 다 읽었고 투수 장면도 있는데 공이 없다
  var setParts = function (given) { Object.assign(win, { __scene: {}, __ball: null, __read: true, __askFps: false }, given); };
  // 이 조건으로 「자동으로 재기」를 누른다 → 못 찾았나
  async function searchWith(given) {
    setParts(given);
    await press('btnAutoBall');
    return real.auto.autoMissed();
  }
  var openShown = function () { return $('btnZoomOpen').checkVisibility(); };

  test('(준비) 진짜 page-autoball.js 로 구속 칸을 연다', async function () {
    real = await openSpeed(partStubs);
    real.state.clip = clip();
    eq(real.auto.autoMissed(), false, '아직 안 쟀다');
    setParts({});
    $('expBox').open = true;
    await settle();
    ok(real.auto.autoMissed(), '칸을 열면 저절로 재고, 공이 없으면 못 찾음이다: ' + text('autoMsg'));
  });

  test('못 찾았나 = 재 봤는데 공이 없거나(none) 투수 장면을 못 잡았을 때(body)만 참', async function () {
    eq([await searchWith({}), openShown()], [true, true], '공이 없다: ' + text('autoMsg'));
    ok(/홈까지 따라가지 못했어요/.test(text('autoMsg')), text('autoMsg'));
    eq([await searchWith({ __scene: null }), openShown()], [true, true], '투수 장면이 없다');
    ok(/몸이 가려져/.test(text('autoMsg')), text('autoMsg'));
  });

  test('찾음 · 재는 중 · 영상을 못 읽음은 못 찾은 것이 아니다', async function () {
    eq([await searchWith({ __read: false }), openShown()], [false, false], '영상을 못 읽음');
    ok(/영상을 읽지 못했어요/.test(text('autoMsg')), text('autoMsg'));
    var finish;
    eq([await searchWith({ __read: new Promise(function (r) { finish = r; }) }), openShown()], [false, false], '재는 중');
    ok(/따라가는 중/.test(text('autoMsg')), text('autoMsg'));
    finish(true);
    await settle();
    ok(real.auto.autoMissed(), '다 재고 공이 없으면 그때 참');
    eq([await searchWith({ __ball: FOUND }), openShown()], [false, false], '찾음');
    ok(/던진 공을 찾았어요/.test(text('autoMsg')), text('autoMsg'));
  });

  test('영상을 푸는 장치가 끝내 멈추면 숨긴 영상을 옮겨 읽지 않고, 숫자 없이 못 읽었다고 알린다', async function () {
    var code = await source('/js/motion/page-autoball.js'), decode = await win.eval('import("' + urlIn(code, 'decode.js') + '&real")');
    for (var stall of [true, false]) {
      win.__sought = false;
      var broken = win.Promise.reject(stall ? new decode.StallError() : new Error('못 푸는 파일'));
      broken.catch(function () {});
      await searchWith({ __read: broken });
      eq(win.__sought, !stall, stall ? '멈춤: 옮겨 읽지 않는다' : '못 푸는 파일: 전처럼 옮겨 읽는다');
      ok(/영상을 읽지 못했어요/.test(text('autoMsg')) && !NUMBER.test(text('expResult')), text('autoMsg') + ' / ' + text('expResult'));
    }
  });

  test('fps 를 물어보는 중은 못 찾은 것이 아니다(옆에서 찍은 영상)', async function () {
    real.state.result = Object.assign({}, real.state.result, { view: 'side' });
    await press('expClear');
    eq([await searchWith({ __askFps: true }), openShown()], [false, false], 'fps 를 물어봄');
    ok(/촬영 fps를 골라 주세요/.test(text('autoMsg')), text('autoMsg'));
    ok(await searchWith({}), '옆 영상도 공이 없으면 참: ' + text('autoMsg'));
    real.state.result = Object.assign({}, real.state.result, { view: 'depth' });
  });

  // 맨 아래까지 내려가 「처음부터 다시」를 누른다
  async function restart() {
    $('expClear').scrollIntoView();
    ok($('btnAutoBall').getBoundingClientRect().bottom < 0, '위의 자동 칸은 화면 밖에 있다');
    await press('expClear');
  }
  // 못 찾은 바로 뒤의 화면: 안내 글과 주황 버튼이 눈앞에 보인다
  function expectMissedScreen(why) {
    var box = $('btnZoomOpen').getBoundingClientRect();
    eq([real.auto.autoMissed(), openShown(), $('expZoomAsk').hidden], [true, true, true], why);
    ok(/홈까지 따라가지 못했어요/.test(text('autoMsg')), why + ': ' + text('autoMsg'));
    ok($('autoMsg').getBoundingClientRect().top >= 0 && box.bottom <= win.innerHeight, why + ': 화면 안에 있다 — ' + box.bottom);
  }

  test('못 찾은 영상은 「처음부터 다시」를 눌러도 못 찾은 바로 뒤 그대로 — 손 칸이 접혀 있어도, 확대 화면에서 고르던 중이어도', async function () {
    await searchWith({});
    ok(!$('expHand').open, '손 칸은 접혀 있다');
    await restart();
    expectMissedScreen('바로 누른 뒤');
    await press('btnZoomOpen');
    eq([real.auto.autoMissed(), $('expZoomAsk').hidden], [false, false], '바로 고를 수 있다');
    await pick();
    await restart();
    expectMissedScreen('고르던 중에 누른 뒤');
  });

  test('공을 찾은 영상 · 재는 중에는 「처음부터 다시」 뒤에 못 찾은 것이 되지 않는다', async function () {
    await searchWith({ __ball: FOUND });
    await press('expClear');
    eq([real.auto.autoMissed(), openShown(), $('btnZoomBack').checkVisibility()], [false, false, true], '찾은 영상은 손 칸의 버튼만 있다');
    var finish;
    await searchWith({ __read: new Promise(function (r) { finish = r; }) });
    await press('expClear');
    finish(true);
    await settle();
    eq([real.auto.autoMissed(), openShown()], [false, false], '재는 중에 누르면 그만둔다');
  });

  // ── 안내 글이 실제로 되는 길을 가리키나 ──
  var NO_PLAYER = /선수를 찾지 (못했어요|못해)/, NOT_YET = '위에서 영상을 열고 「분석 시작」을 누르면, 그다음엔 저절로 재요.';
  var emptyClip = function () { return Object.assign(clip(), { frames: Array.from({ length: 120 }, function () { return { world: null, image: null }; }) }); };
  // 화면을 이 분석으로 바꾸고 상자를 닫았다 열어 칸 name 을 본다 → 자동 칸의 글
  async function guideFor(name, given) {
    Object.assign(real.state, given);
    $('expBox').open = false;
    await settle();
    $('expBox').open = true;
    await settle();
    await kind(name);
    return text('autoMsg');
  }

  test('선수를 못 찾았을 때와 아직 안 눌렀을 때의 글이 다르다 — 구속 칸은 그때도 주황 버튼으로 고른다', async function () {
    var before = real.state.result, analyze = await win.eval('import("' + urlIn(await source('/js/motion/app.js'), 'page-analyze.js') + '")');
    for (var name of ['구속', '회전수', '무브먼트']) {
      eq([await guideFor(name, { result: null, clip: null }), openShown()], [NOT_YET, false], name + ': 아직 안 눌렀다');
      real.state.clip = emptyClip();
      analyze.compute(null);   // 분석이 끝났는데 아무도 없다 — 상자는 열어 둔 채
      ok(NO_PLAYER.test(text('autoMsg')), name + ': 바로 바뀐다 — ' + text('autoMsg'));
      eq([openShown(), /확대 화면으로 고르기/.test(text('autoMsg')), $('btnAutoBall').disabled], [name === '구속', name === '구속', true], name + ': 버튼');
      analyze.clearResult();   // 「분석 시작」을 다시 눌렀다(그 뒤 중단하면 이 상태로 남는다)
      eq([text('autoMsg'), openShown()], [NOT_YET, false], name + ': 다시 누르고 중단했다');
    }
    analyze.compute(null);
    await guideFor('구속', {});
    await press('btnZoomOpen');
    ok($('expZoomAsk').checkVisibility(), '확대 화면이 열린다');
    await press('expClear');
    ok(openShown() && NO_PLAYER.test(text('autoMsg')), '「처음부터 다시」 뒤에도 그대로');
    Object.assign(real.state, { result: before, clip: clip() });
  });

  test('선수도 못 찾고 촬영 fps 도 모르면: 고르기 전에는 확대 화면을 말하지 않고, 고르면 글과 주황 버튼이 같이 나온다', async function () {
    var before = real.state.result, analyze = await win.eval('import("' + urlIn(await source('/js/motion/app.js'), 'page-analyze.js') + '")');
    var both = function () { return [/확대 화면으로 고르기/.test(text('autoMsg')), openShown()]; };
    setParts({ __askFps: true });
    await guideFor('구속', { result: null, clip: null, url: 'no-fps' });
    $('video').dispatchEvent(new win.Event('loadedmetadata'));
    await settle();
    real.state.clip = emptyClip();
    analyze.compute(null);
    ok($('expAskFps').checkVisibility() && NO_PLAYER.test(text('autoMsg')), '촬영 fps 를 묻는다: ' + text('autoMsg'));
    eq(both(), [false, false], '고르기 전');
    await tap([].find.call($('expAskFpsBtns').children, function (b) { return b.textContent === '60fps'; }), '60fps');
    eq(both(), [true, true], '고른 뒤: ' + text('autoMsg'));
    setParts({});
    Object.assign(real.state, { result: before, clip: clip(), url: null });
  });

  // 자동 칸의 글이 확대 화면을 말하나 · 주황 버튼이 보이나 · AI 버튼이 보이나
  var offers = function () { return [/확대 화면으로 고르기/.test(text('autoMsg')), openShown(), $('btnAiBall').checkVisibility()]; };

  test('공을 홈까지 못 따라갔고 촬영 fps 도 모르면: 고르기 전에는 확대 화면을 말하지 않는다 · AI 버튼이 보이는 기기도 같다', async function () {
    var before = real.state.result;
    setParts({ __askFps: true });
    await guideFor('구속', { url: 'no-fps-behind' });
    $('video').dispatchEvent(new win.Event('loadedmetadata'));
    await settle();
    await searchWith({ __askFps: true });
    eq([text('autoMsg'), $('expAskFps').checkVisibility()], ['던진 공을 홈까지 따라가지 못했어요.', true], '고르기 전');
    eq(offers(), [false, false, true], '고르기 전 버튼');
    await searchWith({ __askFps: true, __ball: FOUND });
    ok(/아래 안내를 따라/.test(text('autoMsg')) && /촬영 fps를 골라 주세요/.test(text('expResult')), '찾았으면 아래 안내가 fps 를 고르라고 한다: ' + text('expResult'));
    setParts({ __askFps: true });
    await tap([].find.call($('expAskFpsBtns').children, function (b) { return b.textContent === '60fps'; }), '60fps');
    eq(offers(), [true, true, true], '고른 뒤: ' + text('autoMsg'));
    await press('btnAiBall');
    win.localStorage.removeItem('sl_motion_aiball');
    ok(/아래 「직접 찍어서 재기」/.test(text('autoMsg')) && $('expHandTitle').checkVisibility(), 'AI 가 안 돌면 보이는 칸으로 보낸다: ' + text('autoMsg'));
    await kind('무브먼트');
    await press('btnAiBall');
    win.localStorage.removeItem('sl_motion_aiball');
    eq([/AI 공 찾기를 이 기기에서/.test(text('autoMsg')), /직접 찍어서 재기/.test(text('autoMsg')), $('expHandTitle').checkVisibility(), $('expHand').open], [true, false, false, true],
      '무브먼트는 손 칸이 펼쳐져 있다 — 없는 제목을 말하지 않는다: ' + text('autoMsg'));
    await kind('구속');
    setParts({});
    Object.assign(real.state, { result: before, clip: clip(), url: null });
  });

  test('구간이 너무 짧아 분석이 안 됐으면 또 누르라고 하지 않는다 — 구속 칸은 공이 홈까지 갈 길이의 영상일 때만 확대 화면을 권한다', async function () {
    var before = real.state.result, analyze = await win.eval('import("' + urlIn(await source('/js/motion/app.js'), 'page-analyze.js') + '")');
    for (var name of ['구속', '회전수', '무브먼트']) {
      await guideFor(name, { result: null, clip: Object.assign(clip(), { frames: Array(5).fill({ world: null, image: null }) }) });
      analyze.compute(null);
      ok(/구간이 너무 짧아/.test(text('autoMsg')) && !/분석 시작/.test(text('autoMsg')), name + ': ' + text('autoMsg'));
      eq(offers().slice(0, 2), [name === '구속', name === '구속'], name + ': 버튼');
    }
    await kind('구속');
    await enter('flight', '1000');   // 이 영상 길이로는 못 가는 거리 = 영상이 너무 짧은 것과 같다
    eq([text('autoMsg'), openShown()], ['분석한 구간이 너무 짧아 저절로 잴 수 없어요. 구간을 늘리거나 더 긴 영상으로 다시 분석해 주세요.', false], '골라도 숫자가 막힐 영상');
    await enter('flight', '16.94');
    await press('btnZoomOpen');
    ok($('expZoomAsk').checkVisibility(), '확대 화면이 열린다');
    await press('expClear');
    analyze.clearResult();
    eq([text('autoMsg'), openShown()], [NOT_YET, false], '다시 누르고 중단했다');
    Object.assign(real.state, { result: before, clip: clip() });
  });

  test('무브먼트 글의 조건 = 계산이 요구하는 것: 포수 뒤 홈플레이트 · 투수 뒤 투수판 + 카메라 거리(중계는 비워도 된다)', async function () {
    var X = await win.eval('import("' + urlIn(await source(urlIn(await source('/js/motion/app.js'), 'page-experiments.js')), 'experiments.js') + '")');
    var ends = { p: { x: 0.45, y: 0.8 }, q: { x: 0.55, y: 0.8 } }, size = { width: 1920, height: 1080 };
    var can = function (given) { return X.moveGeo(Object.assign({ size: size, league: 'pro' }, given)) !== null; };
    eq([can({ view: 'catcher', plate: ends, cameraM: 5 }), can({ view: 'catcher', rubber: ends, cameraM: 5 }), can({ view: 'catcher', plate: ends })], [true, false, false], '포수 뒤');
    eq([can({ view: 'center', broadcast: false, rubber: ends, cameraM: 25 }), can({ view: 'center', broadcast: false, plate: ends, cameraM: 25 }), can({ view: 'center', broadcast: false, rubber: ends })], [true, false, false], '투수 뒤 폰');
    eq([can({ view: 'center', rubber: ends }), can({ view: 'center', plate: ends })], [true, false], '투수 뒤 중계');
    var auto = function (given) { return X.cameraFromRubber(Object.assign({ size: size, league: 'pro' }, given)) !== null; };
    var small = { p: { x: 0.48, y: 0.3 }, q: { x: 0.52, y: 0.3 } };
    eq([auto({ plate: ends, rubber: small }), auto({ rubber: small }), auto({ plate: ends })], [true, false, false], '거리를 저절로 재려면 홈플레이트 · 투수판이 다 있어야 한다');
    await kind('무브먼트');
    var notes = text('expNotes');
    ok(/포수 뒤 화면은 홈플레이트, 투수 뒤 화면은 투수판이에요\. 카메라 거리도 먼저 넣어요\(투수 뒤 중계 화면은 비워도 돼요\)/.test(notes), notes);
    ok(/홈플레이트 두 끝과 투수판 두 끝을 다 찍으면 저절로 재요/.test(notes), notes);
    await kind('구속');
  });

  test('못 재는 길로 보내지 않는다: 무브먼트 옆 영상 · 공을 못 따라간 무브먼트 · 회전수 앞뒤 영상', async function () {
    var at = function (view) { return { result: Object.assign({}, real.state.result, { view: view }), clip: clip() }; };
    setParts({});
    for (var view of ['side', null]) {   // null = 몸통이 안 보여 방향을 모른다
      var side = await guideFor('무브먼트', at(view));
      ok(/포수 뒤나 투수 뒤에서 찍은 영상에서만/.test(side) && /아래에서 카메라 자리를 고르고 직접 찍어/.test(side), view + ': ' + side);
      ok($('expHand').querySelector('[data-key="view"]').checkVisibility(), view + ': 아래에 「카메라 자리」가 있다');
    }
    var lost = await guideFor('무브먼트', at('depth'));
    ok(/포수 뒤 영상은 홈플레이트, 투수 뒤 영상은 투수판이 보이면 아래에서/.test(lost) && /카메라 거리도 필요해요\(투수 뒤 중계 화면은 비워도 돼요\)/.test(lost), lost);
    ok(!$('expHandTitle').checkVisibility() && !/직접 찍어서 재기/.test(side + lost), '이 칸에 안 보이는 제목은 말하지 않는다');
    var spin = await guideFor('회전수', at('depth'));
    ok(/실밥이 보이면 아래 「직접 찍어서 재기」/.test(spin) && !/칸에서 자동으로/.test(spin), spin);
    await guideFor('구속', at('depth'));
  });

  test('다른 영상으로 바꾼 뒤에는 거짓 — 주황 버튼도 없다', async function () {
    eq([await searchWith({}), openShown()], [true, true], '먼저 못 찾는다');
    await press('expClear');
    var before = real.state.result;
    Object.assign(real.state, { result: null, clip: null });
    $('video').dispatchEvent(new win.Event('loadedmetadata'));
    eq([real.auto.autoMissed(), openShown()], [false, false], '새 영상을 열어 아직 분석 전');
    Object.assign(real.state, { result: before, clip: clip() });
    eq(real.auto.autoMissed(), false, '새 영상을 분석한 뒤');
    frame.remove();
  });

  // ── 구속 칸에서 잰 구속을 무브먼트에 빌려 준다(투수 뒤 중계 화면) ──
  // 홈에서 135m 뒤 중계 카메라에 비친 공(0.45초에 16.94m) — motion-experiments.test.js 의 centerView 를 화면 비율로 줄인 것
  var FOCAL = 9.375, WIDE = 16 / 9;   // 초점 거리 ÷ 화면 폭 · 화면 비율
  var shot = function (X, Y, ahead) { var z = 135 - ahead; return { x: 0.5 - FOCAL * X / z, y: 0.5 - FOCAL * WIDE * (Y - 0.8) / z }; };
  var RUBBER = [shot(-0.305, 0.25, 18.008), shot(0.305, 0.25, 18.008)];
  function pitchedBall(t) {
    var v0 = 16.94 / 0.45 / 0.95, drag = 0.1 * v0 / 0.45;
    var at = shot(-0.5 + 0.5 * t + 1.5 * t * t, 1 - 2 * t - 1.7 * t * t, 16.94 - v0 * t + 0.5 * drag * t * t);
    return Object.assign(at, { t: RELEASE + t, sx: 0, sy: 0, rw: 0.003, auto: true, snapped: true, err: 1 });
  }
  // 놓는 순간부터 last 초까지 찾은 공
  function pitchUntil(last) {
    return { start: pitchedBall(0), mid: [0.1, 0.2, 0.3].map(pitchedBall), end: Object.assign(pitchedBall(last), { tailCut: false }), stepS: 1 / 30, from: {} };
  }
  var input = function (key) { return win.document.querySelector('#expHand [data-key="' + key + '"]'); };
  async function enter(key, value) {
    input(key).value = value;
    input(key).dispatchEvent(new win.Event(input(key).tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    await settle();
  }
  // 영상 위 p 자리(화면 비율)를 n 번째 차례로 찍는다
  async function tapVideo(n, p) {
    await handMark(n);
    var r = $('expMarks').getBoundingClientRect();
    $('expMarks').dispatchEvent(new win.PointerEvent('pointerup', { bubbles: true, clientX: r.left + p.x * r.width, clientY: r.top + p.y * r.height }));
    await settle();
  }
  // 무브먼트 칸을 열어 카메라 자리를 고르고 투수판 두 끝을 찍는다(투수판은 셋째 · 넷째 차례)
  async function openMove(view) {
    await kind('무브먼트');
    await enter('view', view);
    await tapVideo(2, RUBBER[0]);
    await tapVideo(3, RUBBER[1]);
  }
  // 구속 칸에서 ① 놓는 프레임과 ② 그 n 장 뒤를 고른다
  async function measureSpeed(n, choose) {
    await kind('구속');
    for (var step of [[RELEASE * FPS, pick], [RELEASE * FPS + n, choose || pick]]) {
      $('video').currentTime = (step[0] + 0.5) / FPS;
      await settle();
      await step[1]();
    }
  }
  var BORROWED = '「구속」에서 잰 143 km/h(날아간 동안 평균 136 km/h · 범위 131~141)로 날아간 시간을 계산했어요.';
  var saidSpeed = function (said) { return Number(said.match(/「구속」에서 잰 (\d+) km\/h/)[1]); };
  var note = function () { var n = $('expResult').querySelector('small'); return n ? n.textContent : ''; };
  var borrowed = function () { return /계산했어요/.test(note()) ? note() : ''; };
  var hint = function () { return $('expSpeedHint').hidden ? '' : text('expSpeedHint'); };
  var newVideo = async function () {
    $('video').dispatchEvent(new win.Event('loadedmetadata'));
    $('expFps').value = String(FPS);
    $('expFps').dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();
  };
  var UNUSED = '「구속」에서 잰 143 km/h는 쓰지 않아요. ';
  var hasAvg = function () { return /평균 약 \d+ km\/h/.test(text('expResult').replace(note(), '')); };
  var rise = function () { return Number(text('expResult').match(/떠오름\(중력 뺀\) 약 (-?\d+) cm/)[1]); };

  test('(준비) 투수 뒤 중계 영상: 구속을 안 쟀으면 무브먼트는 전과 같이 평균 구속을 보여 준다', async function () {
    await openSpeed(function (autoball) { var stubs = {}; stubs[autoball] = STUB; return stubs; });
    for (var box = $('expMarks').parentElement; box; box = box.parentElement) box.hidden = false;
    $('video').style.cssText = 'display:block;width:100%;aspect-ratio:16/9';
    win.__found = pitchUntil(0.43);
    $('expBox').open = true;
    await settle();
    await openMove('center');
    eq([hasAvg(), borrowed()], [true, ''], text('expResult'));
  });

  test('구속 칸에서 ① · ② 로 잰 구속으로 비행 시간을 잡고, 결과 밑에 알린다 — 그 구속을 넣은 것과 같은 휨', async function () {
    var before = rise();
    await measureSpeed(27);
    eq(speeds(), [143, 130, 157], '구속 칸은 놓는 순간 속도: ' + text('expResult'));
    await openMove('center');
    eq([hasAvg(), borrowed()], [false, BORROWED], text('expResult'));
    ok(!$('stuffSave').disabled, '저장할 수 있다');
    var now = rise();
    ok(now !== before, '휨이 달라졌다: ' + before + ' → ' + now);
    await enter('kmh', String(136 / 0.95));
    eq([rise(), hasAvg(), borrowed()], [now, false, ''], '같은 구속을 넣은 것과 같다 · 넣은 구속이 먼저다');
    await enter('kmh', '');
    eq(borrowed(), BORROWED, '비우면 다시 빌린다');
  });

  test('중계 화면이 아니거나 날아간 거리가 다르거나 다른 공이면 빌리지 않는다', async function () {
    await enter('flight', '12.52');
    eq([borrowed(), hasAvg()], ['', true], '거리가 다르다: ' + text('expResult'));
    await enter('flight', '16.94');
    eq(borrowed(), BORROWED, '거리를 되돌림');
    await enter('view', 'phone');
    await enter('camera', '135');
    eq([borrowed(), hasAvg()], ['', true], '투수 뒤 폰: ' + text('expResult'));
    var later = pitchUntil(0.43);
    [later.start, later.end].concat(later.mid).forEach(function (b) { b.t += 1; });
    win.__found = later;
    await kind('구속');
    await openMove('center');
    eq([borrowed(), hasAvg()], ['', true], '1초 뒤에 던진 다른 공: ' + text('expResult'));
  });

  test('구속을 빌려도 자동 끝 공이 이르면(공으로 센 평균 150km/h 초과) 숫자를 가린다', async function () {
    win.__found = pitchUntil(0.38);
    await kind('구속');
    await openMove('center');
    ok(/홈에 닿기 전/.test(text('expResult')) && $('stuffSave').disabled, text('expResult'));
    eq(borrowed(), '', '숫자가 없으면 알림도 없다');
  });

  test('배트까지 잰 값 · 가려진 숫자는 기억하지 않는다 · 앞에 잰 값도 잊는다', async function () {
    win.__found = pitchUntil(0.43);
    for (var bad of [['배트', 27, pickBat], ['158 막기', 20, pick], ['안 보여요', 27, async function () { await pick(); await cantSee(); }]]) {
      await measureSpeed(27);
      await openMove('center');
      eq(borrowed(), BORROWED, bad[0] + ' 전');
      await measureSpeed(bad[1], bad[2]);
      await openMove('center');
      eq([borrowed(), hasAvg()], ['', true], bad[0] + ': ' + text('expResult'));
      ok(/먼저 재면/.test(hint()), bad[0] + ': 먼저 재라고 다시 알린다');
    }
  });

  test('다시 재다 ② 가 안 보인다고 하거나 「처음부터 다시」를 누르면 잊는다 · fps 가 달라도 빌리지 않는다', async function () {
    var pickRelease = async function () { await kind('구속'); await pick(); };
    var setFps = async function (n) { $('expFps').value = String(n); $('expFps').dispatchEvent(new win.Event('change', { bubbles: true })); await settle(); };
    var cases = [
      ['② 는 아직 추천인데 안 보여요', async function () { await pickRelease(); await cantSee(); }],
      ['처음부터 다시', async function () { await kind('구속'); await press('expClear'); win.__found = pitchUntil(0.43); }],
      ['fps', async function () { await setFps(120); }],
    ];
    for (var c of cases) {
      await measureSpeed(27);
      await openMove('center');
      eq(borrowed(), BORROWED, c[0] + ' 전');
      await c[1]();
      await kind('구속');
      await openMove('center');
      eq([borrowed(), hasAvg()], ['', true], c[0] + ': ' + text('expResult'));
    }
    await setFps(FPS);
  });

  test('구속 칸 값을 못 쓰면 까닭을 카메라 자리 밑과 결과 밑에 알린다 — 거리 · 초당 프레임 · 촬영 속도 · 다른 공', async function () {
    await measureSpeed(27);
    await openMove('center');
    eq([hint(), note()], ['', BORROWED], '쓸 수 있으면 까닭이 없다');
    var slow = win.document.querySelector('select[name=slow]');
    var change = async function (box, value) { box.value = value; box.dispatchEvent(new win.Event('change', { bubbles: true })); await settle(); };
    var differs = UNUSED + '잴 때와 다른 것이 있어요 — ';
    await enter('flight', '12.52');
    eq([hint(), note()], [differs + '날아간 거리(잴 때 16.94m · 지금 12.52m).', hint()], '거리');
    ok(hasAvg(), '무브먼트의 평균 구속이 다시 보인다: ' + text('expResult'));
    await change(slow, '2');
    eq(hint(), differs + '날아간 거리(잴 때 16.94m · 지금 12.52m), 촬영 속도(잴 때 일반 영상 · 지금 2배 느림).', '둘 다 다르면 둘 다');
    await change(slow, '1');
    await enter('flight', '16.94');
    await change($('expFps'), '120');
    eq(hint(), differs + '초당 프레임(잴 때 ' + FPS + 'fps · 지금 120fps).', '초당 프레임');
    await change($('expFps'), String(FPS));
    var later = pitchUntil(0.43);
    [later.start, later.end].concat(later.mid).forEach(function (b) { b.t += 1; });
    win.__found = later;
    await kind('구속');
    await openMove('center');
    eq([hint(), note()], [UNUSED + '그때 잰 공과 지금 찍은 공이 달라요.', hint()], '다른 공');
    await enter('kmh', '140');
    eq([hint(), note()], ['', ''], '넣은 구속이 있으면 까닭도 안 보인다');
    await enter('view', 'phone');
    await enter('kmh', '');
    eq([hint(), note()], ['', ''], '투수 뒤 폰');
  });

  test('무브먼트의 두 글은 「구속」 칸에 보인 숫자를 그대로 말한다 — 다시 재서 숫자가 바뀌어도', async function () {
    win.__found = pitchUntil(0.43);
    var seen = [];
    for (var frames of [27, 30]) {
      await measureSpeed(frames);
      var shown = speeds()[0];
      seen.push(shown);
      await openMove('center');
      eq(saidSpeed(borrowed()), shown, '빌렸을 때: ' + note());
      await enter('flight', '12.52');
      eq(saidSpeed(hint()), shown, '못 쓸 때: ' + hint());
      await enter('flight', '16.94');
    }
    ok(seen[0] !== seen[1], '두 번 잰 숫자가 다르다: ' + seen);
  });

  test('「카메라 자리」는 같은 영상에서 다른 칸에 갔다 와도 그대로 — 다른 입력 칸은 처음 값. 영상이 바뀌면 자리 · 거리는 두고 구속만 비운다', async function () {
    win.__found = pitchUntil(0.43);
    var camera = function () { return [input('view').value, input('camera').value, input('flight').value, input('steps').closest('label').hidden]; };
    for (var view of ['phone', 'center']) {
      await kind('무브먼트');
      await enter('view', view);
      await enter('camera', '30');
      await enter('flight', '12.52');
      await measureSpeed(27);
      await kind('무브먼트');
      eq(camera(), [view, '', '16.94', view !== 'phone'], view + ': 돌아왔을 때');
    }
    eq(hint(), '', '구속을 재고 돌아오면 중계 그대로라 먼저 재라는 글이 없다');
    await enter('camera', '135');
    await enter('kmh', '140');
    await newVideo();
    eq(camera().concat(input('kmh').value), ['center', '135', '16.94', true, ''], '무브먼트 칸을 연 채로 영상이 바뀜');
    ok(/먼저 재면/.test(hint()), '구속이 비었으니 먼저 재라고 알린다: ' + hint());
    await kind('구속');
    await newVideo();
    await kind('무브먼트');
    eq(input('view').value, 'center', '다른 칸에 있을 때 영상이 바뀜');
    await kind('구속');
  });

  test('영상이 바뀌면 잊는다', async function () {
    await measureSpeed(27);
    await newVideo();
    await openMove('center');
    eq([borrowed(), hasAvg()], ['', true], text('expResult'));
  });

  test('칸에 머문 채 영상이 바뀌면 공마다 다른 값(알고 있는 구속 · 바퀴 수)만 처음 값 — 거리 · 걸음 수는 그대로', async function () {
    var asked = function () { return /거꾸로 재면/.test(text('expResult')); };
    var speedInputs = function () { return ['flight', 'known', 'steps'].map(function (key) { return input(key).value; }); };
    await kind('구속');
    await enter('flight', '12.52');
    await enter('known', '130');
    await enter('steps', '5');
    await measureSpeed(27);
    eq(asked(), true, '아는 구속을 넣으면 배수를 거꾸로 잰다: ' + text('expResult'));
    await newVideo();
    eq(speedInputs(), ['12.52', '', '5'], '구속 칸');
    await measureSpeed(27);
    ok(/km\/h/.test(text('expResult')) && !asked(), '다음 공에 앞 공의 구속을 쓰지 않는다: ' + text('expResult'));
    await kind('회전수');
    await enter('turns', '3');
    await newVideo();
    eq(input('turns').value, '1', '회전수 칸');
    await kind('구속');
  });

  test('「카메라 자리」는 찍는 줄들 위에 있고, 중계 화면에서 구속을 안 쟀으면 찍기 전에 그 밑에서 먼저 재라고 한다', async function () {
    win.__found = null;   // 저절로 찾은 공이 없는 새 영상 — 아무것도 안 찍힌 채로 본다
    await newVideo();
    await kind('구속');
    await kind('무브먼트');
    var after = function (a, b) { return Boolean(a.compareDocumentPosition(b) & 4); };
    ok(after(input('view'), $('expSteps')) && after($('expSpeedHint'), $('expSteps')) && after($('expSteps'), input('league')), '카메라 자리 → 안내 → 찍는 줄 → 나머지 칸');
    for (var view of ['catcher', 'phone']) { await enter('view', view); eq(hint(), '', view + ' 자리에는 안내가 없다'); }
    await enter('view', 'center');
    eq(marks().join(''), '', '아직 아무것도 안 찍었다');
    ok(/「구속」에서 .*먼저 재면 .*계산해요\(타자가 친 공은 못 써요\)\. 공을 찍은 뒤에/.test(hint()) && $('expSpeedHint').checkVisibility(), hint());
    await enter('kmh', '140');
    eq(hint(), '', '구속을 넣었으면 안내가 없다');
    await kind('구속');
    eq(hint(), '', '다른 칸에는 안내가 없다');
    frame.remove();
  });
})();
