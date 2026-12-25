// 동작 분석 — 영상을 푸는 장치(VideoDecoder)가 도중에 멈춰도 숫자가 조용히 달라지지 않는다 (js/motion/decode.js · #577)
//  · 새 장치로 이어서 읽어 엔진이 받는 그림 · 시각이 안 멈췄을 때와 같다. 그래도 안 되면 숫자 없이 알리고 멈춘다
//  · 전에는 멈추면 영상을 옮겨 가며 다시 읽었다 → 옆 그림이 들어가 같은 영상의 숫자가 알림 없이 바뀌었다(70개 중 18개, 2026-12-24)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq;
  var F, D, P, RealDecoder = window.VideoDecoder;
  var STALLED = '영상을 푸는 장치가 멈춰서 끝까지 읽지 못했어요.';
  var FPS = 60, COUNT = 60, FOREVER = [{ stallAfter: 0 }];
  var SCREEN = { videoWidth: 320, videoHeight: 240 };
  var TIMES = Array.from({ length: 40 }, function (_, k) { return 0.1 + (k + 0.4) / FPS; });

  // 고침을 빼면 화면을 옮겨 가며 끝없이 읽는 것이 있다 → 90초(가상)가 넘으면 그 테스트만 실패시킨다
  function test(name, run) {
    T.test(name, function () {
      return Promise.race([run(), T.sleep(90000).then(function () { throw new Error('90초가 넘도록 끝나지 않는다'); })]);
    });
  }
  async function failOf(promise) {
    try { return { value: await promise }; } catch (e) { return { error: e }; }
  }
  async function until(done) {
    for (var i = 0; i < 40 && !done(); i++) { await T.sleep(3000); await fetch('/tests/harness.js?wait=' + i); }
  }
  function useDecoder(plan, paint) { return (window.VideoDecoder = F.fakeDecoder(plan, paint)); }

  // plan 대로 말썽을 부리는 장치로 TIMES 를 푼다 → { got: [칸, 받은 프레임 시각, 알려 준 시각], made: 쓴 장치 수, value | error }
  async function decodeWith(plan, blob, each) {
    var fake = useDecoder(plan), got = [];
    var out = await failOf(D.decodeAt(blob || F.mp4(FPS, COUNT, 12), SCREEN, TIMES, each || function (k, frame, shownAt) { got.push([k, frame.timestamp, shownAt]); }));
    return Object.assign(out, { got: got, made: fake.made });
  }

  test('(준비) 모듈을 불러온다', async function () {
    F = await import('/tests/fake-video.js');
    window.Blob = F.MemoryBlob;
    var code = await (await fetch('/js/motion/pose.js')).text();
    P = await import('/js/motion/pose.js');
    D = await import('/js/motion/' + code.match(/decode\.js\?v=\d+/)[0]);
  });

  // ── 이어 읽기 ──
  test('도중에 멈추면 새 장치로 이어서 푼다: 칸마다 한 번씩, 안 멈췄을 때와 같은 그림 · 같은 시각', async function () {
    var clean = await decodeWith([{}]);
    eq([clean.value, clean.got.length, clean.made], [true, 40, 1], '안 멈춤');
    var plans = {
      '한 번': [{ stallAfter: 17 }, {}],
      '첫 장도 못 내놓고': [{ stallAfter: 0 }, {}],
      '세 번': [{ stallAfter: 9 }, { stallAfter: 14 }, { stallAfter: 20 }, {}],
      '오류를 내고': [{ breakAfter: 17 }, {}],
    };
    for (var name of Object.keys(plans)) {
      var made = plans[name].length, run = await decodeWith(plans[name]);
      eq([run.value, run.made], [true, made], name);
      eq(run.got, clean.got, name + ' — 받은 것');
    }
  });

  test('엔진이 받는 그림과 시각 간격도 안 멈췄을 때와 같다(영상을 옮겨 읽지 않는다)', async function () {
    var clean = await readPoses([{}]), stalled = await readPoses([{ stallAfter: 11 }, {}]);
    ok(clean.calls.length > 20, '읽었다 ' + clean.calls.length);
    ok(new Set(clean.calls.map(function (c) { return c[0]; })).size > 10, '그림이 장마다 다르다');
    eq(stalled.calls, clean.calls, '엔진이 받은 것');
    eq([clean.fromScreen, stalled.fromScreen], [0, 0], '옮긴 화면을 읽은 횟수');
  });

  // ── 끝내 안 됨 ──
  test('새 장치로도 멈추면 알리고 멈춘다 — 몇 번을 다시 해도 옮겨 읽기(false)로 바뀌지 않고, 장치가 돌아오면 읽는다', async function () {
    var blob = F.mp4(FPS, COUNT, 12);
    for (var i = 0; i < 5; i++) {
      var run = await decodeWith([{ stallAfter: 3 }], blob);
      ok(run.error instanceof D.StallError, i + '번째: ' + (run.error || run.value));
      eq([run.error.message.indexOf(STALLED), run.made], [0, 4], '안내 글 · 쓴 장치 수');
    }
    eq((await decodeWith([{}], blob)).value, true, '장치가 돌아왔다');
  });

  test('한 번이라도 멈췄으면, 마지막이 오류여도 옮겨 읽지 않고 알린다', async function () {
    var run = await decodeWith([{ stallAfter: 3 }, { breakAfter: 0 }]);
    ok(run.error instanceof D.StallError, String(run.error || run.value));
  });

  test('멈춘 뒤 다른 까닭으로 못 읽어도 옮겨 읽지 않고 알린다: 그림이 빠짐 · 파일을 못 읽음 · GPU 끊김', async function () {
    var dropped = await decodeWith([{ stallAfter: 15 }, { drop: 8 }]);
    ok(dropped.error instanceof D.StallError, '그림이 빠짐: ' + (dropped.error || dropped.value));
    var blob = F.mp4(FPS, COUNT, 12), slice = blob.slice;
    blob.slice = function () { if (window.VideoDecoder.made) throw new Error('파일을 못 읽음'); return slice.apply(blob, arguments); };
    var unread = await decodeWith([{ stallAfter: 15 }, {}], blob);
    ok(unread.error instanceof D.StallError, '파일을 못 읽음: ' + (unread.error || unread.value));
    await withLostGpu(async function () {
      for (var plan of [[{ stallAfter: 15 }, {}], [{ breakAfter: 15 }, {}]]) {
        var run = await decodeWith(plan);
        eq([run.error instanceof D.StallError, run.made], [true, 1], 'GPU 끊김: ' + (run.error || run.value));
      }
    });
  });

  test('자세 읽기: 끝내 멈추면 영상을 옮겨 읽지 않고 던진다', async function () {
    var run = await readPoses(FOREVER);
    ok(run.error && run.error.message.indexOf(STALLED) === 0, String(run.error || '숫자를 냈다'));
    eq([run.fromScreen, run.calls.length], [0, 1], '옮긴 화면을 읽은 횟수 · 엔진이 받은 것(추적을 끊는 빈 화면뿐)');
  });

  test('순간 찾기(후보 확인): 끝내 멈추면 재생하며 다시 보지 않고 던진다', async function () {
    var played = 0, video = Object.assign(new EventTarget(), SCREEN, { pause: function () {}, play: function () { played++; return Promise.resolve(); }, requestVideoFrameCallback: function () { return 0; } });
    useDecoder(FOREVER, picture());
    var engine = { setOptions: async function () {}, detectForVideo: function () { return { landmarks: [], worldLandmarks: [] }; } };
    var run = await failOf(P.probeWindows(video, engine, [{ from: 0.1, to: 0.6 }], { blob: F.mp4(FPS, COUNT, 12), step: 0.05 }));
    ok(run.error instanceof D.StallError, String(run.error || run.value));
    eq(played, 0, '재생한 횟수');
  });

  test('순간 찾기(훑기): 끝내 멈추면 재생하며 다시 훑지 않고 던진다', async function () {
    var played = 0, create = document.createElement, S = await import('/js/motion/scan.js');
    document.createElement = function (tag) {
      if (tag !== 'video') return create.apply(document, arguments);
      var video = Object.assign(new EventTarget(), SCREEN, { duration: 1, load: function () {}, pause: function () {}, removeAttribute: function () {} });
      video.play = function () { played++; return Promise.reject(new Error('재생')); };
      video.requestVideoFrameCallback = function () {};
      setTimeout(function () { video.dispatchEvent(new Event('loadeddata')); }, 5);
      return video;
    };
    useDecoder(FOREVER, picture());
    try { var run = await failOf(S.scanVideo('blob:a', { blob: F.mp4(FPS, COUNT, 12) })); } finally { document.createElement = create; }
    ok(run.error instanceof D.StallError, String(run.error || '훑은 결과를 냈다'));
    eq(played, 0, '재생한 횟수');
  });

  // ── 이어 읽기가 하면 안 되는 것 ──
  test('그림이 하나 빠진 뒤 멈추면, 빈칸을 남긴 채 다 읽었다고 하지 않는다', async function () {
    var run = await decodeWith([{ drop: 20, stallAfter: 30 }, {}]);
    ok(run.error && !(run.error instanceof D.StallError), String(run.error || run.value));
  });

  test('엔진이 낸 오류는 새 장치로 다시 하지 않는다(같은 칸을 두 번 넣지 않게)', async function () {
    var seen = [], run = await decodeWith([{}], null, function (k) { seen.push(k); if (k === 5) throw new Error('엔진 오류'); });
    eq([run.error.message, run.made, seen], ['엔진 오류', 1, [0, 1, 2, 3, 4, 5]], '한 번만');
  });

  // ── 화면 ──
  var VISION = '/vendor/mediapipe-tasks-vision-1.2.3/vision_bundle.mjs';
  var ENGINE = 'export const FilesetResolver = { forVisionTasks: async () => ({}) };'
    + 'const answer = () => { window.__asked = (window.__asked || 0) + 1; return { landmarks: [], worldLandmarks: [] }; };'
    + 'export const PoseLandmarker = { createFromOptions: async () => ({ setOptions: async () => {}, detect: answer, detectForVideo: answer }) };';
  // 푸는 장치가 plan 대로인 화면 → { at, page(page.js) }
  async function openWith(plan) {
    var stubs = {};
    stubs[VISION] = ENGINE;
    var at = await F.openPage('/js/motion/', stubs), page = await at.load('page.js');
    at.win.VideoDecoder = F.fakeDecoder(plan, picture());
    F.giveVideo(page, F.mp4(FPS, 180, 12));
    Object.defineProperty(page.el.video, 'duration', { value: 3 });
    return { at: at, page: page };
  }

  test('「분석 시작」: 끝내 멈추면 화면에 까닭을 알리고 숫자를 하나도 내지 않는다', async function () {
    var o = await openWith(FOREVER), run = await o.at.load('page-analyze.js');
    o.page.state.region = { x: 0.2, y: 0.1, w: 0.5, h: 0.8 };
    await run.analyze();
    eq(o.page.el.status.textContent.indexOf(STALLED), 0, '알림 — ' + o.page.el.status.textContent);
    ok(o.page.el.status.classList.contains('bad'), '빨간 글씨');
    ok(!o.page.state.result && !o.page.state.clip && o.page.el.results.hidden, '숫자가 없다');
    ok(!o.page.state.busy, '다시 누를 수 있다');
    o.at.frame.remove();
  });

  test('「실험 측정」: 멈춘 동안은 손으로 찍어도 숫자가 없고 까닭을 알린다', async function () {
    var o = await openWith(FOREVER), win = o.at.win, $ = function (id) { return win.document.getElementById(id); }, now = 0;
    var app = await o.at.load('page-experiments.js');
    Object.defineProperty(o.page.el.video, 'currentTime', { get: function () { return now; }, set: function (t) { now = t; } });
    o.page.state.url = 'blob:a';
    win.document.querySelector('input[name=mode][value=pitch]').click();
    app.startExperiments();
    [].find.call(win.document.querySelectorAll('#expKinds button'), function (b) { return b.textContent.includes('구속'); }).click();
    $('expBox').open = true;
    o.page.el.video.dispatchEvent(new win.Event('loadedmetadata'));
    await until(function () { return /장치가 멈춰서/.test($('expResult').textContent); });
    [1, 1.5].forEach(function (t, i) { now = t; win.document.querySelectorAll('#expSteps li')[i].querySelector('button').click(); });
    ok(/장치가 멈춰서/.test($('expResult').textContent), $('expResult').textContent);
    ok(!/km/.test($('expResult').textContent) && $('stuffSave').disabled, '숫자 · 저장이 없다');
    o.at.frame.remove();
    window.VideoDecoder = RealDecoder;
  });

  // ── 도구 ──
  // GPU 가 끊긴 동안 run() 을 한다(js/motion/pause.js 가 띄워 두는 작은 WebGL 화면을 가짜로 바꾼다)
  async function withLostGpu(run) {
    var code = await (await fetch('/js/motion/decode.js')).text(), lost = true;
    var pause = await import('/js/motion/' + code.match(/pause\.js\?v=\d+/)[0]);
    var proto = HTMLCanvasElement.prototype, real = proto.getContext;
    proto.getContext = function () { return { isContextLost: function () { return lost; } }; };
    pause.watchGpu();
    proto.getContext = real;
    try { await run(); } finally { lost = false; }
  }
  // 시각마다 밝기가 다른 그림을 그리는 함수
  function picture() {
    var c = Object.assign(document.createElement('canvas'), { width: 320, height: 240 }), g = c.getContext('2d');
    return function (us) {
      var v = Math.round(us / 1e6 * FPS) * 4 % 256;
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      g.fillRect(0, 0, 320, 240);
      return c;
    };
  }
  // plan 대로인 장치로 자세를 읽는다 → { calls: [받은 그림의 밝기, 앞 부름과의 시각 차이], fromScreen: 장치가 푼 그림이 아니라 화면을 읽은 횟수, error }
  async function readPoses(plan) {
    useDecoder(plan, picture());
    var tiny = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), g = tiny.getContext('2d', { willReadFrequently: true });
    var calls = [], last = null, fromScreen = 0, video = Object.assign(document.createElement('canvas'), { width: 320, height: 240 }, SCREEN);
    video.pause = function () {};
    Object.defineProperty(video, 'currentTime', { get: function () { return 0; }, set: function () { setTimeout(function () { video.dispatchEvent(new Event('seeked')); }, 5); } });
    var engine = {
      setOptions: async function () {},
      detectForVideo: function (img, ts) {
        if (img === video) fromScreen++;
        g.drawImage(img, 0, 0, 1, 1);
        calls.push([g.getImageData(0, 0, 1, 1).data[0], last === null ? 0 : ts - last]);
        last = ts;
        return { landmarks: [], worldLandmarks: [] };
      },
    };
    var out = await failOf(P.samplePoses(video, engine, { start: 0.1, end: 0.7, hz: FPS, blob: F.mp4(FPS, COUNT, 12) }));
    return { calls: calls, fromScreen: fromScreen, error: out.error };
  }
})();
