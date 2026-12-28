// 동작 분석 — 영상을 차례대로 풀어 읽기 (js/motion/decode.js): 상자 머리 · 화면에 나오는 시각 · 시각마다 고를 프레임 · 풀 범위 · 못 쓰는 파일
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var D;

  test('(준비) 풀기 모듈을 불러온다', async function () {
    D = await import('/js/motion/decode.js?v=15');
    ok(D.decodeAt && D.boxHeader && D.presentTimes && D.framesAt && D.decodeSpan && D.fragmentSamples, '모듈 로드');
  });

  test('상자 머리: 크기 · 종류, 크기 1 이면 64비트 큰 크기를 읽는다', async function () {
    var b = new Uint8Array(16), v = new DataView(b.buffer);
    v.setUint32(0, 1234); b.set([109, 111, 111, 118], 4);   // 'moov'
    eq(D.boxHeader(b), { type: 'moov', size: 1234 }, '보통 크기');
    v.setUint32(0, 1); b.set([109, 100, 97, 116], 4); v.setBigUint64(8, BigInt(5000000000));   // 'mdat' 5GB
    eq(D.boxHeader(b), { type: 'mdat', size: 5000000000 }, '큰 크기');
  });

  test('화면에 나오는 시각: 편집 목록의 잘라 낸 앞부분은 빼고, 앞 빈칸은 더한다', async function () {
    var samples = [{ cts: 1024 }, { cts: 2048 }, { cts: 1536 }];
    eq(D.presentTimes(samples, { timescale: 1024, movieTimescale: 1000, edits: [] }), [1, 2, 1.5], '편집 목록 없음');
    eq(D.presentTimes(samples, { timescale: 1024, movieTimescale: 1000, edits: [{ media_time: 1024, segment_duration: 5000 }] }), [0, 1, 0.5], '앞 1초를 잘라 냄');
    eq(D.presentTimes(samples, { timescale: 1024, movieTimescale: 1000, edits: [{ media_time: -1, segment_duration: 500 }, { media_time: 1024, segment_duration: 5000 }] }), [0.5, 1.5, 1], '앞 0.5초 빈칸');
  });

  test('시각마다 고를 프레임: 그 시각 이하에서 가장 늦게 시작하는 프레임(풀기 순서와 화면 순서가 달라도), 첫 프레임 전이면 첫 프레임', async function () {
    var starts = [0, 0.1, 0.05, 0.15];   // 풀기 순서 0 · 1 · 2 · 3, 화면 순서는 0 · 2 · 1 · 3 (B 프레임)
    eq(D.framesAt([-0.01, 0.02, 0.06, 0.1, 0.12, 0.5], starts), [0, 0, 2, 1, 1, 3], '고른 번호');
  });

  test('풀 범위: 필요한 프레임 중 가장 앞의 것보다 앞선 키프레임부터 가장 뒤의 것까지', async function () {
    var sync = [true, false, false, false, true, false, false];
    var starts = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
    eq(D.decodeSpan([2, 3, 5], sync, starts), { first: 0, last: 5 }, '앞 키프레임까지 거슬러 감');
    eq(D.decodeSpan([4, 6], sync, starts), { first: 4, last: 6 }, '키프레임에서 바로 시작');
    // 열린 GOP: 5번은 키프레임 4번보다 먼저 화면에 나온다(앞 GOP 를 참조) → 앞 키프레임부터
    var open = [0, 0.1, 0.2, 0.3, 0.45, 0.4, 0.5];
    eq(D.decodeSpan([5, 6], sync, open), { first: 0, last: 6 }, '열린 GOP 는 앞 키프레임부터');
  });

  // 조각난 mp4 상자 만들기(테스트용)
  function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
  function box(type, body) { return u32(8 + body.length).concat(type.split('').map(function (c) { return c.charCodeAt(0); }), body); }
  function full(version, flags) { return [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]; }
  function tfhd(flags, track, extra) { return box('tfhd', full(0, flags).concat(u32(track), extra || [])); }
  function moof(trafs) { return new Uint8Array(box('moof', [].concat.apply([], trafs))); }
  var TREX = { default_sample_duration: 33, default_sample_size: 7, default_sample_flags: 0 };

  test('조각 읽기: 기준 위치 · 기본값 · 첫 프레임 성질 · 음수 시각 차이 · trun 두 개 · 다른 트랙 건너뜀', async function () {
    var other = box('traf', tfhd(0x20000, 2));
    var mine = box('traf', [].concat(
      tfhd(0x20038, 1, u32(512).concat(u32(100), u32(0x10000))),   // moof 기준 · 길이 512 · 크기 100 · 키프레임 아님
      box('tfdt', full(1, 0).concat(u32(0), u32(1000))),            // 64비트 시작 시각 1000
      box('trun', full(1, 0x805).concat(u32(2), u32(200), u32(0), u32(-512), u32(1024))),   // 위치 200 · 첫 프레임은 키 · 시각 차이 -512, 1024
      box('trun', full(0, 0x300).concat(u32(1), u32(256), u32(50)))));                      // 위치는 앞 trun 에서 이어 감
    var got = D.fragmentSamples(moof([other, mine]), 5000, 1, TREX, 0);
    eq(got.samples, [
      { offset: 5200, size: 100, dts: 1000, cts: 488, duration: 512, is_sync: true },
      { offset: 5300, size: 100, dts: 1512, cts: 2536, duration: 512, is_sync: false },
      { offset: 5400, size: 50, dts: 2024, cts: 2024, duration: 256, is_sync: false },
    ], '프레임들');
    eq(got.dts, 2280, '다음 조각이 이어 갈 시각');
  });

  test('조각 읽기: tfdt 가 없으면 앞 조각 시각을 잇고 trex 기본값을 쓴다', async function () {
    var traf = box('traf', [].concat(tfhd(0, 1), box('trun', full(0, 0x1).concat(u32(1), u32(64)))));
    var got = D.fragmentSamples(moof([traf]), 1000, 1, TREX, 77);
    eq(got.samples, [{ offset: 1064, size: 7, dts: 77, cts: 77, duration: 33, is_sync: true }], '프레임');
    eq(got.dts, 110, '이어 갈 시각');
  });

  test('조각 읽기: 두 번째 traf 에 기준 위치 표시가 없으면 던진다(옮겨 읽기로)', async function () {
    var traf = function (track) { return box('traf', [].concat(tfhd(0, track), box('trun', full(0, 0).concat(u32(1))))); };
    var threw = false;
    try { D.fragmentSamples(moof([traf(2), traf(1)]), 0, 1, TREX, 0); } catch (e) { threw = true; }
    ok(threw, '던짐');
  });

  test('mp4 가 아니거나 영상 위치표(moov)가 없으면 each 를 부르지 않고 false(옮겨 읽기로 돌아간다)', async function () {
    var called = 0, each = function () { called++; };
    var video = { videoWidth: 640, videoHeight: 360 };
    var webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81])]);
    eq(await D.decodeAt(webm, video, [0.1], each), false, 'webm');
    var ftyp = new Uint8Array(24), v = new DataView(ftyp.buffer);
    v.setUint32(0, 24); ftyp.set([102, 116, 121, 112, 105, 115, 111, 109], 4);   // 'ftyp' 'isom'
    eq(await D.decodeAt(new Blob([ftyp]), video, [0.1], each), false, 'moov 없음');
    eq(await D.decodeAt(null, video, [0.1], each), false, '파일 없음');
    eq(called, 0, 'each 안 부름');
  });

  // 돌려 찍은 영상: 파일에는 네 칸 색 그림이 누운 채 들어 있고(왼쪽 위 빨강 · 오른쪽 위 초록 · 왼쪽 아래 파랑 · 오른쪽 아래 노랑) 화면 행렬만 다르다
  var ROWS = { 0: [1, 0, 0, 1], 90: [0, 1, -1, 0], 180: [-1, 0, 0, -1], 270: [0, -1, 1, 0] };   // 폰이 적는 행렬 a b c d
  var CORNERS = { 0: '빨초파노', 90: '파빨노초', 180: '노파초빨', 270: '초노빨파' };              // 시계 방향으로 세운 뒤의 네 귀퉁이(왼쪽 위 · 오른쪽 위 · 왼쪽 아래 · 오른쪽 아래)
  function lying() {
    var canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 240 }), ctx = canvas.getContext('2d');
    [['#f00', 0, 0], ['#0f0', 160, 0], ['#00f', 0, 120], ['#ff0', 160, 120]].forEach(function (c) { ctx.fillStyle = c[0]; ctx.fillRect(c[1], c[2], 160, 120); });
    return canvas;
  }
  function cornersOf(frame, w, h) {
    var ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d');
    ctx.drawImage(frame, 0, 0, w, h, 0, 0, w, h);   // 엔진에 넣을 때처럼 보이는 크기로 잘라 그린다(pose.js makeSource)
    return [[20, 20], [w - 20, 20], [20, h - 20], [w - 20, h - 20]].map(function (p) {
      var c = ctx.getImageData(p[0], p[1], 1, 1).data;
      return { 'true,false,false': '빨', 'false,true,false': '초', 'false,false,true': '파', 'true,true,false': '노' }[[c[0] > 128, c[1] > 128, c[2] > 128].join()] || '?';
    }).join('');
  }
  // 그 각도로 찍은 영상을 읽는다 → [decodeAt 의 결과, 칸마다 본 네 귀퉁이]
  //  · deaf = 돌려 풀기(rotation)를 모르는 브라우저 · 'lies' = 할 수 있다고 하고는 누운 채 내놓는 브라우저
  async function readTurned(turn, deaf) {
    var F = await import('/tests/fake-video.js'), real = window.VideoDecoder, seen = [];
    var side = turn === 90 || turn === 270, w = side ? 240 : 320, h = side ? 320 : 240;
    window.VideoDecoder = F.fakeDecoder([{}], lying, deaf);
    if (deaf === 'lies') window.VideoDecoder.isConfigSupported = async function (config) { return { supported: true, config: config }; };
    try {
      var done = await D.decodeAt(F.mp4(10, 6, 3, ROWS[turn]), { videoWidth: w, videoHeight: h }, [0.05, 0.25, 0.45], function (k, frame) { seen.push(cornersOf(frame, w, h)); });
      return [done, seen];
    } finally { window.VideoDecoder = real; }
  }

  [0, 90, 180, 270].forEach(function (turn) {
    test('돌림 표시 ' + turn + '도: 옮겨 읽지 않고 차례대로 풀고, 그림이 바로 서서 나온다', async function () {
      eq(await readTurned(turn), [true, [CORNERS[turn], CORNERS[turn], CORNERS[turn]]], '끝까지 풀었나 · 세 칸의 네 귀퉁이');
    });
  });

  test('돌려 풀기를 모르는 브라우저면 누운 그림을 쓰지 않고 옮겨 읽기로 · 안 돌린 영상은 그대로 읽는다', async function () {
    for (var turn of [90, 180, 270]) eq(await readTurned(turn, true), [false, []], turn + '도');
    eq((await readTurned(0, true))[0], true, '안 돌린 영상');
  });

  test('돌려 푼다고 하고 누운 그림을 내놓으면, 크기가 같은 180도라도 쓰지 않고 던진다(부른 쪽이 옮겨 읽는다)', async function () {
    var said = '';
    try { await readTurned(180, 'lies'); } catch (e) { said = e.message; }
    ok(said.indexOf('방향') > 0, '던진 말: ' + said);
  });

  test('화면 행렬 → 각도: 뒤집기 · 늘리기 · 옮기기만 있으면 null(옮겨 읽기로) · 음수를 부호 없는 수로 읽어도 같다', function () {
    var U = 65536, W = 0x40000000, m = function (a, b, c, d, x, y) { return [a * U, b * U, 0, c * U, d * U, 0, x * U, y * U, W]; };
    eq([m(1, 0, 0, 1, 0, 0), m(0, 1, -1, 0, 1080, 0), m(-1, 0, 0, -1, 1920, 1080), m(0, -1, 1, 0, 0, 1920), undefined].map(D.turnOf), [0, 90, 180, 270, 0], '돌리기');
    eq([m(-1, 0, 0, 1, 1920, 0), m(2, 0, 0, 2, 0, 0), m(1, 0, 0, 1, 10, 0)].map(D.turnOf), [null, null, null], '돌리기만이 아님');
    eq(D.turnOf([0, U, 0, 4294967296 - U, 0, 0, 0, 0, W]), 90, '부호 없는 수');
  });

  test('파일에 적힌 초당 프레임: mp4 가 아니거나 위치표가 없으면 null(분석하지 않는다)', async function () {
    var webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])]);
    eq(await D.fileFps(webm), null, 'webm');
    eq(await D.fileFps(null), null, '파일 없음');
  });
})();
