// AI 공 찾기(js/motion/aiball.js): 모델은 부르지 않고(114MB) 앞뒤 계산만 — 볼 칸 · 입력 · 답 읽기 · 본 공으로 던진 공 잇기
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var AI, A, B;
  var SIZE = { width: 1280, height: 720 }, FPS = 60;

  test('(준비) AI 공 찾기 모듈을 불러온다', async function () {
    AI = await import('/js/motion/aiball.js?v=1');
    A = await import('/js/motion/automove.js?v=12');
    B = await import('/js/motion/autoball.js?v=16');
    ok(AI.tileAt && AI.inputOf && AI.ballsOf, '모듈 로드');
  });

  test('볼 칸은 손이 가운데 · 영상 밖으로 나가지 않는다', function () {
    eq(JSON.stringify(AI.tileAt({ x: 640, y: 360 }, SIZE)), '{"left":320,"top":40}');
    eq(JSON.stringify(AI.tileAt({ x: 1270, y: 5 }, SIZE)), '{"left":640,"top":0}');
    eq(JSON.stringify(AI.tileAt({ x: 100, y: 100 }, { width: 480, height: 360 })), '{"left":0,"top":0}');
  });

  test('옆에서 찍은 공은 화면 폭을 두 칸으로 본다 · 세로 영상은 한 칸', function () {
    var lefts = function (size, wide) { return AI.tilesFor({ x: 300, y: 300 }, size, wide).map(function (t) { return t.left; }).join(); };
    eq(lefts(SIZE, true), '0,640');
    eq(lefts({ width: 960, height: 540 }, true), '0,320');
    eq(lefts(SIZE, false), '0');
    eq(lefts({ width: 720, height: 1280 }, true), '0');
  });

  test('겹친 두 칸에서 같이 본 공은 하나로', function () {
    var got = AI.oneEach([{ x: 400, y: 90, long: 10, conf: 0.5 }, { x: 402, y: 91, long: 10, conf: 0.8 }, { x: 430, y: 90, long: 10, conf: 0.3 }]);
    eq(got.map(function (b) { return b.conf; }).join(), '0.8,0.3');
  });

  test('모델 입력: 색 판을 나누고 칸 자리만큼 옮긴다 · 영상 밖은 회색', function () {
    var im = new ImageData(700, 100), at = (20 * 700 + 65) * 4;
    im.data[at] = 255; im.data[at + 1] = 51; im.data[at + 2] = 0;
    var input = AI.inputOf(im, { left: 60, top: 0 }), n = AI.SIDE * AI.SIDE, to = 20 * AI.SIDE + 5;
    eq(input.length, 3 * n);
    ok(Math.abs(input[to] - 1) < 1e-6 && Math.abs(input[n + to] - 0.2) < 1e-6 && input[2 * n + to] === 0, '빨강 · 초록 · 파랑');
    ok(Math.abs(input[300 * AI.SIDE] - 114 / 255) < 1e-6, '영상 아래는 회색');
  });

  test('모델 답: 야구공만 · 겹친 답은 확신이 큰 것 하나 · 흐린 답은 버린다', function () {
    var cols = [[100, 50, 10, 8, 0, 0, 0.8, 0], [101, 50, 10, 9, 0, 0, 0.5, 0], [300, 60, 12, 12, 0.9, 0, 0.1, 0], [200, 80, 9, 9, 0, 0, 0.4, 0]];
    var flat = new Float32Array(8 * cols.length);
    cols.forEach(function (c, i) { c.forEach(function (v, row) { flat[row * cols.length + i] = v; }); });
    var got = AI.ballsOf(flat, cols.length, { left: 320, top: 40 });
    eq(got.length, 2);
    eq(got[0].x, 420); eq(got[0].y, 90); eq(got[0].thick, 8); eq(got[0].long, 10);
    eq(got[1].x, 520);
  });

  // 투수 뒤 중계 60fps: 손(560, 340)에서 나와 오른쪽 아래로 가며 느려지는 공 + 제자리 공 하나 · 그림은 민무늬(움직임으로는 못 찾는다)
  function follow(withBall, twice) {
    var image = new Array(33).fill(null), hand = { x: 560 / SIZE.width, y: 342 / SIZE.height };
    image[15] = hand; image[16] = hand;
    var scene = A.throwScene({ frames: [{ image: image }], at: [0], main: 0, size: SIZE });
    var watch = B.ballWatch(SIZE, 1 / FPS, Object.assign({}, scene, { staturePx: 300, tMain: 0 }), A.findSeenThrow), blank = new ImageData(SIZE.width, SIZE.height);
    for (var k = -4; k < 34; k++) {
      var t = (k + 0.4) / FPS, at = ((twice ? 2 * Math.floor(k / 2) : k) + 0.4) / FPS, seen = [{ x: 900, y: 500, thick: 12, long: 12, conf: 0.6 }];
      if (withBall && k >= 0 && k <= 26 && !(k > 5 && k < 12)) seen.push({ x: 565 + 620 * at - 250 * at * at, y: 339 - 90 * at + 560 * at * at, thick: 18, long: 21, conf: 0.8 });
      watch.add(t, blank, seen);
    }
    return watch.find();
  }

  test('AI 가 본 공을 놓는 순간부터 끝까지 잇는다(흰 바지에 여섯 장 가려도 · 제자리 공은 안 섞인다)', function () {
    var got = follow(true);
    ok(got, '찾음');
    ok(Math.abs(got.meet.t) <= 1.5 / FPS, '놓는 순간 ' + got.meet.t);
    ok(Math.abs(got.balls[got.balls.length - 1].t - 26.4 / FPS) < 1e-6, '끝 공 ' + got.balls[got.balls.length - 1].t);
    ok(got.balls.every(function (b) { return b.x < 850; }), '제자리 공은 빠진다');
  });

  test('같은 그림이 두 장씩 든 영상(30 → 60fps)에서도 잇는다', function () {
    var got = follow(true, true);
    ok(got && got.balls.length >= 8, '찾음');
    ok(Math.abs(got.balls[got.balls.length - 1].t - 26.4 / FPS) < 1.1 / FPS, '끝 공');
  });

  test('받아 둔 파일이 다 있을 때만 저절로 쓴다: 하나라도 지워지면 다시 묻는다(누르기 전에는 받지 않는다)', async function () {
    var has = [], real = Object.getOwnPropertyDescriptor(window, 'caches');   // 시험용 크롬은 가상 시간이라 진짜 캐시가 답하지 않는다
    Object.defineProperty(window, 'caches', { configurable: true, value: { match: async function (url) { return has.indexOf(url) >= 0 ? new Response('x') : undefined; } } });
    try {
      eq(AI.BIG_FILES.length, 3, '모델 둘 · 엔진 하나');
      eq(await AI.isSaved(), false, '아무것도 없음');
      has = AI.BIG_FILES.slice();
      eq(await AI.isSaved(), true, '다 있음');
      has.splice(1, 1);
      eq(await AI.isSaved(), false, '하나 지워짐');
      window.caches.match = async function () { throw new Error('막힘'); };
      eq(await AI.isSaved(), false, '저장소를 못 쓰는 기기');
    } finally { if (real) Object.defineProperty(window, 'caches', real); else delete window.caches; }
  });

  test('폰 · 태블릿에서는 AI 를 켜지 않는다(아이패드 · 데스크톱 화면으로 바꾼 태블릿 포함) · PC 는 켠다', function () {
    var on = function (userAgent, maxTouchPoints, coarse) { return AI.isHandheld({ userAgent: userAgent, maxTouchPoints: maxTouchPoints }, coarse); };
    ok(on('Mozilla/5.0 (Linux; Android 10; K) Chrome/159 Mobile', 5, true), '갤럭시 폰');
    ok(on('Mozilla/5.0 (Linux; Android 10; K) Chrome/159', 5, false), '마우스를 꽂은 안드로이드');
    ok(on('Mozilla/5.0 (X11; Linux x86_64) Chrome/159', 5, true), '데스크톱 화면으로 바꾼 태블릿');
    ok(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/19 Safari', 5, false), '아이패드');
    ok(on('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5, true), '아이폰');
    ok(!on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/159', 0, false), '맥');
    ok(!on('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159', 10, false), '터치 되는 윈도우 노트북');
  });

  test('자가 점검: PC 에서 잰 답과 같으면 통과 · 0 만 나오거나 · 자리 · 확신이 다르거나 · 없는 공이 보이면 실패', function () {
    var COUNT = 8400, rows = [0, 1, 2, 3, 6];
    var answer = function (change) {
      var flat = new Float32Array(8 * COUNT);
      AI.CHECK_ANSWERS.forEach(function (a) { rows.forEach(function (row, k) { flat[row * COUNT + a[0]] = a[k + 1]; }); });
      if (change) change(flat);
      return AI.isRightAnswer(flat, COUNT);
    };
    var i = AI.CHECK_ANSWERS[0][0];
    ok(answer(), '기준값 그대로');
    ok(answer(function (f) { f[i] += 0.5; f[6 * COUNT + i] -= 0.01; }), 'PC 끼리 나는 만큼의 차이');
    ok(!AI.isRightAnswer(new Float32Array(8 * COUNT), COUNT), '모두 0');
    ok(!answer(function (f) { f[i] += 5; }), '공 자리가 다르다');
    ok(!answer(function (f) { f[6 * COUNT + i] -= 0.1; }), '확신이 다르다');
    ok(!answer(function (f) { f[i] = NaN; }), '숫자가 아니다');
    ok(!answer(function (f) { f[50] = 600; f[COUNT + 50] = 600; f[2 * COUNT + 50] = f[3 * COUNT + 50] = 20; f[6 * COUNT + 50] = 0.5; }), '없는 공이 보인다');
  });

  test('자가 점검 그림은 늘 같은 점들이다(바뀌면 기준값도 다시 재야 한다)', async function () {
    var im = await AI.checkPicture(), sum = 0;
    eq(im.width + 'x' + im.height, '640x640');
    for (var k = 0; k < im.data.length; k++) sum = (sum * 31 + im.data[k]) >>> 0;
    eq(sum, 103122469);
  });

  test('버튼에 적는 받는 양은 진짜 파일 크기의 합과 같다', async function () {
    var bytes = 0;
    for (var i = 0; i < AI.BIG_FILES.length; i++) {
      var res = await fetch(AI.BIG_FILES[i]);
      ok(res.ok, AI.BIG_FILES[i]);
      bytes += (await res.arrayBuffer()).byteLength;
    }
    eq(Math.round(bytes / 1e6), AI.DOWNLOAD_MB, 'MB');
  });

  test('제자리 공만 보이면 숫자를 만들지 않는다', function () { eq(follow(false), null); });
})();
