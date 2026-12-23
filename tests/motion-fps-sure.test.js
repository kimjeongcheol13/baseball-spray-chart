// 동작 분석 — 영상이 1초에 몇 장인지 확실할 때만 숫자를 낸다 (js/motion/pose.js estimateFps · decode.js fileFps · webmfps.js)
//  · 앱이 쓰는 라이브러리(vendor/mp4box)가 안 오면 다시 받아 보고, 끝내 안 오면 화면에 알리고 멈춘다
//  · /__lib-none/ · /__lib-flaky/ = 그 라이브러리만 안 오는(처음 한 번 실패하는) 주소(tests/run.mjs)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var NO_LIB = '분석에 필요한 파일을 받지 못해서', NO_FPS = '이 영상 파일에서 1초에 몇 장인지 읽을 수 없어요';
  var source = async function (path) { return (await fetch(path)).text(); };
  var urlIn = function (code, name) { return code.match(new RegExp(name.replace('.', '\\.') + '\\?v=\\d+'))[0]; };

  // 메모리에서 바로 읽는 Blob: 진짜 Blob 은 읽기를 다른 프로세스에 맡기는데, 그 사이 가상 시계가 수십 초씩 앞서가 GitHub 에서 예산(600초)을 다 썼다
  //  · 진짜 Blob 으로 읽는 것은 첫 테스트에서 한 번 본다
  var RealBlob = window.Blob;
  function bytesOf(part) { return part instanceof MemoryBlob ? part.bytes : part; }
  function MemoryBlob(parts, options) {
    this.bytes = new Uint8Array(parts.reduce(function (n, part) { return n + bytesOf(part).length; }, 0));
    parts.reduce(function (at, part) { this.bytes.set(bytesOf(part), at); return at + bytesOf(part).length; }.bind(this), 0);
    this.size = this.bytes.length;
    this.type = (options && options.type) || '';
  }
  MemoryBlob.prototype.slice = function (from, to) { return new MemoryBlob([this.bytes.slice(from, to)]); };
  MemoryBlob.prototype.arrayBuffer = async function () { return this.bytes.slice().buffer; };
  window.Blob = MemoryBlob;

  // ── 영상 파일 만들기 ──
  function u16(n) { return [(n >> 8) & 255, n & 255]; }
  function u32(n) { return u16(n >>> 16).concat(u16(n & 65535)); }
  function zeros(n) { return new Array(n).fill(0); }
  function text(s) { return s.split('').map(function (c) { return c.charCodeAt(0); }); }
  function box(type, parts) { var body = [].concat.apply([], parts); return u32(8 + body.length).concat(text(type), body); }
  var FLAT = [].concat(u32(65536), zeros(12), u32(65536), zeros(12), u32(0x40000000));
  // 프레임 그림은 없고 목록만 있는 mp4: 1초에 fps 장, count 장
  function mp4(fps, count) {
    var avcC = box('avcC', [[1, 0x42, 0, 0x1e, 0xff, 0xe1], u16(4), [0x67, 0x42, 0, 0x1e], [1], u16(2), [0x68, 0xce]]);
    var avc1 = box('avc1', [zeros(6), u16(1), zeros(16), u16(320), u16(240), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(24), [255, 255], avcC]);
    var stbl = box('stbl', [
      box('stsd', [u32(0), u32(1), avc1]), box('stts', [u32(0), u32(1), u32(count), u32(1000)]),
      box('stsc', [u32(0), u32(1), u32(1), u32(count), u32(1)]), box('stsz', [u32(0), u32(1), u32(count)]), box('stco', [u32(0), u32(1), u32(0)]),
    ]);
    var dinf = box('dinf', [box('dref', [u32(0), u32(1), box('url ', [u32(1)])])]);
    var mdia = box('mdia', [
      box('mdhd', [u32(0), u32(0), u32(0), u32(fps * 1000), u32(count * 1000), u16(0x55c4), u16(0)]),
      box('hdlr', [u32(0), u32(0), text('vide'), zeros(12), [0]]), box('minf', [box('vmhd', [u32(1), zeros(8)]), dinf, stbl]),
    ]);
    var tkhd = box('tkhd', [u32(3), u32(0), u32(0), u32(1), u32(0), u32(1000), zeros(16), FLAT, u32(320 << 16), u32(240 << 16)]);
    var mvhd = box('mvhd', [u32(0), u32(0), u32(0), u32(1000), u32(1000), u32(65536), u16(256), zeros(10), FLAT, zeros(24), u32(2)]);
    return new Blob([new Uint8Array([].concat(box('ftyp', [text('isom'), u32(0), text('isom')]), box('moov', [mvhd, box('trak', [tkhd, mdia])])))], { type: 'video/mp4' });
  }
  function el(id, body) { return id.concat([0x40 | (body.length >> 8), body.length & 255], body); }
  var OPEN = [0x01, 255, 255, 255, 255, 255, 255, 255];   // 크기를 모르는 상자(녹화하며 쓴 파일)
  // 크롬 화면 녹화처럼 쓴 webm: 시각은 1000분의 1초, 소리(1번) · 영상(2번), 묶음 하나에 30장 · shake(k) = k번째 장이 얼마나 늦나(ms)
  function webm(fps, count, shake) {
    var tracks = el([0x16, 0x54, 0xae, 0x6b], el([0xae], el([0xd7], [1]).concat(el([0x83], [2]))).concat(el([0xae], el([0xd7], [2]).concat(el([0x83], [1])))));
    var out = el([0x1a, 0x45, 0xdf, 0xa3], [1, 2, 3]).concat([0x18, 0x53, 0x80, 0x67], OPEN, tracks);
    for (var k = 0; k < count; k++) {
      var ms = Math.round(k * 1000 / fps + (shake ? shake(k) : 0)), start = Math.round((k - k % 30) * 1000 / fps);
      if (k % 30 === 0) out = out.concat([0x1f, 0x43, 0xb6, 0x75], OPEN, el([0xe7], u16(start)));
      out = out.concat(el([0xa3], [0x81].concat(u16(ms - start), [0, 9])), el([0xa3], [0x82].concat(u16(ms - start), [0x80, 9, 9])));
    }
    return new Blob([new Uint8Array(out)], { type: 'video/webm' });
  }
  // done() 이 참이 될 때까지 기다린다(가상 시간 2분까지). 가상 시계는 진짜 일(파일 읽기 · 모듈 불러오기)보다 앞서갈 수 있어,
  //  기다리는 사이마다 진짜로 하나 받아서 그 일이 끝날 틈을 준다
  async function until(done) {
    for (var i = 0; i < 40 && !done(); i++) { await T.sleep(3000); await source('/tests/harness.js?wait=' + i); }
  }
  async function failOf(promise) {
    try { return { value: await promise }; } catch (e) { return { error: e }; }
  }

  // ── 읽기 ──
  test('파일에 적힌 값으로 읽는다: mp4 · webm(화면 녹화)', async function () {
    var P = await import('/js/motion/pose.js'), D = await import('/js/motion/decode.js');
    eq(await D.fileFps(mp4(240, 60)), 240, 'mp4 240');
    eq(await P.estimateFps(mp4(240, 60)), 120, '240 은 120 으로 읽는다');
    eq(await P.estimateFps(mp4(30, 60)), 30, 'mp4 30');
    window.Blob = RealBlob;
    try { eq(await P.estimateFps(new Blob([mp4(30, 60).bytes])), 30, '진짜 Blob'); } finally { window.Blob = MemoryBlob; }
    eq(await P.estimateFps(webm(60, 90)), 60, 'webm 60 — 간격이 16 · 17 로 섞여도');
    eq(await P.estimateFps(webm(30, 90)), 30, 'webm 30');
    eq(Math.round(await D.fileFps(webm(240, 90))), 240, 'webm 240 도 60 으로 깎지 않는다');
  });

  test('못 읽는 영상(모르는 형식 · 너무 짧은 영상 · 파일 없음)은 어림하지 않고 멈춘다', async function () {
    var P = await import('/js/motion/pose.js');
    var bad = [new Blob([new Uint8Array(4096)]), mp4(240, 5), webm(60, 5), null];
    for (var i = 0; i < bad.length; i++) {
      var got = await failOf(P.estimateFps(bad[i]));
      ok(got.error instanceof P.FpsError, i + '번째: 멈춘다 — ' + got.value);
      eq(got.error.message.indexOf(NO_FPS), 0, i + '번째: 까닭 — ' + got.error.message);
    }
  });

  test('끝에 빈 바이트가 붙은 mp4 도 읽는다', async function () {
    var D = await import('/js/motion/decode.js');
    eq(await D.fileFps(new Blob([mp4(60, 60), new Uint8Array(16)])), 60, '빈 바이트 16개');
  });

  test('화면 녹화의 프레임 간격이 흔들려도 60 을 넘겨 읽지 않는다', async function () {
    var D = await import('/js/motion/decode.js');
    var shaky = webm(60, 300, function (k) { return 3 * Math.sin(k * k); });
    eq(await D.fileFps(shaky), 60, '±3ms 흔들린 60');
  });

  // ── 라이브러리가 안 올 때 ──
  test('한 번 못 받아도 다시 받아서 파일 값으로 읽는다', async function () {
    var P = await import('/__lib-flaky/js/motion/pose.js');
    eq(await P.estimateFps(mp4(240, 60)), 120, '다시 받아 읽은 값');
  });

  test('끝내 못 받으면 세 번 받아 보고 멈춘다 · 못 읽는 영상과 다른 까닭을 알린다', async function () {
    var asked = 0, real = window.fetch;
    window.fetch = function (url) { if (/mp4box\.all/.test(url)) asked++; return real.apply(window, arguments); };
    try {
      var P = await import('/__lib-none/js/motion/pose.js');
      var got = await failOf(P.estimateFps(mp4(240, 60)));
      ok(got.error instanceof P.FpsError, '멈춘다 — ' + got.value);
      eq(got.error.message.indexOf(NO_LIB), 0, got.error.message);
      eq(asked, 3, '받아 본 횟수');
      await failOf(P.estimateFps(mp4(240, 60)));
      eq(asked, 6, '다시 누르면 처음부터 다시 받는다');
    } finally { window.fetch = real; }
  });

  test('느려서 25초 걸려도 앞에서 받던 것을 이어 기다려 읽는다', async function () {
    var real = window.fetch;
    window.fetch = async function (url) {
      if (/vendor\/mp4box/.test(url)) await T.sleep(25000);
      return real.apply(window, arguments);
    };
    try {
      var D = await import('/js/motion/decode.js?slow');
      eq(await D.fileFps(mp4(240, 60)), 240, '파일 값');
    } finally { window.fetch = real; }
  });

  // ── 화면 ──
  // motion.html 을 넣은 틀 → { win, load(파일 이름) }. base = 모듈을 부를 곳
  async function openPage(base) {
    var frame = document.createElement('iframe');
    var loaded = new Promise(function (r) { frame.addEventListener('load', r); });
    frame.srcdoc = (await source('/motion.html')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<head[^>]*>/, '$&<base href="/">');
    document.body.append(frame);
    await loaded;
    var win = frame.contentWindow, app = await source('/js/motion/app.js');
    win.Blob = MemoryBlob;
    return { frame: frame, win: win, load: function (name) { return win.eval('import("' + base + urlIn(app, name) + '")'); } };
  }
  function giveVideo(page, blob) {
    Object.defineProperty(page.el.video, 'videoWidth', { value: 320 });
    Object.defineProperty(page.el.video, 'videoHeight', { value: 240 });
    page.state.file = { blob: blob, name: 'a.mp4', size: blob.size, sig: 'a' };
    page.state.range = { start: 0, end: 0.2 };
  }

  test('「분석 시작」: 라이브러리가 안 오면 화면에 알리고 숫자를 하나도 내지 않는다', async function () {
    var at = await openPage('/__lib-none/js/motion/');
    var page = await at.load('page.js'), run = await at.load('page-analyze.js');
    giveVideo(page, mp4(240, 60));
    await run.analyze();
    eq(page.el.status.textContent.indexOf(NO_LIB), 0, '알림 — ' + page.el.status.textContent);
    ok(page.el.status.classList.contains('bad'), '빨간 글씨');
    ok(!page.state.result && !page.state.clip, '숫자가 없다');
    ok(page.el.results.hidden, '결과 칸이 안 보인다');
    ok(!page.state.busy, '다시 누를 수 있다');
    at.frame.remove();
  });

  test('「분석 시작」: 파일을 기다리는 동안 「중단」을 누르면 바로 멈춘다', async function () {
    var at = await openPage('/js/motion/');
    at.win.fetch = function () { return new Promise(function () {}); };   // 끝내 답이 없다
    var page = await at.load('page.js'), run = await at.load('page-analyze.js');
    giveVideo(page, mp4(240, 60));
    var done = run.analyze();
    await T.sleep(1000);
    eq(page.el.status.textContent, '영상 정보를 읽는 중…', '기다리는 중');
    page.requestStop();
    await T.sleep(500);
    eq(page.el.status.textContent, '분석을 중단했어요.', '멈췄다');
    await done;
    at.frame.remove();
  });

  test('「실험 측정」: 장수를 읽는 동안 · 못 받은 동안은 손으로 다 찍어도 숫자 · 저장이 없고, 인터넷이 돌아오면 저절로 읽는다', async function () {
    var at = await openPage('/js/motion/'), $ = function (id) { return at.win.document.getElementById(id); };
    await at.win.eval('import("/vendor/mp4box-2.4.1/mp4box.all.mjs")');   // 끊기는 것은 아래 가짜 fetch 가 맡는다 — 진짜 불러오기는 미리 끝내 둔다
    var hold = true;
    at.win.fetch = function () { return hold ? new Promise(function (_, no) { setTimeout(no, 5000, new Error('끊김')); }) : Promise.resolve(new Response('')); };
    var page = await at.load('page.js'), app = await at.load('page-experiments.js'), now = 0;
    giveVideo(page, mp4(240, 60));
    Object.defineProperty(page.el.video, 'duration', { value: 3 });
    Object.defineProperty(page.el.video, 'currentTime', { get: function () { return now; }, set: function (t) { now = t; } });
    page.state.url = 'blob:a';
    at.win.document.querySelector('input[name=mode][value=pitch]').click();
    app.startExperiments();
    [].find.call(at.win.document.querySelectorAll('#expKinds button'), function (b) { return b.textContent.includes('구속'); }).click();
    $('expBox').open = true;
    page.el.video.dispatchEvent(new at.win.Event('loadedmetadata'));
    var markBoth = function () { [1, 1.5].forEach(function (t, i) { now = t; at.win.document.querySelectorAll('#expSteps li')[i].querySelector('button').click(); }); };
    var blank = function (why) {
      ok(!/km/.test($('expResult').textContent) && $('stuffSave').disabled, why + ': 숫자 · 저장이 없다 — ' + $('expResult').textContent);
      ok($('expAskFps').hidden, why + ': 영상 탓으로 묻지 않는다');
    };
    markBoth();
    await T.sleep(1000);
    blank('읽는 동안');
    ok(/읽고 있어요/.test($('expResult').textContent), $('expResult').textContent);
    await until(function () { return /인터넷이 연결되면/.test($('expResult').textContent); });
    markBoth();
    blank('못 받은 동안');
    ok(/인터넷이 연결되면/.test($('expResult').textContent), $('expResult').textContent);
    hold = false;
    await until(function () { return $('expFps').value !== '30'; });
    eq($('expFps').value, '240', '저절로 읽은 값');
    markBoth();
    ok(/km/.test($('expResult').textContent), '이제 숫자가 나온다 — ' + $('expResult').textContent);
    at.frame.remove();
  });

  // ── 미리 받기 ──
  test('화면을 열 때 미리 받는다: 두 화면 모두 warmLib 을 부르고, 받아 두면 영상을 읽을 때 새로 받지 않는다', async function () {
    ok(/^warmLib\(\);/m.test(await source('/js/motion/app.js')), 'app.js');
    ok(/^warmLib\(\);/m.test(await source('/js/motion/page-pc.js')), 'page-pc.js');
    var asked = [], real = window.fetch;
    window.fetch = function (url) { if (/vendor\/mp4box/.test(url)) asked.push(String(url).split('/').pop()); return real.apply(window, arguments); };
    try {
      var D = await import('/js/motion/decode.js?warm');
      D.warmLib();
      eq(asked.sort(), ['mp4box.all.mjs'].concat(D.MP4BOX_PARTS).sort(), '부르자마자 세 파일을 받는다');
      eq(await D.fileFps(mp4(240, 60)), 240, '읽는다');
      eq(asked.length, 3, '새로 받지 않는다');
    } finally { window.fetch = real; }
  });

  test('미리 받는 파일 목록 = mp4box 가 실제로 부르는 파일', async function () {
    var D = await import('/js/motion/decode.js'), folder = '/vendor/mp4box-2.4.1/', found = {}, todo = ['mp4box.all.mjs'];
    while (todo.length) {
      var code = await source(folder + todo.pop());
      (code.match(/(?:from|import)\s*\(?\s*["']\.\/[\w.-]+\.mjs["']/g) || []).forEach(function (line) {
        var name = line.match(/[\w.-]+\.mjs/)[0].replace(/^\.+/, '');
        if (!found[name]) { found[name] = true; todo.push(name); }
      });
    }
    eq(Object.keys(found).sort(), D.MP4BOX_PARTS.slice().sort(), '목록');
  });
})();
