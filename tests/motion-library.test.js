// 동작 분석 저장 · 불러오기 · 비교 (js/motion/library.js 순수 함수 · store.js updateEntry)
//  · 프레임 좌표를 숫자 배열로 묶었다 풀면 그대로인지, 목록에 없는 데이터를 지울 대상으로 고르는지, 두 기록 비교 표
//  · IndexedDB(db.js)는 여기서 돌리지 않는다 — 이 하네스의 가상 시간을 예산의 35~69% 까지 써서 배포 검사가 불안정해진다. 실제 브라우저 흐름으로 확인한다
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var L, ST;
  var near = function (v, want, tol, m) { ok(typeof v === 'number' && Math.abs(v - want) <= tol, m + ' — 기대 ' + want + ' ± ' + tol + ', 실제 ' + v); };
  function frame(seed) {
    var w = [], im = [], j;
    for (j = 0; j < 33; j++) { w.push({ x: seed + j * 0.01, y: -j * 0.02, z: j * 0.005, visibility: j % 2 ? 0.25 : 1 }); im.push({ x: 0.3 + j * 0.01, y: 0.2 + seed * 0.1, z: -0.1, visibility: 0.75 }); }
    return { world: w, image: im };
  }
  var entry = function (id, mode, metrics, video) { return { id: id, at: '2026-11-22T00:00:00Z', mode: mode, hand: 'R', metrics: metrics, video: video || null }; };

  test('(준비) 저장 모듈을 불러온다', async function () {
    L = await import('/js/motion/library.js?v=10'); ST = await import('/js/motion/store.js?v=4');
    ok(L.packFrames && L.unpackFrames && L.compareRows && ST.updateEntry, '모듈 로드');
  });

  test('프레임 묶기: 묶었다 풀면 좌표가 그대로 · 사람을 못 찾은 프레임은 그대로 비어 있다 · 크기는 프레임당 1KB 남짓', async function () {
    var frames = [frame(0), { world: null, image: null }, frame(0.5)], p = L.packFrames(frames), back = L.unpackFrames(p);
    eq([p.n, Array.from(p.found)], [3, [1, 0, 1]], '찾은 프레임 표시');
    eq(p.world.length, 3 * 33 * 4, '숫자 개수');
    ok(p.world.byteLength + p.image.byteLength <= 3 * 1100, '크기 ' + (p.world.byteLength + p.image.byteLength));
    eq(back[1], { world: null, image: null }, '빈 프레임');
    near(back[2].world[10].x, 0.6, 1e-6, 'world x'); near(back[2].world[10].y, -0.2, 1e-6, 'world y'); near(back[2].world[10].z, 0.05, 1e-6, 'world z');
    near(back[0].world[1].visibility, 0.25, 1e-6, 'visibility'); near(back[2].image[5].y, 0.25, 1e-6, 'image y');
    eq(back[0].world.length, 33, '관절 수');
  });

  test('영상 표식 · 지울 대상: 같은 파일은 같은 표식, 목록에 없는 분석 데이터와 아무도 안 쓰는 영상만 고른다', async function () {
    eq(L.videoSig({ name: 'a.mp4', size: 10, lastModified: 5 }), 'a.mp4|10|5', '표식');
    eq(L.videoSig({ name: 'a.mp4', size: 10 }), 'a.mp4|10|0', '수정 시각이 없는 파일');
    var log = [entry(1, 'bat', {}, { sig: 'v1' }), entry(2, 'bat', {}), entry(3, 'pitch', {}, { sig: 'v1' })];
    eq(L.orphanKeys(log, [1, 2, 9], ['v1', 'v2']), { clips: [9], videos: ['v2'] }, '지울 것');
    eq(L.orphanKeys([], [4], ['v1']), { clips: [4], videos: ['v1'] }, '목록이 비면 전부');
  });

  test('고른 영상 사본: 고르자마자 메모리로 옮겨, 원본 파일을 나중에 못 읽어도 저장할 영상이 남는다 · 너무 크거나 읽기 실패면 원본 그대로', async function () {
    // 안드로이드 사진 선택기 파일처럼 「처음엔 읽히다가 얼마 뒤 NotReadableError」인 파일
    var bytes = new Uint8Array([1, 2, 3, 4, 5]), gone = false, reads = 0;
    var picked = { name: 'a.mp4', size: 5, type: 'video/mp4', arrayBuffer: function () {
      reads++;
      if (gone) { var e = new Error('gone'); e.name = 'NotReadableError'; return Promise.reject(e); }
      return Promise.resolve(bytes.buffer.slice(0));
    } };
    var ref = { blob: picked };
    eq(await L.copyNow(ref, picked), true, '사본을 만들었다');
    gone = true;   // 이제 원본은 못 읽는다
    ok(ref.blob !== picked && ref.blob instanceof Blob, 'blob 이 사본으로 바뀐다');
    eq(ref.blob.type, 'video/mp4', '형식 유지');
    eq(Array.from(new Uint8Array(await ref.blob.arrayBuffer())), [1, 2, 3, 4, 5], '원본을 못 읽게 된 뒤에도 사본은 읽힌다');

    var huge = { size: L.COPY_MAX + 1, arrayBuffer: function () { reads++; return Promise.resolve(new ArrayBuffer(0)); } }, r2 = { blob: huge };
    reads = 0;
    eq(await L.copyNow(r2, huge), false, '너무 크면 사본을 만들지 않는다');
    ok(r2.blob === huge && reads === 0, '큰 영상은 읽지도 않는다');

    var bad = { size: 5, arrayBuffer: function () { return Promise.reject(new Error('x')); } }, r3 = { blob: bad };
    eq(await L.copyNow(r3, bad), false, '읽기 실패');
    ok(r3.blob === bad, '실패하면 원본 그대로');
  });

  test('두 기록 비교: 같은 종류는 지표 전부, 타격과 투구는 공통 지표만, 차이는 B − A, 값이 없으면 차이도 없다', async function () {
    var bat = { pelvisPeak: 600, trunkPeak: 900, maxSeparation: 20, stride: 80, leadKnee: 150, trunkTilt: 10, headMove: 5 };
    var bat2 = { pelvisPeak: 650, trunkPeak: 850, maxSeparation: null, stride: 90, leadKnee: 160, trunkTilt: 12, headMove: 4 };
    var rows = L.compareRows(entry(1, 'bat', bat), entry(2, 'bat', bat2));
    eq(rows.map(function (r) { return r.key; }), ['pelvisPeak', 'trunkPeak', 'maxSeparation', 'stride', 'leadKnee', 'trunkTilt', 'headMove'], '지표(손 위치가 없는 예전 기록끼리)');
    var spot = function (m) { return Object.assign({ contactFront: 5, contactHeight: 120 }, m); };
    eq(L.compareRows(entry(1, 'bat', spot(bat)), entry(2, 'bat', spot(bat2))).slice(-2).map(function (r) { return r.key; }), ['contactFront', 'contactHeight'], '새 기록끼리는 손 위치도');
    eq([rows[0].diff, rows[1].diff, rows[2].diff], [50, -50, null], '차이');
    ok(rows[0].label && rows[0].unit === '°/s', '이름 · 단위');
    var pitch = { pelvisPeak: 700, trunkPeak: 1000, maxSeparation: 30, stride: 85, leadKnee: 140, trunkTilt: 20, elbowAtPlant: 90, armAngle: 40 };
    eq(L.compareRows(entry(1, 'bat', bat), entry(2, 'pitch', pitch)).map(function (r) { return r.key; }), ['pelvisPeak', 'trunkPeak', 'maxSeparation', 'stride', 'leadKnee', 'trunkTilt'], '타격 · 투구 공통 지표');
  });

  test('기록 일부만 바꾸기(updateEntry): 그 기록만 바뀌고 순서 · 다른 기록은 그대로', async function () {
    var mem = {}, box = { getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = v; } };
    ST.addEntry(entry(1, 'bat', { pelvisPeak: 1 }), box); ST.addEntry(entry(2, 'bat', { pelvisPeak: 2 }), box);
    ok(ST.updateEntry(1, { hasData: true, video: { sig: 'v', name: 'a.mp4', size: 3 } }, box), '저장 실패');
    var list = ST.loadLog(box);
    eq(list.map(function (e) { return [e.id, !!e.hasData, e.metrics.pelvisPeak]; }), [[2, false, 2], [1, true, 1]], '바뀐 목록');
    eq(Object.keys(mem), ['sl_motion_log'], '쓰는 키');
  });
})();
