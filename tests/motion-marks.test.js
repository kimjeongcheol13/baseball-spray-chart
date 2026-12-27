// 동작 분석 — 손으로 긋는 표시 · 연속 사진 · 지연 거울 계산 (js/motion/marks.js · kinogram.js · delaycam.js · fileout.js)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var M, K, D, F;
  var near = function (a, b, tol) { return Math.abs(a - b) <= (tol || 1e-6); };

  test('(준비) 모듈을 불러온다', async function () {
    M = await import('/js/motion/marks.js?v=13');
    K = await import('/js/motion/kinogram.js?v=1');
    D = await import('/js/motion/delaycam.js?v=1');
    F = await import('/js/motion/fileout.js?v=1');
    ok(typeof M.angleAt === 'function' && typeof K.gridOf === 'function' && typeof D.frameAt === 'function', '모듈 로드');
  });

  test('표시 진하기: 그은 장면 앞뒤 0.2초는 또렷, 0.5초부터 사라짐, 「늘 보이기」면 언제나 1', function () {
    eq(M.markAlpha(1, 1.2), 1, '0.2초 안');
    ok(near(M.markAlpha(1, 1.35), 0.5), '흐려지는 중간');
    eq(M.markAlpha(1, 1.5), 0, '0.5초 밖');
    eq(M.markAlpha(1, 3, true), 1, '늘 보이기');
  });

  test('각도: 영상 가로세로 비율을 반영해 잰다', function () {
    var o = { x: 0.5, y: 0.5 };
    ok(near(M.angleAt({ x: 0.6, y: 0.5 }, o, { x: 0.5, y: 0.4 }, 1), 90), '정사각 영상 직각');
    // 16:9 영상에서 비율 좌표 (0.1, 0.1) 차이는 45°가 아니다(가로가 더 길다)
    ok(near(M.angleAt({ x: 0.6, y: 0.5 }, o, { x: 0.6, y: 0.4 }, 16 / 9), Math.atan2(0.1, 0.1 * 16 / 9) * 180 / Math.PI), '16:9 비율');
    ok(near(M.angleAt({ x: 0.4, y: 0.5 }, o, { x: 0.6, y: 0.5 }, 1), 180), '펴진 각 180°');
  });

  test('선 기울기는 0~90°, 기준 선으로 cm 를 잰다', function () {
    ok(near(M.lineTilt({ x: 0, y: 0 }, { x: 1, y: 0 }, 1), 0), '수평');
    ok(near(M.lineTilt({ x: 1, y: 0 }, { x: 0, y: 1 }, 1), 45), '거꾸로 그어도 45°');
    var marks = [{ kind: 'line', a: { x: 0, y: 0 }, b: { x: 0, y: 0.5 }, cm: 84, t: 0 }];
    var ref = M.refOf(marks, 1);
    ok(near(M.cmOf(0.25, ref), 42), '기준 절반 길이 = 42cm');
    eq(M.cmOf(0.25, null), null, '기준 없으면 null');
  });

  test('초시계는 슬로 배수로 나눠 실제 시간을 낸다', function () {
    ok(near(M.chronoSeconds(1, 3, 4), 0.5), '240fps 4배 슬로 2초 = 0.5초');
    ok(near(M.chronoSeconds(3, 1), 2), '거꾸로 찍어도 양수');
    eq(M.chronoText(0.5), '0.500초');
  });

  test('점 자취: 같은 장면을 다시 찍으면 바꾸고, t 까지만 보여 준다', function () {
    var p = { kind: 'path', pts: [] };
    p = M.addPathPoint(p, { t: 0.1, x: 0.1, y: 0.1 });
    p = M.addPathPoint(p, { t: 0.2, x: 0.2, y: 0.2 });
    p = M.addPathPoint(p, { t: 0.105, x: 0.9, y: 0.9 });
    eq(p.pts.length, 2, '같은 장면은 하나');
    eq(p.pts[0].x, 0.9, '고친 점');
    eq(M.pathUntil(p, 0.15).length, 1, '0.15초까지는 한 점');
  });

  test('자동 손 자취: 투수는 던지는 손목, 타자는 두 손목 가운데, 안 보이면 건너뜀', function () {
    var lm = function (lx, rx, vis) {
      var a = []; for (var i = 0; i < 33; i++) a.push({ x: 0, y: 0, visibility: 1 });
      a[15] = { x: lx, y: 0.5, visibility: vis }; a[16] = { x: rx, y: 0.5, visibility: vis };
      return { image: a };
    };
    var frames = [lm(0.2, 0.4, 1), lm(0.3, 0.5, 0.1), lm(0.4, 0.6, 1)];
    var pitch = M.handTrail(frames, 'R', 'pitch');
    eq(pitch.map(function (p) { return p.i; }).join(','), '0,2', '안 보이는 프레임 건너뜀');
    eq(pitch[0].x, 0.4, '우투 = 오른 손목');
    ok(near(M.handTrail(frames, 'R', 'bat')[0].x, 0.3), '타자 = 두 손목 가운데');
  });

  test('손 자취: 안 보인 구간에서 끊고, 떨림은 앞뒤 평균으로 줄인다', function () {
    var tr = [{ i: 0, x: 0, y: 0 }, { i: 1, x: 1, y: 0 }, { i: 2, x: 0, y: 0 }, { i: 10, x: 5, y: 5 }];
    var p = M.trailPieces(tr, { trailSmooth: 1, trailGap: 3 });
    eq(p.length, 2, '8프레임 빈 곳에서 끊음');
    ok(near(p[0][1].x, 1 / 3), '가운데 점 = 앞뒤 평균');
    eq(p[1][0].x, 5, '혼자 남은 점은 그대로');
  });

  test('기억한 표시 거르기: 망가진 값은 버린다', function () {
    var good = [{ kind: 'line', t: 1, a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }, { kind: 'chrono', t0: 1, t1: null }, { kind: 'memo', t: 0, text: 'a' }];
    var bad = [null, { kind: 'line', t: 1, a: { x: 0 } }, { kind: 'zzz' }, { kind: 'path', pts: [{ x: 1 }] }];
    eq(M.cleanMarks(good.concat(bad)).length, 3, '좋은 것 3개만');
    eq(M.cleanMarks('x').length, 0, '배열이 아니면 빈 목록');
  });

  test('표시한 장면 목록: 가까운 장면끼리 묶고 글자로 보여 준다', function () {
    var list = M.keyMoments([
      { kind: 'angle', t: 1 }, { kind: 'memo', t: 1.01, text: 'a' }, { kind: 'line', t: 0.5 }, { kind: 'path', pts: [] },
    ]);
    eq(list.length, 2, '두 장면');
    eq(M.momentText(list[1]), '1.00초 · 각도 1 · 메모 1');
  });

  test('저장: 빈 표시는 지우고, 오래된 영상부터 잊는다', function () {
    var s = M.putSite({}, 'a', [{}], 1, 2);
    s = M.putSite(s, 'b', [{}], 2, 2);
    s = M.putSite(s, 'c', [{}], 3, 2);
    eq(Object.keys(s).sort().join(','), 'b,c', '가장 오래된 a 를 잊음');
    eq(Object.keys(M.putSite(s, 'c', [], 4, 2)).join(','), 'b', '빈 표시는 지움');
  });

  test('연속 사진: 구간을 8장으로 고르게, 칸 크기 · 자리 · 글자', function () {
    eq(K.spreadIndexes(10, 24).join(','), '10,12,14,16,18,20,22,24', '양 끝 포함 8장');
    eq(K.spreadIndexes(0, 3).join(','), '0,1,2,3', '짧은 구간은 있는 만큼');
    eq(K.spreadTimes(0, 7).length, 8, '시각 8개');
    eq(K.withMoment([10, 12, 14, 16], 13).join(','), '10,13,14,16', '임팩트 장면이 꼭 들어간다(가까운 칸을 바꿈)');
    eq(K.withMoment([10, 12, 14], 12).join(','), '10,12,14', '이미 있으면 그대로');
    var g = K.gridOf(8, 0.6);
    eq(g.cols + 'x' + g.rows, '4x2', '4칸 2줄');
    eq(g.width, 1080);
    ok(K.cellAt(5, g).x > K.cellAt(4, g).x && K.cellAt(4, g).y > K.cellAt(0, g).y, '둘째 줄');
    eq(K.gridOf(8, 9).ratio, K.KINO.maxRatio, '너무 넓은 비율은 막는다');
    eq(K.kinoLabel(0, '임팩트'), '임팩트');
    eq(K.kinoLabel(-0.1, '임팩트'), '−0.10초');
    eq(K.kinoLabel(0.05, '릴리스'), '+0.05초');
  });

  test('지연 거울: 늦춘 시각의 장면 찾기 · 오래된 장면 버리기 · 대기 글자', function () {
    var buf = []; for (var i = 0; i < 10; i++) buf.push({ t: i * 0.5 });
    eq(D.frameAt(buf, 2.2), 4, '2.2초 → 2.0초 장면');
    eq(D.frameAt(buf, -1), -1, '아직 없음');
    eq(D.trimBuffer(buf, 4.5, 2)[0].t, 2.5, '2초만 남김');
    eq(D.grabSpan(buf, 4.5, 1).length, 2, '끝 1초 = 4.0 · 4.5');
    ok(near(D.fpsOf(buf), 2), '초당 2장');
    eq(D.keepSeconds(2), 6, '분석용 5초 + 여유 1초');
    eq(D.waitText([{ t: 10 }], 11.2, 3), '2초 뒤부터 보여요');
    eq(D.waitText([{ t: 10 }], 14, 3), '', '다 쌓이면 빈 글자');
    var s = D.shrinkSize(1920, 1080);
    eq(s.width + 'x' + s.height, '1280x720', '짧은 변 720');
  });

  test('파일 이름 · 확장자', function () {
    eq(F.stampName('motion', 'mp4', new Date(2026, 11, 14, 9, 5, 7)), 'spraylab-motion-20261214-090507.mp4');
    eq(F.extOf('video/mp4;codecs=avc1'), 'mp4');
    eq(F.extOf('video/webm'), 'webm');
    eq(F.canSend(new Blob(['x']), 'a.png', {}), false, '공유 기능 없는 브라우저');
    eq(F.shareFile(new Blob(['x'], { type: 'video/webm;codecs=vp9' }), 'a.webm').type, 'video/webm', '코덱 표시는 빼고 보낸다(폰 공유 창이 거절)');
    eq(F.shareMime((m) => m === 'video/mp4', () => 'webm'), 'video/mp4', '보낼 영상은 MP4 먼저');
    eq(F.shareMime(() => false, () => 'video/webm'), 'video/webm', 'MP4 못 쓰면 원래 형식');
  });
})();
