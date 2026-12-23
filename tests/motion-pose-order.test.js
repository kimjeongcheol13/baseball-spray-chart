// 동작 분석 — 프레임 읽는 순서 (js/motion/pose.js samplePoses)
//  · 엔진(VIDEO 모드)은 앞 프레임의 추적을 이어 받는다. 읽는 순서 · 시각 간격 · 시작 상태가 매번 같아야 같은 영상은 같은 숫자가 나온다
//  · 재생하며 읽던 때는 옆 프레임 그림이 들어가 같은 구간도 분석할 때마다 골반 피크가 61~947°/s 로 흔들렸다(2026-12-01)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var P;

  // 가짜 영상: 캔버스에 currentTime 을 달고, 위치를 옮기면 잠시 뒤 seeked 를 알린다. stuck(몇 번째 옮기기) 가 true 면 그 옮기기는 끝나지 않는다
  function fakeVideo(stuck) {
    var v = Object.assign(document.createElement('canvas'), { width: 40, height: 30 }), t = 0, seeks = 0;
    var seek = function (x) { if (stuck && stuck(++seeks)) return; t = x; setTimeout(function () { v.dispatchEvent(new Event('seeked')); }, 5); };
    Object.defineProperty(v, 'currentTime', { configurable: true, get: function () { return t; }, set: seek });
    v.videoWidth = 40; v.videoHeight = 30; v.pause = function () {};
    // 재생하며 읽으면 옆 프레임 그림이 들어간다 — 읽는 동안 재생하면 실패로 적는다
    v.played = 0; v.play = function () { v.played++; return Promise.resolve(); }; v.requestVideoFrameCallback = function () { v.played++; return 0; };
    return v;
  }
  // 가짜 엔진: 받은 그림이 빈 화면(64×36)인지 · 그때 영상 시각 · 넘겨받은 시각을 적는다
  function fakeLandmarker(video, calls) {
    return {
      setOptions: async function () {},
      detectForVideo: function (img, ts) {
        calls.push({ blank: img.width === 64 && img.height === 36, t: img === video ? video.currentTime : null, ts: ts });
        return { landmarks: [], worldLandmarks: [] };
      },
    };
  }
  // 가상 시간에서는 애니메이션 프레임이 안 올 때가 있어 읽는 동안만 타이머로 바꾼다(runners.test.js 와 같은 방법)
  async function read() {
    var video = fakeVideo(), calls = [], raf = window.requestAnimationFrame;
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 16); };
    try { await P.samplePoses(video, fakeLandmarker(video, calls), { start: 1, end: 1.2, hz: 30 }); } finally { window.requestAnimationFrame = raf; }
    eq(video.played, 0, '재생하지 않고 위치를 옮겨 읽는다');
    return calls;
  }

  test('(준비) 포즈 모듈을 불러온다', async function () {
    P = await import('/js/motion/pose.js?v=52');
    ok(P.samplePoses, '모듈 로드');
  });

  test('읽기: 빈 화면으로 추적을 끊고 시작 · 칸 0, 1, 2… 를 차례대로 · 시각 간격은 언제나 한 칸', async function () {
    var calls = await read(), frames = calls.slice(1);
    ok(calls[0].blank, '첫 호출은 빈 화면');
    eq(frames.map(function (c) { return Math.round((c.t - 1) * 30 - 0.5); }), [0, 1, 2, 3, 4], '칸 순서(0.2초 × 30 = 5.99… → 5칸)');
    eq(frames.map(function (c, i) { return c.ts - (i ? frames[i - 1].ts : calls[0].ts); }), [33, 33, 33, 33, 33], '시각 간격(ms)');
  });

  test('읽기: 두 번 읽어도 엔진이 받는 순서 · 간격이 같다', async function () {
    var shape = function (calls) { return calls.map(function (c, i) { return [c.blank, c.t, i ? c.ts - calls[i - 1].ts : 0]; }); };
    eq(shape(await read()), shape(await read()), '같은 순서 · 같은 간격');
  });
  test('읽기: 두 번 옮겨도 제때 안 옮겨진 칸은 late 로 센다(page-analyze 가 그 읽기는 기억하지 않는다)', async function () {
    var video = fakeVideo(function (n) { return n === 2 || n === 3; }), calls = [], raf = window.requestAnimationFrame, out;
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 16); };
    try { out = await P.samplePoses(video, fakeLandmarker(video, calls), { start: 1, end: 1.2, hz: 30 }); } finally { window.requestAnimationFrame = raf; }
    eq(out.late, 1, '두 번 다 늦은 칸 하나');
    eq(out.frames.length, 5, '나머지는 그대로 읽는다');
  });

  // 재생하며 읽다 도중에 화면이 안 오면(기기가 바쁨) 끊긴 자리부터 이어 읽는다 — 예전에는 남은 구간을 말없이 버렸다(v2 20초, 2026-12-07)
  function playingVideo(stallsAt) {
    var v = fakeVideo(), stalled = 0, cbs = [];
    v.played = 0; v.ended = false;
    v.requestVideoFrameCallback = function (cb) { cbs.push(cb); return 0; };
    v.play = function () {
      setTimeout(function () {
        if (!cbs.length) return;
        var next = v.currentTime + 0.05;
        if (stalled < stallsAt.length && next >= stallsAt[stalled]) { stalled++; cbs = []; return; }   // 화면이 더 안 온다
        v.currentTime = next; cbs.shift()(0, { mediaTime: next });
      }, 5);
      return Promise.resolve();
    };
    return v;
  }
  test('재생하며 읽기: 도중에 끊겨도 끊긴 자리부터 이어서 끝까지 읽는다', async function () {
    var video = playingVideo([1.5]), raf = window.requestAnimationFrame, out;
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 16); };
    try { out = await P.probeWindows(video, fakeLandmarker(video, []), [{ from: 1, to: 2 }], { step: 0.1 }); } finally { window.requestAnimationFrame = raf; }
    var ts = out[0].map(function (f) { return f.t; });
    ok(ts[0] < 1.15 && ts[ts.length - 1] > 1.85, '처음부터 끝까지: ' + ts.map(function (t) { return t.toFixed(2); }).join(' '));
    ok(ts.every(function (t, i) { return !i || (t > ts[i - 1] && t - ts[i - 1] < 0.35); }), '빈 곳 · 되돌아감 없음');
  });

  test('재생하며 읽기: 화면이 아예 안 오면 두 번만 해 보고 그만두고, 다음 구간은 읽는다', async function () {
    var video = playingVideo([1, 1]), tries = 0, play = video.play, raf = window.requestAnimationFrame, out;
    video.play = function () { if (video.currentTime < 3) tries++; return play(); };
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 16); };
    try { out = await P.probeWindows(video, fakeLandmarker(video, []), [{ from: 1, to: 2 }, { from: 3, to: 3.3 }], { step: 0.1 }); } finally { window.requestAnimationFrame = raf; }
    eq([out[0].length, tries], [0, 2], '첫 구간: 못 읽고 두 번에 그만');
    ok(out[1].length >= 2, '다음 구간은 읽음 ' + out[1].length);
  });
  test('재생하며 읽기: keep 은 장면마다 남길 것만 추린다', async function () {
    var video = playingVideo([]), raf = window.requestAnimationFrame, out;
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 16); };
    try { out = await P.probeWindows(video, fakeLandmarker(video, []), [{ from: 1, to: 1.3 }], { step: 0.1, keep: function (f) { return { t: f.t }; } }); } finally { window.requestAnimationFrame = raf; }
    ok(out[0].length >= 2 && out[0].every(function (f) { return Object.keys(f).join() === 't'; }), 't 만 남음');
  });

  // fps 재기: 바빠서 프레임을 건너뛴 60fps 영상도 60 으로 · 같은 영상(주소)은 한 번만 재고 그 값을 다시 쓴다
  test('fps: 건너뛴 프레임이 많아도 60 · 같은 영상은 다시 재생하지 않고 같은 값', async function () {
    var steps = [1, 2, 2, 2, 1, 2, 2, 2, 1, 2, 2, 2], plays = 0;
    function clip(src) {
      var t = 0, k = 0;
      return { src: src, currentSrc: src, pause: function () {}, play: function () { plays++; return Promise.resolve(); },
        requestVideoFrameCallback: function (cb) { setTimeout(function () { t += (k ? steps[(k - 1) % steps.length] : 0) / 60; k++; cb(0, { mediaTime: t }); }, 1); } };
    }
    eq(await P.estimateFps(clip('blob:fps-a')), 60, '건너뛴 60fps');
    eq(await P.estimateFps(clip('blob:fps-a')), 60, '같은 영상 다시');
    eq(plays, 1, '두 번째는 재생하지 않음');
    var none = { src: 'blob:fps-b', currentSrc: 'blob:fps-b', pause: function () {}, play: function () { plays++; return Promise.resolve(); }, requestVideoFrameCallback: function () {} };
    eq(await P.estimateFps(none), 30, '못 재면 30');
    await P.estimateFps(none);
    eq(plays, 3, '못 잰 값은 기억하지 않고 다음에 다시 잰다');
    // 동시에 부르면 한 번만 잰다
    var both = await Promise.all([P.estimateFps(clip('blob:fps-c')), P.estimateFps(clip('blob:fps-c'))]);
    eq(both.join(','), '60,60', '동시에 둘');
    eq(plays, 4, '동시에 불러도 한 번만 재생');
    // 바빠서 전부 건너뛰어 30 으로 잰 뒤 다음에 60 으로 재면 60 으로 올라가고, 다시 내려가지 않는다
    steps = [2];
    eq(await P.estimateFps(clip('blob:fps-d')), 30, '바쁠 때 30');
    steps = [1];
    eq(await P.estimateFps(clip('blob:fps-d')), 60, '다시 재서 60');
    steps = [2];
    eq(await P.estimateFps(clip('blob:fps-d')), 60, '60 이 된 뒤엔 그대로');
  });

  // 크롬처럼: 옮기는 중에 또 옮기면 앞 것의 seeked 가 먼저 온다(그때 seeking 은 아직 true, 그림은 옛 자리). shown = 지금 보이는 그림의 시각
  function lagVideo(lost) {
    var v = fakeVideo(), asked = 0;
    v.seeking = false; v.shown = 0;
    Object.defineProperty(v, 'currentTime', { get: function () { return asked; }, set: function (x) {
      var pending = v.seeking;
      asked = x; v.seeking = true;
      if (pending) setTimeout(function () { v.dispatchEvent(new Event('seeked')); }, 5);
      if (!lost) setTimeout(function () { if (asked !== x) return; v.shown = x; v.seeking = false; v.dispatchEvent(new Event('seeked')); }, 60);
    } });
    return v;
  }
  // 앞 옮기기(2초)를 던져 둔 채 1초의 사람을 찾는다 → 엔진이 본 그림의 시각들 · 그 사이 남은 진단 기록
  async function pickWhileMoving(lost) {
    var D = await import('/js/motion/diaglog.js?v=1'), video = lagVideo(lost), saw = [], raf = window.requestAnimationFrame;
    var engine = { setOptions: async function () {}, detect: function () { saw.push(video.shown); return { landmarks: [] }; } };
    window.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(performance.now()); }, 4); };
    D.diagNewRun({});
    video.currentTime = 2;
    try { await P.findPeople(video, engine, 1, [null]); } finally { window.requestAnimationFrame = raf; }
    return { saw: saw, log: D.diagText().split('\n').filter(function (l) { return l.indexOf('seek:') === 0; }) };
  }

  test('옮기기: 앞 옮기기의 늦은 신호는 무시하고 진짜 신호를 기다린다 · 무시한 것을 진단에 남긴다', async function () {
    var got = await pickWhileMoving(false);
    eq(got.saw, [1], '옛 그림이 아니라 1초의 그림을 본다');
    eq(got.log.length, 1, '기록 한 줄');
    ok(/old=1 · ok=true/.test(got.log[0]), '진짜 신호로 끝났다: ' + got.log[0]);
  });

  test('옮기기: 진짜 신호가 끝내 안 오면 시간이 다 돼 끝났다고 진단에 남긴다', async function () {
    var got = await pickWhileMoving(true);
    eq(got.log.length, 2, '한 번 더 해 보고 끝난다');
    ok(/ok=false/.test(got.log[0]) && /ok=false/.test(got.log[1]), got.log.join(' / '));
  });

  // 파일에 적힌 fps 는 재생으로 재지 않고 바로 쓴다(폰이 바쁠 때 60fps 를 30 으로 재던 것, 2026-12-12) · 파일을 못 읽으면 재생으로 잰다
  test('fps: 파일에 적힌 값은 흔한 값으로 맞추고, 슬로모션은 120 까지 · 파일을 못 읽으면 재생으로 잰다', async function () {
    eq([59.94, 60, 29.97, 30, 25, 66, 120, 240].map(P.readFps), [60, 60, 30, 30, 25, 60, 120, 120], '파일 값 → 읽을 빠르기');
    var plays = 0, t = 0;
    var video = { src: 'blob:fps-e', currentSrc: 'blob:fps-e', pause: function () {}, play: function () { plays++; return Promise.resolve(); },
      requestVideoFrameCallback: function (cb) { setTimeout(function () { t += 1 / 30; cb(0, { mediaTime: t }); }, 1); } };
    var webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81])]);
    eq(await P.estimateFps(video, webm), 30, 'webm 은 재생으로 잰 값');
    eq(plays, 1, '재생해서 쟀다');
  });

  // 파일을 한 번 못 읽었다고 그 null 을 기억하면 안 된다 — 바쁠 때 mp4box 받기가 한 번 실패해 240fps 파일을 끝까지 30 으로 읽었다(2026-12-19)
  test('fps: 파일을 못 읽은 것은 기억하지 않고 다음에 다시 읽는다 · 동시에 부르면 한 번만 읽는다', async function () {
    var t = 0;
    var video = { src: 'blob:fps-f', currentSrc: 'blob:fps-f', pause: function () {}, play: function () { return Promise.resolve(); },
      requestVideoFrameCallback: function (cb) { setTimeout(function () { t += 1 / 30; cb(0, { mediaTime: t }); }, 1); } };
    var webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81])]);
    var reads = 0;
    var file = { size: webm.size, type: '', slice: function (a, b) { reads++; return webm.slice(a, b); } };
    eq(await P.estimateFps(video, file), 30, '처음: 못 읽어서 재생으로 잰 값');
    var first = reads;
    ok(first > 0, '파일을 읽어 봤다');
    await P.estimateFps(video, file);
    eq(reads, first * 2, '두 번째도 파일을 다시 읽어 본다');
    await Promise.all([P.estimateFps(video, file), P.estimateFps(video, file)]);
    eq(reads, first * 3, '동시에 둘을 불러도 파일은 한 번만 읽는다');
  });
})();
