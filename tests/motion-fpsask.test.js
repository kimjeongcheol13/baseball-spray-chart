// 동작 분석 — 실험 측정 촬영 fps 묻기 (js/motion/fpsask.js): 파일 fps 를 못 읽으면 묻고, 고르면 그 값 · 진단에 from=사용자선택
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var F, L;

  test('(준비) 모듈을 불러온다', async function () {
    F = await import('/js/motion/fpsask.js?v=12');
    L = await import('/js/motion/diaglog.js?v=1');
    eq(F.ASK_FPS, [30, 60, 120, 240], '고를 수 있는 값');
  });

  test('파일이 없으면(주소로 연 영상) 묻지 않는다', async function () {
    eq(await F.needsFps(null), false, '묻지 않음');
    eq(F.pickedFps(null), null, '고른 값 없음');
  });

  test('fps 를 못 읽는 파일은 묻고, 고르면 더 묻지 않고 그 값을 쓴다 — 진단에 from=사용자선택', async function () {
    L.diagClear();
    var blob = new Blob([new Uint8Array(4096)], { type: 'video/mp4' });   // mp4 상자가 없는 파일
    eq(await F.filedFps(blob), null, '파일 fps 못 읽음');
    eq(await F.needsFps(blob), true, '묻는다');
    ok(L.diagText().indexOf('expFps: file=(못 읽음) · from=묻는 중') >= 0, '진단: 묻는 중');
    F.pickFps(blob, 240);
    eq(await F.needsFps(blob), false, '고른 뒤엔 묻지 않음');
    eq(F.pickedFps(blob), 240, '고른 값');
    ok(L.diagText().indexOf('expFps: fps=240 · from=사용자선택') >= 0, '진단: from=사용자선택');
    eq(F.pickedFps(new Blob([new Uint8Array(4096)])), null, '다른 파일에는 고른 값이 없다');
  });
})();
