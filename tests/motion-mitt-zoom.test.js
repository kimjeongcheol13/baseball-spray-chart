// 동작 분석 — 구속 칸 놓는 · 미트 프레임 고르기 (js/motion/mitt-zoom.js): 추천 프레임 · 공이 있을 자리 · 확대할 네모
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var Z;
  var near = function (got, want, why) { ok(Math.abs(got - want) < 1e-9, why + ': ' + got + ' ≈ ' + want); };
  var HD = { width: 1920, height: 1080 };
  // 오른쪽 아래로 고르게 가는 공 — 0.1초에 가로 0.02 · 세로 0.05
  var BALLS = [0, 1, 2, 3, 4].map(function (i) { return { t: 1 + i / 10, x: 0.4 + i * 0.02, y: 0.2 + i * 0.05, rw: 5 / 1920 }; });

  test('(준비) 미트 확대 모듈을 불러온다', async function () {
    Z = await import('/js/motion/mitt-zoom.js?v=5');
    ok(typeof Z.zoomBox === 'function', '모듈 로드');
  });

  test('추천 프레임: 끝 시각 뒤 첫 프레임, 영상 끝을 넘지 않는다', function () {
    eq(Z.firstFrameAfter(1.95, 60, 179), 117, '프레임 경계면 그 프레임');
    eq(Z.firstFrameAfter(1.951, 60, 179), 118, '경계를 조금 넘으면 다음 프레임');
    eq(Z.firstFrameAfter(1.951, 60, 116), 116, '영상이 먼저 끝나면 마지막 프레임');
  });

  test('공이 있을 자리: 찾은 공 사이는 잇고, 끝 공 뒤는 가던 대로, 0.2초 뒤부터는 멈춘다', function () {
    near(Z.ballAt(BALLS, 1.15).y, 0.275, '두 공 사이');
    near(Z.ballAt(BALLS, 0.5).x, 0.4, '첫 공 앞');
    near(Z.ballAt(BALLS, 1.5).y, 0.45, '끝 공 뒤 0.1초');
    near(Z.ballAt(BALLS, 9).y, 0.5, '0.2초 뒤에서 멈춘다');
    near(Z.ballAt(BALLS, 9, 4).y, 0.8, '4배 슬로모션이면 영상 0.8초까지');
  });

  test('확대 네모: 공이 가운데 · 픽셀로 정사각형 · 화면 밖으로 안 나간다', function () {
    var b = Z.zoomBox(BALLS, 1.4, HD);
    near(b.x + b.w / 2, 0.48, '가로 가운데');
    near(b.y + b.h / 2, 0.4, '세로 가운데');
    near(b.w * HD.width, b.h * HD.height, '정사각형');
    near(b.w * HD.width, 220, '공 지름 10px 의 22배');
    var edge = Z.zoomBox([{ t: 1, x: 0.99, y: 0.01 }], 1, HD);
    near(edge.x + edge.w, 1, '오른쪽 끝');
    near(edge.y, 0, '위 끝');
    near(edge.w * HD.width, 216, '공 크기를 못 쟀으면 짧은 변의 1/5');
  });

  test('놓는 프레임의 네모: 첫 공이 가운데 · 크기는 첫 공들로 — 멀어지며 작아진 공에 안 끌린다', function () {
    var far = BALLS.map(function (b, i) { return Object.assign({}, b, { rw: i < 3 ? 10 / 1920 : 2 / 1920 }); });
    var b = Z.releaseBox(far, HD);
    near(b.x + b.w / 2, 0.4, '가로 가운데');
    near(b.w * HD.width, 440, '놓을 때 공 지름 20px 의 22배');
    near(Z.zoomBox(far, 1.4, HD).w * HD.width, 88, '미트 네모는 끝 공들로');
  });

  test('사람이 바꾼 보기: 누른 자리가 가운데 · 「더 크게」는 절반 폭 · 화면 끝에서는 안 나간다', function () {
    var base = Z.zoomBox(BALLS, 1.4, HD), at = Z.pointInBox(base, 0.25, 0.75);
    near(at.x, base.x + base.w * 0.25, '누른 자리 가로'); near(at.y, base.y + base.h * 0.75, '누른 자리 세로');
    var moved = Z.zoomBox(BALLS, 9, HD, 1, { at: at, big: true });
    near(moved.x + moved.w / 2, at.x, '공이 움직여도 누른 자리'); near(moved.w, base.w / 2, '2배');
    var ball = Z.releaseBox(BALLS, HD, { at: null, big: true });
    near(ball.x + ball.w / 2, 0.4, '안 눌렀으면 공이 가운데'); near(ball.y + ball.h / 2, 0.2, '안 눌렀으면 공이 가운데');
    near(Z.releaseBox(BALLS, HD, { at: { x: 0.999, y: 0 }, big: false }).y, 0, '위 끝');
  });

  test('아무리 작은 공이라도, 「더 크게」로 봐도 64px 보다 좁게 자르지 않는다', function () {
    var big = { at: null, big: true }, small = function (r) { return [{ t: 1, x: 0.5, y: 0.5, rw: r / HD.width }]; };
    near(Z.releaseBox(small(1), HD).w * HD.width, 64, '작은 공');
    near(Z.releaseBox(small(2), HD, big).w * HD.width, 64, '88px 를 2배로');
    near(Z.zoomBox(small(2), 1, HD, 1, big).h * HD.height, 64, '미트도 같다');
    near(Z.releaseBox(small(4), HD, big).w * HD.width, 88, '176px 는 그대로 절반');
    near(Z.releaseBox(small(1), { width: 80, height: 40 }).h, 1, '영상이 더 작으면 영상만큼');
  });

  test('공을 못 찾은 영상: 누르기 전에는 영상 전체 · 누른 뒤에는 짧은 변의 1/5', function () {
    var all = Z.handBox(HD, { at: null, big: false }), tall = Z.handBox({ width: 1080, height: 1920 }, { at: null, big: false });
    eq([all.x, all.w], [0, 1], '가로 영상은 좌우가 꼭 맞는다');
    near(all.y + all.h / 2, 0.5, '위아래 가운데'); near(all.w * HD.width, all.h * HD.height, '정사각형');
    eq([tall.y, tall.h], [0, 1], '세로 영상은 위아래가 꼭 맞는다');
    var at = Z.pointInBox(all, 0.5, 0.5), near1 = Z.handBox(HD, { at: at, big: false });
    near(near1.x + near1.w / 2, 0.5, '누른 자리'); near(near1.w * HD.width, 216, '1/5');
    near(Z.handBox(HD, { at: at, big: true }).w * HD.width, 108, '「더 크게」');
  });

  test('추천에서 몇 장 떨어졌나', function () {
    eq(Z.offsetFromFirst(10, 10), '앱이 추천한 프레임');
    eq(Z.offsetFromFirst(7, 10), '추천보다 3장 앞');
    eq(Z.offsetFromFirst(12, 10), '추천보다 2장 뒤');
  });

  test('① 을 여는 자리: 앱이 본 놓는 순간보다 0.1초 앞(장 수는 올림), 영상 처음보다 앞이면 처음', function () {
    var early = [24, 25, 30, 50, 60, 120, 240].map(function (fps) { return 100 - Z.openFrame(100, fps); });
    eq(early, [3, 3, 3, 5, 6, 12, 24], 'fps 마다 앞당긴 장 수');
    eq([Z.openFrame(6, 60), Z.openFrame(5, 60), Z.openFrame(0, 240)], [0, 0, 0], '영상 처음');
  });

  test('많이 다르게 골랐다는 알림: 1/30초 넘게 뒤 · 2/30초 넘게 앞부터', function () {
    var first = 100;
    [[30, 2, 3], [60, 3, 5], [120, 5, 9], [240, 9, 17]].forEach(function (row) {
      var fps = row[0], late = row[1], early = row[2], on = function (gap) { return Z.farPickText(first + gap, first, fps) !== null; };
      eq([on(late - 1), on(late)], [false, true], fps + 'fps ' + late + '장 뒤부터');
      eq([on(1 - early), on(-early)], [false, true], fps + 'fps ' + early + '장 앞부터');
      ok(!on(0), fps + 'fps 같은 프레임');
      ok(Z.farPickText(Z.openFrame(first, fps), first, fps), fps + 'fps 첫 화면에서 넘기지 않고 고른 것');
    });
    eq(Z.farPickText(103, 100, 60), '앱이 본 놓는 순간보다 3장 뒤를 골랐어요. 공이 손을 떠난 첫 프레임이 맞는지 한 번 더 봐 주세요.');
    eq(Z.farPickText(95, 100, 60).indexOf('앱이 본 놓는 순간보다 5장 앞을 골랐어요.'), 0, '앞');
  });

  test('① 그림 밑 글자: 앱이 본 놓는 순간에서 몇 장 떨어졌나', function () {
    eq([Z.offsetFromRelease(10, 10), Z.offsetFromRelease(4, 10), Z.offsetFromRelease(11, 10)],
      ['앱이 본 놓는 순간', '앱이 본 놓는 순간보다 6장 앞', '앱이 본 놓는 순간보다 1장 뒤']);
  });
})();
